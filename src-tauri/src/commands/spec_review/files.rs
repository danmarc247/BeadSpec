//! Reads the files of a change and the main specs, and writes single requirements.
use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Path, PathBuf};

use super::{blocking, check_change_name, hex_hash, write_atomically, GATE};
use crate::commands::spec_review::remote::{RemoteError, RemoteFolder};
use crate::openspec_home;
use crate::ssh::SshWorkspace;

/// A Markdown file below `openspec/`.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct SpecFile {
    /// Path from the project folder, with forward slashes.
    pub path: String,
    pub text: String,
    /// SHA-256 of the bytes on disk. Needed to save an edit.
    pub hash: String,
}

/// One capability a change touches.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct CapabilitySource {
    /// Folder below `specs/`, such as `auth` or `identity/auth`.
    pub id: String,
    pub delta: SpecFile,
    /// The main spec. `None` for a new capability.
    pub main: Option<SpecFile>,
}

/// Everything needed to review a change.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ChangeSource {
    pub change: String,
    pub is_archived: bool,
    pub capabilities: Vec<CapabilitySource>,
    /// The change's other Markdown files. Which ones exist depends on its schema.
    pub documents: Vec<SpecFile>,
}

/// A main spec, or one that an active change is about to add.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct SpecEntry {
    pub id: String,
    pub file: Option<SpecFile>,
    /// Active changes with a delta for this spec.
    pub changes: Vec<String>,
}

/// New text for the lines `start..end` of a delta spec.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct RequirementEdit {
    pub path: String,
    pub expected_hash: String,
    pub start: u32,
    pub end: u32,
    pub text: String,
}

/// What happened to an edit, with the file as it is now.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(tag = "outcome", rename_all = "snake_case")]
pub enum SaveOutcome {
    Saved {
        file: SpecFile,
    },
    /// Someone else changed the file. Nothing was written.
    Conflict {
        file: SpecFile,
    },
}

impl SpecFile {
    pub(super) fn new(path: String, bytes: Vec<u8>) -> Self {
        Self {
            path,
            hash: hex_hash(&bytes),
            text: String::from_utf8_lossy(&bytes).into_owned(),
        }
    }
}

/// Far more than any document needs, and little enough to hold in memory.
const LARGEST_FILE: u64 = 8 * 1024 * 1024;
const CHANGES: &str = "openspec/changes";
const ARCHIVE: &str = "openspec/changes/archive";
const SPECS: &str = "openspec/specs";

// ── Local files ───────────────────────────────────────────────────────────────

/// Canonical path to `<project>/openspec`, provided it is a real folder inside the project.
pub(super) fn openspec_root(project: &Path) -> Option<PathBuf> {
    let project_root = project.canonicalize().ok()?;
    let openspec = project.join("openspec");
    if !std::fs::symlink_metadata(&openspec)
        .ok()?
        .file_type()
        .is_dir()
    {
        return None;
    }
    let resolved = openspec.canonicalize().ok()?;
    resolved.starts_with(&project_root).then_some(resolved)
}

fn is_dir_inside(openspec: &Path, path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|meta| meta.file_type().is_dir())
        && path
            .canonicalize()
            .is_ok_and(|target| target.starts_with(openspec))
}

fn is_file_inside(openspec: &Path, path: &Path) -> bool {
    path.canonicalize()
        .is_ok_and(|target| target.is_file() && target.starts_with(openspec))
}

fn read_file(project: &Path, relative: &str) -> Result<SpecFile, String> {
    let failed = |error: std::io::Error| format!("Cannot read {relative}: {error}");
    let mut bytes = Vec::new();
    std::fs::File::open(project.join(relative))
        .map_err(failed)?
        .take(LARGEST_FILE + 1)
        .read_to_end(&mut bytes)
        .map_err(failed)?;
    if bytes.len() as u64 > LARGEST_FILE {
        return Err(format!("{relative} is larger than 8 MiB"));
    }
    Ok(SpecFile::new(relative.into(), bytes))
}

/// Markdown files below `root`, as sorted paths from the project folder. Like the
/// OpenSpec CLI this skips dot entries and does not follow linked folders. Linked files
/// count when they stay inside `openspec/`.
fn markdown_files(project: &Path, root: &str) -> Result<Vec<String>, String> {
    let Some(openspec) = openspec_root(project) else {
        return Ok(Vec::new());
    };
    let root_path = project.join(root);
    if !is_dir_inside(&openspec, &root_path) {
        return Ok(Vec::new());
    }
    let mut files = Vec::new();
    let mut pending = vec![root.to_string()];
    while let Some(dir) = pending.pop() {
        let entries = match std::fs::read_dir(project.join(&dir)) {
            Ok(entries) => entries,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) => return Err(format!("Cannot read {dir}: {error}")),
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if name.starts_with('.') {
                continue;
            }
            let path = format!("{dir}/{name}");
            if kind.is_dir() {
                pending.push(path);
            } else if name.ends_with(".md")
                && (kind.is_file() || is_file_inside(&openspec, &entry.path()))
            {
                files.push(path);
            }
        }
    }
    files.sort();
    Ok(files)
}

fn change_folder(project: &Path, change: &str) -> Result<(String, bool), String> {
    check_change_name(change)?;
    let missing = || format!("The change “{change}” does not exist any more");
    let openspec = openspec_root(project).ok_or_else(missing)?;
    [(CHANGES, false), (ARCHIVE, true)]
        .into_iter()
        .map(|(root, archived)| (format!("{root}/{change}"), archived))
        .find(|(dir, _)| is_dir_inside(&openspec, &project.join(dir)))
        .ok_or_else(missing)
}

fn read_change(project: &Path, change: &str) -> Result<ChangeSource, String> {
    let (dir, is_archived) = change_folder(project, change)?;
    let openspec = openspec_root(project);
    let mut files = Vec::new();
    for path in markdown_files(project, &dir)? {
        if let Some(id) = capability_id(&path, &dir) {
            let main = format!("{SPECS}/{id}/spec.md");
            if !is_archived
                && openspec
                    .as_ref()
                    .is_some_and(|root| is_file_inside(root, &project.join(&main)))
            {
                files.push(read_file(project, &main)?);
            }
        }
        files.push(read_file(project, &path)?);
    }
    Ok(arrange_change(change, &dir, is_archived, files))
}

fn read_specs(project: &Path) -> Result<Vec<SpecEntry>, String> {
    let main = markdown_files(project, SPECS)?
        .iter()
        .filter(|path| capability_id(path, "openspec").is_some())
        .map(|path| read_file(project, path))
        .collect::<Result<_, _>>()?;
    let mut deltas = Vec::new();
    if let Ok(entries) = std::fs::read_dir(project.join(CHANGES)) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name != "archive" && entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                deltas.extend(markdown_files(project, &format!("{CHANGES}/{name}/specs"))?);
            }
        }
    }
    Ok(arrange_specs(main, deltas))
}

// ── Shared by local and SSH projects ──────────────────────────────────────────

/// `identity/auth` for `<root>/specs/identity/auth/spec.md`.
fn capability_id<'a>(path: &'a str, root: &str) -> Option<&'a str> {
    path.strip_prefix(root)?
        .strip_prefix("/specs/")?
        .strip_suffix("/spec.md")
}

fn arrange_change(
    change: &str,
    dir: &str,
    is_archived: bool,
    files: Vec<SpecFile>,
) -> ChangeSource {
    let mut main = BTreeMap::new();
    let mut deltas = Vec::new();
    let mut documents = Vec::new();
    for file in files {
        if let Some(id) = capability_id(&file.path, "openspec") {
            main.insert(id.to_string(), file);
        } else if let Some(id) = capability_id(&file.path, dir) {
            deltas.push((id.to_string(), file));
        } else {
            documents.push(file);
        }
    }
    deltas.sort_by(|a, b| a.0.cmp(&b.0));
    ChangeSource {
        change: change.into(),
        is_archived,
        capabilities: deltas
            .into_iter()
            .map(|(id, delta)| CapabilitySource {
                main: main.remove(&id),
                id,
                delta,
            })
            .collect(),
        documents,
    }
}

fn arrange_specs(main: Vec<SpecFile>, delta_paths: Vec<String>) -> Vec<SpecEntry> {
    let mut specs: BTreeMap<String, SpecEntry> = BTreeMap::new();
    fn entry<'a>(specs: &'a mut BTreeMap<String, SpecEntry>, id: &str) -> &'a mut SpecEntry {
        specs.entry(id.into()).or_insert_with(|| SpecEntry {
            id: id.into(),
            file: None,
            changes: vec![],
        })
    }
    for file in main {
        if let Some(id) = capability_id(&file.path, "openspec").map(str::to_owned) {
            entry(&mut specs, &id).file = Some(file);
        }
    }
    for path in delta_paths {
        let change = path
            .strip_prefix(CHANGES)
            .and_then(|rest| rest.strip_prefix('/'))
            .and_then(|rest| rest.split_once('/'));
        let Some((change, _)) = change else { continue };
        if let Some(id) = capability_id(&path, &format!("{CHANGES}/{change}")) {
            entry(&mut specs, id).changes.push(change.into());
        }
    }
    let mut specs: Vec<_> = specs.into_values().collect();
    specs.iter_mut().for_each(|spec| spec.changes.sort());
    specs
}

// ── SSH ───────────────────────────────────────────────────────────────────────

/// Prints `path NUL content NUL` for each file of a change and its main specs.
const SSH_CHANGE: &str = r#"
[ ! -L openspec ] && [ ! -L openspec/changes ] && [ ! -L openspec/specs ] || exit 1
for root in openspec/changes openspec/changes/archive; do
    dir="$root/$1"
    [ -d "$dir" ] && [ ! -L "$dir" ] || continue
    printf '%s\000' "$dir"
    find "$dir" -name '.?*' -prune -o -type f -name '*.md' -exec sh -c '
        dir=$1; shift
        for file do
            printf "%s\000" "$file"; cat "$file" || exit 1; printf "\000"
            case "$file" in "$dir"/specs/*/spec.md) ;; *) continue ;; esac
            case "$dir" in openspec/changes/archive/*) continue ;; esac
            main="openspec/${file#"$dir"/}"
            [ -f "$main" ] && [ ! -L "$main" ] || continue
            printf "%s\000" "$main"; cat "$main" || exit 1; printf "\000"
        done' sh "$dir" {} + || exit 1
    exit 0
done
printf 'The change does not exist any more\n' >&2
exit 1
"#;

/// Prints main specs like `SSH_CHANGE`, an empty path, then the paths of all deltas.
const SSH_SPECS: &str = r#"
[ ! -L openspec ] && [ ! -L openspec/changes ] && [ ! -L openspec/specs ] || exit 1
if [ -d openspec/specs ]; then
    find openspec/specs -name '.?*' -prune -o -type f -name spec.md -exec sh -c '
        for file do
            printf "%s\000" "$file"; cat "$file" || exit 1; printf "\000"
        done' sh {} + || exit 1
fi
printf '\000'
for dir in openspec/changes/*/specs; do
    [ -d "$dir" ] && [ ! -L "$dir" ] && [ ! -L "${dir%/specs}" ] || continue
    find "$dir" -name '.?*' -prune -o -type f -name spec.md -exec printf '%s\000' {} +
done
exit 0
"#;

/// Reads `path NUL content NUL` pairs up to an empty path or the end.
pub(super) fn remote_files(
    fields: &mut std::str::Split<'_, char>,
) -> Result<Vec<SpecFile>, String> {
    let mut files = Vec::new();
    while let Some(path) = fields.next().filter(|path| !path.is_empty()) {
        let text = fields.next().ok_or("The remote file list is incomplete")?;
        files.push(SpecFile::new(path.into(), text.into()));
    }
    Ok(files)
}

pub(super) async fn read_remote_change(
    remote: &RemoteFolder,
    change: &str,
) -> Result<ChangeSource, String> {
    check_change_name(change)?;
    let output = remote.script(SSH_CHANGE, &[change]).await?;
    let mut fields = output.split('\0');
    let dir = fields.next().unwrap_or_default();
    let files = remote_files(&mut fields)?;
    Ok(arrange_change(change, dir, dir.starts_with(ARCHIVE), files))
}

pub(super) async fn read_remote_specs(remote: &RemoteFolder) -> Result<Vec<SpecEntry>, String> {
    let output = remote.script(SSH_SPECS, &[]).await?;
    let mut fields = output.split('\0');
    let main = remote_files(&mut fields)?;
    let deltas = fields
        .filter(|path| !path.is_empty())
        .map(str::to_owned)
        .collect();
    Ok(arrange_specs(main, deltas))
}

// ── Editing ───────────────────────────────────────────────────────────────────

/// Byte ranges of the lines, without their line ends. Splits like the frontend does.
fn line_ranges(text: &str) -> Vec<std::ops::Range<usize>> {
    let bytes = text.as_bytes();
    let mut ranges = Vec::new();
    let (mut start, mut at) = (0, 0);
    while at < bytes.len() {
        let width = match bytes[at] {
            b'\r' if bytes.get(at + 1) == Some(&b'\n') => 2,
            b'\r' | b'\n' => 1,
            _ => 0,
        };
        if width == 0 {
            at += 1;
            continue;
        }
        ranges.push(start..at);
        at += width;
        start = at;
    }
    ranges.push(start..bytes.len());
    ranges
}

fn replace_lines(original: &str, start: usize, end: usize, text: &str) -> Result<String, String> {
    let lines = line_ranges(original);
    if start >= end || end > lines.len() {
        return Err("The edited lines are not in this file".into());
    }
    let line_end = lines
        .get(1)
        .map_or("\n", |second| &original[lines[0].end..second.start]);
    let text = text.replace("\r\n", "\n").replace('\r', "\n");
    Ok(format!(
        "{}{}{}",
        &original[..lines[start].start],
        text.trim_end().replace('\n', line_end),
        &original[lines[end - 1].end..]
    ))
}

const ARCHIVED: &str = "This change is archived, so its requirements cannot be edited";

fn edited(original: &str, edit: &RequirementEdit) -> Result<String, String> {
    if edit.text.trim().is_empty() {
        return Err("A requirement cannot be empty".into());
    }
    replace_lines(original, edit.start as usize, edit.end as usize, &edit.text)
}

fn save_edit(project: &Path, change: &str, edit: &RequirementEdit) -> Result<SaveOutcome, String> {
    let _gate = GATE.lock().unwrap_or_else(|error| error.into_inner());

    let (dir, is_archived) = change_folder(project, change)?;
    if is_archived {
        return Err(ARCHIVED.into());
    }
    if !markdown_files(project, &format!("{dir}/specs"))?.contains(&edit.path) {
        return Err(format!("{} is not a spec of this change", edit.path));
    }
    // Write through a link instead of replacing it, while staying inside openspec/.
    let openspec = openspec_root(project)
        .ok_or_else(|| format!("{} is not a spec of this change", edit.path))?;
    let target: PathBuf = project
        .join(&edit.path)
        .canonicalize()
        .map_err(|error| format!("Cannot open {}: {error}", edit.path))?;
    if !target.starts_with(&openspec) {
        return Err(format!("{} is outside the openspec folder", edit.path));
    }
    let bytes =
        std::fs::read(&target).map_err(|error| format!("Cannot read {}: {error}", edit.path))?;
    if hex_hash(&bytes) != edit.expected_hash {
        return Ok(SaveOutcome::Conflict {
            file: SpecFile::new(edit.path.clone(), bytes),
        });
    }
    let original = String::from_utf8(bytes).map_err(|_| {
        format!(
            "{} is not valid UTF-8, so it cannot be edited here",
            edit.path
        )
    })?;
    let updated = edited(&original, edit)?;
    write_atomically(&target, updated.as_bytes())
        .map_err(|error| format!("Cannot save {}: {error}", edit.path))?;
    Ok(SaveOutcome::Saved {
        file: SpecFile::new(edit.path.clone(), updated.into_bytes()),
    })
}

/// Replaces the file `$1` when its text is still the first `$2` bytes of the input. The rest of
/// the input is the new text. Ends with 9 when the file has another text.
pub(crate) const REMOTE_REPLACE: &str = r#"
umask 077
folder=$(mktemp -d "${TMPDIR:-/tmp}/beadspec-edit.XXXXXX") || exit 1
new="$1.$$.tmp"
trap 'rm -rf -- "$folder" "$new"' EXIT
cat > "$folder/input" || exit 1
head -c "$2" "$folder/input" > "$folder/old" || exit 1
[ ! -L "$1" ] && [ -f "$1" ] && cmp -s "$folder/old" "$1" || exit 9
cp -p "$1" "$new" && tail -c "+$(($2 + 1))" "$folder/input" > "$new" && mv -f "$new" "$1"
"#;

/// Returns false, and writes nothing, when the file does not have the text `old` any more.
pub(crate) async fn replace_there(
    remote: &RemoteFolder,
    path: &str,
    old: &str,
    new: &str,
) -> Result<bool, RemoteError> {
    let length = old.len().to_string();
    let args = ["sh", "-c", REMOTE_REPLACE, "beadspec", path, &length];
    let output = remote
        .run_with_input(&args, &format!("{old}{new}"))
        .await
        .map_err(RemoteError::NoAnswer)?;
    match output.exit_code {
        Some(0) => Ok(true),
        Some(9) => Ok(false),
        _ => Err(RemoteError::Refused(format!(
            "Cannot save {path}: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ))),
    }
}

async fn save_remote_edit(
    remote: &SshWorkspace,
    change: &str,
    edit: &RequirementEdit,
) -> Result<SaveOutcome, String> {
    let remote = RemoteFolder::Ssh(remote.clone());
    // Only files that the change lists can be written, so the path never comes from the window.
    let read = || async {
        let source = read_remote_change(&remote, change).await?;
        if source.is_archived {
            return Err(ARCHIVED.to_owned());
        }
        source
            .capabilities
            .into_iter()
            .map(|capability| capability.delta)
            .find(|file| file.path == edit.path)
            .ok_or_else(|| format!("{} is not a spec of this change", edit.path))
    };
    let file = read().await?;
    if file.hash != edit.expected_hash {
        return Ok(SaveOutcome::Conflict { file });
    }
    let updated = edited(&file.text, edit)?;
    if replace_there(&remote, &edit.path, &file.text, &updated).await? {
        Ok(SaveOutcome::Saved {
            file: SpecFile::new(edit.path.clone(), updated.into_bytes()),
        })
    } else {
        Ok(SaveOutcome::Conflict {
            file: read().await?,
        })
    }
}

// ── Commands ──────────────────────────────────────────────────────────────────

/// Read the requirements and documents of a change, with the main specs it changes.
#[tauri::command]
pub async fn read_change_source(
    project_path: String,
    change: String,
) -> Result<ChangeSource, String> {
    let project_path = openspec_home::folder(&project_path).await?;
    if let Some(remote) = SshWorkspace::parse(&project_path)? {
        return read_remote_change(&RemoteFolder::Ssh(remote), &change).await;
    }
    blocking(move || read_change(Path::new(&project_path), &change)).await
}

/// Read all main specs and which active changes touch them.
#[tauri::command]
pub async fn read_main_specs(project_path: String) -> Result<Vec<SpecEntry>, String> {
    let project_path = openspec_home::folder(&project_path).await?;
    if let Some(remote) = SshWorkspace::parse(&project_path)? {
        return read_remote_specs(&RemoteFolder::Ssh(remote)).await;
    }
    blocking(move || read_specs(Path::new(&project_path))).await
}

async fn save_requirement_inner(
    project_path: String,
    change: String,
    edit: RequirementEdit,
    settings: &crate::settings::AppSettings,
) -> Result<SaveOutcome, String> {
    crate::permissions::require_write(settings, &project_path)?;
    let project_path = openspec_home::folder(&project_path).await?;
    if let Some(remote) = SshWorkspace::parse(&project_path)? {
        return save_remote_edit(&remote, &change, &edit).await;
    }
    blocking(move || save_edit(Path::new(&project_path), &change, &edit)).await
}

/// Write one requirement, unless the file changed since it was read.
#[tauri::command]
pub async fn save_requirement(
    project_path: String,
    change: String,
    edit: RequirementEdit,
    settings: tauri::State<'_, std::sync::Arc<std::sync::Mutex<crate::settings::AppSettings>>>,
) -> Result<SaveOutcome, String> {
    let snapshot = settings
        .lock()
        .unwrap_or_else(|err| err.into_inner())
        .clone();
    save_requirement_inner(project_path, change, edit, &snapshot).await
}

#[cfg(test)]
mod tests {
    use super::*;

    const DELTA: &str = "openspec/changes/add-login/specs/auth/spec.md";

    fn project(files: &[(&str, &str)]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for (path, text) in files {
            let path = dir.path().join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        }
        dir
    }

    fn login_project() -> tempfile::TempDir {
        project(&[
            (DELTA, "delta auth"),
            (
                "openspec/changes/add-login/specs/identity/keys/spec.md",
                "delta keys",
            ),
            ("openspec/changes/add-login/specs/notes.md", "notes"),
            ("openspec/changes/add-login/research.md", "research"),
            ("openspec/changes/add-login/.hidden.md", "hidden"),
            ("openspec/changes/add-login/data.json", "{}"),
            ("openspec/changes/zebra/specs/auth/spec.md", "delta"),
            (
                "openspec/changes/archive/2026-01-02-old/specs/auth/spec.md",
                "old",
            ),
            ("openspec/specs/auth/spec.md", "main auth"),
            ("openspec/specs/billing/spec.md", "main billing"),
            ("openspec/specs/spec.md", "not a capability"),
        ])
    }

    fn expect_login_change(source: &ChangeSource) {
        assert!(!source.is_archived);
        let ids: Vec<_> = source
            .capabilities
            .iter()
            .map(|c| {
                (
                    c.id.as_str(),
                    c.delta.text.as_str(),
                    c.main.as_ref().map(|m| m.text.as_str()),
                )
            })
            .collect();
        assert_eq!(
            ids,
            [
                ("auth", "delta auth", Some("main auth")),
                ("identity/keys", "delta keys", None),
            ]
        );
        assert_eq!(source.capabilities[0].delta.path, DELTA);
        assert_eq!(source.capabilities[0].delta.hash, hex_hash(b"delta auth"));
        let mut documents: Vec<_> = source.documents.iter().map(|d| d.text.as_str()).collect();
        documents.sort();
        assert_eq!(documents, ["notes", "research"]);
    }

    fn expect_specs(specs: &[SpecEntry]) {
        let found: Vec<_> = specs
            .iter()
            .map(|s| (s.id.as_str(), s.file.is_some(), s.changes.join(",")))
            .collect();
        assert_eq!(
            found,
            [
                ("auth", true, "add-login,zebra".to_string()),
                ("billing", true, String::new()),
                ("identity/keys", false, "add-login".to_string()),
            ]
        );
    }

    #[test]
    fn reads_a_change_with_nested_capabilities_and_any_document() {
        let dir = login_project();
        expect_login_change(&read_change(dir.path(), "add-login").unwrap());
        // The main spec already contains an archived change, so there is nothing to compare.
        let old = read_change(dir.path(), "2026-01-02-old").unwrap();
        assert!(old.is_archived && old.capabilities[0].main.is_none());
        assert!(read_change(dir.path(), "missing").is_err());
        assert!(read_change(dir.path(), "../specs").is_err());
    }

    #[test]
    fn lists_specs_with_the_changes_that_touch_them() {
        let dir = login_project();
        expect_specs(&read_specs(dir.path()).unwrap());
        assert!(read_specs(tempfile::tempdir().unwrap().path())
            .unwrap()
            .is_empty());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_requirement_on_an_ssh_host_is_replaced_unless_the_file_changed() {
        use super::super::remote::test_host;
        let text = "## ADDED\n\nold é\n\nlast";
        let dir = project(&[(DELTA, text), ("openspec/changes/add-login/tasks.md", "x")]);
        let bin = tempfile::tempdir().unwrap();
        let address = test_host::address(bin.path(), dir.path());
        let edit = |path: &str, hash: String| RequirementEdit {
            path: path.into(),
            expected_hash: hash,
            start: 2,
            end: 3,
            text: "new $(id) ü".into(),
        };
        // Remote SSH projects default to view_only and refuse writes until upgraded.
        let default_settings = crate::settings::AppSettings::default();
        assert_eq!(
            save_requirement_inner(
                address.clone(),
                "add-login".into(),
                edit(DELTA, hex_hash(text.as_bytes())),
                &default_settings,
            )
            .await
            .unwrap_err(),
            crate::permissions::VIEW_ONLY_ERROR
        );
        let mut settings = default_settings;
        settings.project_permissions.insert(
            address.clone(),
            crate::permissions::ProjectPermission::Normal,
        );
        let save =
            |edit| save_requirement_inner(address.clone(), "add-login".into(), edit, &settings);
        let on_disk = || std::fs::read_to_string(dir.path().join(DELTA)).unwrap();

        let stale = save(edit(DELTA, hex_hash(b"other"))).await.unwrap();
        assert!(matches!(stale, SaveOutcome::Conflict { file } if file.text == text));
        assert_eq!(on_disk(), text);
        let hash = hex_hash(text.as_bytes());
        let saved = save(edit(DELTA, hash.clone())).await.unwrap();
        let expected = "## ADDED\n\nnew $(id) ü\n\nlast";
        assert!(matches!(saved, SaveOutcome::Saved { file } if file.text == expected));
        assert_eq!(on_disk(), expected);
        let folder = dir.path().join(DELTA);
        assert_eq!(
            std::fs::read_dir(folder.parent().unwrap()).unwrap().count(),
            1
        );
        assert!(
            save(edit("openspec/changes/add-login/tasks.md", hash.clone()))
                .await
                .is_err()
        );

        // Between the check here and the write there, someone else saved the file.
        let remote = RemoteFolder::parse(&address).unwrap().unwrap();
        assert!(!replace_there(&remote, DELTA, text, "mine").await.unwrap());
        assert_eq!(on_disk(), expected);
    }

    /// The scripts run on the remote host, so run them with a real shell here.
    #[cfg(unix)]
    #[test]
    fn remote_scripts_return_the_same_as_local_files() {
        let dir = login_project();
        let run = |args: &[&str]| {
            let output = std::process::Command::new("sh")
                .arg("-c")
                .args(args)
                .current_dir(dir.path())
                .output()
                .unwrap();
            assert!(output.status.success(), "{args:?}");
            String::from_utf8(output.stdout).unwrap()
        };

        let output = run(&[SSH_CHANGE, "beadspec", "add-login"]);
        let mut fields = output.split('\0');
        let folder = fields.next().unwrap();
        let files = remote_files(&mut fields).unwrap();
        expect_login_change(&arrange_change("add-login", folder, false, files));

        let output = run(&[SSH_CHANGE, "beadspec", "2026-01-02-old"]);
        assert!(output.starts_with(ARCHIVE) && !output.contains("main auth"));

        let output = run(&[SSH_SPECS, "beadspec"]);
        let mut fields = output.split('\0');
        let main = remote_files(&mut fields).unwrap();
        let deltas = fields
            .filter(|p| !p.is_empty())
            .map(str::to_owned)
            .collect();
        expect_specs(&arrange_specs(main, deltas));
    }

    #[cfg(unix)]
    #[test]
    fn links_that_leave_openspec_are_ignored() {
        let dir = login_project();
        let outside = dir.path().join("secret.md");
        std::fs::write(&outside, "secret").unwrap();
        let outside_dir = tempfile::tempdir().unwrap();
        std::fs::write(outside_dir.path().join("spec.md"), "outside").unwrap();
        let change = dir.path().join("openspec/changes/add-login");
        std::os::unix::fs::symlink(&outside, change.join("linked.md")).unwrap();
        std::os::unix::fs::symlink(dir.path(), change.join("folder")).unwrap();
        std::os::unix::fs::symlink(
            outside_dir.path(),
            dir.path().join("openspec/changes/linked-change"),
        )
        .unwrap();
        let linked_specs = dir.path().join("openspec/changes/linked-specs");
        std::fs::create_dir_all(&linked_specs).unwrap();
        std::os::unix::fs::symlink(outside_dir.path(), linked_specs.join("specs")).unwrap();
        std::fs::create_dir_all(dir.path().join("openspec/specs/identity/keys")).unwrap();
        std::os::unix::fs::symlink(
            &outside,
            dir.path().join("openspec/specs/identity/keys/spec.md"),
        )
        .unwrap();

        expect_login_change(&read_change(dir.path(), "add-login").unwrap());
        assert!(read_change(dir.path(), "linked-change").is_err());
        let mut outside_edit = edit("new", "outside", 0, 1);
        outside_edit.path = "openspec/changes/linked-specs/specs/spec.md".into();
        assert!(save_edit(dir.path(), "linked-specs", &outside_edit).is_err());
    }

    fn edit(text: &str, expected: &str, start: u32, end: u32) -> RequirementEdit {
        RequirementEdit {
            path: DELTA.into(),
            expected_hash: hex_hash(expected.as_bytes()),
            start,
            end,
            text: text.into(),
        }
    }

    #[test]
    fn an_edit_touches_only_its_lines_and_keeps_line_ends() {
        let before = "\u{feff}## ADDED Requirements\r\n\r\n### Requirement: A\r\nold\r\n\r\n### Requirement: B\r\nstays";
        let dir = project(&[(DELTA, before)]);
        let saved = save_edit(
            dir.path(),
            "add-login",
            &edit("### Requirement: A\nnew é\nmore\n\n", before, 2, 4),
        )
        .unwrap();
        let expected = "\u{feff}## ADDED Requirements\r\n\r\n### Requirement: A\r\nnew é\r\nmore\r\n\r\n### Requirement: B\r\nstays";
        assert_eq!(
            std::fs::read_to_string(dir.path().join(DELTA)).unwrap(),
            expected
        );
        assert!(
            matches!(saved, SaveOutcome::Saved { file } if file.hash == hex_hash(expected.as_bytes()))
        );
    }

    #[test]
    fn an_edit_is_refused_when_the_file_changed() {
        let dir = project(&[(DELTA, "changed by an agent")]);
        let outcome = save_edit(dir.path(), "add-login", &edit("mine", "as I read it", 0, 1));
        assert!(
            matches!(outcome, Ok(SaveOutcome::Conflict { file }) if file.text == "changed by an agent")
        );
        assert_eq!(
            std::fs::read_to_string(dir.path().join(DELTA)).unwrap(),
            "changed by an agent"
        );
    }

    #[test]
    fn edits_outside_the_change_or_the_file_are_refused() {
        let dir = login_project();
        let mut outside = edit("x", "main auth", 0, 1);
        outside.path = "openspec/specs/auth/spec.md".into();
        assert!(save_edit(dir.path(), "add-login", &outside).is_err());
        outside.path = "openspec/changes/add-login/specs/../../../specs/auth/spec.md".into();
        assert!(save_edit(dir.path(), "add-login", &outside).is_err());
        assert!(save_edit(dir.path(), "add-login", &edit(" ", "delta auth", 0, 1)).is_err());
        assert!(save_edit(dir.path(), "add-login", &edit("x", "delta auth", 0, 2)).is_err());
        let mut old = edit("x", "old", 0, 1);
        old.path = "openspec/changes/archive/2026-01-02-old/specs/auth/spec.md".into();
        assert!(save_edit(dir.path(), "2026-01-02-old", &old).is_err());
    }

    #[test]
    fn concurrent_edits_of_one_version_let_exactly_one_win() {
        let dir = project(&[(DELTA, "start")]);
        let outcomes: Vec<_> = std::thread::scope(|scope| {
            let threads: Vec<_> = (0..8)
                .map(|i| {
                    let root = dir.path();
                    scope.spawn(move || {
                        save_edit(
                            root,
                            "add-login",
                            &edit(&format!("edit {i}"), "start", 0, 1),
                        )
                    })
                })
                .collect();
            threads.into_iter().map(|t| t.join().unwrap()).collect()
        });
        let saved = outcomes
            .iter()
            .filter(|o| matches!(o, Ok(SaveOutcome::Saved { .. })))
            .count();
        assert_eq!(saved, 1);
    }
}

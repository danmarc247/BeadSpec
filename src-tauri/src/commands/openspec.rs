/// Commands for browsing and interacting with OpenSpec change artifacts.
///
/// All paths are resolved relative to the project root stored in `project_path`.
use std::collections::{BTreeMap, HashMap};
use std::path::Path;
use std::sync::{Arc, Mutex};

use crate::bd::api::BeadsDataSource;
use crate::bd::snapshot::{IssueRow, IssueSnapshot};
use crate::commands::read::string_field;
use crate::commands::spec_review::check_change_name;
use crate::commands::spec_review::remote::RemoteFolder;
use crate::commands::spec_review::workflow::OpenSpec;
use crate::db::pool::ProjectRegistry;
use crate::openspec_home;
use crate::openspec_tasks::{
    beads_by_change_from_snapshot, beads_for_changes_from_snapshot,
    files::{files_below, preset_links, TaskRules, TaskText, TASKS},
    plan_files, replace_if_unchanged, resolve_inside_project, tick, Bead, SyncPlan, TaskDifference,
    WriteOutcome,
};
use crate::settings::AppSettings;
use crate::ssh::SshWorkspace;
use crate::wsl::WslWorkspace;
use serde_json::Value;

pub mod import;

// ── Data types ────────────────────────────────────────────────────────────────

/// Metadata for a single OpenSpec change directory.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ChangeInfo {
    pub name: String,
    /// Canonical slug used for beads label matching (`openspec:<slug>`).
    /// For archived changes the leading `YYYY-MM-DD-` date prefix is stripped.
    pub slug: String,
    pub is_archived: bool,
    pub has_proposal: bool,
    pub has_design: bool,
    pub has_tasks: bool,
    /// The files with its tasks, from its folder. A workflow can name others than `tasks.md`.
    pub task_files: Vec<String>,
    pub last_modified: Option<String>,
    /// Specs it changes. One in a subfolder has a name such as `identity/keys`.
    pub specs: Vec<String>,
}

/// Task-completion progress derived from a `tasks.md` file.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ChangeProgress {
    pub done: u32,
    pub total: u32,
}

/// Beads-import progress for a change. Counts non-feature/non-epic Beads
/// issues carrying the `openspec:<slug>` label across **all** statuses
/// (except `deleted`), so the OpenSpec card stays accurate even when the UI's
/// status filter would hide some of them.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ChangeBeadsProgress {
    pub done: u32,
    pub total: u32,
    /// ID of the imported epic/feature for this change, if one exists.
    pub epic_id: Option<String>,
}

/// One end of an inter-change dependency edge, identified by the related
/// change's slug and the Beads epic ID that backs it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ChangeDepLink {
    pub slug: String,
    pub epic_id: String,
}

/// Progress of `tasks.md` for a single change.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum TaskProgressState {
    Missing,
    Counted { done: u32, total: u32 },
    Unreadable { error: String },
}

/// Beads import state for a single change. A failed Beads read is always
/// reported as `Unknown`, never as `NotImported`.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum BeadsChangeState {
    NotImported,
    Imported {
        done: u32,
        total: u32,
        epic_id: Option<String>,
        upstream: Vec<ChangeDepLink>,
        downstream: Vec<ChangeDepLink>,
    },
    Unknown {
        error: String,
    },
}

/// Combined summary for one OpenSpec change, computed in one backend pass.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ChangeSummary {
    pub info: ChangeInfo,
    pub tasks: TaskProgressState,
    pub beads: BeadsChangeState,
}

/// Batched response for `list_change_summaries`.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ChangeSummariesResponse {
    pub revision: u32,
    pub beads_error: Option<String>,
    pub changes: Vec<ChangeSummary>,
}

/// Upstream and downstream inter-change dependency lists for a single change.
/// `upstream` = changes this one is blocked by; `downstream` = changes that
/// depend on this one.
struct ChangeDependencies {
    upstream: Vec<ChangeDepLink>,
    downstream: Vec<ChangeDepLink>,
}

/// Result from running `openspec validate` against a change.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ValidationResult {
    pub valid: bool,
    pub errors: Vec<String>,
}

/// What `reconcile_tasks_checkboxes_from_snapshot` did.
#[derive(Debug, Clone)]
pub struct SyncReport {
    pub changes_scanned: u32,
    pub lines_flipped: u32,
    pub lines_already_correct: u32,
    pub issues_unmatched: u32,
    pub errors: Vec<String>,
    /// Where `tasks.md` and Beads disagree and a person has to decide.
    pub differences: Vec<TaskDifference>,
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/// Return the `openspec/changes` directory for `project_path`.
fn changes_dir(project_path: &str) -> std::path::PathBuf {
    Path::new(project_path).join("openspec/changes")
}

/// Return the `openspec/changes/archive` directory for `project_path`.
fn archive_dir(project_path: &str) -> std::path::PathBuf {
    Path::new(project_path).join("openspec/changes/archive")
}

/// The folder of a change, from the project.
fn change_folder(info: &ChangeInfo) -> String {
    let archive = if info.is_archived { "archive/" } else { "" };
    format!("openspec/changes/{archive}{}", info.name)
}

/// The specs among the files of a change, at any depth, as OpenSpec looks for them.
fn spec_ids(files: &[String]) -> Vec<String> {
    let mut ids: Vec<String> = files
        .iter()
        .filter_map(|file| file.strip_prefix("specs/")?.strip_suffix("/spec.md"))
        .map(str::to_owned)
        .collect();
    ids.sort();
    ids
}

fn change_info(
    name: &str,
    is_archived: bool,
    files: &[String],
    details: Option<&str>,
    rules: &TaskRules,
) -> ChangeInfo {
    let has = |name: &str| files.iter().any(|file| file == name);
    let task_files = rules.select(details, files);
    ChangeInfo {
        name: name.into(),
        slug: if is_archived {
            strip_date_prefix(name)
        } else {
            name.into()
        },
        is_archived,
        has_proposal: has("proposal.md"),
        has_design: has("design.md"),
        has_tasks: !task_files.is_empty(),
        task_files,
        last_modified: None,
        specs: spec_ids(files),
    }
}

/// The files that say when a change was last worked on.
fn dated_files(info: &ChangeInfo) -> impl Iterator<Item = &str> {
    let tasks = info.task_files.iter().map(String::as_str);
    ["proposal.md", "design.md"].into_iter().chain(tasks)
}

/// Strip a leading `YYYY-MM-DD-` prefix from an archived change directory name,
/// returning the canonical slug used for beads label matching.
fn strip_date_prefix(name: &str) -> String {
    let bytes = name.as_bytes();
    let is_date_prefix = bytes.len() > 11
        && bytes[0..4].iter().all(|b| b.is_ascii_digit())
        && bytes[4] == b'-'
        && bytes[5..7].iter().all(|b| b.is_ascii_digit())
        && bytes[7] == b'-'
        && bytes[8..10].iter().all(|b| b.is_ascii_digit())
        && bytes[10] == b'-';
    if is_date_prefix {
        name[11..].to_string()
    } else {
        name.to_string()
    }
}

/// Collect `ChangeInfo` for a single directory entry (active or archived).
fn change_info_for_dir(dir: &Path, is_archived: bool, rules: &TaskRules) -> Option<ChangeInfo> {
    if !dir.is_dir() {
        return None;
    }
    let name = dir.file_name()?.to_str()?;
    let details = std::fs::read_to_string(dir.join(".openspec.yaml")).ok();
    let files = files_below(dir);
    let mut info = change_info(name, is_archived, &files, details.as_deref(), rules);
    // In seconds since 1970, as text.
    info.last_modified = dated_files(&info)
        .filter_map(|file| dir.join(file).metadata().ok()?.modified().ok())
        .max()
        .map(|time| {
            time.duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
        })
        .map(|time| time.as_secs().to_string());
    Some(info)
}

/// Extract an OpenSpec task number such as `1.2` or `1.2.3`.
fn extract_task_num(s: &str) -> Option<String> {
    let number = s.split(' ').next()?;
    (number.contains('.')
        && number
            .split('.')
            .all(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit())))
    .then(|| number.to_owned())
}

/// Resolve a task number from an issue's `task:<N.M>` label first, falling back to `extract_task_num(title)`.
fn resolve_task_num_from_labels_then_title(labels: &[String], title: &str) -> Option<String> {
    if let Some(num) = labels
        .iter()
        .find_map(|label| label.strip_prefix("task:"))
        .and_then(extract_task_num)
    {
        return Some(num);
    }
    extract_task_num(title)
}

/// Parse ordered `(num, description, checked)` entries from `tasks.md`.
fn parse_tasks_md_entries(tasks_md: &str) -> Vec<(String, String, bool)> {
    let mut entries = Vec::new();
    for line in tasks_md.lines() {
        let trimmed = line.trim_start();
        let (checked, rest) = if let Some(r) = trimmed.strip_prefix("- [ ] ") {
            (false, r)
        } else if let Some(r) = trimmed
            .strip_prefix("- [x] ")
            .or_else(|| trimmed.strip_prefix("- [X] "))
        {
            (true, r)
        } else {
            continue;
        };
        let Some(num) = extract_task_num(rest) else {
            continue;
        };
        let desc = rest
            .strip_prefix(&num)
            .map(str::trim)
            .unwrap_or("")
            .to_string();
        entries.push((num, desc, checked));
    }
    entries
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct TaskMappingEntry {
    pub num: String,
    pub description: String,
    pub checked: bool,
    pub beads_issue_id: Option<String>,
    pub beads_status: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ChangeTaskMapping {
    pub tasks: Vec<TaskMappingEntry>,
    pub has_legacy_orphans: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct SyncMissingResult {
    pub created: Vec<String>,
    pub errors: Vec<String>,
}

fn build_change_task_mapping(
    tasks_md: &str,
    snapshot: &IssueSnapshot,
    change_slug: &str,
) -> ChangeTaskMapping {
    let parsed = parse_tasks_md_entries(tasks_md);
    let mut by_num: HashMap<String, (String, String)> = HashMap::new();
    let mut unresolved_count = 0usize;

    for row in snapshot.change_issues(change_slug) {
        if row.is_epic() || row.task.task_type == "feature" || row.is_deleted() {
            continue;
        }
        match resolve_task_num_from_labels_then_title(&row.task.labels, &row.task.title) {
            Some(num) => {
                by_num
                    .entry(num)
                    .or_insert_with(|| (row.task.id.clone(), row.task.status.clone()));
            }
            None => unresolved_count += 1,
        }
    }

    let tasks = parsed
        .into_iter()
        .map(|(num, description, checked)| {
            let (beads_issue_id, beads_status) = match by_num.get(&num) {
                Some((id, status)) => (Some(id.clone()), Some(status.clone())),
                None => (None, None),
            };
            TaskMappingEntry {
                num,
                description,
                checked,
                beads_issue_id,
                beads_status,
            }
        })
        .collect();

    ChangeTaskMapping {
        tasks,
        has_legacy_orphans: unresolved_count > 0,
    }
}

fn extract_created_issue_id(stdout: &str) -> Option<String> {
    if let Ok(json) = serde_json::from_str::<serde_json::Value>(stdout.trim()) {
        if let Some(id) = json.get("id").and_then(serde_json::Value::as_str) {
            return Some(id.to_string());
        }
    }
    stdout
        .split_whitespace()
        .find(|token| {
            token.contains('-')
                && token
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.')
        })
        .map(|s| {
            s.trim_end_matches(|c: char| !c.is_ascii_alphanumeric())
                .to_string()
        })
}

/// Read a numbered markdown checkbox and its checked state.
fn parse_task_line(line: &str) -> Option<(bool, String)> {
    let line = line.trim_start();
    if let Some(title) = line.strip_prefix("- [ ] ") {
        return extract_task_num(title).map(|number| (false, number));
    }
    let title = line
        .strip_prefix("- [x] ")
        .or_else(|| line.strip_prefix("- [X] "))?;
    extract_task_num(title).map(|number| (true, number))
}

/// Parse `tasks.md` and count tasks that the OpenSpec→Beads importer would
/// import — i.e. lines accepted by [`parse_task_line`] (`- [ ] N.M …`, with a
/// dotted-decimal task number). Unnumbered sub-bullets, acceptance-criteria
/// checklists, and manual verification checkboxes are intentionally excluded
/// so the spec progress bar stays aligned with `get_change_beads_progress`.
fn parse_progress(tasks_md: &str) -> ChangeProgress {
    let mut total: u32 = 0;
    let mut done: u32 = 0;
    for line in tasks_md.lines() {
        if let Some((checked, _num)) = parse_task_line(line) {
            total += 1;
            if checked {
                done += 1;
            }
        }
    }
    ChangeProgress { done, total }
}

/// Everything about the changes of a WSL or SSH project in one command. Prints records of
/// `kind NUL name NUL value NUL`, and after the record `files` every file with its path.
const SSH_CHANGE_MANIFEST: &str = r#"
[ ! -L openspec ] && [ ! -L openspec/changes ] || exit 1
record() { printf '%s\000%s\000' "$1" "$2"; }
text() { head -c 262144 "$1" 2>/dev/null | LC_ALL=C tr -d '\000'; printf '\000'; }
for file in openspec/config.yaml openspec/config.yml; do
    [ -f "$file" ] || continue
    record config "$file"
    text "$file"
    break
done
for dir in openspec/schemas/* "${XDG_DATA_HOME:-$HOME/.local/share}"/openspec/schemas/*; do
    [ -f "$dir/schema.yaml" ] || continue
    record workflow "${dir##*/}"
    text "$dir/schema.yaml"
done
for root in openspec/changes openspec/changes/archive; do
    [ ! -L "$root" ] || continue
    for dir in "$root"/*; do
        [ -d "$dir" ] && [ ! -L "$dir" ] || continue
        [ "$dir" != openspec/changes/archive ] || continue
        record change "$dir"
        printf '\000'
        if [ -f "$dir/.openspec.yaml" ] && [ ! -L "$dir/.openspec.yaml" ]; then
            record details "$dir"
            text "$dir/.openspec.yaml"
        fi
        for file in "$dir"/*.md; do
            [ -f "$file" ] && [ ! -L "$file" ] || continue
            modified=$(stat -c %Y "$file" 2>/dev/null || stat -f %m "$file" 2>/dev/null) || continue
            record modified "$file"
            printf '%s\000' "$modified"
        done
    done
done
[ -d openspec/changes ] || exit 0
printf 'files\000\000\000'
find openspec/changes -name '.?*' -prune -o -type f -print0
exit 0
"#;

/// Prints the linked presets of a WSL or SSH project in the same form. The arguments are pairs of
/// a folder and the name of a preset in it. A record `preset` is followed by its workflows.
const SSH_PRESETS: &str = r#"
record() { printf '%s\000%s\000' "$1" "$2"; }
text() { head -c 262144 "$1" 2>/dev/null | LC_ALL=C tr -d '\000'; printf '\000'; }
while [ $# -gt 1 ]; do
    case $1 in
        presets/*) folder=${XDG_DATA_HOME:-$HOME/.local/share}/openspec/$1 ;;
        /*) folder=$1 ;;
        *) folder=openspec/${1#./} ;;
    esac
    if [ -f "$folder/presets/$2.yaml" ]; then
        record preset "$2"
        text "$folder/presets/$2.yaml"
        for dir in "$folder"/schemas/*; do
            [ -f "$dir/schema.yaml" ] || continue
            record workflow "${dir##*/}"
            text "$dir/schema.yaml"
        done
    fi
    shift 2
done
"#;

/// The arguments of [`SSH_PRESETS`] for a manifest.
fn preset_arguments(manifest: &str) -> Vec<String> {
    let mut fields = manifest.split('\0');
    if fields.next() != Some("config") {
        return Vec::new();
    }
    let mut args = Vec::new();
    for link in preset_links(fields.nth(1)) {
        let folder = if link.is_download || link.folder.starts_with('/') {
            link.folder
        } else {
            format!("./{}", link.folder)
        };
        for name in link.names {
            args.extend([folder.clone(), name]);
        }
    }
    args
}

fn add_presets(rules: &mut TaskRules, output: &str) {
    let fields: Vec<&str> = output.split('\0').collect();
    let (records, _) = fields.as_chunks::<3>();
    for group in records.chunk_by(|_, next| next[0] == "workflow") {
        let [["preset", name, text], workflows @ ..] = group else {
            continue;
        };
        let schemas = workflows
            .iter()
            .map(|[_, name, text]| ((*name).to_owned(), (*text).to_owned()))
            .collect();
        rules.add_preset((*name).to_owned(), text, schemas);
    }
}

/// The changes of a WSL or SSH project.
async fn remote_changes(remote: &RemoteFolder) -> Result<Vec<ChangeInfo>, String> {
    let manifest = remote.script(SSH_CHANGE_MANIFEST, &[]).await?;
    let args = preset_arguments(&manifest);
    let presets = if args.is_empty() {
        String::new()
    } else {
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        remote.script(SSH_PRESETS, &args).await?
    };
    parse_ssh_change_manifest(&manifest, &presets)
}

fn parse_ssh_change_manifest(manifest: &str, presets: &str) -> Result<Vec<ChangeInfo>, String> {
    if manifest.is_empty() {
        return Ok(vec![]);
    }
    let entries = manifest
        .strip_suffix('\0')
        .ok_or("Incomplete remote OpenSpec manifest")?;
    let mut fields = entries.split('\0');
    let mut config = None;
    let mut workflows = Vec::new();
    // By folder.
    let mut files: BTreeMap<&str, Vec<String>> = BTreeMap::new();
    let mut details = HashMap::new();
    let mut modified: HashMap<&str, u64> = HashMap::new();
    while let Some(kind) = fields.next() {
        let (Some(name), Some(value)) = (fields.next(), fields.next()) else {
            return Err("Incomplete remote OpenSpec manifest".into());
        };
        match kind {
            "config" => config = Some(value),
            "workflow" => workflows.push((name.to_owned(), value.to_owned())),
            "change" => drop(files.entry(name).or_default()),
            "details" => drop(details.insert(name, value)),
            "modified" => drop(value.parse().map(|time| modified.insert(name, time))),
            "files" => break,
            _ => return Err("Invalid remote OpenSpec manifest".into()),
        }
    }
    for path in fields {
        let Some(inside) = path.strip_prefix("openspec/changes/") else {
            continue;
        };
        let (depth, inside) = match inside.strip_prefix("archive/") {
            Some(inside) => ("archive/".len(), inside),
            None => (0, inside),
        };
        if let Some((name, file)) = inside.split_once('/') {
            let folder = &path[.."openspec/changes/".len() + depth + name.len()];
            // A change that only `find` saw appeared while the command ran.
            if let Some(files) = files.get_mut(folder) {
                files.push(file.to_owned());
            }
        }
    }
    let mut rules = TaskRules::new(config, workflows);
    add_presets(&mut rules, presets);
    let mut changes: Vec<ChangeInfo> = files
        .into_iter()
        .filter_map(|(folder, files)| {
            let name = folder.rsplit('/').next()?;
            let is_archived = folder.starts_with("openspec/changes/archive/");
            let details = details.get(folder).copied();
            let mut info = change_info(name, is_archived, &files, details, &rules);
            info.last_modified = dated_files(&info)
                .filter_map(|file| modified.get(format!("{folder}/{file}").as_str()))
                .max()
                .map(u64::to_string);
            Some(info)
        })
        .collect();
    changes.sort_by(|a, b| (a.is_archived, &a.name).cmp(&(b.is_archived, &b.name)));
    Ok(changes)
}

const SSH_READ_ARTIFACT: &str = r#"
for root in openspec/changes openspec/changes/archive; do
    [ ! -L openspec ] && [ ! -L openspec/changes ] && [ ! -L "$root" ] || continue
    [ "${3:-}" != active-only ] || [ "$root" = openspec/changes ] || continue
    file="$root/$1/$2"
    [ -f "$file" ] || continue
    part=$file
    while [ "$part" != "$root" ] && [ ! -L "$part" ]; do part=${part%/*}; done
    [ "$part" = "$root" ] || continue
    exec cat "$file"
done
printf 'Remote OpenSpec artifact not found\n' >&2
exit 1
"#;

/// Counts the tasks of every change with one command: a WSL or SSH project would otherwise
/// start one process per change. Reads every `tasks.md` and the files that are given, which are
/// the ones with another name. Prints the readable files, each followed by NUL, and then one line
/// `done total` per file in the same order. The pattern matches [`parse_task_line`].
const REMOTE_TASK_COUNTS: &str = r#"
[ ! -L openspec ] && [ ! -L openspec/changes ] || exit 1
for file do
    shift
    part=$file
    while [ "$part" != openspec/changes ] && [ ! -L "$part" ]; do part=${part%/*}; done
    [ "$part" = openspec/changes ] && [ -f "$file" ] && [ -r "$file" ] || continue
    set -- "$@" "$file"
done
for root in openspec/changes openspec/changes/archive; do
    [ ! -L "$root" ] || continue
    for dir in "$root"/*; do
        file=$dir/tasks.md
        [ ! -L "$dir" ] && [ ! -L "$file" ] && [ -f "$file" ] && [ -r "$file" ] || continue
        set -- "$@" "$file"
    done
done
[ "$#" -gt 0 ] || exit 0
printf '%s\000' "$@"
LC_ALL=C exec awk '
    FNR == 1 { i++; while (i < ARGC && ARGV[i] != FILENAME) i++ }
    { sub(/\r$/, "") }
    /^[ \t]*- \[[ xX]\] [0-9]+(\.[0-9]+)+( |$)/ {
        total[i]++
        if ($0 !~ /^[ \t]*- \[ \]/) done[i]++
    }
    END { for (i = 1; i < ARGC; i++) print done[i] + 0, total[i] + 0 }
' "$@"
"#;

/// Task counts by path, such as `openspec/changes/alpha/tasks.md`.
fn parse_remote_task_counts(output: &str) -> Result<HashMap<String, ChangeProgress>, String> {
    let invalid = || "Incomplete remote OpenSpec task counts".to_string();
    if output.is_empty() {
        return Ok(HashMap::new());
    }
    let (files, counts) = output.rsplit_once('\0').ok_or_else(invalid)?;
    let files: Vec<&str> = files.split('\0').collect();
    let counts: Vec<ChangeProgress> = counts
        .lines()
        .map(|line| {
            let (done, total) = line.split_once(' ')?;
            Some(ChangeProgress {
                done: done.parse().ok()?,
                total: total.parse().ok()?,
            })
        })
        .collect::<Option<_>>()
        .ok_or_else(invalid)?;
    if files.len() != counts.len() {
        return Err(invalid());
    }
    Ok(files.into_iter().map(str::to_owned).zip(counts).collect())
}

/// The task counts of a WSL or SSH project, or `None` for a local one.
async fn remote_task_counts(
    project_path: &str,
    changes: &[ChangeInfo],
) -> Result<Option<Result<HashMap<String, ChangeProgress>, String>>, String> {
    let others: Vec<String> = changes
        .iter()
        .flat_map(|info| {
            let others = info.task_files.iter().filter(|file| *file != TASKS);
            others.map(|file| format!("{}/{file}", change_folder(info)))
        })
        .collect();
    let mut args = vec!["sh", "-c", REMOTE_TASK_COUNTS, "openspec-tasks"];
    args.extend(others.iter().map(String::as_str));
    let output = if let Some(remote) = SshWorkspace::parse(project_path)? {
        remote.text(&args).await
    } else if let Some(wsl) = WslWorkspace::parse(project_path)? {
        wsl.text(&args).await
    } else {
        return Ok(None);
    };
    Ok(Some(
        output.and_then(|text| parse_remote_task_counts(&text)),
    ))
}

fn check_remote_artifact(change: &str, artifact: &str) -> Result<(), String> {
    validate_change_id(change)?;
    let supported = artifact.split('/').all(|part| {
        !part.is_empty() && !part.starts_with(['.', '-']) && !part.contains(char::is_control)
    });
    if !supported {
        return Err("Invalid remote OpenSpec artifact path".into());
    }
    Ok(())
}

// ── Commands ──────────────────────────────────────────────────────────────────

/// List all OpenSpec changes (active and archived) for the given project.
#[tauri::command]
pub async fn list_changes(project_path: String) -> Result<Vec<ChangeInfo>, String> {
    list_changes_in(&openspec_home::folder(&project_path).await?).await
}

/// The changes in a folder that [`openspec_home`] gave.
async fn list_changes_in(folder: &str) -> Result<Vec<ChangeInfo>, String> {
    if let Some(remote) = RemoteFolder::parse(folder)? {
        return remote_changes(&remote).await;
    }
    let folder = folder.to_owned();
    tokio::task::spawn_blocking(move || list_local_changes_in(&folder))
        .await
        .map_err(|error| format!("OpenSpec change listing failed: {error}"))
}

fn list_local_changes_in(folder: &str) -> Vec<ChangeInfo> {
    let base = changes_dir(folder);
    let arch = archive_dir(folder);

    let rules = TaskRules::here(Path::new(folder));
    let mut results: Vec<ChangeInfo> = Vec::new();

    // Active changes — direct subdirs of openspec/changes/ (skip "archive")
    if let Ok(entries) = std::fs::read_dir(&base) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
                if name == "archive" {
                    continue;
                }
                if let Some(info) = change_info_for_dir(&path, false, &rules) {
                    results.push(info);
                }
            }
        }
    }

    // Archived changes — subdirs of openspec/changes/archive/
    if arch.is_dir() {
        if let Ok(entries) = std::fs::read_dir(&arch) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    if let Some(info) = change_info_for_dir(&path, true, &rules) {
                        results.push(info);
                    }
                }
            }
        }
    }

    // Sort: active before archived, then alphabetically
    results.sort_by(|a, b| a.is_archived.cmp(&b.is_archived).then(a.name.cmp(&b.name)));

    results
}

/// Read the raw content of a specific artifact file within a change directory.
///
/// `artifact` may be a simple filename (`"proposal.md"`) or a nested path
/// (`"specs/task-workspace/spec.md"`). Returns an error string if the file
/// cannot be read or if the resolved path escapes the change directory.
#[tauri::command]
pub async fn read_change_artifact(
    project_path: String,
    change: String,
    artifact: String,
) -> Result<String, String> {
    let project_path = openspec_home::folder(&project_path).await?;
    if let Some(remote) = SshWorkspace::parse(&project_path)? {
        check_remote_artifact(&change, &artifact)?;
        return remote
            .text(&[
                "sh",
                "-c",
                SSH_READ_ARTIFACT,
                "openspec-artifact",
                &change,
                &artifact,
            ])
            .await;
    }
    if let Some(wsl) = WslWorkspace::parse(&project_path)? {
        check_remote_artifact(&change, &artifact)?;
        return wsl
            .text(&[
                "sh",
                "-c",
                SSH_READ_ARTIFACT,
                "openspec-artifact",
                &change,
                &artifact,
            ])
            .await;
    }
    validate_change_id(&change)?;
    // Resolve the change directory (active or archived)
    let active_root = changes_dir(&project_path);
    let archive_root = archive_dir(&project_path);
    let active_change_dir = active_root.join(&change);
    let archive_change_dir = archive_root.join(&change);

    let active_path = active_change_dir.join(&artifact);
    let archive_path = archive_change_dir.join(&artifact);

    let (path, change_dir, root_dir) = if active_path.exists() {
        (active_path, active_change_dir, active_root)
    } else if archive_path.exists() {
        (archive_path, archive_change_dir, archive_root)
    } else {
        return Err(format!(
            "Artifact '{artifact}' not found for change '{change}' in project '{project_path}'"
        ));
    };

    // Security: prevent directory traversal by ensuring the resolved change
    // directory stays within openspec/changes (or archive) and the artifact
    // stays within the change directory.
    let canonical_root = root_dir
        .canonicalize()
        .map_err(|e| format!("Cannot resolve changes dir: {e}"))?;
    let canonical_change = change_dir
        .canonicalize()
        .map_err(|e| format!("Cannot resolve change dir: {e}"))?;
    if !canonical_change.starts_with(&canonical_root) {
        return Err("path traversal denied".to_string());
    }
    let canonical_full = path
        .canonicalize()
        .map_err(|e| format!("Cannot resolve artifact path: {e}"))?;
    if !canonical_full.starts_with(&canonical_change) {
        return Err("path traversal denied".to_string());
    }

    const MAX_ARTIFACT_BYTES: u64 = 4 * 1024 * 1024;
    let meta = std::fs::metadata(&canonical_full)
        .map_err(|e| format!("Failed to read artifact metadata: {e}"))?;
    if meta.len() > MAX_ARTIFACT_BYTES {
        return Err(format!(
            "Artifact '{artifact}' is too large to read ({} bytes)",
            meta.len()
        ));
    }

    std::fs::read_to_string(&canonical_full).map_err(|e| format!("Failed to read artifact: {e}"))
}

/// The task files of a change, read as one text.
async fn read_task_text(project_path: &str, change: &str) -> Result<TaskText, String> {
    let info = list_changes(project_path.to_owned())
        .await?
        .into_iter()
        .find(|info| info.name == change)
        .filter(|info| info.has_tasks)
        .ok_or_else(|| format!("The change '{change}' has no list of tasks"))?;
    let mut files = Vec::with_capacity(info.task_files.len());
    for file in info.task_files {
        let text = read_change_artifact(project_path.into(), change.into(), file.clone()).await?;
        files.push((file, text));
    }
    Ok(TaskText::new(files))
}

/// Count done/total checkboxes in a change's task files.
#[tauri::command]
pub async fn get_change_progress(
    project_path: String,
    change: String,
) -> Result<ChangeProgress, String> {
    Ok(parse_progress(
        &read_task_text(&project_path, &change).await?.text,
    ))
}

/// Count Beads issues tagged `openspec:<slug>` for this change, regardless of
/// any UI-level status filter. Returns `done` (closed non-feature/non-epic
/// tasks), `total` (all non-feature/non-epic tasks), and `epic_id` (the single
/// feature/epic-typed issue, if present).
#[tauri::command]
pub async fn get_change_beads_progress(
    project_path: String,
    change_slug: String,
    registry: tauri::State<'_, Arc<ProjectRegistry>>,
) -> Result<ChangeBeadsProgress, String> {
    let source = match registry.get(&project_path).await {
        Ok(source) => source,
        Err(_) if registry.is_open_without_beads(&project_path).await => {
            return Ok(ChangeBeadsProgress {
                done: 0,
                total: 0,
                epic_id: None,
            });
        }
        Err(_) => {
            return Err(format!(
                "Project not connected — call connect_project first for '{project_path}'"
            ));
        }
    };
    Ok(change_beads_progress(
        &*source.snapshot().await?,
        &change_slug,
    ))
}

/// Map every numbered task in `tasks.md` for `change_slug` to its linked Beads issue (if any)
/// and report whether legacy orphan issues without `task:<N.M>` / `N.M ` titles exist.
#[tauri::command]
pub async fn get_change_task_mapping(
    project_path: String,
    change_slug: String,
    registry: tauri::State<'_, Arc<ProjectRegistry>>,
) -> Result<ChangeTaskMapping, String> {
    let tasks_md = read_change_artifact(
        project_path.clone(),
        change_slug.clone(),
        "tasks.md".to_string(),
    )
    .await?;
    let source = match registry.get(&project_path).await {
        Ok(source) => source,
        Err(_) if registry.is_open_without_beads(&project_path).await => {
            let tasks = parse_tasks_md_entries(&tasks_md)
                .into_iter()
                .map(|(num, description, checked)| TaskMappingEntry {
                    num,
                    description,
                    checked,
                    beads_issue_id: None,
                    beads_status: None,
                })
                .collect();
            return Ok(ChangeTaskMapping {
                tasks,
                has_legacy_orphans: false,
            });
        }
        Err(_) => {
            return Err(format!(
                "Project not connected — call connect_project first for '{project_path}'"
            ));
        }
    };
    let snapshot = source.snapshot().await?;
    Ok(build_change_task_mapping(
        &tasks_md,
        &snapshot,
        &change_slug,
    ))
}

/// Deterministic OpenSpec scenario-to-test coverage report (`spec-guard` convention).
#[tauri::command]
pub async fn check_spec_coverage(
    project_path: String,
    change_slug: Option<String>,
) -> Result<crate::spec_guard::SpecCoverageReport, String> {
    if project_path.starts_with("ssh://") {
        return Err("Spec coverage scanning is available for local and WSL projects only.".into());
    }
    tokio::task::spawn_blocking(move || {
        crate::spec_guard::analyze_spec_coverage(
            std::path::Path::new(&project_path),
            change_slug.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("Spec coverage task failed: {e}"))?
}

/// Build a budgeted, task-scoped context pack (`spec-ctx` convention) for one task.
#[tauri::command]
pub async fn build_task_context_pack(
    project_path: String,
    change_slug: String,
    task_num: String,
    budget_chars: Option<u32>,
) -> Result<crate::spec_guard::TaskContextPack, String> {
    if project_path.starts_with("ssh://") {
        return Err("Task context packs are available for local and WSL projects only.".into());
    }
    tokio::task::spawn_blocking(move || {
        crate::spec_guard::build_task_context_pack(
            std::path::Path::new(&project_path),
            &change_slug,
            &task_num,
            budget_chars,
        )
    })
    .await
    .map_err(|e| format!("Task context pack task failed: {e}"))?
}

/// Return opt-in non-blocking `SessionStart` hook configurations for coding agents.
#[tauri::command]
pub async fn get_session_start_hook_configs(
) -> Result<Vec<crate::agents::session_hooks::SessionStartHookConfig>, String> {
    Ok(crate::agents::session_hooks::session_start_hook_configs(
        "beadspec-mcp",
    ))
}

/// Create Beads tasks for every unbound entry in `tasks.md` for `change_slug`, tagging each
/// with `openspec:<change_slug>` and `task:<N.M>` and linking it to `epic_id`.
/// Refuses cleanly when `has_legacy_orphans` is true.
#[tauri::command]
pub async fn sync_missing_beads_tasks(
    project_path: String,
    change_slug: String,
    epic_id: String,
    registry: tauri::State<'_, Arc<ProjectRegistry>>,
    settings: tauri::State<'_, Arc<std::sync::Mutex<crate::settings::AppSettings>>>,
) -> Result<SyncMissingResult, String> {
    crate::permissions::require_write_state(&settings, &project_path)?;
    let source = registry.get(&project_path).await?;
    crate::permissions::require_write_for_source(&settings, &source)?;
    let tasks_md = read_change_artifact(
        project_path.clone(),
        change_slug.clone(),
        "tasks.md".to_string(),
    )
    .await?;
    let snapshot = source.snapshot().await?;
    let mapping = build_change_task_mapping(&tasks_md, &snapshot, &change_slug);
    if mapping.has_legacy_orphans {
        return Err(format!(
            "legacy import detected for change {change_slug} — sync disabled. Resolve manually or remove the orphan label."
        ));
    }
    let change_label = format!("openspec:{change_slug}");
    let mut created = Vec::new();
    let mut errors = Vec::new();

    for entry in mapping
        .tasks
        .into_iter()
        .filter(|entry| entry.beads_issue_id.is_none())
    {
        let title = if entry.description.is_empty() {
            entry.num.clone()
        } else {
            format!("{} {}", entry.num, entry.description)
        };
        let description = format!(
            "openspec/changes/{change_slug}/tasks.md §{}. {}",
            entry.num, entry.description
        );
        let create_out = source
            .run_cli(&[
                "create",
                "--title",
                &title,
                "--description",
                &description,
                "--type=task",
                "--priority=2",
                "--json",
            ])
            .await;
        let new_id = match create_out {
            Ok(out) => match extract_created_issue_id(&out) {
                Some(id) => id,
                None => {
                    errors.push(format!("{}: could not parse created issue ID", entry.num));
                    continue;
                }
            },
            Err(err) => {
                errors.push(format!("{}: {err}", entry.num));
                continue;
            }
        };

        let task_label = format!("task:{}", entry.num);
        if let Err(err) = source
            .run_cli(&[
                "update",
                &new_id,
                "--add-label",
                &change_label,
                "--add-label",
                &task_label,
            ])
            .await
        {
            errors.push(format!("{new_id}: {err}"));
        }
        if !epic_id.trim().is_empty() {
            if let Err(err) = source.run_cli(&["dep", "add", &new_id, &epic_id]).await {
                errors.push(format!("{new_id}: {err}"));
            }
        }
        created.push(new_id);
    }

    if !created.is_empty() {
        let _ = source.snapshot().await;
    }

    Ok(SyncMissingResult { created, errors })
}

fn change_beads_progress(snapshot: &IssueSnapshot, change_slug: &str) -> ChangeBeadsProgress {
    let mut progress = ChangeBeadsProgress {
        done: 0,
        total: 0,
        epic_id: None,
    };
    for row in snapshot.change_issues(change_slug) {
        if row.is_epic() {
            progress.epic_id.get_or_insert_with(|| row.task.id.clone());
        } else {
            progress.total += 1;
            progress.done += u32::from(row.task.status == "closed");
        }
    }
    progress
}

/// The changes linked to an epic, through edges between epics in either direction.
fn change_dependency_links(snapshot: &IssueSnapshot, epic_id: &str) -> ChangeDependencies {
    let link = |row: &IssueRow| {
        let other_change = row.task.id != epic_id && row.is_epic() && !row.is_deleted();
        let slug = row.change_slugs().next().filter(|_| other_change)?;
        Some(ChangeDepLink {
            slug: slug.to_owned(),
            epic_id: row.task.id.clone(),
        })
    };
    ChangeDependencies {
        upstream: snapshot
            .get(epic_id)
            .into_iter()
            .flat_map(|epic| &epic.links)
            .filter_map(|edge| link(snapshot.get(&edge.target)?))
            .collect(),
        downstream: snapshot
            .dependents(epic_id)
            .filter_map(|(row, _)| link(row))
            .collect(),
    }
}

/// List every OpenSpec change with the progress of its tasks, Beads progress,
/// and inter-change links in one backend pass using the shared snapshot.
#[tauri::command]
pub async fn list_change_summaries(
    project_path: String,
    registry: tauri::State<'_, Arc<ProjectRegistry>>,
) -> Result<ChangeSummariesResponse, String> {
    let source = match registry.get(&project_path).await {
        Ok(source) => Some(source),
        Err(_) if registry.is_open_without_beads(&project_path).await => None,
        Err(_) => {
            return Err(format!(
                "Project not connected — call connect_project first for '{project_path}'"
            ));
        }
    };
    load_change_summaries(&project_path, source.as_ref()).await
}

/// `None` when there is no such file.
fn read_inside(project_root: &Path, path: &Path) -> Result<Option<String>, String> {
    let Some(resolved) = resolve_inside_project(project_root, path)? else {
        return Ok(None);
    };
    let bytes = std::fs::read(resolved).map_err(|error| format!("read failed: {error}"))?;
    String::from_utf8(bytes)
        .map(Some)
        .map_err(|error| format!("invalid UTF-8: {error}"))
}

/// Adds the files of one change up. One file that cannot be read makes the sum wrong.
fn count_files(
    mut files: impl Iterator<Item = Result<ChangeProgress, String>>,
) -> TaskProgressState {
    let sum = files.try_fold((0, 0), |(done, total), count| {
        count.map(|count| (done + count.done, total + count.total))
    });
    match sum {
        Ok((done, total)) => TaskProgressState::Counted { done, total },
        Err(error) => TaskProgressState::Unreadable { error },
    }
}

async fn load_openspec_tasks(
    project_path: &str,
) -> Result<Vec<(ChangeInfo, TaskProgressState)>, String> {
    let folder = openspec_home::folder(project_path).await?;
    let changes = list_changes_in(&folder).await?;
    if !changes.iter().any(|info| info.has_tasks) {
        return Ok(changes
            .into_iter()
            .map(|info| (info, TaskProgressState::Missing))
            .collect());
    }
    if let Some(counts) = remote_task_counts(&folder, &changes).await? {
        return Ok(changes
            .into_iter()
            .map(|info| {
                let tasks = if !info.has_tasks {
                    TaskProgressState::Missing
                } else {
                    let folder = change_folder(&info);
                    let count = |file: &String| match &counts {
                        Ok(counts) => counts
                            .get(&format!("{folder}/{file}"))
                            .cloned()
                            .ok_or_else(|| format!("Failed to read {file}")),
                        Err(error) => Err(error.clone()),
                    };
                    count_files(info.task_files.iter().map(count))
                };
                (info, tasks)
            })
            .collect());
    }
    let root = std::path::PathBuf::from(folder);
    tokio::task::spawn_blocking(move || {
        changes
            .into_iter()
            .map(|info| {
                let tasks = if !info.has_tasks {
                    TaskProgressState::Missing
                } else {
                    let folder = root.join(change_folder(&info));
                    let count = |file: &String| {
                        read_inside(&root, &folder.join(file))?
                            .map(|text| parse_progress(&text))
                            .ok_or_else(|| format!("Failed to read {file}"))
                    };
                    count_files(info.task_files.iter().map(count))
                };
                (info, tasks)
            })
            .collect()
    })
    .await
    .map_err(|error| format!("OpenSpec task reader failed: {error}"))
}

pub(crate) async fn load_change_summaries(
    project_path: &str,
    source: Option<&BeadsDataSource>,
) -> Result<ChangeSummariesResponse, String> {
    let openspec_fut = load_openspec_tasks(project_path);
    let snapshot_fut = async {
        match source {
            Some(source) => match source.snapshot().await {
                Ok(snapshot) => (snapshot.revision, None, Some(snapshot)),
                Err(error) => (0, Some(error), None),
            },
            None => (0, None, None),
        }
    };
    let (changes_result, (revision, beads_error, snapshot)) =
        tokio::join!(openspec_fut, snapshot_fut);
    let changes_with_tasks = changes_result?;

    let mut summaries = Vec::with_capacity(changes_with_tasks.len());
    for (info, tasks) in changes_with_tasks {
        let beads = match (&snapshot, &beads_error) {
            (Some(snapshot), _) => {
                let progress = change_beads_progress(snapshot, &info.slug);
                if progress.epic_id.is_some() || progress.total > 0 {
                    let links = progress
                        .epic_id
                        .as_deref()
                        .map(|epic_id| change_dependency_links(snapshot, epic_id))
                        .unwrap_or(ChangeDependencies {
                            upstream: Vec::new(),
                            downstream: Vec::new(),
                        });
                    BeadsChangeState::Imported {
                        done: progress.done,
                        total: progress.total,
                        epic_id: progress.epic_id,
                        upstream: links.upstream,
                        downstream: links.downstream,
                    }
                } else {
                    BeadsChangeState::NotImported
                }
            }
            (None, Some(error)) => BeadsChangeState::Unknown {
                error: error.clone(),
            },
            (None, None) => BeadsChangeState::NotImported,
        };

        summaries.push(ChangeSummary { info, tasks, beads });
    }

    Ok(ChangeSummariesResponse {
        revision,
        beads_error,
        changes: summaries,
    })
}

fn validate_change_id(change: &str) -> Result<(), String> {
    if change.is_empty()
        || change.starts_with('-')
        || !change
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-')
    {
        return Err("Invalid OpenSpec change ID".into());
    }
    Ok(())
}

/// Run OpenSpec directly and read its structured validation report.
#[tauri::command]
pub async fn run_openspec_validate(
    project_path: String,
    change: String,
    settings: tauri::State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<ValidationResult, String> {
    let openspec_path = settings
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .binary_paths
        .openspec
        .clone();
    validate_open_spec_with_path(&project_path, &change, &openspec_path).await
}

pub async fn validate_open_spec(
    project_path: &str,
    change: &str,
) -> Result<ValidationResult, String> {
    validate_open_spec_with_path(project_path, change, "").await
}

pub(crate) async fn validate_open_spec_with_path(
    project_path: &str,
    change: &str,
    openspec_path: &str,
) -> Result<ValidationResult, String> {
    validate_change_id(change)?;
    let folder = openspec_home::folder(project_path).await?;
    let output = OpenSpec::at(&folder, openspec_path)?
        .output(&[
            "validate",
            change,
            "--type",
            "change",
            "--json",
            "--no-interactive",
        ])
        .await?;

    let report: Value = serde_json::from_slice(&output.stdout).map_err(|_| {
        let error = String::from_utf8_lossy(&output.stderr);
        format!(
            "OpenSpec did not return a validation report. {}",
            error.trim()
        )
    })?;
    let item = report["items"]
        .as_array()
        .and_then(|items| items.first())
        .ok_or("OpenSpec did not return a result for this change")?;
    let valid = item["valid"]
        .as_bool()
        .ok_or("OpenSpec returned a result without a validity status")?
        && output.exit_code == Some(0);
    let errors = if valid {
        vec![]
    } else {
        item["issues"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|issue| issue["message"].as_str().map(str::to_owned))
            .collect()
    };
    Ok(ValidationResult { valid, errors })
}

// ── Checkbox sync ─────────────────────────────────────────────────────────────

/// Reconcile the task files of the active OpenSpec changes with the status of their issues,
/// or only of the changes in `only_changes`.
///
/// Ticks tasks whose linked Beads issues are all closed. Never removes an existing
/// tick; disagreements are reported in `SyncReport::differences`.
/// This function never returns an error. Failures are collected in `SyncReport::errors`.
pub async fn reconcile_tasks_checkboxes_from_snapshot(
    project_path: &str,
    snapshot: &IssueSnapshot,
    only_changes: Option<&std::collections::HashSet<String>>,
) -> SyncReport {
    if only_changes.is_some_and(|only| only.is_empty()) {
        return empty_sync_report();
    }
    let folder = match openspec_home::folder(project_path).await {
        Ok(folder) => folder,
        Err(error) => {
            let mut report = empty_sync_report();
            report.errors.push(error);
            return report;
        }
    };
    let project_path = folder.as_str();
    let is_wanted = |slug: &String| only_changes.is_none_or(|only| only.contains(slug));
    let by_change = match only_changes {
        Some(only) => beads_for_changes_from_snapshot(snapshot, only),
        None => beads_by_change_from_snapshot(snapshot),
    };
    if let Some(ssh) = SshWorkspace::parse(project_path).ok().flatten() {
        return match remote_active_changes(&RemoteFolder::Ssh(ssh.clone())).await {
            Ok(mut changes) => {
                changes.retain(|change| is_wanted(&change.name));
                reconcile_ssh_changes_with_beads(&ssh, &changes, &by_change).await
            }
            Err(error) => {
                let mut report = empty_sync_report();
                report.errors.push(error);
                report
            }
        };
    }
    if let Some(wsl) = WslWorkspace::parse(project_path).ok().flatten() {
        let mut changes = remote_active_changes(&RemoteFolder::Wsl(wsl.clone()))
            .await
            .unwrap_or_default();
        changes.retain(|change| is_wanted(&change.name));
        return reconcile_wsl_changes_with_beads(&wsl, &changes, &by_change).await;
    }
    let active_worktrees = crate::openspec_worktrees::active_worktree_slugs(project_path);
    let mut change_slugs = active_change_slugs(project_path);
    change_slugs.retain(|slug| {
        is_wanted(slug)
            && !active_worktrees.contains(slug)
            && crate::openspec_worktrees::validate_change_slug(slug)
                .map_or(true, |normalized| !active_worktrees.contains(&normalized))
    });
    reconcile_changes_with_beads(project_path, &change_slugs, &by_change)
}

async fn remote_active_changes(remote: &RemoteFolder) -> Result<Vec<ChangeInfo>, String> {
    let mut changes = remote_changes(remote).await?;
    changes.retain(|change| !change.is_archived && change.has_tasks);
    Ok(changes)
}

fn active_change_slugs(project_path: &str) -> Vec<String> {
    let base = changes_dir(project_path);
    let mut change_slugs: Vec<String> = match std::fs::read_dir(&base) {
        Err(_) => return Vec::new(),
        Ok(entries) => entries
            .flatten()
            .filter_map(|e| {
                let path = e.path();
                if !path.is_dir() {
                    return None;
                }
                let name = path.file_name()?.to_str()?.to_string();
                if name == "archive" {
                    None
                } else {
                    Some(name)
                }
            })
            .collect(),
    };
    change_slugs.sort();
    change_slugs
}

impl SyncReport {
    /// Adds what a finished comparison found.
    fn add(&mut self, plan: SyncPlan) {
        self.lines_already_correct = self
            .lines_already_correct
            .saturating_add(plan.already_correct);
        self.issues_unmatched = self.issues_unmatched.saturating_add(plan.unmatched);
        self.differences.extend(plan.differences);
    }

    fn add_ticks(&mut self, ticks: usize) {
        let ticks = u32::try_from(ticks).unwrap_or(u32::MAX);
        self.lines_flipped = self.lines_flipped.saturating_add(ticks);
    }
}

async fn reconcile_ssh_changes_with_beads(
    ssh: &SshWorkspace,
    changes: &[ChangeInfo],
    by_change: &std::collections::HashMap<String, Vec<Bead>>,
) -> SyncReport {
    let mut report = empty_sync_report();
    for change in changes {
        report.changes_scanned = report.changes_scanned.saturating_add(1);
        let beads = by_change
            .get(&change.name)
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        if let Err(error) = sync_ssh_change(ssh, change, beads, &mut report, || {}).await {
            report.errors.push(format!("{}/{error}", change.name));
        }
    }
    report
}

/// Ticks finished tasks for one change on an SSH host using conflict-checked atomic replacement.
/// If a file changes between reading and writing, re-reads and retries once; if still changing,
/// skips the write without overwriting concurrent edits.
async fn sync_ssh_change(
    ssh: &SshWorkspace,
    change: &ChangeInfo,
    beads: &[Bead],
    report: &mut SyncReport,
    mut before_write: impl FnMut(),
) -> Result<(), String> {
    let change_id = &change.name;
    if validate_change_id(change_id).is_err() {
        return Ok(());
    }
    for file in &change.task_files {
        check_remote_artifact(change_id, file)?;
    }
    for is_last in [false, true] {
        let mut files = Vec::with_capacity(change.task_files.len());
        for file in &change.task_files {
            let args = [
                "sh",
                "-c",
                SSH_READ_ARTIFACT,
                "openspec-artifact",
                change_id,
                file,
                "active-only",
            ];
            let Ok(text) = ssh.text(&args).await else {
                return Ok(());
            };
            files.push((file.clone(), text));
        }
        if files.is_empty() {
            return Ok(());
        }
        let tasks = TaskText::new(files);
        let plan = plan_files(change_id, &tasks, beads);
        let mut changed = None;
        for (file, text, markers) in tasks.split(&plan.ticks) {
            let updated = String::from_utf8(tick(text, &markers))
                .map_err(|error| format!("{file}: invalid UTF-8: {error}"))?;
            let path = format!("{}/{file}", change_folder(change));
            before_write();
            match crate::commands::spec_review::files::replace_there(ssh, &path, text, &updated)
                .await
            {
                Ok(true) => report.add_ticks(markers.len()),
                Ok(false) => changed = Some(file.to_owned()),
                Err(error) => return Err(format!("{file}: write failed: {error}")),
            }
        }
        match changed {
            None => {
                report.add(plan);
                return Ok(());
            }
            Some(file) if is_last => {
                return Err(format!("{file}: changed while syncing; write skipped"));
            }
            Some(_) => {}
        }
    }
    Ok(())
}

async fn reconcile_wsl_changes_with_beads(
    wsl: &WslWorkspace,
    changes: &[ChangeInfo],
    by_change: &std::collections::HashMap<String, Vec<Bead>>,
) -> SyncReport {
    let mut report = empty_sync_report();
    'changes: for change in changes {
        let change_id = &change.name;
        report.changes_scanned = report.changes_scanned.saturating_add(1);
        if validate_change_id(change_id).is_err() {
            continue;
        }
        let mut files = Vec::with_capacity(change.task_files.len());
        for file in &change.task_files {
            let args = [
                "sh",
                "-c",
                SSH_READ_ARTIFACT,
                "openspec-artifact",
                change_id,
                file,
                "active-only",
            ];
            let Ok(text) = wsl.text(&args).await else {
                continue 'changes;
            };
            files.push((file.clone(), text));
        }
        let tasks = TaskText::new(files);
        let beads = by_change.get(change_id).map(Vec::as_slice).unwrap_or(&[]);
        let plan = plan_files(change_id, &tasks, beads);
        let mut has_failed = false;
        for (file, text, markers) in tasks.split(&plan.ticks) {
            let written = match String::from_utf8(tick(text, &markers)) {
                Ok(updated) => {
                    let path = format!("{}/{file}", change_folder(change));
                    wsl.write_relative_file_atomic(&path, &updated).await
                }
                Err(error) => Err(format!("invalid UTF-8: {error}")),
            };
            match written {
                Ok(()) => report.add_ticks(markers.len()),
                Err(error) => {
                    has_failed = true;
                    report
                        .errors
                        .push(format!("{change_id}/{file}: write failed: {error}"));
                }
            }
        }
        if !has_failed {
            report.add(plan);
        }
    }
    report
}

fn empty_sync_report() -> SyncReport {
    SyncReport {
        changes_scanned: 0,
        lines_flipped: 0,
        lines_already_correct: 0,
        issues_unmatched: 0,
        errors: vec![],
        differences: vec![],
    }
}

#[cfg(test)]
fn reconcile_tasks_with_issues(
    project_path: &str,
    change_slugs: &[String],
    all_issues: Result<Vec<Value>, String>,
) -> SyncReport {
    let all_issues = match all_issues {
        Ok(issues) => issues,
        Err(error) => {
            let mut report = empty_sync_report();
            report.errors.push(format!("bd list failed: {error}"));
            return report;
        }
    };
    let by_change = crate::openspec_tasks::beads_by_change(&all_issues);
    reconcile_changes_with_beads(project_path, change_slugs, &by_change)
}

fn reconcile_changes_with_beads(
    project_path: &str,
    change_slugs: &[String],
    by_change: &std::collections::HashMap<String, Vec<Bead>>,
) -> SyncReport {
    let mut report = empty_sync_report();
    if change_slugs.is_empty() {
        return report;
    }
    let project_root = Path::new(project_path);
    let rules = TaskRules::here(project_root);
    for change_id in change_slugs {
        report.changes_scanned = report.changes_scanned.saturating_add(1);
        let dir = changes_dir(project_path).join(change_id);
        let beads = by_change.get(change_id).map(Vec::as_slice).unwrap_or(&[]);
        let files = change_info_for_dir(&dir, false, &rules).map(|info| info.task_files);
        if let Err(error) = sync_change(
            project_root,
            &dir,
            change_id,
            &files.unwrap_or_default(),
            beads,
            &mut report,
        ) {
            report.errors.push(format!("{change_id}/{error}"));
        }
    }
    report
}

/// Ticks the finished tasks of one change. A file that changes meanwhile is compared once more.
fn sync_change(
    project_root: &Path,
    dir: &Path,
    change_id: &str,
    files: &[String],
    beads: &[Bead],
    report: &mut SyncReport,
) -> Result<(), String> {
    for is_last in [false, true] {
        let mut texts = Vec::with_capacity(files.len());
        for file in files {
            match read_inside(project_root, &dir.join(file)) {
                Ok(Some(text)) => texts.push((file.clone(), text)),
                Ok(None) => {}
                Err(error) => return Err(format!("{file}: {error}")),
            }
        }
        if texts.is_empty() {
            return Ok(());
        }
        let tasks = TaskText::new(texts);
        let plan = plan_files(change_id, &tasks, beads);
        let mut changed = None;
        for (file, text, markers) in tasks.split(&plan.ticks) {
            let updated = tick(text, &markers);
            match replace_if_unchanged(project_root, &dir.join(file), text.as_bytes(), &updated) {
                Ok(WriteOutcome::Written) => report.add_ticks(markers.len()),
                Ok(WriteOutcome::ChangedSinceRead) => changed = Some(file.to_owned()),
                Err(error) => return Err(format!("{file}: {error}")),
            }
        }
        match changed {
            None => {
                report.add(plan);
                return Ok(());
            }
            Some(file) if is_last => {
                return Err(format!("{file}: changed while syncing; write skipped"));
            }
            Some(_) => {}
        }
    }
    Ok(())
}

/// Where the tasks of one change and Beads disagree. Reads only: unlike a sync
/// it ticks nothing, so it also works for SSH projects.
async fn plan_differences(
    project_path: &str,
    change: &str,
    snapshot: &IssueSnapshot,
) -> Result<Vec<TaskDifference>, String> {
    check_change_name(change)?;
    let tasks = read_task_text(project_path, change).await?;
    let by_change = beads_by_change_from_snapshot(snapshot);
    let beads = by_change.get(change).map(Vec::as_slice).unwrap_or(&[]);
    Ok(plan_files(change, &tasks, beads).differences)
}

/// The tasks of a change that Beads sees differently, for a person to settle.
#[tauri::command]
pub async fn list_plan_differences(
    project_path: String,
    change: String,
    registry: tauri::State<'_, Arc<ProjectRegistry>>,
) -> Result<Vec<TaskDifference>, String> {
    if registry.is_open_without_beads(&project_path).await {
        return Ok(Vec::new());
    }
    let source = registry.get(&project_path).await?;
    plan_differences(&project_path, &change, &*source.snapshot().await?).await
}

// ── Tests ─────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use crate::openspec_tasks::DifferenceKind;

    #[tokio::test]
    #[ignore = "requires a disposable SSH host with Beads, OpenSpec, and a Gas City rig"]
    async fn ssh_city_rig_beads_and_openspec_round_trip() {
        let city = std::env::var("BEADSPEC_TEST_SSH_CITY").unwrap();
        let name = std::env::var("BEADSPEC_TEST_SSH_RIG").unwrap();
        let rigs = crate::gascity::GasCity::default()
            .remote_rigs(&city)
            .await
            .unwrap();
        let project = &rigs
            .iter()
            .find(|rig| rig.name == name)
            .unwrap()
            .project_path;
        let change = "native-ssh-workspaces";

        let source = BeadsDataSource::connect(project, "", "beadspec-ssh-smoke")
            .await
            .unwrap();
        let changes = list_changes(project.clone()).await.unwrap();
        assert!(changes
            .iter()
            .any(|entry| entry.name == change && entry.has_tasks));
        assert!(
            read_change_artifact(project.clone(), change.into(), "proposal.md".into())
                .await
                .unwrap()
                .contains("remote rig")
        );
        assert!(validate_open_spec(project, change).await.unwrap().valid);
        let preview = import::preview(&source, change).await.unwrap();
        let import = import::run(&source, change, &preview.default_choices())
            .await
            .unwrap();
        assert_eq!(import.created.len(), 4);
        assert!(import.problems.is_empty(), "{:?}", import.problems);
        let again = import::preview(&source, change).await.unwrap();
        assert!(again.default_choices().create.is_empty());
        let issues = source.list_issues().await.unwrap();
        assert_eq!(
            issues
                .iter()
                .filter(|issue| crate::commands::read::issue_labels(issue)
                    .iter()
                    .any(|label| label == "openspec:native-ssh-workspaces"))
                .count(),
            5
        );
        source.stop().await;
    }

    const QUICK: &str =
        "artifacts:\n  - id: plan\n    generates: work/**/*.md\napply:\n  tracks: work/**/*.md\n";

    /// A change with the standard workflow, one with its own, and an archived one.
    fn project_with_workflows() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for (path, text) in [
            ("config.yaml", "schema: quick\n"),
            ("schemas/quick/schema.yaml", QUICK),
            ("changes/alpha/.openspec.yaml", "schema: spec-driven\n"),
            ("changes/alpha/proposal.md", "Why"),
            ("changes/alpha/design.md", "How"),
            ("changes/alpha/tasks.md", "- [x] 1.1 A\n- [ ] 1.2 B\n"),
            ("changes/alpha/specs/keys/spec.md", ""),
            ("changes/alpha/specs/identity/users/spec.md", ""),
            ("changes/alpha/specs/notes.md", ""),
            ("changes/beta/work/api.md", "- [x] 1.1 Route\n"),
            (
                "changes/beta/work/page/form.md",
                "- [ ] 2.1 Form\n- [x] 2.2 Send\n",
            ),
            (
                "changes/beta/tasks.md",
                "- [ ] 9.9 Not a task of this workflow\n",
            ),
            (
                "changes/archive/2026-01-02-gamma/tasks.md",
                "- [x] 1.1 Done\n",
            ),
        ] {
            let path = dir.path().join("openspec").join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        }
        dir
    }

    fn check_listed(changes: &[ChangeInfo]) {
        let names: Vec<&str> = changes.iter().map(|info| info.name.as_str()).collect();
        assert_eq!(names, ["alpha", "beta", "2026-01-02-gamma"]);
        let [alpha, beta, gamma] = changes else {
            panic!("{changes:?}")
        };
        assert!(alpha.has_proposal && alpha.has_design && alpha.has_tasks);
        assert_eq!(alpha.task_files, ["tasks.md"]);
        assert_eq!(alpha.specs, ["identity/users", "keys"]);
        assert!(alpha.last_modified.is_some());
        assert!(beta.has_tasks && !beta.has_proposal);
        assert_eq!(beta.task_files, ["work/api.md", "work/page/form.md"]);
        assert!(gamma.is_archived);
        assert_eq!(gamma.slug, "gamma");
        assert_eq!(gamma.task_files, ["tasks.md"]);
    }

    #[tokio::test]
    async fn counts_the_task_files_that_a_workflow_names() {
        let dir = project_with_workflows();
        let project = dir.path().to_str().unwrap();
        check_listed(&list_changes(project.into()).await.unwrap());
        let summaries = load_change_summaries(project, None).await.unwrap();
        let counts: Vec<_> = summaries
            .changes
            .iter()
            .map(|change| &change.tasks)
            .collect();
        let counted = |done, total| TaskProgressState::Counted { done, total };
        assert_eq!(counts, [&counted(1, 2), &counted(2, 3), &counted(1, 1)]);
        let progress = get_change_progress(project.into(), "beta".into())
            .await
            .unwrap();
        assert_eq!((progress.done, progress.total), (2, 3));
    }

    #[cfg(unix)]
    #[test]
    fn a_remote_project_lists_and_counts_the_same_files() {
        let dir = project_with_workflows();
        let run = |args: &[&str]| {
            let output = std::process::Command::new("sh")
                .current_dir(dir.path())
                .env("XDG_DATA_HOME", dir.path().join("data"))
                .args(args)
                .output()
                .unwrap();
            assert!(output.status.success(), "{output:?}");
            String::from_utf8(output.stdout).unwrap()
        };
        let changes = parse_ssh_change_manifest(&run(&["-c", SSH_CHANGE_MANIFEST]), "").unwrap();
        check_listed(&changes);
        let others = [
            "openspec/changes/beta/work/api.md",
            "openspec/changes/beta/work/page/form.md",
            "openspec/changes/beta/gone.md",
        ];
        let args = [&["-c", REMOTE_TASK_COUNTS, "tasks"], &others[..]].concat();
        let counts = parse_remote_task_counts(&run(&args)).unwrap();
        assert_eq!(counts[others[1]].total, 2);
        assert!(!counts.contains_key(others[2]));
        assert_eq!(counts["openspec/changes/alpha/tasks.md"].done, 1);
        let text = run(&["-c", SSH_READ_ARTIFACT, "x", "beta", "work/page/form.md"]);
        assert!(text.contains("2.1 Form"));
        assert!(parse_ssh_change_manifest("broken\0", "").is_err());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_linked_preset_names_the_task_files_here_and_on_a_host() {
        use crate::commands::spec_review::remote::test_host;
        let dir = project_with_workflows();
        let write = |path: &str, text: &str| {
            let path = dir.path().join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        };
        write(
            "openspec/config.yaml",
            "presets:\n  - path: ../shared\n    use: [web, api]\n",
        );
        write("openspec/changes/beta/.openspec.yaml", "preset: api\n");
        write("openspec/changes/beta/todo.md", "- [ ] 1.1 A\n");
        write("shared/presets/web.yaml", "schema: other\n");
        write("shared/presets/api.yaml", "schema: site\n");
        let site = "artifacts:\n  - id: tasks\n    generates: todo.md\n";
        write("shared/schemas/site/schema.yaml", site);

        let programs = tempfile::tempdir().unwrap();
        for project in [
            dir.path().to_string_lossy().into_owned(),
            test_host::address(programs.path(), dir.path()),
        ] {
            let changes = list_changes_in(&project).await.unwrap();
            let beta = changes.iter().find(|info| info.name == "beta").unwrap();
            assert_eq!(beta.task_files, ["todo.md"], "{project}");
        }
    }

    #[test]
    fn a_sync_ticks_the_file_that_holds_the_task() {
        let dir = project_with_workflows();
        let issues = serde_json::json!([
            {"id": "b-1", "title": "2.1 Form", "status": "closed", "issue_type": "task",
                "labels": ["openspec:beta"]},
            {"id": "b-2", "title": "1.1 Route", "status": "open", "issue_type": "task",
                "labels": ["openspec:beta"]},
        ]);
        let report = reconcile_tasks_with_issues(
            dir.path().to_str().unwrap(),
            &["beta".to_string()],
            Ok(issues.as_array().unwrap().clone()),
        );
        assert_eq!(report.errors, Vec::<String>::new());
        assert_eq!(report.lines_flipped, 1);
        let read = |file: &str| {
            let changes = dir.path().join("openspec/changes/beta");
            std::fs::read_to_string(changes.join(file)).unwrap()
        };
        assert_eq!(
            read("work/page/form.md"),
            "- [x] 2.1 Form\n- [x] 2.2 Send\n"
        );
        assert_eq!(read("work/api.md"), "- [x] 1.1 Route\n");
        assert_eq!(
            report.differences[0].file.as_deref(),
            Some("work/api.md"),
            "{:?}",
            report.differences
        );
    }

    #[test]
    fn ssh_artifacts_cannot_escape_the_change() {
        assert!(check_remote_artifact("2026-01-02-alpha", "specs/beta/spec.md").is_ok());
        assert!(check_remote_artifact("../alpha", "tasks.md").is_err());
        assert!(check_remote_artifact("alpha", "../tasks.md").is_err());
        assert!(check_remote_artifact("alpha", "specs/../spec.md").is_err());
        assert!(check_remote_artifact("alpha", "/etc/passwd").is_err());
        assert!(check_remote_artifact("alpha", "work/.git/config").is_err());
        assert!(check_remote_artifact("alpha", "specs/a/b/spec.md").is_ok());
        assert!(check_remote_artifact("alpha", "work/page.md").is_ok());
    }

    #[tokio::test]
    async fn local_read_change_artifact_rejects_change_traversal() {
        let tmp = tempfile::tempdir().unwrap();
        let secret = tmp.path().join("secret.txt");
        std::fs::write(&secret, "top-secret").unwrap();
        std::fs::create_dir_all(tmp.path().join("openspec/changes/alpha")).unwrap();
        let project = tmp.path().to_string_lossy().into_owned();

        assert!(
            read_change_artifact(project.clone(), "../..".into(), "secret.txt".into())
                .await
                .is_err()
        );
        assert!(read_change_artifact(
            project,
            tmp.path().to_string_lossy().into_owned(),
            "secret.txt".into()
        )
        .await
        .is_err());
    }

    #[cfg(unix)]
    #[test]
    fn remote_artifact_script_rejects_symlinks_and_limits_active_imports() {
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path().join("openspec/changes");
        let archived = base.join("archive/alpha");
        let active = base.join("alpha");
        std::fs::create_dir_all(&archived).unwrap();
        std::fs::create_dir_all(&active).unwrap();
        std::fs::write(tmp.path().join("outside.md"), "outside the change").unwrap();
        std::os::unix::fs::symlink(tmp.path().join("outside.md"), active.join("tasks.md")).unwrap();
        std::fs::write(archived.join("tasks.md"), "archived tasks").unwrap();
        let run = |scope: &str| {
            std::process::Command::new("sh")
                .current_dir(tmp.path())
                .args([
                    "-c",
                    SSH_READ_ARTIFACT,
                    "openspec-artifact",
                    "alpha",
                    "tasks.md",
                    scope,
                ])
                .output()
                .unwrap()
        };
        let read = run("");
        assert!(read.status.success());
        assert_eq!(read.stdout, b"archived tasks");
        assert!(!run("active-only").status.success());
    }

    #[test]
    fn remote_task_counts_need_one_line_per_file() {
        assert!(parse_remote_task_counts("").unwrap().is_empty());
        let counts = parse_remote_task_counts("a/tasks.md\0b/tasks.md\x001 2\n0 0\n").unwrap();
        assert_eq!(
            (counts["a/tasks.md"].done, counts["a/tasks.md"].total),
            (1, 2)
        );
        assert_eq!(counts["b/tasks.md"].total, 0);
        for broken in ["a/tasks.md", "a\0b\x001 2\n", "a\x001\n", "a\0x 2\n"] {
            assert!(parse_remote_task_counts(broken).is_err(), "{broken:?}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn remote_task_script_counts_like_the_local_parser_in_one_run() {
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path().join("openspec/changes");
        let texts = [
            (
                "alpha",
                "# Tasks\n- [x] 1.1 Done\n  - [X] 1.2.3 Also\n\t- [ ] 2.1 Open\n",
            ),
            ("archive/2026-01-02-alpha", "- [x] 1.1 Done"),
            ("empty", ""),
            (
                "not tasks",
                "- [ ] no number\n- [ ] 1 one\n- [ ] 1. dot\n* [ ] 1.1 star\n- [x]1.1 x\n",
            ),
            (
                "quote's $(x)=1",
                "- [ ] 1.1\n- [ ] 1.2x no\n- [x] 1.3 yes - [ ] 1.4\n",
            ),
            ("windows", "- [x] 1.1 Done\r\n- [ ] 1.2\r\n"),
        ];
        for (name, text) in texts {
            std::fs::create_dir_all(base.join(name)).unwrap();
            std::fs::write(base.join(name).join("tasks.md"), text).unwrap();
        }
        std::fs::create_dir_all(base.join("linked")).unwrap();
        std::os::unix::fs::symlink(base.join("alpha/tasks.md"), base.join("linked/tasks.md"))
            .unwrap();
        let run = || {
            let output = std::process::Command::new("sh")
                .current_dir(tmp.path())
                .args(["-c", REMOTE_TASK_COUNTS])
                .output()
                .unwrap();
            assert!(output.status.success(), "{output:?}");
            parse_remote_task_counts(&String::from_utf8(output.stdout).unwrap()).unwrap()
        };
        let counts = run();
        assert_eq!(counts.len(), texts.len());
        for (name, text) in texts {
            let expected = parse_progress(text);
            let actual = &counts[&format!("openspec/changes/{name}/tasks.md")];
            assert_eq!(
                (actual.done, actual.total),
                (expected.done, expected.total),
                "{name}"
            );
        }
        std::fs::remove_dir_all(&base).unwrap();
        assert!(run().is_empty());
    }

    #[test]
    fn beads_progress_counts_closed_and_gate_tasks_with_feature_epic() {
        let issues = serde_json::json!([
            {"id":"B-epic","issue_type":"feature","status":"closed","labels":["openspec:change"]},
            {"id":"B-done","issue_type":"task","status":"closed","labels":["openspec:change"]},
            {"id":"B-gate","issue_type":"gate","status":"open","labels":["openspec:change"]},
            {"id":"B-deleted","issue_type":"task","status":"deleted","labels":["openspec:change"]},
            {"id":"B-other","issue_type":"task","status":"closed","labels":["openspec:other"]}
        ]);
        let progress = change_beads_progress(
            &IssueSnapshot::from_values(issues.as_array().unwrap()),
            "change",
        );
        assert_eq!(progress.done, 1);
        assert_eq!(progress.total, 2);
        assert_eq!(progress.epic_id.as_deref(), Some("B-epic"));
    }

    #[test]
    fn change_links_preserve_direction_dedup_and_skip_missing_nonchange_or_self_targets() {
        let issues = serde_json::json!([
            {"id":"B-center","issue_type":"epic","status":"open","labels":["openspec:center"],"dependencies":[
                {"depends_on_id":"B-up"}, {"depends_on_id":"B-up"}, {"depends_on_id":"external:missing"},
                {"depends_on_id":"B-center"}, {"depends_on_id":"B-task"}]},
            {"id":"B-up","issue_type":"feature","status":"closed","labels":["openspec:up"]},
            {"id":"B-down","issue_type":"epic","status":"open","labels":["openspec:down"],
                "dependencies":[{"depends_on_id":"B-center"}]},
            {"id":"B-task","issue_type":"task","status":"open","labels":["openspec:task"]}
        ]);
        let snapshot = IssueSnapshot::from_values(issues.as_array().unwrap());
        let links = change_dependency_links(&snapshot, "B-center");
        assert_eq!(links.upstream.len(), 1);
        assert_eq!(links.upstream[0].slug, "up");
        assert_eq!(links.downstream.len(), 1);
        assert_eq!(links.downstream[0].epic_id, "B-down");
    }

    #[test]
    fn parse_progress_counts_only_numbered_tasks() {
        let md = "\
## 1. Backend
- [x] 1.1 First task
- [ ] 1.2 Second task
  - [ ] sub-bullet without number
- [ ] Acceptance criterion without a number

## 2. Frontend
- [x] 2.1 Done task
- [X] 2.2 Also done
- not a checkbox
";
        let p = parse_progress(md);
        assert_eq!(p.total, 4);
        assert_eq!(p.done, 3);
    }

    #[test]
    fn parse_progress_empty() {
        let p = parse_progress("# No tasks here\n");
        assert_eq!(p.total, 0);
        assert_eq!(p.done, 0);
    }

    #[test]
    fn parse_progress_ignores_verification_checklists() {
        let md = "\
## 1. Implementation
- [x] 1.1 Real task

## Verification
- [ ] Manual: open the app
- [ ] Manual: click the button
- [x] CI: tests pass
";
        let p = parse_progress(md);
        assert_eq!(p.total, 1);
        assert_eq!(p.done, 1);
    }

    #[test]
    fn parse_progress_ignores_unnumbered_legacy_format() {
        // Older or hand-written tasks.md files with unnumbered checkboxes
        // should now count as zero tasks — those lines wouldn't be imported
        // into Beads, so the spec bar must not count them either.
        let md = "\
# Tasks
- [ ] First task
- [x] Done task
- [X] Also done
";
        let p = parse_progress(md);
        assert_eq!(p.total, 0);
        assert_eq!(p.done, 0);
    }

    #[test]
    fn strip_date_prefix_with_date() {
        assert_eq!(
            strip_date_prefix("2026-05-11-app-refresh-settings"),
            "app-refresh-settings"
        );
    }

    #[test]
    fn strip_date_prefix_bare_slug() {
        assert_eq!(
            strip_date_prefix("description-markdown-editor"),
            "description-markdown-editor"
        );
    }

    #[test]
    fn strip_date_prefix_dashes_but_not_date() {
        assert_eq!(strip_date_prefix("not-a-date-prefix"), "not-a-date-prefix");
    }

    #[test]
    fn strip_date_prefix_empty() {
        assert_eq!(strip_date_prefix(""), "");
    }

    #[test]
    fn extract_task_num_valid() {
        assert_eq!(extract_task_num("3.1 some text"), Some("3.1".into()));
        assert_eq!(extract_task_num("10.2 another task"), Some("10.2".into()));
        assert_eq!(extract_task_num("1.1"), Some("1.1".into()));
    }

    #[test]
    fn extract_task_num_invalid() {
        assert_eq!(extract_task_num("no number here"), None);
        assert_eq!(extract_task_num(".1 starts with dot"), None);
        assert_eq!(extract_task_num("1. trailing dot only"), None);
        assert_eq!(extract_task_num("some 3.1 mid-title"), None);
    }

    #[test]
    fn parse_task_line_checked() {
        assert_eq!(
            parse_task_line("- [x] 3.1 cargo build"),
            Some((true, "3.1".into()))
        );
        assert_eq!(
            parse_task_line("- [X] 1.1 Install radix"),
            Some((true, "1.1".into()))
        );
    }

    #[test]
    fn parse_task_line_unchecked() {
        assert_eq!(
            parse_task_line("- [ ] 2.1 Add setting"),
            Some((false, "2.1".into()))
        );
    }

    #[test]
    fn parse_task_line_no_num_prefix() {
        assert_eq!(parse_task_line("- [ ] Task without number"), None);
        assert_eq!(parse_task_line("- [x] Done without number"), None);
    }

    #[test]
    fn parse_task_line_non_checkbox() {
        assert_eq!(parse_task_line("## Section header"), None);
        assert_eq!(parse_task_line("Some plain text"), None);
        assert_eq!(parse_task_line(""), None);
    }

    #[test]
    fn change_slugs_come_from_openspec_labels_and_keep_inner_colons() {
        let slugs = |label: &str| -> Vec<String> {
            let issues = serde_json::json!([{"id":"B-1","labels":[label]}]);
            let snapshot = IssueSnapshot::from_values(issues.as_array().unwrap());
            let slugs = snapshot.get("B-1").unwrap().change_slugs();
            slugs.map(ToOwned::to_owned).collect()
        };
        assert_eq!(slugs("openspec:bd-formulas"), ["bd-formulas"]);
        assert_eq!(slugs("openspec:foo:bar"), ["foo:bar"]);
        for label in ["openspec:", "branch:main", "openspecX:foo"] {
            assert!(slugs(label).is_empty(), "{label}");
        }
    }

    fn issue_snapshot(rows: &Value) -> IssueSnapshot {
        IssueSnapshot::from_values(rows.as_array().unwrap())
    }

    #[tokio::test]
    async fn differences_name_the_task_and_the_open_issue_and_write_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let change_dir = dir.path().join("openspec/changes/add-greeting");
        std::fs::create_dir_all(&change_dir).unwrap();
        let tasks_path = change_dir.join("tasks.md");
        // 1.2 waits for its tick: asking must not set it.
        let original = b"## 1. Greeting\n\n- [x] 1.1 First\n- [ ] 1.2 Second\n";
        std::fs::write(&tasks_path, original).unwrap();
        let snapshot = issue_snapshot(&serde_json::json!([
            {"id": "b-1", "title": "1.1 First", "status": "in_progress", "issue_type": "task",
                "labels": ["openspec:add-greeting"]},
            {"id": "b-2", "title": "1.2 Second", "status": "closed", "issue_type": "task",
                "labels": ["openspec:add-greeting"]},
            {"id": "b-3", "title": "1.1 First", "status": "open", "issue_type": "task",
                "labels": ["openspec:another-change"]},
        ]));

        let project = dir.path().to_str().unwrap();
        let differences = plan_differences(project, "add-greeting", &snapshot)
            .await
            .unwrap();

        assert_eq!(
            differences,
            [TaskDifference {
                change: "add-greeting".into(),
                kind: DifferenceKind::TickedButOpen,
                file: Some("tasks.md".into()),
                line: Some(3),
                task: Some("1.1 First".into()),
                issue_ids: vec!["b-1".into()],
            }]
        );
        assert_eq!(std::fs::read(&tasks_path).unwrap(), original);
    }

    #[tokio::test]
    async fn differences_of_a_plan_that_cannot_be_read_are_an_error() {
        let dir = tempfile::tempdir().unwrap();
        for folder in ["changes", "outside"] {
            std::fs::create_dir_all(dir.path().join("openspec").join(folder)).unwrap();
        }
        std::fs::write(
            dir.path().join("openspec/outside/tasks.md"),
            "- [x] 1.1 Outside\n",
        )
        .unwrap();
        let project = dir.path().to_str().unwrap();
        let snapshot = issue_snapshot(&serde_json::json!([]));
        for change in ["missing", "../outside", "--flag"] {
            assert!(plan_differences(project, change, &snapshot).await.is_err());
        }
    }

    #[test]
    fn failed_issue_list_writes_nothing_to_tasks_md() {
        let dir = tempfile::tempdir().unwrap();
        let change_dir = dir.path().join("openspec/changes/add-greeting");
        std::fs::create_dir_all(&change_dir).unwrap();
        let tasks_path = change_dir.join("tasks.md");
        let original = b"- [ ] 1.1 First\r\n- [x] 1.2 Hand ticked\r\n";
        std::fs::write(&tasks_path, original).unwrap();

        let report = reconcile_tasks_with_issues(
            dir.path().to_str().unwrap(),
            &["add-greeting".to_string()],
            Err("simulated bd list failure".into()),
        );
        assert_eq!(report.changes_scanned, 0);
        assert_eq!(report.lines_flipped, 0);
        assert_eq!(report.errors.len(), 1);
        assert!(report.errors[0].contains("simulated bd list failure"));
        assert_eq!(std::fs::read(&tasks_path).unwrap(), original);
        let entries: Vec<_> = std::fs::read_dir(&change_dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(entries, [std::ffi::OsStr::new("tasks.md")]);
    }

    #[cfg(unix)]
    #[test]
    fn reconcile_refuses_escaping_symlink_and_leaves_target_untouched() {
        let outside = tempfile::tempdir().unwrap();
        let secret = outside.path().join("secret.md");
        std::fs::write(&secret, b"- [ ] 1.1 Outside task\n").unwrap();

        let project = tempfile::tempdir().unwrap();
        let change_dir = project.path().join("openspec/changes/add-greeting");
        std::fs::create_dir_all(&change_dir).unwrap();
        std::os::unix::fs::symlink(&secret, change_dir.join("tasks.md")).unwrap();

        let issues = vec![serde_json::json!({
            "id": "b-1",
            "title": "1.1 Outside task",
            "status": "closed",
            "issue_type": "task",
            "labels": ["openspec:add-greeting"]
        })];
        let report = reconcile_tasks_with_issues(
            project.path().to_str().unwrap(),
            &["add-greeting".to_string()],
            Ok(issues),
        );
        assert_eq!(report.lines_flipped, 0);
        assert_eq!(report.errors.len(), 1);
        assert!(report.errors[0].contains("outside project directory"));
        assert_eq!(std::fs::read(&secret).unwrap(), b"- [ ] 1.1 Outside task\n");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn import_refuses_escaping_symlink() {
        let outside = tempfile::tempdir().unwrap();
        let secret = outside.path().join("secret.md");
        std::fs::write(&secret, b"- [ ] 1.1 Outside task\n").unwrap();

        let dir = tempfile::tempdir().unwrap();
        let beads_dir = dir.path().join(".beads");
        let change_dir = dir.path().join("openspec/changes/add-greeting");
        std::fs::create_dir_all(&beads_dir).unwrap();
        std::fs::create_dir_all(&change_dir).unwrap();
        std::os::unix::fs::symlink(&secret, change_dir.join("tasks.md")).unwrap();

        let fake_bd = dir.path().join("fake-bd.sh");
        let script = format!(
            "#!/bin/sh\n\
             case \" $* \" in\n\
               *' version'*) echo 'bd version 1.4.1' ;;\n\
               *' context '*) printf '{{\"beads_dir\":\"{}\",\"backend\":\"cli\",\"dolt_mode\":\"embedded\"}}\\n' ;;\n\
               *) echo 'unexpected bd invocation' >&2; exit 1 ;;\n\
             esac\n",
            beads_dir.display()
        );
        crate::test_programs::write_program(&fake_bd, script);

        let project = dir.path().to_str().unwrap();
        let source = BeadsDataSource::connect(project, fake_bd.to_str().unwrap(), "tester")
            .await
            .unwrap();
        let err = import::preview(&source, "add-greeting").await.unwrap_err();
        assert!(err.contains("outside project directory"), "{err}");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn validate_open_spec_honors_custom_binary_path() {
        let dir = tempfile::tempdir().unwrap();
        let fake_openspec = dir.path().join("custom-openspec.sh");
        let marker = dir.path().join("invoked-args");
        let script = format!(
            "#!/bin/sh\n\
             printf '%s\\n' \"$*\" > '{}'\n\
             printf '{{\"items\":[{{\"valid\":true,\"issues\":[]}}]}}\\n'\n",
            marker.display()
        );
        crate::test_programs::write_program(&fake_openspec, script);

        let result = validate_open_spec_with_path(
            dir.path().to_str().unwrap(),
            "add-greeting",
            fake_openspec.to_str().unwrap(),
        )
        .await
        .unwrap();
        assert!(result.valid);
        assert!(result.errors.is_empty());
        assert_eq!(
            std::fs::read_to_string(&marker).unwrap().trim(),
            "validate add-greeting --type change --json --no-interactive"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn ssh_reconcile_ticks_closed_tasks_without_removing_existing_ticks() {
        use crate::commands::spec_review::remote::test_host;
        let dir = project_with_workflows();
        let alpha_tasks = dir.path().join("openspec/changes/alpha/tasks.md");
        std::fs::write(
            &alpha_tasks,
            "- [x] 1.1 Already ticked but open\n- [ ] 1.2 Closed in beads\n- [ ] 1.3 Still open\n",
        )
        .unwrap();
        let programs = tempfile::tempdir().unwrap();
        let address = test_host::address(programs.path(), dir.path());

        let snapshot = IssueSnapshot::from_values(&[
            serde_json::json!({
                "id": "a-1", "title": "1.1 Already ticked but open", "status": "open",
                "issue_type": "task", "labels": ["openspec:alpha"]
            }),
            serde_json::json!({
                "id": "a-2", "title": "1.2 Closed in beads", "status": "closed",
                "issue_type": "task", "labels": ["openspec:alpha"]
            }),
            serde_json::json!({
                "id": "a-3", "title": "1.3 Still open", "status": "open",
                "issue_type": "task", "labels": ["openspec:alpha"]
            }),
            serde_json::json!({
                "id": "b-1", "title": "2.1 Form", "status": "closed",
                "issue_type": "task", "labels": ["openspec:beta"]
            }),
        ]);

        // Selective only_changes only reconciles alpha and leaves beta untouched.
        let only = std::collections::HashSet::from(["alpha".to_string()]);
        let report =
            reconcile_tasks_checkboxes_from_snapshot(&address, &snapshot, Some(&only)).await;
        assert_eq!(report.errors, Vec::<String>::new());
        assert_eq!(report.changes_scanned, 1);
        assert_eq!(report.lines_flipped, 1);
        assert_eq!(
            std::fs::read_to_string(&alpha_tasks).unwrap(),
            "- [x] 1.1 Already ticked but open\n- [x] 1.2 Closed in beads\n- [ ] 1.3 Still open\n"
        );
        assert_eq!(report.differences.len(), 1);
        assert_eq!(report.differences[0].kind, DifferenceKind::TickedButOpen);
        assert_eq!(report.differences[0].issue_ids, ["a-1"]);
        // Beta was not in only_changes so it was not ticked yet.
        assert_eq!(
            std::fs::read_to_string(dir.path().join("openspec/changes/beta/work/page/form.md"))
                .unwrap(),
            "- [ ] 2.1 Form\n- [x] 2.2 Send\n"
        );

        // Full reconcile now ticks beta as well.
        let full = reconcile_tasks_checkboxes_from_snapshot(&address, &snapshot, None).await;
        assert_eq!(full.errors, Vec::<String>::new());
        assert_eq!(full.lines_flipped, 1);
        assert_eq!(
            std::fs::read_to_string(dir.path().join("openspec/changes/beta/work/page/form.md"))
                .unwrap(),
            "- [x] 2.1 Form\n- [x] 2.2 Send\n"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn ssh_reconcile_never_overwrites_concurrent_edits() {
        use crate::commands::spec_review::remote::test_host;
        let dir = tempfile::tempdir().unwrap();
        let change_dir = dir.path().join("openspec/changes/alpha");
        std::fs::create_dir_all(&change_dir).unwrap();
        let tasks_path = change_dir.join("tasks.md");
        std::fs::write(&tasks_path, "- [ ] 1.1 First\n- [ ] 1.2 Second\n").unwrap();

        let programs = tempfile::tempdir().unwrap();
        let address = test_host::address(programs.path(), dir.path());
        let ssh = SshWorkspace::parse(&address).unwrap().unwrap();
        let snapshot = IssueSnapshot::from_values(&[serde_json::json!({
            "id": "a-1", "title": "1.1 First", "status": "closed",
            "issue_type": "task", "labels": ["openspec:alpha"]
        })]);
        let by_change = beads_by_change_from_snapshot(&snapshot);
        let change = ChangeInfo {
            name: "alpha".into(),
            slug: "alpha".into(),
            is_archived: false,
            has_proposal: false,
            has_design: false,
            has_tasks: true,
            task_files: vec![TASKS.into()],
            last_modified: None,
            specs: vec![],
        };

        // 1. A single concurrent edit between read and write triggers a re-read and is preserved.
        let mut edited_once = false;
        let mut report = empty_sync_report();
        sync_ssh_change(&ssh, &change, &by_change["alpha"], &mut report, || {
            if !edited_once {
                edited_once = true;
                std::fs::write(
                    &tasks_path,
                    "- [ ] 1.1 First\n- [ ] 1.2 Second\n- [ ] 1.3 Added concurrently\n",
                )
                .unwrap();
            }
        })
        .await
        .unwrap();
        assert_eq!(report.lines_flipped, 1);
        assert_eq!(
            std::fs::read_to_string(&tasks_path).unwrap(),
            "- [x] 1.1 First\n- [ ] 1.2 Second\n- [ ] 1.3 Added concurrently\n"
        );

        // 2. If concurrent edits keep landing before every write attempt, the write is skipped
        //    with an error and the latest concurrent edit stays intact.
        std::fs::write(&tasks_path, "- [ ] 1.1 First\n").unwrap();
        let mut counter = 0usize;
        let mut conflict_report = empty_sync_report();
        let err = sync_ssh_change(
            &ssh,
            &change,
            &by_change["alpha"],
            &mut conflict_report,
            || {
                counter += 1;
                std::fs::write(
                    &tasks_path,
                    format!("- [ ] 1.1 First\n<!-- edit {counter} -->\n"),
                )
                .unwrap();
            },
        )
        .await
        .unwrap_err();
        assert!(
            err.contains("changed while syncing; write skipped"),
            "{err}"
        );
        assert_eq!(conflict_report.lines_flipped, 0);
        assert_eq!(
            std::fs::read_to_string(&tasks_path).unwrap(),
            format!("- [ ] 1.1 First\n<!-- edit {counter} -->\n")
        );
    }

    #[test]
    fn resolve_task_num_label_first() {
        let labels = vec!["openspec:demo".to_string(), "task:2.1".to_string()];
        assert_eq!(
            resolve_task_num_from_labels_then_title(&labels, "Rewritten title without number"),
            Some("2.1".to_string())
        );
    }

    #[test]
    fn resolve_task_num_title_fallback() {
        let labels = vec!["openspec:demo".to_string()];
        assert_eq!(
            resolve_task_num_from_labels_then_title(&labels, "1.1 something to build"),
            Some("1.1".to_string())
        );
    }

    #[test]
    fn resolve_task_num_unbound() {
        let labels = vec!["openspec:demo".to_string()];
        assert_eq!(
            resolve_task_num_from_labels_then_title(&labels, "Task 1: Coupons"),
            None
        );
    }

    #[test]
    fn parse_tasks_md_entries_preserves_order() {
        let md =
            "## Section\n- [ ] 2.1 Second first\n- [x] 1.3 First second\n- [ ] unnumbered bullet\n";
        assert_eq!(
            parse_tasks_md_entries(md),
            vec![
                ("2.1".to_string(), "Second first".to_string(), false),
                ("1.3".to_string(), "First second".to_string(), true),
            ]
        );
    }

    #[test]
    fn get_change_task_mapping_binds_label_and_title_without_legacy_flag() {
        let md = "- [ ] 1.1 First\n- [x] 1.2 Second\n- [ ] 2.1 Third\n- [ ] 2.2 Unbound\n";
        let snapshot = IssueSnapshot::from_values(&[
            serde_json::json!({
                "id": "BEAD-1", "title": "Renamed first", "status": "open", "priority": 2,
                "issue_type": "task", "labels": ["openspec:alpha", "task:1.1"]
            }),
            serde_json::json!({
                "id": "BEAD-2", "title": "Renamed second", "status": "closed", "priority": 2,
                "issue_type": "task", "labels": ["openspec:alpha", "task:1.2"]
            }),
            serde_json::json!({
                "id": "BEAD-3", "title": "2.1 Third via title", "status": "in_progress", "priority": 2,
                "issue_type": "task", "labels": ["openspec:alpha"]
            }),
            serde_json::json!({
                "id": "BEAD-EPIC", "title": "Alpha epic", "status": "open", "priority": 1,
                "issue_type": "epic", "labels": ["openspec:alpha"]
            }),
        ]);
        let mapping = build_change_task_mapping(md, &snapshot, "alpha");
        assert!(!mapping.has_legacy_orphans);
        assert_eq!(mapping.tasks.len(), 4);
        assert_eq!(mapping.tasks[0].beads_issue_id.as_deref(), Some("BEAD-1"));
        assert_eq!(mapping.tasks[1].beads_issue_id.as_deref(), Some("BEAD-2"));
        assert_eq!(mapping.tasks[1].beads_status.as_deref(), Some("closed"));
        assert_eq!(mapping.tasks[2].beads_issue_id.as_deref(), Some("BEAD-3"));
        assert_eq!(mapping.tasks[3].beads_issue_id, None);
    }

    #[test]
    fn get_change_task_mapping_flags_legacy_orphans() {
        let md = "- [ ] 1.1 First\n";
        let snapshot = IssueSnapshot::from_values(&[serde_json::json!({
            "id": "BEAD-OLD", "title": "Task 1: Legacy style", "status": "open", "priority": 2,
            "issue_type": "task", "labels": ["openspec:alpha"]
        })]);
        let mapping = build_change_task_mapping(md, &snapshot, "alpha");
        assert!(mapping.has_legacy_orphans);
        assert_eq!(mapping.tasks[0].beads_issue_id, None);
    }
}

#[cfg(all(test, unix))]
#[path = "openspec/fake_bd_tests.rs"]
mod fake_bd_tests;

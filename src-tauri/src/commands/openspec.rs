/// Commands for browsing and interacting with OpenSpec change artifacts.
///
/// All paths are resolved relative to the project root stored in `project_path`.
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use crate::bd::api::BeadsDataSource;
use crate::bd::snapshot::{IssueRow, IssueSnapshot};
use crate::commands::external::CommandOutput;
use crate::commands::read::string_field;
use crate::commands::spec_review::check_change_name;
use crate::db::dolt_server::DoltServerRegistry;
use crate::db::pool::ProjectRegistry;
use crate::openspec_tasks::{
    beads_by_change_from_snapshot, parse_tasks, plan_import, plan_sync, replace_if_unchanged,
    resolve_inside_project, tick, Bead, TaskDifference, WriteOutcome,
};
use crate::settings::AppSettings;
use crate::ssh::SshWorkspace;
use crate::wsl::WslWorkspace;
use serde_json::Value;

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
    pub last_modified: Option<String>,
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
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ChangeDependencies {
    pub upstream: Vec<ChangeDepLink>,
    pub downstream: Vec<ChangeDepLink>,
}

/// Result from running `openspec validate` against a change.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ValidationResult {
    pub valid: bool,
    pub errors: Vec<String>,
}

/// Report returned by `reconcile_openspec_checkboxes`.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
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

/// Scan `dir/specs/` and return the names of subdirectories that contain a `spec.md`.
fn collect_spec_ids(dir: &Path) -> Vec<String> {
    let specs_dir = dir.join("specs");
    let Ok(entries) = std::fs::read_dir(&specs_dir) else {
        return Vec::new();
    };
    let mut ids: Vec<String> = entries
        .flatten()
        .filter_map(|e| {
            let path = e.path();
            if path.is_dir() && path.join("spec.md").exists() {
                path.file_name()?.to_str().map(|s| s.to_string())
            } else {
                None
            }
        })
        .collect();
    ids.sort();
    ids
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
fn change_info_for_dir(dir: &Path, is_archived: bool) -> Option<ChangeInfo> {
    if !dir.is_dir() {
        return None;
    }
    let name = dir.file_name()?.to_str()?.to_string();

    let has_proposal = dir.join("proposal.md").exists();
    let has_design = dir.join("design.md").exists();
    let has_tasks = dir.join("tasks.md").exists();

    // Collect spec IDs: subdirs of specs/ that contain a spec.md file.
    let specs = collect_spec_ids(dir);

    // Use the most recently modified of the three artifact files for
    // `last_modified`, expressed as an ISO-8601-like string.
    let last_modified = ["proposal.md", "design.md", "tasks.md"]
        .iter()
        .filter_map(|f| {
            let path = dir.join(f);
            path.metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .map(|t| {
                    // Convert to seconds-since-epoch string (no chrono dep)
                    let dur = t.duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
                    dur.as_secs()
                })
        })
        .max()
        .map(|secs| secs.to_string());

    let slug = if is_archived {
        strip_date_prefix(&name)
    } else {
        name.clone()
    };

    Some(ChangeInfo {
        name,
        slug,
        is_archived,
        has_proposal,
        has_design,
        has_tasks,
        last_modified,
        specs,
    })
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

const SSH_CHANGE_MANIFEST: &str = r#"
[ ! -L openspec ] && [ ! -L openspec/changes ] || exit 1
for root in openspec/changes openspec/changes/archive; do
    [ ! -L "$root" ] || continue
    for dir in "$root"/*; do
        [ -d "$dir" ] && [ ! -L "$dir" ] || continue
        name=${dir##*/}
        [ "$dir" != openspec/changes/archive ] || continue
        printf '%s\000%s\000\000\000' "$root" "$name"
        for file in proposal.md design.md tasks.md; do
            [ -f "$dir/$file" ] && [ ! -L "$dir/$file" ] || continue
            modified=$(stat -c %Y "$dir/$file" 2>/dev/null || stat -f %m "$dir/$file" 2>/dev/null) || modified=
            printf '%s\000%s\000%s\000%s\000' "$root" "$name" "$file" "$modified"
        done
        [ ! -L "$dir/specs" ] || continue
        for spec in "$dir"/specs/*; do
            [ ! -L "$spec" ] && [ ! -L "$spec/spec.md" ] && [ -f "$spec/spec.md" ] || continue
            printf '%s\000%s\000specs/%s\000\000' "$root" "$name" "${spec##*/}"
        done
    done
done
exit 0
"#;

fn parse_ssh_change_manifest(manifest: &str) -> Result<Vec<ChangeInfo>, String> {
    use std::collections::BTreeMap;
    if manifest.is_empty() {
        return Ok(vec![]);
    }
    let entries = manifest
        .strip_suffix('\0')
        .ok_or("Incomplete remote OpenSpec manifest")?;
    let mut fields = entries.split('\0');
    let mut changes = BTreeMap::new();
    while let Some(root) = fields.next() {
        let (Some(name), Some(artifact), Some(modified)) =
            (fields.next(), fields.next(), fields.next())
        else {
            return Err("Incomplete remote OpenSpec manifest".into());
        };
        let is_archived = root == "openspec/changes/archive";
        if !is_archived && root != "openspec/changes" {
            return Err("Invalid remote OpenSpec manifest".into());
        }
        let info = changes
            .entry((is_archived, name))
            .or_insert_with(|| ChangeInfo {
                name: name.into(),
                slug: if is_archived {
                    strip_date_prefix(name)
                } else {
                    name.into()
                },
                is_archived,
                has_proposal: false,
                has_design: false,
                has_tasks: false,
                last_modified: None,
                specs: vec![],
            });
        match artifact {
            "proposal.md" => info.has_proposal = true,
            "design.md" => info.has_design = true,
            "tasks.md" => info.has_tasks = true,
            artifact => {
                if let Some(spec) = artifact.strip_prefix("specs/") {
                    info.specs.push(spec.into());
                }
            }
        }
        if let Ok(timestamp) = modified.parse::<u64>() {
            let previous = info
                .last_modified
                .as_deref()
                .and_then(|value| value.parse::<u64>().ok());
            if previous.is_none_or(|value| timestamp > value) {
                info.last_modified = Some(timestamp.to_string());
            }
        }
    }
    for info in changes.values_mut() {
        info.specs.sort();
    }
    Ok(changes.into_values().collect())
}

const SSH_READ_ARTIFACT: &str = r#"
for root in openspec/changes openspec/changes/archive; do
    [ ! -L openspec ] && [ ! -L openspec/changes ] && [ ! -L "$root" ] || continue
    [ "${3:-}" != active-only ] || [ "$root" = openspec/changes ] || continue
    file="$root/$1/$2"
    [ ! -L "$root/$1" ] && [ ! -L "$file" ] && [ -f "$file" ] || continue
    case "$2" in
      specs/*)
        dir=${file%/*}
        [ ! -L "$root/$1/specs" ] && [ ! -L "$dir" ] || continue
        ;;
    esac
    exec cat "$file"
done
printf 'Remote OpenSpec artifact not found\n' >&2
exit 1
"#;

/// Counts the tasks of every change with one command: a WSL or SSH project would otherwise
/// start one process per change. Prints the readable files, each followed by NUL, and then
/// one line `done total` per file in the same order. The pattern matches [`parse_task_line`].
const REMOTE_TASK_COUNTS: &str = r#"
[ ! -L openspec ] && [ ! -L openspec/changes ] || exit 1
set --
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
) -> Result<Option<Result<HashMap<String, ChangeProgress>, String>>, String> {
    let args = ["sh", "-c", REMOTE_TASK_COUNTS];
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
    let supported = matches!(artifact, "proposal.md" | "design.md" | "tasks.md")
        || artifact
            .strip_prefix("specs/")
            .and_then(|path| path.strip_suffix("/spec.md"))
            .is_some_and(|id| {
                !id.is_empty()
                    && id != "."
                    && id != ".."
                    && !id.contains('/')
                    && !id.chars().any(char::is_control)
            });
    if !supported {
        return Err("Invalid remote OpenSpec artifact path".into());
    }
    Ok(())
}

// ── Commands ──────────────────────────────────────────────────────────────────

/// List all OpenSpec changes (active and archived) for the given project.
#[tauri::command]
#[specta::specta]
pub async fn list_changes(project_path: String) -> Result<Vec<ChangeInfo>, String> {
    if let Some(remote) = SshWorkspace::parse(&project_path)? {
        let manifest = remote.text(&["sh", "-c", SSH_CHANGE_MANIFEST]).await?;
        return parse_ssh_change_manifest(&manifest);
    }
    if let Some(wsl) = WslWorkspace::parse(&project_path)? {
        let manifest = wsl.text(&["sh", "-c", SSH_CHANGE_MANIFEST]).await?;
        return parse_ssh_change_manifest(&manifest);
    }
    let base = changes_dir(&project_path);
    let arch = archive_dir(&project_path);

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
                if let Some(info) = change_info_for_dir(&path, false) {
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
                    if let Some(info) = change_info_for_dir(&path, true) {
                        results.push(info);
                    }
                }
            }
        }
    }

    // Sort: active before archived, then alphabetically
    results.sort_by(|a, b| a.is_archived.cmp(&b.is_archived).then(a.name.cmp(&b.name)));

    Ok(results)
}

/// Read the raw content of a specific artifact file within a change directory.
///
/// `artifact` may be a simple filename (`"proposal.md"`) or a nested path
/// (`"specs/task-workspace/spec.md"`). Returns an error string if the file
/// cannot be read or if the resolved path escapes the change directory.
#[tauri::command]
#[specta::specta]
pub async fn read_change_artifact(
    project_path: String,
    change: String,
    artifact: String,
) -> Result<String, String> {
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
    // Resolve the change directory (active or archived)
    let active_change_dir = changes_dir(&project_path).join(&change);
    let archive_change_dir = archive_dir(&project_path).join(&change);

    let active_path = active_change_dir.join(&artifact);
    let archive_path = archive_change_dir.join(&artifact);

    let (path, change_dir) = if active_path.exists() {
        (active_path, active_change_dir)
    } else if archive_path.exists() {
        (archive_path, archive_change_dir)
    } else {
        return Err(format!(
            "Artifact '{artifact}' not found for change '{change}' in project '{project_path}'"
        ));
    };

    // Security: prevent directory traversal by ensuring the resolved path
    // stays within the change directory.
    let canonical_change = change_dir
        .canonicalize()
        .map_err(|e| format!("Cannot resolve change dir: {e}"))?;
    let canonical_full = path
        .canonicalize()
        .map_err(|e| format!("Cannot resolve artifact path: {e}"))?;
    if !canonical_full.starts_with(&canonical_change) {
        return Err("path traversal denied".to_string());
    }

    std::fs::read_to_string(&canonical_full).map_err(|e| format!("Failed to read artifact: {e}"))
}

/// Count done/total checkboxes in a change's `tasks.md`.
#[tauri::command]
#[specta::specta]
pub async fn get_change_progress(
    project_path: String,
    change: String,
) -> Result<ChangeProgress, String> {
    let content = read_change_artifact(project_path, change, "tasks.md".into()).await?;
    Ok(parse_progress(&content))
}

/// Count Beads issues tagged `openspec:<slug>` for this change, regardless of
/// any UI-level status filter. Returns `done` (closed non-feature/non-epic
/// tasks), `total` (all non-feature/non-epic tasks), and `epic_id` (the single
/// feature/epic-typed issue, if present).
#[tauri::command]
#[specta::specta]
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

/// List every OpenSpec change with its `tasks.md` progress, Beads progress,
/// and inter-change links in one backend pass using the shared snapshot.
#[tauri::command]
#[specta::specta]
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

pub(crate) async fn load_change_summaries(
    project_path: &str,
    source: Option<&BeadsDataSource>,
) -> Result<ChangeSummariesResponse, String> {
    let changes = list_changes(project_path.to_owned()).await?;
    let (revision, beads_error, snapshot) = match source {
        Some(source) => match source.snapshot().await {
            Ok(snapshot) => (snapshot.revision, None, Some(snapshot)),
            Err(error) => (0, Some(error), None),
        },
        None => (0, None, None),
    };

    let remote_counts = if changes.iter().any(|info| info.has_tasks) {
        remote_task_counts(project_path).await?
    } else {
        None
    };
    let project_root = Path::new(project_path);
    let active_base = changes_dir(project_path);
    let archive_base = archive_dir(project_path);

    let mut summaries = Vec::with_capacity(changes.len());
    for info in changes {
        let tasks = if !info.has_tasks {
            TaskProgressState::Missing
        } else if let Some(counts) = &remote_counts {
            let root = if info.is_archived {
                "openspec/changes/archive"
            } else {
                "openspec/changes"
            };
            let path = format!("{root}/{}/tasks.md", info.name);
            match counts.as_ref().map(|counts| counts.get(&path)) {
                Ok(Some(progress)) => TaskProgressState::Counted {
                    done: progress.done,
                    total: progress.total,
                },
                Ok(None) => TaskProgressState::Unreadable {
                    error: "Failed to read tasks.md".into(),
                },
                Err(error) => TaskProgressState::Unreadable {
                    error: error.clone(),
                },
            }
        } else {
            let dir = if info.is_archived {
                archive_base.join(&info.name)
            } else {
                active_base.join(&info.name)
            };
            let tasks_path = dir.join("tasks.md");
            match resolve_inside_project(project_root, &tasks_path) {
                Ok(Some(resolved)) => match std::fs::read_to_string(&resolved) {
                    Ok(content) => {
                        let progress = parse_progress(&content);
                        TaskProgressState::Counted {
                            done: progress.done,
                            total: progress.total,
                        }
                    }
                    Err(error) => TaskProgressState::Unreadable {
                        error: format!("Failed to read tasks.md: {error}"),
                    },
                },
                Ok(None) => TaskProgressState::Missing,
                Err(error) => TaskProgressState::Unreadable { error },
            }
        };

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

/// Resolve direct upstream and downstream OpenSpec epics from raw Beads edges.
#[tauri::command]
#[specta::specta]
pub async fn get_change_dependencies(
    project_path: String,
    change_slug: String,
    registry: tauri::State<'_, Arc<ProjectRegistry>>,
) -> Result<ChangeDependencies, String> {
    let source = match registry.get(&project_path).await {
        Ok(source) => source,
        Err(_) if registry.is_open_without_beads(&project_path).await => {
            return Ok(ChangeDependencies {
                upstream: vec![],
                downstream: vec![],
            });
        }
        Err(_) => {
            return Err(format!(
                "Project not connected — call connect_project first for '{project_path}'"
            ));
        }
    };
    load_change_dependencies(&source, &change_slug).await
}

async fn load_change_dependencies(
    source: &BeadsDataSource,
    change_slug: &str,
) -> Result<ChangeDependencies, String> {
    let snapshot = source.snapshot().await?;
    let Some(epic_id) = change_beads_progress(&snapshot, change_slug).epic_id else {
        return Ok(ChangeDependencies {
            upstream: vec![],
            downstream: vec![],
        });
    };
    Ok(change_dependency_links(&snapshot, &epic_id))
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

fn resolve_openspec_program(configured: &str) -> PathBuf {
    let trimmed = configured.trim();
    if !trimmed.is_empty() {
        PathBuf::from(trimmed)
    } else {
        crate::commands::spec_review::workflow::find_openspec("")
            .unwrap_or_else(|| PathBuf::from("openspec"))
    }
}

/// Run OpenSpec directly and read its structured validation report.
#[tauri::command]
#[specta::specta]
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
    let args = [
        "validate",
        change,
        "--type",
        "change",
        "--json",
        "--no-interactive",
    ];
    let output = if let Some(remote) = SshWorkspace::parse(project_path)? {
        let mut command = vec!["openspec"];
        command.extend_from_slice(&args);
        let output = remote.run(&command).await?;
        CommandOutput {
            stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
            exit_code: output.exit_code.unwrap_or(-1),
        }
    } else if let Some(wsl) = WslWorkspace::parse(project_path)? {
        let mut command = vec!["openspec"];
        command.extend_from_slice(&args);
        let output = wsl.run(&command).await?;
        CommandOutput {
            stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
            exit_code: output.exit_code.unwrap_or(-1),
        }
    } else {
        let program = resolve_openspec_program(openspec_path);
        crate::commands::external::run_subprocess(&program, &args.map(str::to_owned), project_path)
            .await
    };

    let report: Value = serde_json::from_str(&output.stdout)
        .map_err(|_| format!("OpenSpec did not return a validation report. Check that the OpenSpec CLI is on PATH. {}", output.stderr.trim()))?;
    let item = report["items"]
        .as_array()
        .and_then(|items| items.first())
        .ok_or("OpenSpec did not return a result for this change")?;
    let valid = item["valid"]
        .as_bool()
        .ok_or("OpenSpec returned a result without a validity status")?
        && output.exit_code == 0;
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

/// Import unchecked OpenSpec tasks as children of a Beads epic.
#[tauri::command]
#[specta::specta]
pub async fn import_change_to_beads(
    project_path: String,
    change: String,
    registry: tauri::State<'_, Arc<ProjectRegistry>>,
) -> Result<CommandOutput, String> {
    if registry.is_open_without_beads(&project_path).await {
        return Err("Beads is not initialized in this workspace.".into());
    }
    let source = registry.get(&project_path).await?;
    import_open_spec_tasks(&source, &change).await
}

pub async fn import_open_spec_tasks(
    source: &BeadsDataSource,
    change: &str,
) -> Result<CommandOutput, String> {
    validate_change_id(change)?;
    let project_path = source.project_path.as_str();
    let content = if let Some(remote) = SshWorkspace::parse(project_path)? {
        remote
            .text(&[
                "sh",
                "-c",
                SSH_READ_ARTIFACT,
                "openspec-artifact",
                change,
                "tasks.md",
                "active-only",
            ])
            .await?
    } else if let Some(wsl) = WslWorkspace::parse(project_path)? {
        wsl.text(&[
            "sh",
            "-c",
            SSH_READ_ARTIFACT,
            "openspec-artifact",
            change,
            "tasks.md",
            "active-only",
        ])
        .await?
    } else {
        let tasks_path = changes_dir(project_path).join(change).join("tasks.md");
        let resolved = resolve_inside_project(Path::new(project_path), &tasks_path)
            .map_err(|error| format!("Cannot read this change's tasks.md: {error}"))?
            .ok_or_else(|| "Cannot read this change's tasks.md: file not found".to_string())?;
        std::fs::read_to_string(resolved)
            .map_err(|error| format!("Cannot read this change's tasks.md: {error}"))?
    };
    let tasks = parse_tasks(&content);
    if !tasks.iter().any(|task| !task.checked) {
        return Err("This change has no unchecked numbered tasks to import".into());
    }
    let mut refs = std::collections::HashSet::new();
    if tasks
        .iter()
        .filter(|task| !task.checked)
        .any(|task| !refs.insert(task.number))
    {
        return Err("This change has duplicate unchecked task numbers".into());
    }

    // Keep retries and overlapping import clicks from creating duplicate issues.
    static IMPORT_GATE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _import = IMPORT_GATE.lock().await;
    let label = format!("openspec:{change}");
    let query = format!("label={label} OR spec=\"openspec/changes/{change}/tasks.md#*\"");
    let raw = source
        .run_cli(&["query", &query, "--all", "--limit", "0", "--json"])
        .await?;
    let issues: Vec<Value> = serde_json::from_str::<Option<Vec<Value>>>(&raw)
        .map_err(|error| format!("Cannot read the existing import: {error}"))?
        .unwrap_or_default();

    let plan = plan_import(change, &tasks, &issues);
    let mut epic_id = plan.epic.as_ref().map(|epic| epic.id.clone());
    let mut created = 0;

    if !plan.create.is_empty() {
        let workspace = crate::commands::external::derive_workspace_context(project_path).await?;
        let labels = format!(
            "{label},{},{},{}",
            workspace.label_branch, workspace.label_worktree, workspace.label_repo
        );
        let parent_id = match epic_id {
            Some(ref id) if !id.is_empty() => id.clone(),
            _ => {
                let title = format!("OpenSpec: {change}");
                let metadata =
                    serde_json::json!({"openspec_change": change, "local_key": "epic"}).to_string();
                let created_epic = source
                    .run_cli(&[
                        "create",
                        "--type",
                        "epic",
                        "--title",
                        &title,
                        "--labels",
                        &labels,
                        "--metadata",
                        &metadata,
                        "--json",
                    ])
                    .await?;
                let issue: Value = serde_json::from_str(&created_epic)
                    .map_err(|error| format!("Cannot read the created epic: {error}"))?;
                let id = string_field(&issue, "id");
                if id.is_empty() {
                    return Err("Beads did not return an ID for the import epic".into());
                }
                epic_id = Some(id.clone());
                id
            }
        };

        for task in &plan.create {
            let metadata = serde_json::json!({
                "openspec_change": change,
                "task_ref": task.number,
                "local_key": format!("task-{}", task.number.replace('.', "-")),
            })
            .to_string();
            source
                .run_cli(&[
                    "create",
                    "--type",
                    "task",
                    "--title",
                    &task.title,
                    "--parent",
                    &parent_id,
                    "--spec-id",
                    &task.spec_id,
                    "--labels",
                    &labels,
                    "--metadata",
                    &metadata,
                    "--json",
                ])
                .await?;
            created += 1;
        }
    }

    let mut stdout = match &epic_id {
        Some(id) if !id.is_empty() => format!("Created {created} tasks under {id}."),
        _ => format!("Created {created} tasks."),
    };
    if !plan.held.is_empty() {
        stdout.push_str("\nHeld (needs review):");
        for diff in &plan.held {
            let task_label = diff.task.as_deref().unwrap_or("unknown task");
            let ids = diff.issue_ids.join(", ");
            stdout.push_str(&format!("\n- {task_label} ({ids})"));
        }
    }

    Ok(CommandOutput {
        stdout,
        stderr: String::new(),
        exit_code: 0,
    })
}

// ── Checkbox sync ─────────────────────────────────────────────────────────────

/// Reconcile every active OpenSpec change's `tasks.md` against Beads issue status.
///
/// Ticks tasks whose linked Beads issues are all closed. Never removes an existing
/// tick; disagreements are reported in `SyncReport::differences`.
/// This function never returns an error — failures are collected in `SyncReport::errors`.
pub async fn reconcile_tasks_checkboxes(
    project_path: &str,
    source: &BeadsDataSource,
) -> SyncReport {
    if project_path.starts_with("ssh://") {
        return empty_sync_report();
    }
    let wsl = WslWorkspace::parse(project_path).ok().flatten();
    let change_slugs = if let Some(wsl) = wsl.as_ref() {
        wsl_active_change_slugs(wsl).await
    } else {
        active_change_slugs(project_path)
    };
    if change_slugs.is_empty() {
        return empty_sync_report();
    }
    match source.snapshot().await {
        Ok(snapshot) => {
            let by_change = beads_by_change_from_snapshot(&snapshot);
            if let Some(wsl) = wsl.as_ref() {
                reconcile_wsl_changes_with_beads(wsl, &change_slugs, &by_change).await
            } else {
                reconcile_changes_with_beads(project_path, &change_slugs, &by_change)
            }
        }
        Err(error) => {
            let mut report = empty_sync_report();
            report.errors.push(format!("bd list failed: {error}"));
            report
        }
    }
}

/// Reconcile checkboxes using an already-loaded snapshot, optionally limiting the
/// scan to a specific set of affected change slugs.
pub(crate) async fn reconcile_tasks_checkboxes_from_snapshot(
    project_path: &str,
    snapshot: &IssueSnapshot,
    only_changes: Option<&std::collections::HashSet<String>>,
) -> SyncReport {
    if project_path.starts_with("ssh://") {
        return empty_sync_report();
    }
    let wsl = WslWorkspace::parse(project_path).ok().flatten();
    let mut change_slugs = if let Some(wsl) = wsl.as_ref() {
        wsl_active_change_slugs(wsl).await
    } else {
        active_change_slugs(project_path)
    };
    if let Some(only) = only_changes {
        change_slugs.retain(|slug| only.contains(slug));
    }
    if change_slugs.is_empty() {
        return empty_sync_report();
    }
    let by_change = beads_by_change_from_snapshot(snapshot);
    if let Some(wsl) = wsl.as_ref() {
        reconcile_wsl_changes_with_beads(wsl, &change_slugs, &by_change).await
    } else {
        reconcile_changes_with_beads(project_path, &change_slugs, &by_change)
    }
}

async fn wsl_active_change_slugs(wsl: &WslWorkspace) -> Vec<String> {
    let Ok(manifest) = wsl.text(&["sh", "-c", SSH_CHANGE_MANIFEST]).await else {
        return Vec::new();
    };
    let Ok(changes) = parse_ssh_change_manifest(&manifest) else {
        return Vec::new();
    };
    let mut change_slugs: Vec<String> = changes
        .into_iter()
        .filter(|c| !c.is_archived && c.has_tasks)
        .map(|c| c.name)
        .collect();
    change_slugs.sort();
    change_slugs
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

async fn reconcile_wsl_changes_with_beads(
    wsl: &WslWorkspace,
    change_slugs: &[String],
    by_change: &std::collections::HashMap<String, Vec<Bead>>,
) -> SyncReport {
    let mut report = empty_sync_report();
    for change_id in change_slugs {
        report.changes_scanned = report.changes_scanned.saturating_add(1);
        if validate_change_id(change_id).is_err() {
            continue;
        }
        let beads = by_change.get(change_id).map(Vec::as_slice).unwrap_or(&[]);
        let content = match wsl
            .text(&[
                "sh",
                "-c",
                SSH_READ_ARTIFACT,
                "openspec-artifact",
                change_id,
                "tasks.md",
                "active-only",
            ])
            .await
        {
            Ok(c) => c,
            Err(_) => continue,
        };
        let tasks = parse_tasks(&content);
        let plan = plan_sync(change_id, &tasks, beads);
        if plan.ticks.is_empty() {
            report.lines_already_correct = report
                .lines_already_correct
                .saturating_add(plan.already_correct);
            report.issues_unmatched = report.issues_unmatched.saturating_add(plan.unmatched);
            report.differences.extend(plan.differences);
            continue;
        }
        let updated = match String::from_utf8(tick(&content, &plan.ticks)) {
            Ok(text) => text,
            Err(error) => {
                report
                    .errors
                    .push(format!("{change_id}/tasks.md: invalid UTF-8: {error}"));
                continue;
            }
        };
        let rel = format!("openspec/changes/{change_id}/tasks.md");
        match wsl.write_relative_file_atomic(&rel, &updated).await {
            Ok(()) => {
                report.lines_flipped = report
                    .lines_flipped
                    .saturating_add(u32::try_from(plan.ticks.len()).unwrap_or(u32::MAX));
                report.lines_already_correct = report
                    .lines_already_correct
                    .saturating_add(plan.already_correct);
                report.issues_unmatched = report.issues_unmatched.saturating_add(plan.unmatched);
                report.differences.extend(plan.differences);
            }
            Err(error) => {
                report
                    .errors
                    .push(format!("{change_id}/tasks.md: write failed: {error}"));
            }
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
    let project_root = Path::new(project_path);
    let base = changes_dir(project_path);

    for change_id in change_slugs {
        report.changes_scanned = report.changes_scanned.saturating_add(1);
        let beads = by_change.get(change_id).map(Vec::as_slice).unwrap_or(&[]);
        let tasks_path = base.join(change_id).join("tasks.md");

        for attempt in 0..2 {
            let resolved = match resolve_inside_project(project_root, &tasks_path) {
                Ok(Some(path)) => path,
                Ok(None) => break,
                Err(error) => {
                    report.errors.push(format!("{change_id}/tasks.md: {error}"));
                    break;
                }
            };
            let before = match std::fs::read(&resolved) {
                Ok(bytes) => bytes,
                Err(error) => {
                    report
                        .errors
                        .push(format!("{change_id}/tasks.md: read failed: {error}"));
                    break;
                }
            };
            let content = match String::from_utf8(before.clone()) {
                Ok(text) => text,
                Err(error) => {
                    report
                        .errors
                        .push(format!("{change_id}/tasks.md: invalid UTF-8: {error}"));
                    break;
                }
            };

            let tasks = parse_tasks(&content);
            let plan = plan_sync(change_id, &tasks, beads);
            if plan.ticks.is_empty() {
                report.lines_already_correct = report
                    .lines_already_correct
                    .saturating_add(plan.already_correct);
                report.issues_unmatched = report.issues_unmatched.saturating_add(plan.unmatched);
                report.differences.extend(plan.differences);
                break;
            }

            let updated = tick(&content, &plan.ticks);
            match replace_if_unchanged(project_root, &tasks_path, &before, &updated) {
                Ok(WriteOutcome::Written) => {
                    report.lines_flipped = report
                        .lines_flipped
                        .saturating_add(u32::try_from(plan.ticks.len()).unwrap_or(u32::MAX));
                    report.lines_already_correct = report
                        .lines_already_correct
                        .saturating_add(plan.already_correct);
                    report.issues_unmatched =
                        report.issues_unmatched.saturating_add(plan.unmatched);
                    report.differences.extend(plan.differences);
                    break;
                }
                Ok(WriteOutcome::ChangedSinceRead) if attempt == 0 => continue,
                Ok(WriteOutcome::ChangedSinceRead) => {
                    report.errors.push(format!(
                        "{change_id}/tasks.md: changed while syncing; write skipped"
                    ));
                    break;
                }
                Err(error) => {
                    report.errors.push(format!("{change_id}/tasks.md: {error}"));
                    break;
                }
            }
        }
    }

    report
}

/// Where `tasks.md` of one change and Beads disagree. Reads only: unlike a sync
/// it ticks nothing, so it also works for SSH projects.
async fn plan_differences(
    project_path: &str,
    change: &str,
    snapshot: &IssueSnapshot,
) -> Result<Vec<TaskDifference>, String> {
    check_change_name(change)?;
    let content =
        read_change_artifact(project_path.into(), change.into(), "tasks.md".into()).await?;
    let by_change = beads_by_change_from_snapshot(snapshot);
    let beads = by_change.get(change).map(Vec::as_slice).unwrap_or(&[]);
    Ok(plan_sync(change, &parse_tasks(&content), beads).differences)
}

/// The tasks of a change that Beads sees differently, for a person to settle.
#[tauri::command]
#[specta::specta]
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

/// Manually trigger `tasks.md` checkbox reconciliation for all active OpenSpec changes.
#[tauri::command]
#[specta::specta]
pub async fn reconcile_openspec_checkboxes(
    project_path: String,
    _settings: tauri::State<'_, Arc<Mutex<AppSettings>>>,
    _server_registry: tauri::State<'_, Arc<DoltServerRegistry>>,
    registry: tauri::State<'_, Arc<ProjectRegistry>>,
) -> Result<SyncReport, String> {
    if SshWorkspace::parse(&project_path)?.is_some() {
        return Err("Remote OpenSpec artifacts are read-only in BeadSpec".into());
    }
    if registry.is_open_without_beads(&project_path).await {
        return Err("Beads is not initialized in this workspace.".into());
    }
    let source = registry.get(&project_path).await?;
    Ok(reconcile_tasks_checkboxes(&project_path, &source).await)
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
        let import = import_open_spec_tasks(&source, change).await.unwrap();
        assert!(import.stdout.starts_with("Created 4 tasks"));
        assert!(import_open_spec_tasks(&source, change)
            .await
            .unwrap()
            .stdout
            .starts_with("Created 0 tasks"));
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

    #[test]
    fn remote_manifest_preserves_active_and_archived_artifacts() {
        let manifest = [
            "openspec/changes/archive",
            "2026-01-02-alpha",
            "tasks.md",
            "16",
            "openspec/changes",
            "alpha",
            "",
            "",
            "openspec/changes",
            "alpha",
            "proposal.md",
            "29",
            "openspec/changes",
            "alpha",
            "design.md",
            "15",
            "openspec/changes",
            "alpha",
            "specs/capability",
            "",
            "",
        ]
        .join("\0");
        let changes = parse_ssh_change_manifest(&manifest).unwrap();
        assert_eq!(changes.len(), 2);
        assert!(!changes[0].is_archived);
        assert!(changes[0].has_proposal);
        assert!(changes[0].has_design);
        assert_eq!(changes[0].last_modified.as_deref(), Some("29"));
        assert_eq!(changes[0].specs, ["capability"]);
        assert!(changes[1].is_archived);
        assert!(changes[1].has_tasks);
        assert_eq!(changes[1].slug, "alpha");
        assert!(parse_ssh_change_manifest("broken\0").is_err());
    }

    #[test]
    fn ssh_artifacts_cannot_escape_the_change() {
        assert!(check_remote_artifact("2026-01-02-alpha", "specs/beta/spec.md").is_ok());
        assert!(check_remote_artifact("../alpha", "tasks.md").is_err());
        assert!(check_remote_artifact("alpha", "../tasks.md").is_err());
        assert!(check_remote_artifact("alpha", "specs/../spec.md").is_err());
        assert!(check_remote_artifact("alpha", "specs/a/b/spec.md").is_err());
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

    /// Mirrors the slug extraction logic in `get_change_dependencies::rows_to_links`
    /// so we can unit-test it without spinning up a database.
    fn extract_slug(label: &str) -> Option<String> {
        let s = label.strip_prefix("openspec:")?;
        if s.is_empty() {
            None
        } else {
            Some(s.to_string())
        }
    }

    #[test]
    fn slug_extraction_normal() {
        assert_eq!(
            extract_slug("openspec:bd-formulas"),
            Some("bd-formulas".into())
        );
    }

    #[test]
    fn slug_extraction_inner_colon_preserved() {
        // `strip_prefix` only strips the literal `openspec:` once, so any
        // subsequent colons stay inside the slug.
        assert_eq!(extract_slug("openspec:foo:bar"), Some("foo:bar".into()));
    }

    #[test]
    fn slug_extraction_rejects_empty() {
        assert_eq!(extract_slug("openspec:"), None);
    }

    #[test]
    fn slug_extraction_rejects_non_openspec() {
        assert_eq!(extract_slug("branch:main"), None);
        assert_eq!(extract_slug("openspecX:foo"), None);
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
    #[tokio::test]
    async fn reconcile_tasks_checkboxes_failed_list_writes_nothing() {
        use std::os::unix::fs::PermissionsExt;

        let dir = tempfile::tempdir().unwrap();
        let beads_dir = dir.path().join(".beads");
        let change_dir = dir.path().join("openspec/changes/add-greeting");
        std::fs::create_dir_all(&beads_dir).unwrap();
        std::fs::create_dir_all(&change_dir).unwrap();
        let tasks_path = change_dir.join("tasks.md");
        let original = b"- [ ] 1.1 First\n- [x] 1.2 Second\n";
        std::fs::write(&tasks_path, original).unwrap();

        let fake_bd = dir.path().join("fake-bd.sh");
        let script = format!(
            "#!/bin/sh\n\
             case \" $* \" in\n\
               *' version'*) echo 'bd version 1.4.1' ;;\n\
               *' context '*) printf '{{\"beads_dir\":\"{}\",\"backend\":\"cli\",\"dolt_mode\":\"embedded\"}}\\n' ;;\n\
               *' list '*) echo 'database locked' >&2; exit 1 ;;\n\
               *) exit 1 ;;\n\
             esac\n",
            beads_dir.display()
        );
        std::fs::write(&fake_bd, script).unwrap();
        std::fs::set_permissions(&fake_bd, std::fs::Permissions::from_mode(0o755)).unwrap();

        let project = dir.path().to_str().unwrap();
        let source = BeadsDataSource::connect(project, fake_bd.to_str().unwrap(), "tester")
            .await
            .unwrap();
        let report = reconcile_tasks_checkboxes(project, &source).await;
        assert_eq!(report.lines_flipped, 0);
        assert_eq!(report.changes_scanned, 0);
        assert_eq!(report.errors.len(), 1);
        assert!(report.errors[0].contains("database locked"));
        assert_eq!(std::fs::read(&tasks_path).unwrap(), original);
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
        use std::os::unix::fs::PermissionsExt;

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
        std::fs::write(&fake_bd, script).unwrap();
        std::fs::set_permissions(&fake_bd, std::fs::Permissions::from_mode(0o755)).unwrap();

        let project = dir.path().to_str().unwrap();
        let source = BeadsDataSource::connect(project, fake_bd.to_str().unwrap(), "tester")
            .await
            .unwrap();
        let err = import_open_spec_tasks(&source, "add-greeting")
            .await
            .unwrap_err();
        assert!(err.contains("outside project directory"), "{err}");
    }

    #[test]
    fn resolve_openspec_program_prefers_non_empty_setting() {
        assert_eq!(
            resolve_openspec_program("/custom/bin/openspec"),
            PathBuf::from("/custom/bin/openspec")
        );
        assert_eq!(
            resolve_openspec_program("  /custom/bin/openspec  "),
            PathBuf::from("/custom/bin/openspec")
        );
        let fallback = resolve_openspec_program("   ");
        assert!(
            fallback
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.starts_with("openspec")),
            "unexpected fallback path: {fallback:?}"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn validate_open_spec_honors_custom_binary_path() {
        use std::os::unix::fs::PermissionsExt;

        let dir = tempfile::tempdir().unwrap();
        let fake_openspec = dir.path().join("custom-openspec.sh");
        let marker = dir.path().join("invoked-args");
        let script = format!(
            "#!/bin/sh\n\
             printf '%s\\n' \"$*\" > '{}'\n\
             printf '{{\"items\":[{{\"valid\":true,\"issues\":[]}}]}}\\n'\n",
            marker.display()
        );
        std::fs::write(&fake_openspec, script).unwrap();
        std::fs::set_permissions(&fake_openspec, std::fs::Permissions::from_mode(0o755)).unwrap();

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
}

#[cfg(all(test, unix))]
#[path = "openspec/fake_bd_tests.rs"]
mod fake_bd_tests;

/// Commands for browsing and interacting with OpenSpec change artifacts.
///
/// All paths are resolved relative to the project root stored in `project_path`.
use std::path::Path;
use std::sync::{Arc, Mutex};

use crate::bd::api::BeadsDataSource;
use crate::commands::external::CommandOutput;
use crate::commands::read::{issue_labels, string_field};
use crate::db::dolt_server::DoltServerRegistry;
use crate::db::pool::ProjectRegistry;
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
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ChangeDepLink {
    pub slug: String,
    pub epic_id: String,
}

/// Upstream and downstream inter-change dependency lists for a single change.
/// `upstream` = changes this one is blocked by; `downstream` = changes that
/// depend on this one.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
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
    let source = registry.get(&project_path).await.map_err(|_| {
        format!("Project not connected — call connect_project first for '{project_path}'")
    })?;
    Ok(change_beads_progress(
        &source.issues_for_change(&change_slug).await?,
        &change_slug,
    ))
}

fn change_beads_progress(issues: &[Value], change_slug: &str) -> ChangeBeadsProgress {
    let label = format!("openspec:{change_slug}");
    let mut progress = ChangeBeadsProgress {
        done: 0,
        total: 0,
        epic_id: None,
    };
    for issue in issues
        .iter()
        .filter(|v| v["status"] != "deleted" && issue_labels(v).contains(&label))
    {
        if issue["issue_type"] == "epic" || issue["issue_type"] == "feature" {
            if progress.epic_id.is_none() {
                progress.epic_id = Some(string_field(issue, "id"));
            }
        } else {
            progress.total = progress.total.saturating_add(1);
            if issue["status"] == "closed" {
                progress.done = progress.done.saturating_add(1);
            }
        }
    }
    progress
}

fn change_dependency_links(issues: &[Value], edges: &[Value], epic_id: &str) -> ChangeDependencies {
    let links = |upstream: bool| {
        let mut seen = std::collections::HashSet::new();
        let mut links = Vec::new();
        for edge in edges {
            let (anchor, other) = if upstream {
                ("issue_id", "depends_on_id")
            } else {
                ("depends_on_id", "issue_id")
            };
            if edge[anchor] != epic_id {
                continue;
            }
            let Some(id) = edge[other].as_str() else {
                continue;
            };
            if id == epic_id || seen.contains(id) {
                continue;
            }
            let Some(issue) = issues.iter().find(|v| {
                v["id"] == id
                    && v["status"] != "deleted"
                    && (v["issue_type"] == "epic" || v["issue_type"] == "feature")
            }) else {
                continue;
            };
            let slug = issue_labels(issue).into_iter().find_map(|label| {
                label
                    .strip_prefix("openspec:")
                    .filter(|slug| !slug.is_empty())
                    .map(ToOwned::to_owned)
            });
            if let Some(slug) = slug {
                seen.insert(id.to_string());
                links.push(ChangeDepLink {
                    slug,
                    epic_id: id.to_string(),
                });
            }
        }
        links
    };
    ChangeDependencies {
        upstream: links(true),
        downstream: links(false),
    }
}

/// Resolve direct upstream and downstream OpenSpec epics from raw Beads edges.
#[tauri::command]
#[specta::specta]
pub async fn get_change_dependencies(
    project_path: String,
    change_slug: String,
    registry: tauri::State<'_, Arc<ProjectRegistry>>,
) -> Result<ChangeDependencies, String> {
    let source = registry.get(&project_path).await.map_err(|_| {
        format!("Project not connected — call connect_project first for '{project_path}'")
    })?;
    let issues = source.list_issues().await?;
    let Some(epic_id) = change_beads_progress(&issues, &change_slug).epic_id else {
        return Ok(ChangeDependencies {
            upstream: vec![],
            downstream: vec![],
        });
    };
    let ids = issues
        .iter()
        .filter_map(|v| v["id"].as_str().map(ToOwned::to_owned))
        .collect::<Vec<_>>();
    Ok(change_dependency_links(
        &issues,
        &source.dependencies(&ids).await?,
        &epic_id,
    ))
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
#[specta::specta]
pub async fn run_openspec_validate(
    project_path: String,
    change: String,
    _settings: tauri::State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<ValidationResult, String> {
    validate_open_spec(&project_path, &change).await
}

async fn validate_open_spec(project_path: &str, change: &str) -> Result<ValidationResult, String> {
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
        crate::commands::external::run_subprocess(
            Path::new("openspec"),
            &args.map(str::to_owned),
            project_path,
        )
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
    let source = registry.get(&project_path).await?;
    import_open_spec_tasks(&source, &change).await
}

async fn import_open_spec_tasks(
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
        std::fs::read_to_string(changes_dir(project_path).join(change).join("tasks.md"))
            .map_err(|error| format!("Cannot read this change's tasks.md: {error}"))?
    };
    let tasks = content
        .lines()
        .filter_map(|line| {
            let title = line.trim_start().strip_prefix("- [ ] ")?;
            Some((extract_task_num(title)?, title.trim_end()))
        })
        .collect::<Vec<_>>();
    if tasks.is_empty() {
        return Err("This change has no unchecked numbered tasks to import".into());
    }
    let mut refs = std::collections::HashSet::new();
    if tasks.iter().any(|(task_ref, _)| !refs.insert(task_ref)) {
        return Err("This change has duplicate unchecked task numbers".into());
    }

    // Keep retries and overlapping import clicks from creating duplicate issues.
    static IMPORT_GATE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _import = IMPORT_GATE.lock().await;
    let label = format!("openspec:{change}");
    let query = format!("label={label}");
    let issues: Vec<Value> = serde_json::from_str(
        &source
            .run_cli(&["query", &query, "--limit", "0", "--json"])
            .await?,
    )
    .map_err(|error| format!("Cannot read the existing import: {error}"))?;
    let workspace = crate::commands::external::derive_workspace_context(project_path).await?;
    let labels = format!(
        "{label},{},{},{}",
        workspace.label_branch, workspace.label_worktree, workspace.label_repo
    );
    let epic = issues
        .iter()
        .find(|issue| issue["issue_type"] == "epic" && issue["status"] != "deleted");
    let epic_id = if let Some(epic) = epic {
        string_field(epic, "id")
    } else {
        let title = format!("OpenSpec: {change}");
        let metadata =
            serde_json::json!({"openspec_change": change, "local_key": "epic"}).to_string();
        let created = source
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
        let issue: Value = serde_json::from_str(&created)
            .map_err(|error| format!("Cannot read the created epic: {error}"))?;
        string_field(&issue, "id")
    };
    if epic_id.is_empty() {
        return Err("Beads did not return an ID for the import epic".into());
    }

    let mut created = 0;
    for (task_ref, title) in tasks {
        if issues.iter().any(|issue| {
            issue["status"] != "deleted"
                && (issue["metadata"]["task_ref"].as_str() == Some(task_ref.as_str())
                    || extract_task_num(&string_field(issue, "title")).as_ref() == Some(&task_ref))
        }) {
            continue;
        }
        let metadata = serde_json::json!({
            "openspec_change": change,
            "task_ref": task_ref,
            "local_key": format!("task-{}", task_ref.replace('.', "-")),
        })
        .to_string();
        source
            .run_cli(&[
                "create",
                "--type",
                "task",
                "--title",
                title,
                "--parent",
                &epic_id,
                "--labels",
                &labels,
                "--metadata",
                &metadata,
                "--json",
            ])
            .await?;
        created += 1;
    }

    Ok(CommandOutput {
        stdout: format!("Created {created} tasks under {epic_id}."),
        stderr: String::new(),
        exit_code: 0,
    })
}

// ── Checkbox sync ─────────────────────────────────────────────────────────────

/// Reconcile every active OpenSpec change's `tasks.md` against Beads issue status.
///
/// For each active change that has issues tagged `openspec:<change-id>`, flip the
/// matching `- [ ]`/`- [x]` checkbox to reflect the current bd status:
/// `closed → [x]`, anything else → `[ ]`.
/// Lines that have no backing bd issue are left unchanged.
/// This function never returns an error — failures are collected in `SyncReport::errors`.
fn reconcile_tasks_content(
    content: &str,
    status_map: &std::collections::HashMap<String, bool>,
    report: &mut SyncReport,
) -> Option<String> {
    let mut new_lines: Vec<String> = Vec::with_capacity(content.lines().count() + 1);
    let mut changed = false;

    for line in content.lines() {
        if let Some((is_checked, num)) = parse_task_line(line) {
            if let Some(&is_closed) = status_map.get(&num) {
                if is_checked == is_closed {
                    report.lines_already_correct = report.lines_already_correct.saturating_add(1);
                    new_lines.push(line.to_string());
                } else {
                    // Splice the new marker in place.
                    let leading = line.len() - line.trim_start().len();
                    let marker_byte_pos = leading + 3;
                    let mut bytes = line.as_bytes().to_vec();
                    bytes[marker_byte_pos] = if is_closed { b'x' } else { b' ' };
                    new_lines.push(String::from_utf8(bytes).unwrap_or_else(|_| line.to_string()));
                    report.lines_flipped = report.lines_flipped.saturating_add(1);
                    changed = true;
                }
            } else {
                // No bd issue for this row — leave unchanged.
                new_lines.push(line.to_string());
            }
        } else {
            new_lines.push(line.to_string());
        }
    }

    if !changed {
        return None;
    }
    let mut new_content = new_lines.join("\n");
    if content.ends_with('\n') {
        new_content.push('\n');
    }
    Some(new_content)
}

pub async fn reconcile_tasks_checkboxes(
    project_path: &str,
    source: &BeadsDataSource,
) -> SyncReport {
    let mut report = SyncReport {
        changes_scanned: 0_u32,
        lines_flipped: 0_u32,
        lines_already_correct: 0_u32,
        issues_unmatched: 0_u32,
        errors: vec![],
    };

    if project_path.starts_with("ssh://") {
        return report;
    }

    let wsl = WslWorkspace::parse(project_path).ok().flatten();
    let change_slugs: Vec<String> = if let Some(wsl) = wsl.as_ref() {
        let Ok(manifest) = wsl.text(&["sh", "-c", SSH_CHANGE_MANIFEST]).await else {
            return report;
        };
        let Ok(changes) = parse_ssh_change_manifest(&manifest) else {
            return report;
        };
        changes
            .into_iter()
            .filter(|c| !c.is_archived && c.has_tasks)
            .map(|c| c.name)
            .collect()
    } else {
        let base = changes_dir(project_path);
        match std::fs::read_dir(&base) {
            Err(_) => return report,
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
        }
    };

    let all_issues = match source.list_issues().await {
        Ok(issues) => issues,
        Err(error) => {
            report.errors.push(format!("bd list failed: {error}"));
            return report;
        }
    };
    let base = changes_dir(project_path);
    for change_id in &change_slugs {
        report.changes_scanned = report.changes_scanned.saturating_add(1);
        let label = format!("openspec:{change_id}");
        let issues: Vec<_> = all_issues
            .iter()
            .filter(|v| v["status"] != "deleted" && issue_labels(v).contains(&label))
            .collect();

        // Build task_num → is_closed map from issue titles.
        let mut status_map: std::collections::HashMap<String, bool> =
            std::collections::HashMap::new();
        for issue in &issues {
            let title = issue["title"].as_str().unwrap_or("");
            let status = issue["status"].as_str().unwrap_or("");
            if let Some(num) = extract_task_num(title) {
                status_map.insert(num, status == "closed");
            } else {
                report.issues_unmatched = report.issues_unmatched.saturating_add(1);
            }
        }

        if let Some(wsl) = wsl.as_ref() {
            if validate_change_id(change_id).is_err() {
                continue;
            }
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
            if let Some(new_content) = reconcile_tasks_content(&content, &status_map, &mut report) {
                let rel = format!("openspec/changes/{change_id}/tasks.md");
                if let Err(e) = wsl.write_relative_file_atomic(&rel, &new_content).await {
                    report
                        .errors
                        .push(format!("{change_id}/tasks.md: write failed: {e}"));
                }
            }
            continue;
        }

        // Read tasks.md; skip if missing (e.g. change was archived mid-session).
        let tasks_path = base.join(change_id).join("tasks.md");
        if !tasks_path.exists() {
            continue;
        }
        let content = match std::fs::read_to_string(&tasks_path) {
            Ok(c) => c,
            Err(e) => {
                report
                    .errors
                    .push(format!("{change_id}/tasks.md: read failed: {e}"));
                continue;
            }
        };

        if let Some(new_content) = reconcile_tasks_content(&content, &status_map, &mut report) {
            // Atomic-ish write: temp file + rename avoids writing a partial file into the watcher path.
            let tmp_path = base.join(change_id).join("tasks.md.tmp");
            if let Err(e) = std::fs::write(&tmp_path, &new_content) {
                report
                    .errors
                    .push(format!("{change_id}/tasks.md: write failed: {e}"));
            } else if let Err(e) = std::fs::rename(&tmp_path, &tasks_path) {
                report
                    .errors
                    .push(format!("{change_id}/tasks.md: rename failed: {e}"));
                let _ = std::fs::remove_file(&tmp_path);
            }
        }
    }

    report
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
    let source = registry.get(&project_path).await?;
    Ok(reconcile_tasks_checkboxes(&project_path, &source).await)
}

// ── Tests ─────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    #[ignore = "requires a disposable SSH host with Beads, OpenSpec, and a Gas City rig"]
    async fn ssh_city_rig_beads_and_openspec_round_trip() {
        let city = std::env::var("BEADSPEC_TEST_SSH_CITY").unwrap();
        let name = std::env::var("BEADSPEC_TEST_SSH_RIG").unwrap();
        let rigs = crate::commands::project::list_ssh_city_rigs(city)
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
                .filter(|issue| issue_labels(issue)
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
    fn beads_progress_counts_closed_and_gate_tasks_with_feature_epic() {
        let issues = serde_json::json!([
            {"id":"B-epic","issue_type":"feature","status":"closed","labels":["openspec:change"]},
            {"id":"B-done","issue_type":"task","status":"closed","labels":["openspec:change"]},
            {"id":"B-gate","issue_type":"gate","status":"open","labels":["openspec:change"]},
            {"id":"B-deleted","issue_type":"task","status":"deleted","labels":["openspec:change"]},
            {"id":"B-other","issue_type":"task","status":"closed","labels":["openspec:other"]}
        ]);
        let progress = change_beads_progress(issues.as_array().unwrap(), "change");
        assert_eq!(progress.done, 1);
        assert_eq!(progress.total, 2);
        assert_eq!(progress.epic_id.as_deref(), Some("B-epic"));
    }

    #[test]
    fn change_links_preserve_direction_dedup_and_skip_missing_nonchange_or_self_targets() {
        let issues = serde_json::json!([
            {"id":"B-center","issue_type":"epic","status":"open","labels":["openspec:center"]},
            {"id":"B-up","issue_type":"feature","status":"closed","labels":["openspec:up"]},
            {"id":"B-down","issue_type":"epic","status":"open","labels":["openspec:down"]},
            {"id":"B-task","issue_type":"task","status":"open","labels":["openspec:task"]}
        ]);
        let edges = serde_json::json!([
            {"issue_id":"B-center","depends_on_id":"B-up"},
            {"issue_id":"B-center","depends_on_id":"B-up"},
            {"issue_id":"B-down","depends_on_id":"B-center"},
            {"issue_id":"B-center","depends_on_id":"external:missing"},
            {"issue_id":"B-center","depends_on_id":"B-center"},
            {"issue_id":"B-center","depends_on_id":"B-task"}
        ]);
        let links = change_dependency_links(
            issues.as_array().unwrap(),
            edges.as_array().unwrap(),
            "B-center",
        );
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
}

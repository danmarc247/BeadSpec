//! Tauri command for the Progress Dashboard.
//!
//! Reads OpenSpec plans and the shared Beads `IssueSnapshot` independently so that a
//! failure in one source still returns the other with an explicit error banner.

use crate::commands::openspec::{list_changes, ChangeInfo};
use crate::db::pool::ProjectRegistry;
use crate::progress::{aggregate, checklist, ChecklistRead, ProgressOverview};
use crate::ssh::SshWorkspace;
use crate::wsl::WslWorkspace;
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use std::time::Instant;

/// Print all active `tasks.md` files in a single remote round-trip, NUL-delimited as
/// `<change_name>\0<content>\0`. Skips symlinks and missing files.
const SSH_READ_ALL_TASKS: &str = r#"
[ ! -L openspec ] && [ ! -L openspec/changes ] || exit 1
for dir in openspec/changes/*; do
    [ -d "$dir" ] && [ ! -L "$dir" ] || continue
    [ "$dir" != openspec/changes/archive ] || continue
    file="$dir/tasks.md"
    [ -f "$file" ] && [ ! -L "$file" ] || continue
    name=${dir##*/}
    printf '%s\000' "$name"
    cat "$file"
    printf '\000'
done
exit 0
"#;

fn parse_remote_tasks_bundle(bundle: &str) -> HashMap<String, ChecklistRead> {
    let mut map = HashMap::new();
    if bundle.is_empty() {
        return map;
    }
    let trimmed = bundle.strip_suffix('\0').unwrap_or(bundle);
    let mut parts = trimmed.split('\0');
    while let (Some(name), Some(content)) = (parts.next(), parts.next()) {
        if !name.is_empty() {
            map.insert(
                name.to_owned(),
                ChecklistRead::Counted(checklist::count(content)),
            );
        }
    }
    map
}

async fn read_checklists(
    project_path: &str,
    changes: &[ChangeInfo],
) -> HashMap<String, ChecklistRead> {
    let active_with_tasks: Vec<&ChangeInfo> = changes
        .iter()
        .filter(|c| !c.is_archived && c.has_tasks)
        .collect();
    if active_with_tasks.is_empty() {
        return HashMap::new();
    }

    if let Ok(Some(remote)) = SshWorkspace::parse(project_path) {
        return match remote.text(&["sh", "-c", SSH_READ_ALL_TASKS]).await {
            Ok(bundle) => parse_remote_tasks_bundle(&bundle),
            Err(_) => active_with_tasks
                .into_iter()
                .map(|c| (c.name.clone(), ChecklistRead::Unreadable))
                .collect(),
        };
    }

    if let Ok(Some(wsl)) = WslWorkspace::parse(project_path) {
        return match wsl.text(&["sh", "-c", SSH_READ_ALL_TASKS]).await {
            Ok(bundle) => parse_remote_tasks_bundle(&bundle),
            Err(_) => active_with_tasks
                .into_iter()
                .map(|c| (c.name.clone(), ChecklistRead::Unreadable))
                .collect(),
        };
    }

    let base = Path::new(project_path).join("openspec/changes");
    let mut map = HashMap::with_capacity(active_with_tasks.len());
    for change in active_with_tasks {
        let path = base.join(&change.name).join("tasks.md");
        let entry = match std::fs::read_to_string(&path) {
            Ok(content) => ChecklistRead::Counted(checklist::count(&content)),
            Err(_) => ChecklistRead::Unreadable,
        };
        map.insert(change.name.clone(), entry);
    }
    map
}

/// Return ready-made Progress Dashboard totals, per-day series, stuck causes, and
/// currently active items (`in_progress`/`hooked`) using the shared `IssueSnapshot`.
#[tauri::command]
#[specta::specta]
pub async fn get_progress_overview(
    project_path: String,
    day_starts: Vec<f64>,
    registry: tauri::State<'_, Arc<ProjectRegistry>>,
) -> Result<ProgressOverview, String> {
    let started = Instant::now();

    // Load OpenSpec plans independently from Beads so partial results still render.
    let (changes, plans_error) = match list_changes(project_path.clone()).await {
        Ok(list) => (list, None),
        Err(err) => (Vec::new(), Some(err)),
    };

    let checklists = if plans_error.is_none() {
        read_checklists(&project_path, &changes).await
    } else {
        HashMap::new()
    };

    // Load Beads issues from the shared IssueSnapshot (no extra bd call when warm).
    let (snapshot, items_error, transport) = match registry.get(&project_path).await {
        Ok(source) => {
            let transport_name = match source.status().await.read_transport {
                crate::bd::api::Transport::Http => "http".to_owned(),
                crate::bd::api::Transport::Cli => "cli".to_owned(),
            };
            match source.snapshot().await {
                Ok(snap) => (Some(snap), None, transport_name),
                Err(err) => (None, Some(err), transport_name),
            }
        }
        Err(_) => (
            None,
            Some(format!(
                "Project not connected — call connect_project first for '{project_path}'"
            )),
            "unknown".to_owned(),
        ),
    };

    let elapsed_ms = started.elapsed().as_millis().min(u32::MAX as u128) as u32;

    let (revision, rows) = match snapshot.as_ref() {
        Some(snap) => (snap.revision(), snap.rows().collect::<Vec<_>>()),
        None => (0, Vec::new()),
    };

    Ok(aggregate(
        &rows,
        &changes,
        &checklists,
        &day_starts,
        items_error,
        plans_error,
        revision,
        elapsed_ms,
        transport,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_remote_tasks_bundle() {
        let bundle = "plan-a\0- [x] One\n- [ ] Two\0plan-b\0* [X] Done\0";
        let parsed = parse_remote_tasks_bundle(bundle);
        assert_eq!(parsed.len(), 2);
        match parsed.get("plan-a") {
            Some(ChecklistRead::Counted(p)) => {
                assert_eq!(p.done, 1);
                assert_eq!(p.total, 2);
            }
            other => panic!("unexpected plan-a: {other:?}"),
        }
        match parsed.get("plan-b") {
            Some(ChecklistRead::Counted(p)) => {
                assert_eq!(p.done, 1);
                assert_eq!(p.total, 1);
            }
            other => panic!("unexpected plan-b: {other:?}"),
        }
    }
}

//! Tauri command for the Progress Dashboard.
//!
//! Reads OpenSpec plans and the shared Beads `IssueSnapshot` independently so that a
//! failure in one source still returns the other with an explicit error banner.

use crate::commands::openspec::{list_changes, ChangeInfo, ChangeProgress};
use crate::db::pool::ProjectRegistry;
use crate::openspec_tasks::{files::TASKS, resolve_inside_project};
use crate::progress::{aggregate, checklist, ChecklistRead, ProgressOverview};
use crate::ssh::SshWorkspace;
use crate::wsl::WslWorkspace;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

/// Print every active `tasks.md` and the given task files with other names in a single remote
/// round-trip, NUL-delimited as `OK\0<change>/<file>\0<content>\0` or `ERR\0<change>/<file>\0\0`.
/// Skips symlinks and strips any embedded NUL bytes inside file contents so a single
/// malformed file cannot desynchronize subsequent entries.
const SSH_READ_ALL_TASKS: &str = r#"
[ ! -L openspec ] && [ ! -L openspec/changes ] || exit 1
for dir in openspec/changes/*; do
    [ "$dir" != openspec/changes/archive ] || continue
    [ ! -f "$dir/tasks.md" ] || set -- "$@" "${dir#openspec/changes/}/tasks.md"
done
for name do
    file=openspec/changes/$name
    part=$file
    while [ "$part" != openspec/changes ] && [ ! -L "$part" ]; do part=${part%/*}; done
    [ "$part" = openspec/changes ] && [ -f "$file" ] || continue
    if [ -r "$file" ]; then
        printf 'OK\000%s\000' "$name"
        LC_ALL=C tr -d '\000' < "$file"
        printf '\000'
    else
        printf 'ERR\000%s\000\000' "$name"
    fi
done
exit 0
"#;

/// The task files of an active change.
struct TaskFiles {
    change: String,
    files: Vec<String>,
}

impl TaskFiles {
    /// Sums the files up. One that cannot be read makes the sum wrong.
    fn count(&self, mut read: impl FnMut(&str) -> Option<ChangeProgress>) -> ChecklistRead {
        let mut sum = ChangeProgress { done: 0, total: 0 };
        for file in &self.files {
            let Some(count) = read(file) else {
                return ChecklistRead::Unreadable;
            };
            sum.done += count.done;
            sum.total += count.total;
        }
        ChecklistRead::Counted(sum)
    }
}

fn is_safe_change_name(name: &str) -> bool {
    !name.is_empty()
        && name != "."
        && name != ".."
        && !name.contains(['/', '\\', '\0'])
        && !name.chars().any(char::is_control)
}

fn parse_remote_tasks_bundle_bytes(
    bundle: &[u8],
    expected: &[TaskFiles],
) -> HashMap<String, ChecklistRead> {
    let mut counts = HashMap::new();
    let trimmed = bundle.strip_suffix(&[0]).unwrap_or(bundle);
    let mut parts = trimmed.split(|&b| b == 0);
    while let (Some(status), Some(path), Some(content)) = (parts.next(), parts.next(), parts.next())
    {
        if let (b"OK", Ok(content)) = (status, std::str::from_utf8(content)) {
            counts.insert(path, checklist::count(content));
        }
    }
    // A file that was skipped remotely, such as a link, must surface as `Unreadable`.
    expected
        .iter()
        .map(|plan| {
            let read = |file: &str| {
                let path = format!("{}/{file}", plan.change);
                counts.get(path.as_bytes()).cloned()
            };
            (plan.change.clone(), plan.count(read))
        })
        .collect()
}

fn mark_all_unreadable(plans: &[TaskFiles]) -> HashMap<String, ChecklistRead> {
    plans
        .iter()
        .map(|plan| (plan.change.clone(), ChecklistRead::Unreadable))
        .collect()
}

fn read_local_checklists(
    project_root: &Path,
    plans: &[TaskFiles],
) -> HashMap<String, ChecklistRead> {
    let base = project_root.join("openspec").join("changes");
    let read = |plan: &TaskFiles, file: &str| {
        let path = base.join(&plan.change).join(file);
        let resolved = resolve_inside_project(project_root, &path).ok()??;
        let content = std::fs::read_to_string(resolved).ok()?;
        Some(checklist::count(&content))
    };
    plans
        .iter()
        .map(|plan| {
            let entry = if is_safe_change_name(&plan.change) {
                plan.count(|file| read(plan, file))
            } else {
                ChecklistRead::Unreadable
            };
            (plan.change.clone(), entry)
        })
        .collect()
}

async fn read_checklists(
    project_path: &str,
    changes: &[ChangeInfo],
) -> HashMap<String, ChecklistRead> {
    let plans: Vec<TaskFiles> = changes
        .iter()
        .filter(|c| !c.is_archived && c.has_tasks)
        .map(|c| TaskFiles {
            change: c.name.clone(),
            files: c.task_files.clone(),
        })
        .collect();
    if plans.is_empty() {
        return HashMap::new();
    }
    let Ok(folder) = crate::openspec_home::folder(project_path).await else {
        return mark_all_unreadable(&plans);
    };
    let project_path = folder.as_str();

    let others: Vec<String> = plans
        .iter()
        .flat_map(|plan| {
            let others = plan.files.iter().filter(|file| *file != TASKS);
            others.map(|file| format!("{}/{file}", plan.change))
        })
        .collect();
    let mut args = vec!["sh", "-c", SSH_READ_ALL_TASKS, "openspec-tasks"];
    args.extend(others.iter().map(String::as_str));
    let remote = if let Ok(Some(ssh)) = SshWorkspace::parse(project_path) {
        Some(ssh.run(&args).await)
    } else if let Ok(Some(wsl)) = WslWorkspace::parse(project_path) {
        Some(wsl.run(&args).await)
    } else {
        None
    };
    match remote {
        Some(Ok(output)) if output.exit_code == Some(0) => {
            parse_remote_tasks_bundle_bytes(&output.stdout, &plans)
        }
        Some(_) => mark_all_unreadable(&plans),
        None => {
            let (root, plans) = (PathBuf::from(project_path), Arc::new(plans));
            let read = Arc::clone(&plans);
            tokio::task::spawn_blocking(move || read_local_checklists(&root, &read))
                .await
                .unwrap_or_else(|_| mark_all_unreadable(&plans))
        }
    }
}

/// Return ready-made Progress Dashboard totals, a series per time slot, stuck causes, and
/// currently active items (`in_progress`/`hooked`) using the shared `IssueSnapshot`.
/// Without `include_plans` the OpenSpec folder is not read, and items are grouped by epic alone.
#[tauri::command]
pub async fn get_progress_overview(
    project_path: String,
    slot_starts: Vec<f64>,
    include_plans: bool,
    registry: tauri::State<'_, Arc<ProjectRegistry>>,
) -> Result<ProgressOverview, String> {
    load_progress(project_path, slot_starts, include_plans, &registry).await
}

pub(crate) async fn load_progress(
    project_path: String,
    slot_starts: Vec<f64>,
    include_plans: bool,
    registry: &ProjectRegistry,
) -> Result<ProgressOverview, String> {
    let started = Instant::now();

    // Load OpenSpec plans and the shared Beads IssueSnapshot concurrently so
    // partial results still render if either fails.
    let openspec_fut = async {
        if !include_plans {
            return (Vec::new(), None, HashMap::new());
        }
        match list_changes(project_path.clone()).await {
            Ok(list) => {
                let checklists = read_checklists(&project_path, &list).await;
                (list, None, checklists)
            }
            Err(err) => (Vec::new(), Some(err), HashMap::new()),
        }
    };

    // Load Beads issues from the shared IssueSnapshot (no extra bd call when warm).
    let beads_fut = async {
        match registry.get(&project_path).await {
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
            Err(_) if registry.is_open_without_beads(&project_path).await => {
                (None, None, "none".to_owned())
            }
            Err(_) => (
                None,
                Some(format!(
                    "Project not connected — call connect_project first for '{project_path}'"
                )),
                "unknown".to_owned(),
            ),
        }
    };

    let ((changes, plans_error, checklists), (snapshot, items_error, transport)) =
        tokio::join!(openspec_fut, beads_fut);

    let elapsed_ms = started.elapsed().as_millis().min(u32::MAX as u128) as u32;

    let (revision, rows) = match snapshot.as_ref() {
        Some(snap) => (snap.revision(), snap.rows().collect::<Vec<_>>()),
        None => (0, Vec::new()),
    };

    let mut overview = aggregate(
        &rows,
        &changes,
        &checklists,
        &slot_starts,
        items_error,
        plans_error,
        revision,
        elapsed_ms,
        transport,
    );
    if !include_plans {
        // Every plan label would count as unknown, only because the plans were not read.
        overview.notes.unknown_labels.clear();
    }
    Ok(overview)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plan(change: &str) -> TaskFiles {
        TaskFiles {
            change: change.into(),
            files: vec![TASKS.into()],
        }
    }

    #[tokio::test]
    async fn leaves_plans_out_when_openspec_is_off() {
        let project = tempfile::tempdir().unwrap();
        let change = project.path().join("openspec/changes/berth-plan");
        std::fs::create_dir_all(&change).unwrap();
        std::fs::write(change.join("proposal.md"), "# Berths\n").unwrap();
        std::fs::write(change.join("tasks.md"), "- [x] One\n- [ ] Two\n").unwrap();
        let path = project.path().to_string_lossy().into_owned();
        let registry = ProjectRegistry::new();
        registry.register_without_beads(&path).await.unwrap();

        let with_plans = load_progress(path.clone(), vec![], true, &registry)
            .await
            .unwrap();
        assert_eq!(with_plans.pieces.len(), 1);
        let without = load_progress(path, vec![], false, &registry).await.unwrap();
        assert!(without.pieces.is_empty());
        assert_eq!(without.plans_error, None);
        assert_eq!(without.items_error, None);
    }

    #[test]
    fn parses_remote_tasks_bundle_with_errors_and_invalid_utf8_isolation() {
        let mut bundle = Vec::new();
        bundle.extend_from_slice(b"OK\0plan-a/tasks.md\0- [x] One\n- [ ] Two\0");
        bundle.extend_from_slice(b"OK\0plan-bad-utf8/tasks.md\0\xff\xfe\0");
        bundle.extend_from_slice(b"ERR\0plan-unreadable/tasks.md\0\0");
        bundle.extend_from_slice(b"OK\0plan-b/tasks.md\0* [X] Done\0");
        let expected = vec![
            plan("plan-a"),
            plan("plan-bad-utf8"),
            plan("plan-unreadable"),
            plan("plan-b"),
            plan("plan-skipped-symlink"),
        ];

        let parsed = parse_remote_tasks_bundle_bytes(&bundle, &expected);
        assert_eq!(parsed.len(), 5);
        match parsed.get("plan-a") {
            Some(ChecklistRead::Counted(p)) => {
                assert_eq!(p.done, 1);
                assert_eq!(p.total, 2);
            }
            other => panic!("unexpected plan-a: {other:?}"),
        }
        assert!(matches!(
            parsed.get("plan-bad-utf8"),
            Some(ChecklistRead::Unreadable)
        ));
        assert!(matches!(
            parsed.get("plan-unreadable"),
            Some(ChecklistRead::Unreadable)
        ));
        assert!(matches!(
            parsed.get("plan-skipped-symlink"),
            Some(ChecklistRead::Unreadable)
        ));
        match parsed.get("plan-b") {
            Some(ChecklistRead::Counted(p)) => {
                assert_eq!(p.done, 1);
                assert_eq!(p.total, 1);
            }
            other => panic!("unexpected plan-b: {other:?}"),
        }
    }

    #[test]
    fn a_plan_with_several_task_files_counts_all_of_them() {
        let work = || TaskFiles {
            change: "berths".into(),
            files: vec!["work/a.md".into(), "work/b.md".into()],
        };
        let temp = tempfile::tempdir().unwrap();
        let folder = temp.path().join("openspec/changes/berths/work");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("a.md"), "- [x] One\n").unwrap();
        let local = || read_local_checklists(temp.path(), &[work()]).remove("berths");
        assert!(matches!(local(), Some(ChecklistRead::Unreadable)));
        std::fs::write(folder.join("b.md"), "- [ ] Two\n- [ ] Three\n").unwrap();
        assert!(matches!(local(), Some(ChecklistRead::Counted(p)) if (p.done, p.total) == (1, 3)));

        let bundle = b"OK\0berths/work/a.md\0- [x] One\0OK\0berths/tasks.md\0- [x] Other\0";
        let one = parse_remote_tasks_bundle_bytes(bundle, &[work()]);
        assert!(matches!(one["berths"], ChecklistRead::Unreadable));
        let bundle = [&bundle[..], b"OK\0berths/work/b.md\0- [ ] Two\0"].concat();
        let both = parse_remote_tasks_bundle_bytes(&bundle, &[work()]);
        assert!(
            matches!(&both["berths"], ChecklistRead::Counted(p) if (p.done, p.total) == (1, 2))
        );
    }

    #[test]
    fn local_checklist_reader_rejects_traversal_names() {
        let temp = tempfile::tempdir().unwrap();
        let changes = temp.path().join("openspec").join("changes");
        std::fs::create_dir_all(changes.join("good")).unwrap();
        std::fs::write(changes.join("good").join("tasks.md"), "- [x] Ok\n").unwrap();
        std::fs::write(temp.path().join("tasks.md"), "- [x] Escaped\n").unwrap();

        let map = read_local_checklists(temp.path(), &[plan("good"), plan("../.."), plan("a/b")]);
        assert!(matches!(
            map.get("good"),
            Some(ChecklistRead::Counted(p)) if p.done == 1 && p.total == 1
        ));
        assert!(matches!(map.get("../.."), Some(ChecklistRead::Unreadable)));
        assert!(matches!(map.get("a/b"), Some(ChecklistRead::Unreadable)));
    }

    #[cfg(unix)]
    #[test]
    fn local_checklist_reader_refuses_symlinks_outside_project() {
        use std::os::unix::fs::symlink;

        let outside = tempfile::tempdir().unwrap();
        let secret = outside.path().join("secret.md");
        std::fs::write(&secret, "- [x] Secret\n").unwrap();

        let project = tempfile::tempdir().unwrap();
        let escaped_dir = project
            .path()
            .join("openspec")
            .join("changes")
            .join("escaped");
        std::fs::create_dir_all(&escaped_dir).unwrap();
        symlink(&secret, escaped_dir.join("tasks.md")).unwrap();

        let map = read_local_checklists(project.path(), &[plan("escaped")]);
        assert!(matches!(
            map.get("escaped"),
            Some(ChecklistRead::Unreadable)
        ));
    }

    #[cfg(unix)]
    #[test]
    fn remote_shell_script_blocks_injection_nul_bytes_and_symlinks() {
        use std::os::unix::fs::symlink;

        let outside = tempfile::tempdir().unwrap();
        let secret = outside.path().join("outside.md");
        std::fs::write(&secret, "- [x] Leaked\n").unwrap();

        let project = tempfile::tempdir().unwrap();
        let changes = project.path().join("openspec").join("changes");

        // 1. Malicious directory name that would execute if unquoted
        let evil_name = "$(touch pwned); 'evil' -n";
        std::fs::create_dir_all(changes.join(evil_name)).unwrap();
        std::fs::write(changes.join(evil_name).join("tasks.md"), "- [x] Safe\n").unwrap();

        // 2. File containing embedded NUL bytes
        std::fs::create_dir_all(changes.join("has-nul")).unwrap();
        std::fs::write(
            changes.join("has-nul").join("tasks.md"),
            b"- [x] First\0\n- [ ] Second\n",
        )
        .unwrap();

        // 3. Subsequent normal change (must NOT be desynchronized by has-nul!)
        std::fs::create_dir_all(changes.join("zzz-after")).unwrap();
        std::fs::write(
            changes.join("zzz-after").join("tasks.md"),
            "- [x] After\n- [x] Both\n",
        )
        .unwrap();

        // 4. Symlinked tasks.md pointing outside project
        std::fs::create_dir_all(changes.join("sym-escape")).unwrap();
        symlink(&secret, changes.join("sym-escape").join("tasks.md")).unwrap();

        let output = std::process::Command::new("sh")
            .args(["-c", SSH_READ_ALL_TASKS])
            .current_dir(project.path())
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "stderr: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        assert!(
            !project.path().join("pwned").exists(),
            "command injection occurred!"
        );

        let expected = vec![
            plan(evil_name),
            plan("has-nul"),
            plan("zzz-after"),
            plan("sym-escape"),
        ];
        let parsed = parse_remote_tasks_bundle_bytes(&output.stdout, &expected);
        assert!(matches!(
            parsed.get(evil_name),
            Some(ChecklistRead::Counted(p)) if p.done == 1 && p.total == 1
        ));
        assert!(matches!(
            parsed.get("has-nul"),
            Some(ChecklistRead::Counted(p)) if p.done == 1 && p.total == 2
        ));
        assert!(matches!(
            parsed.get("zzz-after"),
            Some(ChecklistRead::Counted(p)) if p.done == 2 && p.total == 2
        ));
        assert!(matches!(
            parsed.get("sym-escape"),
            Some(ChecklistRead::Unreadable)
        ));
    }
}

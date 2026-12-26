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
    std::os::unix::fs::symlink(base.join("alpha/tasks.md"), base.join("linked/tasks.md")).unwrap();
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
    let report = reconcile_tasks_checkboxes_from_snapshot(&address, &snapshot, Some(&only)).await;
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
    let on_disk = || std::fs::read_to_string(&tasks_path).unwrap();

    let programs = tempfile::tempdir().unwrap();
    let address = test_host::address(programs.path(), dir.path());
    let remote = RemoteFolder::parse(&address).unwrap().unwrap();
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
    let texts = || HashMap::from([("alpha/tasks.md".into(), on_disk())]);
    let beads = &by_change["alpha"];
    sync_remote_change(&remote, &change, &texts(), beads, &mut report, || {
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
    let err = sync_remote_change(
        &remote,
        &change,
        &texts(),
        beads,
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
    .map_err(String::from)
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

/// Six plans with an open task each. Issues of the first `linked` are closed.
#[cfg(unix)]
fn six_plans(linked: usize) -> (tempfile::TempDir, IssueSnapshot) {
    let dir = tempfile::tempdir().unwrap();
    for number in 1..=6 {
        let plan = dir.path().join(format!("openspec/changes/plan-{number}"));
        std::fs::create_dir_all(&plan).unwrap();
        std::fs::write(plan.join("tasks.md"), "- [ ] 1.1 First\n").unwrap();
    }
    let issues: Vec<Value> = (1..=linked)
        .map(|number| {
            serde_json::json!({"id": format!("b-{number}"), "title": "1.1 First",
                "status": "closed", "issue_type": "task",
                "labels": [format!("openspec:plan-{number}")]})
        })
        .collect();
    (dir, IssueSnapshot::from_values(&issues))
}

#[cfg(unix)]
#[tokio::test]
async fn a_host_is_asked_once_for_all_task_files_with_issues() {
    use crate::commands::spec_review::remote::test_host;
    let (dir, snapshot) = six_plans(3);
    let programs = tempfile::tempdir().unwrap();
    test_host::log_scripts(programs.path());
    let address = test_host::address(programs.path(), dir.path());

    let nothing = IssueSnapshot::from_values(&[]);
    let report = reconcile_tasks_checkboxes_from_snapshot(&address, &nothing, None).await;
    assert_eq!(report.errors, Vec::<String>::new());
    assert!(test_host::scripts(programs.path()).is_empty());

    let report = reconcile_tasks_checkboxes_from_snapshot(&address, &snapshot, None).await;
    assert_eq!(report.errors, Vec::<String>::new());
    assert_eq!((report.changes_scanned, report.lines_flipped), (3, 3));
    assert_eq!(
        test_host::scripts(programs.path()),
        ["home", "list", "tasks", "write", "write", "write"]
    );
    // Now everything agrees, also when only one plan is asked for.
    let one = std::collections::HashSet::from(["plan-2".to_owned()]);
    let report = reconcile_tasks_checkboxes_from_snapshot(&address, &snapshot, Some(&one)).await;
    assert_eq!(
        (report.changes_scanned, report.lines_already_correct),
        (1, 1)
    );
    assert_eq!(test_host::scripts(programs.path())[6..], ["list", "tasks"]);
}

#[cfg(unix)]
#[tokio::test]
async fn a_host_that_is_gone_is_not_asked_for_every_plan() {
    use crate::commands::spec_review::remote::test_host;
    let (dir, snapshot) = six_plans(6);
    let programs = tempfile::tempdir().unwrap();
    test_host::log_scripts(programs.path());
    let address = test_host::address(programs.path(), dir.path());
    std::fs::write(programs.path().join("write.down"), "").unwrap();
    let report = reconcile_tasks_checkboxes_from_snapshot(&address, &snapshot, None).await;
    assert_eq!(report.errors.len(), 1, "{:?}", report.errors);
    let scripts = test_host::scripts(programs.path());
    assert_eq!(scripts, ["home", "list", "tasks", "write"]);
}

#[cfg(unix)]
#[tokio::test]
async fn a_task_file_that_cannot_be_read_there_is_reported() {
    use crate::commands::spec_review::remote::test_host;
    let (dir, snapshot) = six_plans(2);
    let programs = tempfile::tempdir().unwrap();
    let address = test_host::address(programs.path(), dir.path());
    let file = dir.path().join("openspec/changes/plan-1/tasks.md");
    std::fs::write(&file, b"- [ ] 1.1 First \xff\n").unwrap();
    let report = reconcile_tasks_checkboxes_from_snapshot(&address, &snapshot, None).await;
    assert_eq!(report.lines_flipped, 1);
    assert_eq!(
        report.errors,
        ["plan-1/tasks.md: the file could not be read"]
    );
}

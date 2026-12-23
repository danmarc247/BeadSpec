//! The sync and the import against a real `bd` and `openspec`, in throwaway
//! projects. CI has neither tool, so these run on request:
//!
//! ```sh
//! HOME="$(mktemp -d)" cargo test --lib real_tools -- --ignored
//! ```
//!
//! (with `CARGO_HOME` and `RUSTUP_HOME` set, as cargo looks for them in `HOME`).
use super::*;
use crate::bd::api::BeadsDataSource;
use crate::commands::openspec::{import_open_spec_tasks, reconcile_tasks_checkboxes, SyncReport};
use std::path::{Path, PathBuf};

const CHANGE: &str = "add-greeting";
const TASKS: &str = include_str!("../../tests/fixtures/openspec-import/tasks.md");
const PROPOSAL: &str = "## Why\n\nVisitors get no welcome when they open the page.\n\n\
    ## What Changes\n\n- Show a greeting.\n";
const SPEC: &str = "## ADDED Requirements\n\n### Requirement: Greeting\n\
    The page SHALL greet the visitor.\n\n#### Scenario: Visit\n\
    - **WHEN** a visitor opens the page\n- **THEN** a greeting is shown\n";

/// Passes everything on to bd. While the app lists issues, `during-list.sh` runs.
const BD_WITH_HOOK: &str = "#!/bin/sh\n\
    case \" $* \" in *' list '*) [ ! -f during-list.sh ] || sh during-list.sh ;; esac\n\
    exec bd \"$@\"\n";

struct Project {
    dir: tempfile::TempDir,
    source: BeadsDataSource,
    eol: &'static str,
}

impl Project {
    async fn new(eol: &'static str) -> Self {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let change = dir.path().join("openspec/changes").join(CHANGE);
        std::fs::create_dir_all(change.join("specs/greeting")).unwrap();
        std::fs::write(change.join("proposal.md"), PROPOSAL).unwrap();
        std::fs::write(change.join("specs/greeting/spec.md"), SPEC).unwrap();
        run(dir.path(), "git", &["init", "-q", "-b", "main", "."]);
        run(dir.path(), "git", &["config", "user.name", "Demo"]);
        run(
            dir.path(),
            "git",
            &["config", "user.email", "demo@example.invalid"],
        );
        run(
            dir.path(),
            "bd",
            &["init", "--prefix", "t", "--non-interactive"],
        );
        let bd = dir.path().join("bd-with-hook.sh");
        std::fs::write(&bd, BD_WITH_HOOK).unwrap();
        std::fs::set_permissions(&bd, std::fs::Permissions::from_mode(0o755)).unwrap();
        let path = dir.path().to_str().unwrap();
        let source = BeadsDataSource::connect(path, bd.to_str().unwrap(), "tester")
            .await
            .unwrap();
        let project = Self { dir, source, eol };
        project.write(TASKS);
        project
    }
    fn tasks_path(&self) -> PathBuf {
        let changes = self.dir.path().join("openspec/changes");
        changes.join(CHANGE).join("tasks.md")
    }
    fn write(&self, text: &str) {
        let text = text.replace("\r\n", "\n").replace('\n', self.eol);
        std::fs::write(self.tasks_path(), text).unwrap();
    }
    fn read(&self) -> String {
        std::fs::read_to_string(self.tasks_path()).unwrap()
    }
    fn edit(&self, from: &str, to: &str) {
        let text = self.read().replace("\r\n", "\n");
        assert!(text.contains(from), "{from:?} is not in {text}");
        self.write(&text.replace(from, to));
    }
    async fn import(&self) -> String {
        let output = import_open_spec_tasks(&self.source, CHANGE).await.unwrap();
        output.stdout
    }
    /// Sync, and check that only empty boxes were ticked.
    async fn sync(&self) -> SyncReport {
        let before = self.read();
        let report = self.sync_unchecked().await;
        let after = self.read();
        assert_eq!(before.len(), after.len(), "\n{before}\n{after}");
        let changed: Vec<_> = before
            .bytes()
            .zip(after.bytes())
            .filter(|(old, new)| old != new)
            .collect();
        assert!(changed.iter().all(|pair| *pair == (b' ', b'x')), "{after}");
        assert_eq!(changed.len(), report.lines_flipped as usize);
        self.check_with_openspec();
        report
    }
    async fn sync_unchecked(&self) -> SyncReport {
        let path = &self.source.project_path;
        let report = reconcile_tasks_checkboxes(path, &self.source).await;
        assert!(report.errors.is_empty(), "{:?}", report.errors);
        report
    }
    /// OpenSpec accepts the change and counts the same finished tasks.
    fn check_with_openspec(&self) {
        let args = ["validate", CHANGE, "--type", "change", "--strict"];
        run(self.dir.path(), "openspec", &args);
        let args = ["instructions", "apply", "--change", CHANGE, "--json"];
        let output = run(self.dir.path(), "openspec", &args);
        let apply: Value = serde_json::from_str(&output).unwrap();
        let content = self.read();
        let tasks = parse_tasks(&content);
        assert_eq!(apply["progress"]["total"], tasks.len());
        let done = tasks.iter().filter(|task| task.checked).count();
        assert_eq!(apply["progress"]["complete"], done);
    }
    fn ticked(&self) -> Vec<String> {
        let content = self.read();
        let tasks = parse_tasks(&content);
        let ticked = tasks.iter().filter(|task| task.checked);
        ticked.map(|task| task.title.to_owned()).collect()
    }
    fn bd(&self, args: &[&str]) -> String {
        run(self.dir.path(), "bd", args)
    }
    fn issues(&self) -> Vec<Value> {
        serde_json::from_str(&self.bd(&["list", "--all", "--limit", "0", "--json"])).unwrap()
    }
    fn id(&self, title: &str) -> String {
        let issues = self.issues();
        let found: Vec<_> = issues.iter().filter(|v| v["title"] == title).collect();
        assert_eq!(found.len(), 1, "{title}: {found:?}");
        string_field(found[0], "id")
    }
    fn close(&self, title: &str) {
        self.bd(&["close", &self.id(title), "--reason", "done"]);
    }
    /// Remove what this version adds, so the issues look like an older import.
    fn forget_spec_ids(&self) {
        for issue in self.issues() {
            if issue["spec_id"].is_string() {
                let id = string_field(&issue, "id");
                self.bd(&["update", &id, "--spec-id", ""]);
            }
        }
    }
}

fn run(dir: &Path, program: &str, args: &[&str]) -> String {
    let output = std::process::Command::new(program)
        .args(args)
        .current_dir(dir)
        .env("BD_NON_INTERACTIVE", "1")
        .env("OPENSPEC_TELEMETRY", "0")
        .output()
        .unwrap();
    let text = String::from_utf8_lossy(&output.stdout).into_owned();
    let error = String::from_utf8_lossy(&output.stderr);
    assert!(output.status.success(), "{program} {args:?}: {text}{error}");
    text
}

const FILE: &str = "1.2 Add the greeting file";
const NAME: &str = "1.3 Read the visitor name from the request";
const SHOW: &str = "2.1 Show the greeting on the page (after 1.2, 1.3)";
const ESCAPE: &str = "2.2 Escape HTML in the visitor name";
const TESTS: &str = "3.1 Write tests for the greeting page";

#[tokio::test]
#[ignore = "requires bd and openspec on PATH and a disposable HOME"]
async fn inserting_and_renumbering_ticks_the_finished_task() {
    for (eol, older) in [("\n", false), ("\r\n", false), ("\n", true), ("\r\n", true)] {
        let project = Project::new(eol).await;
        assert!(project.import().await.starts_with("Created 5 tasks under "));
        if older {
            project.forget_spec_ids();
        }
        project.close(SHOW);
        project.edit("2.2 Escape", "2.3 Escape");
        project.edit(
            "- [ ] 2.1 Show",
            "- [ ] 2.1 Add a page layout\n- [ ] 2.2 Show",
        );
        let report = project.sync().await;
        assert_eq!(report.lines_flipped, 1);
        assert!(report.differences.is_empty(), "{:?}", report.differences);
        assert_eq!(
            project.ticked(),
            [
                "1.1 Choose where the greeting text lives",
                "2.2 Show the greeting on the page (after 1.2, 1.3)"
            ]
        );
        assert!(project.import().await.starts_with("Created 1 tasks under "));
        project.id("2.1 Add a page layout");
        assert_eq!(project.issues().len(), 7);
        assert_eq!(project.sync().await.lines_flipped, 0);
    }
}

#[tokio::test]
#[ignore = "requires bd and openspec on PATH and a disposable HOME"]
async fn reordered_tasks_are_ticked_where_they_are_now() {
    for eol in ["\n", "\r\n"] {
        let project = Project::new(eol).await;
        project.import().await;
        project.close(NAME);
        // Swap the texts, so that each has the number of the other.
        project.edit("1.2 Add the greeting file", "1.2 TEMP");
        project.edit(
            "1.3 Read the visitor name from the request",
            "1.3 Add the greeting file",
        );
        project.edit("1.2 TEMP", "1.2 Read the visitor name from the request");
        assert_eq!(project.sync().await.lines_flipped, 1);
        assert_eq!(
            project.ticked()[1],
            "1.2 Read the visitor name from the request"
        );
        assert_eq!(project.ticked().len(), 2);
        assert!(project.import().await.starts_with("Created 0 tasks under "));
    }
}

#[tokio::test]
#[ignore = "requires bd and openspec on PATH and a disposable HOME"]
async fn a_tick_set_by_hand_is_kept_and_reported() {
    for eol in ["\n", "\r\n"] {
        let project = Project::new(eol).await;
        project.import().await;
        project.edit("- [ ] 1.2", "- [x] 1.2");
        let report = project.sync().await;
        assert_eq!(report.lines_flipped, 0);
        assert_eq!(project.ticked()[1], FILE);
        assert_eq!(report.differences.len(), 1);
        assert_eq!(report.differences[0].kind, DifferenceKind::TickedButOpen);
        assert_eq!(report.differences[0].issue_ids, [project.id(FILE)]);
    }
}

#[tokio::test]
#[ignore = "requires bd and openspec on PATH and a disposable HOME"]
async fn closed_tasks_are_not_imported_again() {
    let project = Project::new("\n").await;
    project.import().await;
    project.close(FILE);
    project.close(NAME);
    assert!(project.import().await.starts_with("Created 0 tasks under "));
    assert_eq!(project.issues().len(), 6);
    for title in [SHOW, ESCAPE, TESTS, "OpenSpec: add-greeting"] {
        project.close(title);
    }
    assert!(project.import().await.starts_with("Created 0 tasks under "));
    assert_eq!(project.issues().len(), 6);
    assert_eq!(project.sync().await.lines_flipped, 5);
    assert_eq!(project.ticked().len(), 6);
}

#[tokio::test]
#[ignore = "requires bd and openspec on PATH and a disposable HOME"]
async fn reworded_and_deleted_tasks_are_reported() {
    for eol in ["\n", "\r\n"] {
        let project = Project::new(eol).await;
        project.import().await;
        project.close(ESCAPE);
        project.edit(
            "Escape HTML in the visitor name",
            "Escape every HTML character",
        );
        project.edit("- [ ] 3.1 Write tests for the greeting page\n", "");
        let report = project.sync().await;
        assert_eq!(report.lines_flipped, 0);
        let found: Vec<_> = report
            .differences
            .iter()
            .map(|difference| (difference.kind, difference.issue_ids.clone()))
            .collect();
        assert_eq!(
            found,
            [
                (DifferenceKind::TextChanged, vec![project.id(ESCAPE)]),
                (DifferenceKind::NotInTasks, vec![project.id(TESTS)]),
            ]
        );
        let output = project.import().await;
        assert!(output.starts_with("Created 0 tasks under "), "{output}");
        assert!(
            output.contains("2.2 Escape every HTML character"),
            "{output}"
        );
        assert_eq!(project.issues().len(), 6);
    }
}

#[tokio::test]
#[ignore = "requires bd and openspec on PATH and a disposable HOME"]
async fn titles_with_a_colon_tick_their_task() {
    let project = Project::new("\n").await;
    project.import().await;
    project.forget_spec_ids();
    let id = project.id(ESCAPE);
    project.bd(&[
        "update",
        &id,
        "--title",
        "2.2: Escape HTML in the visitor name",
    ]);
    project.bd(&["close", &id, "--reason", "done"]);
    assert_eq!(project.sync().await.lines_flipped, 1);
    assert_eq!(project.ticked()[1], ESCAPE);
}

#[tokio::test]
#[ignore = "requires bd and openspec on PATH and a disposable HOME"]
async fn an_edit_made_while_a_sync_runs_is_kept() {
    for eol in ["\n", "\r\n"] {
        let project = Project::new(eol).await;
        project.import().await;
        project.close(FILE);
        let hook = project.dir.path().join("during-list.sh");
        let edit =
            "printf -- '- [ ] 3.2 Written meanwhile' >> openspec/changes/add-greeting/tasks.md\n";
        std::fs::write(&hook, edit).unwrap();
        let before = project.read();
        assert_eq!(project.sync_unchecked().await.lines_flipped, 1);
        std::fs::remove_file(hook).unwrap();
        let expected = before.replace("- [ ] 1.2", "- [x] 1.2") + "- [ ] 3.2 Written meanwhile";
        assert_eq!(project.read(), expected);
    }
}

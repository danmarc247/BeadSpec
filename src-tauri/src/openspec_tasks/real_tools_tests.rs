//! The sync and the import against a real `bd` and `openspec`, in throwaway
//! projects. CI has neither tool, so these run on request:
//!
//! ```sh
//! HOME="$(mktemp -d)" cargo test --lib real_tools -- --ignored
//! ```
//!
//! (with `CARGO_HOME` and `RUSTUP_HOME` set, as cargo looks for them in `HOME`).
use super::import::*;
use super::*;
use crate::bd::api::BeadsDataSource;
use crate::commands::openspec::import::{self as command, ImportResult, ImportUndoOutcome};
use crate::commands::openspec::{reconcile_tasks_checkboxes_from_snapshot, SyncReport};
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
        crate::test_programs::write_program(&bd, BD_WITH_HOOK);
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
    async fn preview(&self) -> ImportPreview {
        command::preview(&self.source, CHANGE).await.unwrap()
    }
    async fn run(&self, choices: &ImportChoices) -> ImportResult {
        let result = command::run(&self.source, CHANGE, choices).await.unwrap();
        assert!(result.problems.is_empty(), "{:?}", result.problems);
        result
    }
    /// Import everything that is new. Returns how many issues were created for tasks.
    async fn import(&self) -> usize {
        let choices = self.preview().await.default_choices();
        self.run(&choices).await.created.len()
    }
    /// Titles of the issues that have to be closed before this one.
    fn waits_for(&self, title: &str) -> Vec<String> {
        let issues = self.issues();
        let find = |key: &str, value: &Value| issues.iter().find(|issue| issue[key] == *value);
        let issue = find("title", &title.into()).unwrap();
        let mut titles: Vec<String> = issue["dependencies"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|edge| edge["type"] == "blocks")
            .map(|edge| string_field(find("id", &edge["depends_on_id"]).unwrap(), "title"))
            .collect();
        titles.sort();
        titles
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
        let snapshot = self.source.snapshot().await.unwrap();
        let report = reconcile_tasks_checkboxes_from_snapshot(path, &snapshot, None).await;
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
    /// Close an issue, also before the ones it waits for.
    fn close(&self, title: &str) {
        self.bd(&["close", &self.id(title), "--reason", "done", "--force"]);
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
        assert_eq!(project.import().await, 5);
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
        assert_eq!(project.import().await, 1);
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
        assert_eq!(project.import().await, 0);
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
    assert_eq!(project.import().await, 0);
    assert_eq!(project.issues().len(), 6);
    for title in [SHOW, ESCAPE, TESTS, "OpenSpec: add-greeting"] {
        project.close(title);
    }
    assert_eq!(project.import().await, 0);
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
        let preview = project.preview().await;
        let row = |state| {
            preview
                .tasks
                .iter()
                .find(|task| task.state == state)
                .unwrap()
        };
        let rewritten = row(ImportTaskState::Rewritten);
        assert_eq!(rewritten.text, "Escape every HTML character");
        assert_eq!(preview.removed[0].title, TESTS);
        assert_eq!(project.import().await, 0);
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

#[tokio::test]
#[ignore = "requires bd and openspec on PATH and a disposable HOME"]
async fn an_import_creates_what_was_chosen_and_its_undo_removes_it() {
    let project = Project::new("\n").await;
    let preview = project.preview().await;
    assert_eq!(preview.epic, None);
    let line = |number: &str| {
        let task = preview.tasks.iter().find(|task| task.number == number);
        task.unwrap().line
    };
    let mut choices = preview.default_choices();
    // Leave 1.3 out, and let 3.1 wait for 2.1.
    choices.create.retain(|new| new.line != line("1.3"));
    for new in &mut choices.create {
        new.after.retain(|&first| first != line("1.3"));
        if new.line == line("3.1") {
            new.after = vec![line("2.1")];
        }
    }
    let result = project.run(&choices).await;
    assert!(result.epic_created);
    assert_eq!(result.created.len(), 4);
    assert_eq!(project.waits_for(SHOW), [FILE]);
    assert_eq!(project.waits_for(TESTS), [SHOW]);
    let epic = result.epic_id.clone().unwrap();
    for issue in project
        .issues()
        .iter()
        .filter(|issue| issue["id"] != epic.as_str())
    {
        assert_eq!(issue["parent"], epic.as_str());
        assert_eq!(issue_labels(issue).len(), 4, "{issue}");
        assert!(issue["spec_id"].as_str().unwrap().contains("/tasks.md#"));
    }

    // The same choices again: the preview is out of date, and nothing is created twice.
    let again = command::run(&project.source, CHANGE, &choices).await;
    assert!(again.unwrap_err().contains("Nothing was imported"));
    assert_eq!(project.issues().len(), 5);
    let second = project.preview().await;
    let new = |task: &&ImportTask| task.state == ImportTaskState::New;
    let numbers: Vec<_> = second
        .tasks
        .iter()
        .filter(new)
        .map(|task| &task.number)
        .collect();
    assert_eq!(numbers, ["1.3"]);
    assert_eq!(second.epic.as_ref().unwrap().id, epic);

    let record = result.undo.unwrap();
    let undone = command::undo(&project.source, &record).await.unwrap();
    assert_eq!(undone, ImportUndoOutcome::Undone);
    assert!(project.issues().is_empty());
    assert_eq!(project.import().await, 5);
}

#[tokio::test]
#[ignore = "requires bd and openspec on PATH and a disposable HOME"]
async fn an_import_that_was_worked_on_is_not_undone() {
    type Edit = fn(&Project, &str);
    let edits: [Edit; 4] = [
        |project, id| drop(project.bd(&["update", id, "--status", "in_progress"])),
        |project, id| drop(project.bd(&["comment", id, "Started"])),
        |project, id| drop(project.bd(&["label", "add", id, "urgent"])),
        |project, id| drop(project.bd(&["create", "A follow-up", "--parent", id])),
    ];
    for edit in edits {
        let project = Project::new("\n").await;
        let choices = project.preview().await.default_choices();
        let record = project.run(&choices).await.undo.unwrap();
        let changed = project.id(NAME);
        edit(&project, &changed);
        let count = project.issues().len();
        let outcome = command::undo(&project.source, &record).await.unwrap();
        assert_eq!(
            outcome,
            ImportUndoOutcome::ChangedSince { ids: vec![changed] }
        );
        assert_eq!(project.issues().len(), count);
    }
}

#[tokio::test]
#[ignore = "requires bd and openspec on PATH and a disposable HOME"]
async fn issues_take_over_renamed_tasks_and_get_their_title_back() {
    let project = Project::new("\n").await;
    project.import().await;
    project.edit("Escape HTML in the visitor name", "Escape everything");
    project.edit(
        "- [ ] 2.1 Show",
        "- [ ] 2.0 Add a layout, before 2.1\n- [ ] 2.1 Show",
    );
    let preview = project.preview().await;
    let mut choices = preview.default_choices();
    choices.rename = vec![project.id(ESCAPE)];
    let before = project.issues();
    let result = project.run(&choices).await;
    assert_eq!((result.created.len(), result.renamed.len()), (1, 1));
    assert!(!result.epic_created);
    project.close("2.2 Escape everything");
    assert_eq!(project.sync().await.lines_flipped, 1);

    // Closed since then, so nothing is touched. Reopened, bd counts it as another version.
    let record = result.undo.unwrap();
    let outcome = command::undo(&project.source, &record).await.unwrap();
    assert!(matches!(outcome, ImportUndoOutcome::ChangedSince { .. }));

    let project = Project::new("\n").await;
    project.import().await;
    project.edit("Escape HTML in the visitor name", "Escape everything");
    let mut choices = project.preview().await.default_choices();
    choices.rename = vec![project.id(ESCAPE)];
    let record = project.run(&choices).await.undo.unwrap();
    let outcome = command::undo(&project.source, &record).await.unwrap();
    assert_eq!(outcome, ImportUndoOutcome::Undone);
    project.id(ESCAPE);
    assert_eq!(project.issues().len(), before.len());
}

#[tokio::test]
#[ignore = "requires bd and openspec on PATH and a disposable HOME"]
async fn a_task_longer_than_a_title_is_imported_once() {
    let project = Project::new("\n").await;
    let text = "Write a very long täsk text — 早い. ".repeat(30);
    project.write(&format!(
        "- [ ] 1.1 {text}\n- [ ] 1.2 \"Quoted\", 'single', ünï — 早い\n"
    ));
    assert_eq!(project.import().await, 2);
    assert_eq!(project.import().await, 0);
    let issues = project.issues();
    let long = issues.iter().find(|issue| issue["description"].is_string());
    assert_eq!(long.unwrap()["description"], text.trim());
    project.id("1.2 \"Quoted\", 'single', ünï — 早い");
}

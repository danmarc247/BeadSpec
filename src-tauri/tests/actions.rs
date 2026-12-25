//! Every action of the catalogue and its undo, with a real bd. Opt-in:
//!
//! BEADSPEC_TEST_BD=/path/to/bd cargo test --test actions -- --ignored
mod common;

use beadspec_lib::actions::undo_store::{Limits, UndoStore};
use beadspec_lib::actions::{
    catalogue, ActionOutcome, ActionQuestion, ActionRequest, ActionUndoOutcome, Actions,
};
use beadspec_lib::bd::api::BeadsDataSource;
use beadspec_lib::commands::issue_changes::{
    change_all, undo, ChangeOutcome, IssueChange, IssueState, SeenIssue, UndoOutcome,
};
use beadspec_lib::commands::seen::unseen_issues;
use beadspec_lib::seen::Seen;
use chrono::Local;
use common::{Mode, Project};
use serde_json::Value;

struct App {
    project: Project,
    source: BeadsDataSource,
    store: UndoStore,
    actions: Actions,
    folder: tempfile::TempDir,
    /// The issue that the actions are about, with everything an issue can have.
    a: String,
    /// Has no link to `a`.
    free: String,
    gate: String,
}

impl App {
    async fn new(mode: Mode) -> Self {
        let project = Project::new(mode);
        let epic = project.create("Epic: checkout");
        let new = |args: &[&str]| {
            project.json(&[&["create"], args].concat())["id"]
                .as_str()
                .unwrap()
                .to_owned()
        };
        let a = new(&[
            "Pay by card",
            "--parent",
            &epic,
            "-d",
            "Card payment\n\n`code` äö",
            "-l",
            "area:pay,urgent",
            "--acceptance",
            "works",
            "--design",
            "D",
            "--external-ref",
            "gh-9",
            "--metadata",
            r#"{"k":{"n":1}}"#,
            "--estimate",
            "60",
            "--due",
            "2099-01-01",
        ]);
        let child = new(&["Receipt", "--parent", &epic, "-d", &format!("After {a}")]);
        let loose = new(&["See also", "-d", &format!("Mentions {a}")]);
        let blocker = new(&["Ledger", "-a", "ann"]);
        let free = new(&["Unrelated bug", "-t", "bug"]);
        let gate = new(&["Wait for release", "-t", "gate"]);
        project.bd(&["dep", "add", &a, &blocker]);
        project.bd(&["dep", "add", &child, &a]);
        project.bd(&["dep", "add", &child, &gate]);
        project.bd(&["dep", "relate", &a, &loose]);
        project.bd(&["comments", "add", &a, "first"]);
        project.bd(&["comments", "add", &a, "second \"quoted\" ß"]);
        project.bd(&["update", &a, "--status", "in_progress", "--assignee", "ben"]);
        project.bd(&["remember", "--key", "k1", "a note"]);
        let folder = tempfile::tempdir().unwrap();
        Self {
            source: project.connect().await,
            store: UndoStore::new(folder.path().into(), Limits::default()),
            actions: Actions::default(),
            project,
            folder,
            a,
            free,
            gate,
        }
    }

    /// Everything that bd knows about the issues, and which of them are ready or blocked.
    fn state(&self) -> Vec<String> {
        let mut lines: Vec<String> = Vec::new();
        for args in [
            &["export", "--all"][..],
            &["ready", "--json"],
            &["blocked", "--json"],
        ] {
            let text = self.project.bd(args);
            let mut rows: Vec<Value> = match serde_json::from_str(&text) {
                Ok(Value::Array(rows)) => rows,
                _ => text
                    .lines()
                    .map(|line| serde_json::from_str(line).unwrap())
                    .collect(),
            };
            for row in &mut rows {
                // Counts every write, so it cannot be the same.
                row.as_object_mut().unwrap().remove("revision");
            }
            let mut rows: Vec<String> = rows.iter().map(Value::to_string).collect();
            rows.sort();
            lines.extend(rows);
        }
        lines
    }

    fn request(&self, action: &str, issues: &[&str]) -> ActionRequest {
        let info = catalogue::find(action).unwrap();
        let value = |kind| match kind {
            catalogue::ParameterKind::Issue => self.free.clone(),
            catalogue::ParameterKind::Text => "sample".into(),
            catalogue::ParameterKind::LongText => "--force $(touch pwned)\n\n\"x\" ß".into(),
        };
        ActionRequest {
            action: action.into(),
            issues: issues.iter().map(|id| (*id).into()).collect(),
            values: info
                .parameters
                .iter()
                .map(|parameter| (parameter.name.into(), value(parameter.kind)))
                .collect(),
        }
    }

    async fn run(&self, request: &ActionRequest, token: Option<&str>) -> ActionOutcome {
        self.actions
            .run(&self.source, &self.store, request, token)
            .await
            .unwrap()
    }

    async fn asks(&self, request: &ActionRequest) -> ActionQuestion {
        match self.run(request, None).await {
            ActionOutcome::Asks { question } => question,
            done => panic!("{done:?}"),
        }
    }

    async fn done(&self, request: &ActionRequest, token: Option<&str>) -> (String, String) {
        match self.run(request, token).await {
            ActionOutcome::Done {
                message,
                undo: Some(undo),
                error: None,
            } => (message, undo),
            other => panic!("{request:?}: {other:?}"),
        }
    }

    /// The issues that have a dot because somebody else changed them.
    async fn news(&self, seen: &Seen) -> Vec<String> {
        let unseen = unseen_issues(&self.source, seen).await.unwrap();
        unseen.issues.into_iter().map(|issue| issue.id).collect()
    }

    async fn undo(&self, id: &str, token: Option<&str>) -> ActionUndoOutcome {
        self.actions
            .undo(&self.source, &self.store, id, token)
            .await
            .unwrap()
    }

    async fn is_undone(&self, id: &str, token: Option<&str>) {
        match self.undo(id, token).await {
            ActionUndoOutcome::Undone { different, .. } => assert!(different.is_empty()),
            other => panic!("{other:?}"),
        }
    }
}

/// A change of one field, as the window makes it.
struct FieldChange {
    change: IssueChange,
    before: IssueState,
    after: IssueState,
}

impl App {
    async fn change(&self, id: &str, change: IssueChange) -> FieldChange {
        let issue = self.project.json(&["show", id])[0].clone();
        let seen = SeenIssue {
            id: id.into(),
            status: issue["status"].as_str().unwrap().into(),
            priority: issue["priority"].as_i64().unwrap() as i32,
            assignee: issue["assignee"].as_str().map(Into::into),
            value: None,
            shown: None,
        };
        let now = Local::now().fixed_offset();
        let results = change_all(&self.source, &[seen], &change, now).await;
        match results.unwrap().remove(0).outcome {
            ChangeOutcome::Changed { before, after } => FieldChange {
                change,
                before,
                after,
            },
            other => panic!("{change:?}: {other:?}"),
        }
    }
    async fn undo_change(&self, done: &FieldChange) -> UndoOutcome {
        undo(&self.source, &done.change, &done.before, &done.after)
            .await
            .unwrap()
    }
}

/// Ctrl+Z goes back through changes of fields and actions in one order.
async fn an_undo_leaves_the_way_free_for_older_ones(mode: Mode) {
    let app = App::new(mode).await;
    let changes = || {
        [
            IssueChange::Priority { priority: 0 },
            IssueChange::Assignee {
                assignee: Some("ann".into()),
            },
            IssueChange::Status {
                status: "in_progress".into(),
            },
            IssueChange::Close {
                reason: None,
                force: true,
            },
        ]
    };
    for change in changes() {
        let older = app.change(&app.free, change).await;
        let (_, undo) = app
            .done(&app.request("beads.delete", &[&app.free]), None)
            .await;
        app.is_undone(&undo, None).await;
        let outcome = app.undo_change(&older).await;
        assert!(
            matches!(outcome, UndoOutcome::Undone { .. }),
            "{:?}: {outcome:?}",
            older.change
        );
    }

    // Now the action is the older one, and the change is on an issue that it changed too.
    for change in changes() {
        let (_, undo) = app
            .done(&app.request("beads.relate", &[&app.a]), None)
            .await;
        let newer = app.change(&app.free, change).await;
        let ActionUndoOutcome::ChangedSince { issues, .. } = app.undo(&undo, None).await else {
            panic!("{:?} was overwritten", newer.change)
        };
        assert_eq!(issues, std::slice::from_ref(&app.free));
        let outcome = app.undo_change(&newer).await;
        assert!(matches!(outcome, UndoOutcome::Undone { .. }));
        let outcome = app.undo(&undo, None).await;
        let ActionUndoOutcome::Undone { different, .. } = &outcome else {
            panic!("{:?}: {outcome:?}", newer.change)
        };
        assert!(different.is_empty(), "{:?}: {different:?}", newer.change);
    }

    // A change by somebody else in between still counts.
    let older = app
        .change(&app.free, IssueChange::Priority { priority: 0 })
        .await;
    let (_, undo) = app
        .done(&app.request("beads.delete", &[&app.free]), None)
        .await;
    app.is_undone(&undo, None).await;
    // bd writes times without decimals.
    tokio::time::sleep(std::time::Duration::from_millis(1100)).await;
    app.project.bd(&["update", &app.free, "--title", "Other"]);
    let outcome = app.undo_change(&older).await;
    assert!(
        matches!(outcome, UndoOutcome::ChangedSince { .. }),
        "{outcome:?}"
    );
}

#[tokio::test]
#[ignore = "needs BEADSPEC_TEST_BD"]
async fn embedded_an_undo_leaves_the_way_free_for_older_ones() {
    an_undo_leaves_the_way_free_for_older_ones(Mode::Embedded).await;
}
#[tokio::test]
#[ignore = "needs BEADSPEC_TEST_BD"]
async fn server_an_undo_leaves_the_way_free_for_older_ones() {
    an_undo_leaves_the_way_free_for_older_ones(Mode::ServerHttp).await;
}

async fn every_action_and_its_undo(mode: Mode) {
    let app = App::new(mode).await;
    let before = app.state();
    let seen = Seen::new(Some(app.folder.path()));
    assert!(app.news(&seen).await.is_empty());
    for info in catalogue::ALL {
        if info.tool != catalogue::Tool::Beads
            || info.conditions.contains(&catalogue::Condition::ProjectWide)
            || info.conditions.contains(&catalogue::Condition::OpenGate)
        {
            continue;
        }
        let request = app.request(info.id, &[&app.a]);
        let (message, undo) = app.done(&request, None).await;
        assert!(message.contains(&app.a), "{message}");
        assert_ne!(app.state(), before, "{} changed nothing", info.id);
        // The user did it, so it is no news.
        assert!(app.news(&seen).await.is_empty(), "{}", info.id);
        assert_eq!(app.store.list(&app.source.project_path)[0].id, undo);
        app.is_undone(&undo, None).await;
        assert_eq!(app.state(), before, "{} was not undone", info.id);
        assert!(app.news(&seen).await.is_empty(), "undo of {}", info.id);
        assert!(app.store.list(&app.source.project_path).is_empty());
    }
    assert!(!app.project.dir.path().join("pwned").exists());
}

#[tokio::test]
#[ignore = "needs BEADSPEC_TEST_BD"]
async fn embedded_every_action_and_its_undo() {
    every_action_and_its_undo(Mode::Embedded).await;
}
#[tokio::test]
#[ignore = "needs BEADSPEC_TEST_BD"]
async fn server_every_action_and_its_undo() {
    every_action_and_its_undo(Mode::ServerHttp).await;
}

#[tokio::test]
#[ignore = "needs BEADSPEC_TEST_BD"]
async fn an_action_asks_when_it_should_and_an_undo_leaves_later_work_alone() {
    let app = App::new(Mode::Embedded).await;
    let before = app.state();

    // Several issues.
    let several = app.request("beads.delete", &[&app.a, &app.free]);
    let question = app.asks(&several).await;
    assert_eq!(question.title, "Delete 2 issues?");
    assert_eq!(question.issues[1].1, "Unrelated bug");
    assert!(question.has_undo);
    assert_eq!(app.state(), before);
    // The answer is only good for the same request, and only once.
    let one = app.request("beads.delete", &[&app.gate]);
    assert!(matches!(
        app.run(&one, Some(&question.token)).await,
        ActionOutcome::Asks { .. }
    ));
    let question = app.asks(&several).await;
    let (message, undo) = app.done(&several, Some(&question.token)).await;
    assert_eq!(message, "2 issues deleted.");
    app.is_undone(&undo, None).await;
    assert_eq!(app.state(), before);

    // A gate releases other work.
    let question = app.asks(&one).await;
    assert!(
        question.details[1].contains("releases the work"),
        "{question:?}"
    );

    // No room to save the issues.
    let small = Limits {
        entry_bytes: 100,
        ..Limits::default()
    };
    let store = UndoStore::new(app.folder.path().join("small"), small);
    let request = app.request("beads.delete", &[&app.a]);
    let answer = app.actions.run(&app.source, &store, &request, None).await;
    let Ok(ActionOutcome::Asks { question }) = answer else {
        panic!("{answer:?}")
    };
    assert!(!question.has_undo);
    assert!(question.details[1].starts_with("You cannot undo this"));

    // What bd refuses leaves no entry behind.
    let linked = app.request("beads.relate", &[&app.a]);
    let (_, undo) = app.done(&linked, None).await;
    let again = app
        .actions
        .run(&app.source, &app.store, &linked, None)
        .await;
    assert!(again.unwrap_err().contains("already linked"));
    assert_eq!(app.store.list(&app.source.project_path).len(), 1);

    // Somebody else changes one of the issues.
    app.project.bd(&["update", &app.free, "--priority", "0"]);
    let changed = app.state();
    let outcome = app.undo(&undo, None).await;
    let ActionUndoOutcome::ChangedSince { issues, .. } = outcome else {
        panic!("{outcome:?}")
    };
    assert_eq!(issues, std::slice::from_ref(&app.free));
    assert_eq!(app.state(), changed);
}

#[tokio::test]
#[ignore = "needs BEADSPEC_TEST_BD"]
async fn an_undo_does_not_hide_what_others_changed() {
    let app = App::new(Mode::Embedded).await;
    let seen = Seen::new(Some(app.folder.path()));
    assert!(app.news(&seen).await.is_empty());
    let issues = app.project.json(&["list", "--title", "Ledger"]);
    let blocker = issues[0]["id"].as_str().unwrap();
    app.project
        .bd(&["update", blocker, "--status", "in_progress"]);
    // Deleting an issue changes the ones that are linked with it, and the undo writes them again.
    let request = app.request("beads.delete", &[&app.a]);
    let (_, undo) = app.done(&request, None).await;
    assert_eq!(app.news(&seen).await, [blocker]);
    app.is_undone(&undo, None).await;
    assert_eq!(app.news(&seen).await, [blocker]);
}

#[tokio::test]
#[ignore = "needs BEADSPEC_TEST_BD"]
async fn an_action_that_was_cut_off_can_still_be_undone() {
    let app = App::new(Mode::Embedded).await;
    let before = app.state();
    let (_, undo) = app
        .done(&app.request("beads.delete", &[&app.a]), None)
        .await;
    let mut entry = app.store.get(&app.source.project_path, &undo).unwrap();
    entry.memento.after = None;
    app.store.save(&entry).unwrap();
    let outcome = app.undo(&undo, None).await;
    let ActionUndoOutcome::Asks { question } = outcome else {
        panic!("{outcome:?}")
    };
    app.is_undone(&undo, Some(&question.token)).await;
    assert_eq!(app.state(), before);
}

//! Creating, changing and undoing with a real bd. Opt-in, like tests/status_changes.rs:
//!
//! BEADSPEC_TEST_BD=/path/to/bd cargo test --test issue_changes -- --ignored
mod common;

use beadspec_lib::bd::api::BeadsDataSource;
use beadspec_lib::commands::issue_changes::{
    change_all, create, undo, ChangeOutcome, IssueChange, IssueState, NewIssue, SeenIssue,
    UndoOutcome,
};
use chrono::Local;
use common::{Mode, Project};
use serde_json::{json, Value};

struct App<'a> {
    project: &'a Project,
    source: BeadsDataSource,
}

impl App<'_> {
    fn show(&self, id: &str) -> Value {
        self.project.json(&["show", id])[0].clone()
    }
    fn seen(&self, id: &str) -> SeenIssue {
        let issue = self.show(id);
        SeenIssue {
            id: id.into(),
            status: issue["status"].as_str().unwrap().into(),
            priority: issue["priority"].as_i64().unwrap() as i32,
            assignee: issue["assignee"].as_str().map(Into::into),
            shown: None,
        }
    }
    async fn change(&self, id: &str, change: &IssueChange) -> ChangeOutcome {
        let now = Local::now().fixed_offset();
        let mut results = change_all(&self.source, &[self.seen(id)], change, now)
            .await
            .unwrap();
        results.remove(0).outcome
    }
    async fn changed(&self, id: &str, change: &IssueChange) -> (IssueState, IssueState) {
        match self.change(id, change).await {
            ChangeOutcome::Changed { before, after } => (before, after),
            other => panic!("{change:?}: {other:?}"),
        }
    }
    async fn undo(&self, change: &IssueChange, states: &(IssueState, IssueState)) -> UndoOutcome {
        undo(&self.source, change, &states.0, &states.1)
            .await
            .unwrap()
    }
}

/// What has to be the same again after an undo.
fn facts(issue: &Value) -> Value {
    json!([
        issue["status"],
        issue["priority"],
        issue["assignee"],
        issue["labels"],
        issue["defer_until"],
        issue["close_reason"],
        issue["title"],
    ])
}

fn text(text: &str) -> String {
    text.into()
}

fn new_issue(title: &str) -> NewIssue {
    NewIssue {
        title: title.into(),
        description: None,
        issue_type: "task".into(),
        priority: 2,
        assignee: None,
        labels: Vec::new(),
        parent: None,
    }
}

fn changes() -> Vec<IssueChange> {
    vec![
        IssueChange::Status {
            status: text("in_progress"),
        },
        IssueChange::Status {
            status: text("blocked"),
        },
        IssueChange::Status {
            status: text("open"),
        },
        IssueChange::Priority { priority: 0 },
        IssueChange::Assignee {
            assignee: Some(text("O'Hara; $(touch pwned)")),
        },
        IssueChange::Assignee { assignee: None },
        IssueChange::AddLabel {
            label: text("--force, \"x\" `touch pwned`"),
        },
        IssueChange::RemoveLabel { label: text("a,b") },
        IssueChange::Plan {
            plan: Some(text("wind-warnings")),
        },
        IssueChange::Plan { plan: None },
        IssueChange::Release,
        IssueChange::PutOff {
            until: text("2098-02-03"),
        },
        IssueChange::PutOff {
            until: text("2098-02-03T15:04:05.678Z"),
        },
        IssueChange::Close {
            reason: Some(text("Fixed; see \"berth\" $(touch pwned)")),
            force: false,
        },
    ]
}

async fn every_change_and_its_undo(mode: Mode) {
    let project = Project::new(mode);
    let app = App {
        source: project.connect().await,
        project: &project,
    };
    let parent = create(&app.source, &new_issue("Parent")).await.unwrap();
    for (state, prepare) in [
        ("open", None),
        ("in_progress", Some("--status=in_progress")),
        ("deferred", Some("--defer=2099-01-01")),
    ] {
        for change in changes() {
            let id = create(
                &app.source,
                &NewIssue {
                    description: Some(text("--force\n$(touch pwned)")),
                    assignee: Some(text("tester")),
                    labels: vec![text("a,b"), text("openspec:x"), text("openspec:paused")],
                    parent: Some(parent.clone()),
                    ..new_issue("--title $(touch pwned) `id`")
                },
            )
            .await
            .unwrap();
            let created = app.show(&id);
            assert_eq!(created["title"], "--title $(touch pwned) `id`");
            assert_eq!(created["description"], "--force\n$(touch pwned)");
            assert_eq!(
                created["labels"],
                json!(["a,b", "openspec:paused", "openspec:x"])
            );
            assert_eq!(created["parent"], json!(parent));
            if let Some(flag) = prepare {
                project.bd(&["update", &id, flag]);
            }

            let before = app.show(&id);
            let states = match app.change(&id, &change).await {
                ChangeOutcome::Changed { before, after } => (before, after),
                ChangeOutcome::Unchanged => {
                    assert_eq!(app.show(&id), before);
                    continue;
                }
                other => panic!("{mode:?} {state} {change:?}: {other:?}"),
            };
            assert_ne!(facts(&app.show(&id)), facts(&before), "{state} {change:?}");
            let outcome = app.undo(&change, &states).await;
            assert!(
                matches!(outcome, UndoOutcome::Undone { .. }),
                "{mode:?} {state} {change:?}: {outcome:?}"
            );
            // bd keeps the time work first started, and has no way to clear it.
            if !before["started_at"].is_null() {
                assert_eq!(app.show(&id)["started_at"], before["started_at"]);
            }
            assert_eq!(facts(&app.show(&id)), facts(&before), "{state} {change:?}");
        }
    }
    assert!(!project.dir.path().join("pwned").exists());
    app.source.stop().await;
}

async fn somebody_else_was_faster(mode: Mode) {
    let project = Project::new(mode);
    let app = App {
        source: project.connect().await,
        project: &project,
    };
    let priority = IssueChange::Priority { priority: 0 };
    let label = IssueChange::AddLabel {
        label: text("mine"),
    };
    let id = project.create("Contested");

    // Closed between looking and changing: nothing is written.
    let seen = app.seen(&id);
    project.bd(&["close", &id]);
    let now = Local::now().fixed_offset();
    let results = change_all(&app.source, &[seen], &priority, now).await;
    let outcome = &results.unwrap()[0].outcome;
    assert!(
        matches!(outcome, ChangeOutcome::Conflict { now: Some(now) } if now.status == "closed")
    );
    assert_eq!(app.show(&id)["priority"], 2);
    project.bd(&["reopen", &id]);

    // Any field that changed since keeps the undo from writing, also the same field.
    for foreign in ["--title=Theirs", "--priority=1"] {
        project.bd(&["update", &id, "--priority=2"]);
        let states = app.changed(&id, &priority).await;
        project.bd(&["update", &id, foreign]);
        let theirs = app.show(&id);
        let outcome = app.undo(&priority, &states).await;
        assert!(
            matches!(outcome, UndoOutcome::ChangedSince { now: Some(_) }),
            "{outcome:?}"
        );
        assert_eq!(app.show(&id), theirs);
    }
    // A comment is not a change of the issue.
    project.bd(&["update", &id, "--priority=2"]);
    let states = app.changed(&id, &priority).await;
    project.bd(&["comment", &id, "Looks urgent"]);
    assert!(matches!(
        app.undo(&priority, &states).await,
        UndoOutcome::Undone { .. }
    ));

    // Labels do not move the revision, so the label itself decides.
    let states = app.changed(&id, &label).await;
    project.bd(&["update", &id, "--title=Theirs again"]);
    assert!(matches!(
        app.undo(&label, &states).await,
        UndoOutcome::Undone { .. }
    ));
    let states = app.changed(&id, &label).await;
    project.bd(&["update", &id, "--remove-label=mine"]);
    assert!(matches!(
        app.undo(&label, &states).await,
        UndoOutcome::ChangedSince { .. }
    ));
    // A label that was there before is not ours to take away.
    project.bd(&["update", &id, "--add-label=mine"]);
    assert_eq!(app.change(&id, &label).await, ChangeOutcome::Unchanged);

    // Deleted.
    let states = app.changed(&id, &priority).await;
    project.bd(&["delete", &id, "--force"]);
    assert_eq!(
        app.undo(&priority, &states).await,
        UndoOutcome::ChangedSince { now: None }
    );
    app.source.stop().await;
}

async fn closing_names_everything_in_the_way(mode: Mode) {
    let project = Project::new(mode);
    let app = App {
        source: project.connect().await,
        project: &project,
    };
    let (blocker, epic) = (project.create("Blocker"), project.create("Epic"));
    let child = create(
        &app.source,
        &NewIssue {
            parent: Some(epic.clone()),
            ..new_issue("Child")
        },
    )
    .await
    .unwrap();
    project.bd(&["dep", "add", &epic, &blocker]);
    project.bd(&[
        "--actor",
        "ann",
        "update",
        &epic,
        "--status=in_progress",
        "--assignee=ann",
    ]);
    let close = |force| IssueChange::Close {
        reason: None,
        force,
    };
    let ChangeOutcome::Failed {
        refusal: Some(refusal),
        ..
    } = app.change(&epic, &close(false)).await
    else {
        panic!("closed")
    };
    assert_eq!(refusal.blockers, [blocker]);
    assert_eq!(refusal.open_children, [child]);
    assert_eq!(refusal.held_by.as_deref(), Some("ann"));
    assert_eq!(app.show(&epic)["status"], "in_progress");
    app.changed(&epic, &close(true)).await;
    app.source.stop().await;
}

/// One issue that is gone and one that is closed do not stop the others.
async fn many_with_failures(mode: Mode) {
    let project = Project::new(mode);
    let app = App {
        source: project.connect().await,
        project: &project,
    };
    let ids: Vec<String> = (0..5)
        .map(|n| project.create(&format!("Issue {n}")))
        .collect();
    let seen: Vec<SeenIssue> = ids.iter().map(|id| app.seen(id)).collect();
    project.bd(&["delete", &ids[1], "--force"]);
    project.bd(&["close", &ids[3]]);
    let change = IssueChange::Status {
        status: text("in_progress"),
    };
    let results = change_all(&app.source, &seen, &change, Local::now().fixed_offset())
        .await
        .unwrap();
    let kinds: Vec<&str> = results
        .iter()
        .map(|result| match result.outcome {
            ChangeOutcome::Changed { .. } => "changed",
            ChangeOutcome::Unchanged => "unchanged",
            ChangeOutcome::Conflict { .. } => "conflict",
            ChangeOutcome::Failed { .. } => "failed",
        })
        .collect();
    assert_eq!(
        kinds,
        ["changed", "conflict", "changed", "conflict", "changed"]
    );
    app.source.stop().await;
}

macro_rules! real_bd {
    ($($name:ident: $check:expr;)*) => {$(
        #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
        #[ignore = "requires BEADSPEC_TEST_BD"]
        async fn $name() {
            $check.await;
        }
    )*};
}
real_bd! {
    embedded_undo: every_change_and_its_undo(Mode::Embedded);
    server_http_undo: every_change_and_its_undo(Mode::ServerHttp);
    embedded_races: somebody_else_was_faster(Mode::Embedded);
    server_http_races: somebody_else_was_faster(Mode::ServerHttp);
    embedded_close: closing_names_everything_in_the_way(Mode::Embedded);
    server_http_close: closing_names_everything_in_the_way(Mode::ServerHttp);
    embedded_many: many_with_failures(Mode::Embedded);
    server_http_many: many_with_failures(Mode::ServerHttp);
}

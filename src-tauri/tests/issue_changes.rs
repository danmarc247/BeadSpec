//! Creating, changing and undoing with a real bd. Opt-in, like tests/status_changes.rs:
//!
//! BEADSPEC_TEST_BD=/path/to/bd cargo test --test issue_changes -- --ignored
mod common;

use beadspec_lib::bd::api::BeadsDataSource;
use beadspec_lib::code_scan::import::{import, FindingOutcome};
use beadspec_lib::code_scan::{CodeFinding, FindingLevel};
use beadspec_lib::commands::issue_changes::{
    change_all, create, undo, ChangeOutcome, IssueChange, IssueState, NewIssue, SeenIssue,
    UndoOutcome,
};
use beadspec_lib::commands::issue_fields::IssueField;
use beadspec_lib::commands::read::{load_task_detail, TaskLink};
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
            value: None,
            shown: None,
        }
    }
    async fn change(&self, id: &str, change: &IssueChange) -> ChangeOutcome {
        let now = Local::now().fixed_offset();
        let mut seen = self.seen(id);
        if let IssueChange::Edit { field, .. } = change {
            seen.value = field.read(&self.show(id));
        }
        let mut results = change_all(&self.source, &[seen], change, now)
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
            until: Some(text("2098-02-03")),
        },
        IssueChange::PutOff {
            until: Some(text("2098-02-03T15:04:05.678Z")),
        },
        IssueChange::PutOff { until: None },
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

fn edit(field: IssueField, value: Option<&str>) -> IssueChange {
    IssueChange::Edit {
        field,
        value: value.map(text),
    }
}

/// From empty to a value, to another one, and to empty again; then all of it undone.
async fn every_edit_and_its_undo(mode: Mode) {
    use IssueField::*;
    let project = Project::new(mode);
    let app = App {
        source: project.connect().await,
        project: &project,
    };
    let (one, two) = (project.create("Epic one"), project.create("Epic two"));
    let hostile = "--force\n$(touch pwned) `id` \"q\" \u{e4}\n\n- [ ] x\n";
    for (field, first, second) in [
        (Title, "--title $(touch pwned)", "Plain"),
        (Description, hostile, "b"),
        (Design, hostile, "b"),
        (AcceptanceCriteria, hostile, "b"),
        (Notes, hostile, "b"),
        (Due, "2098-02-03", "2098-02-03T15:04:05+01:00"),
        (Estimate, "90", "15"),
        (ExternalRef, "gh-9", "https://example.invalid/a?b=c&d"),
        (Parent, &one, &two),
    ] {
        let id = project.create("Berth plan");
        let mut done = Vec::new();
        let empty = (field != Title).then_some(None);
        for value in [Some(Some(first)), Some(Some(second)), empty]
            .into_iter()
            .flatten()
        {
            let change = edit(field, value);
            let was = field.read(&app.show(&id));
            let states = app.changed(&id, &change).await;
            assert_eq!(states.0.value, was, "{mode:?} {field:?}");
            let now = field.read(&app.show(&id));
            assert!(
                field.is_same(now.as_deref(), value),
                "{mode:?} {field:?}: {now:?}"
            );
            assert_eq!(app.change(&id, &change).await, ChangeOutcome::Unchanged);
            done.push((change, states));
        }
        for (change, states) in done.iter().rev() {
            let outcome = app.undo(change, states).await;
            assert!(
                matches!(outcome, UndoOutcome::Undone { .. }),
                "{mode:?} {change:?}: {outcome:?}"
            );
            let now = field.read(&app.show(&id));
            assert!(field.is_same(now.as_deref(), states.0.value.as_deref()));
        }
    }
    assert!(!project.dir.path().join("pwned").exists());
    app.source.stop().await;
}

async fn an_edit_never_replaces_the_text_of_somebody_else(mode: Mode) {
    let project = Project::new(mode);
    let app = App {
        source: project.connect().await,
        project: &project,
    };
    let id = project.create("Contested");
    let now = Local::now().fixed_offset();
    let mine = edit(IssueField::Notes, Some("mine"));
    let seen = app.seen(&id);

    // Another field is no reason to stop, not even for the undo.
    project.bd(&["update", &id, "--priority=0", "--design=theirs"]);
    let results = change_all(&app.source, std::slice::from_ref(&seen), &mine, now).await;
    let ChangeOutcome::Changed { before, after } = results.unwrap().remove(0).outcome else {
        panic!("not changed")
    };
    project.bd(&["update", &id, "--design=again"]);
    let states = (before, after);
    assert!(matches!(
        app.undo(&mine, &states).await,
        UndoOutcome::Undone { .. }
    ));
    assert_eq!(app.show(&id)["design"], "again");

    let states = app.changed(&id, &mine).await;
    project.bd(&["update", &id, "--append-notes=theirs"]);
    let theirs = app.show(&id);
    // `seen` is from the time when there were no notes.
    let results = change_all(
        &app.source,
        &[seen],
        &edit(IssueField::Notes, Some("b")),
        now,
    )
    .await;
    let ChangeOutcome::Conflict { now: Some(now) } = &results.unwrap()[0].outcome else {
        panic!("no conflict")
    };
    assert_eq!(now.value.as_deref(), Some("mine\ntheirs"));
    assert!(matches!(
        app.undo(&mine, &states).await,
        UndoOutcome::ChangedSince { now: Some(_) }
    ));
    assert_eq!(app.show(&id), theirs);
    app.source.stop().await;
}

async fn every_link_and_its_undo(mode: Mode) {
    let project = Project::new(mode);
    let app = App {
        source: project.connect().await,
        project: &project,
    };
    let (a, b) = (project.create("A"), project.create("B"));
    let links = || async {
        let detail = load_task_detail(&app.source, &a).await.unwrap();
        detail.links
    };
    for kind in ["blocks", "discovered-from", "related", "relates-to"] {
        for outgoing in [true, false] {
            let link = TaskLink {
                id: b.clone(),
                kind: kind.into(),
                outgoing,
            };
            let add = IssueChange::AddLink { link: link.clone() };
            let remove = IssueChange::RemoveLink { link: link.clone() };
            assert_eq!(app.change(&a, &remove).await, ChangeOutcome::Unchanged);
            let added = app.changed(&a, &add).await;
            assert!(links().await.contains(&link), "{mode:?} {link:?}");
            assert_eq!(app.change(&a, &add).await, ChangeOutcome::Unchanged);
            let other = IssueChange::AddLink {
                link: TaskLink {
                    kind: "tracks".into(),
                    ..link.clone()
                },
            };
            assert!(matches!(
                app.change(&a, &other).await,
                ChangeOutcome::Conflict { now: Some(_) }
            ));
            let removed = app.changed(&a, &remove).await;
            assert_eq!(links().await, []);
            for (change, states, count) in [(&remove, &removed, true), (&add, &added, false)] {
                let outcome = app.undo(change, states).await;
                assert!(
                    matches!(outcome, UndoOutcome::Undone { .. }),
                    "{mode:?} {change:?}: {outcome:?}"
                );
                assert_eq!(links().await.contains(&link), count);
            }
            assert!(matches!(
                app.undo(&add, &added).await,
                UndoOutcome::ChangedSince { .. }
            ));
        }
    }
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
        // A change within the same second is not told apart, see is_version().
        tokio::time::sleep(std::time::Duration::from_millis(1100)).await;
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

/// The key has to come back from the database, or the same scan would create its issues again.
async fn a_finding_is_imported_once(mode: Mode) {
    let project = Project::new(mode);
    let finding = |key: &str| CodeFinding {
        key: key.into(),
        tool: text("Scanner"),
        rule: text("js/redos"),
        rule_text: None,
        help_url: None,
        level: FindingLevel::Warning,
        priority: 2,
        message: text("Slow \"pattern\" $(touch pwned)"),
        file: Some(text("src/a.ts")),
        line: Some(7),
        code: None,
    };
    let findings = [finding("aaa111"), finding("bbb222")];
    let labels = [text("code-scan")];
    let first = project.connect().await;
    let results = import(&first, &findings[..1], &labels, None).await.unwrap();
    let FindingOutcome::Created { id } = results[0].outcome.clone() else {
        panic!("{results:?}");
    };
    let issue = project.json(&["show", &id])[0].clone();
    assert_eq!(issue["issue_type"], "bug");
    assert_eq!(issue["labels"], json!(["code-scan"]));
    assert!(issue["description"]
        .as_str()
        .unwrap()
        .contains("src/a.ts:7"));
    first.stop().await;

    // A new connection reads everything from the database.
    let second = project.connect().await;
    let results = import(&second, &findings, &labels, None).await.unwrap();
    assert_eq!(results[0].outcome, FindingOutcome::Exists { id });
    assert!(matches!(results[1].outcome, FindingOutcome::Created { .. }));
    second.stop().await;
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
    embedded_edits: every_edit_and_its_undo(Mode::Embedded);
    server_http_edits: every_edit_and_its_undo(Mode::ServerHttp);
    embedded_edit_races: an_edit_never_replaces_the_text_of_somebody_else(Mode::Embedded);
    server_http_edit_races: an_edit_never_replaces_the_text_of_somebody_else(Mode::ServerHttp);
    embedded_links: every_link_and_its_undo(Mode::Embedded);
    server_http_links: every_link_and_its_undo(Mode::ServerHttp);
    joined_undo: every_change_and_its_undo(Mode::Joined);
    embedded_races: somebody_else_was_faster(Mode::Embedded);
    server_http_races: somebody_else_was_faster(Mode::ServerHttp);
    joined_races: somebody_else_was_faster(Mode::Joined);
    embedded_close: closing_names_everything_in_the_way(Mode::Embedded);
    server_http_close: closing_names_everything_in_the_way(Mode::ServerHttp);
    joined_close: closing_names_everything_in_the_way(Mode::Joined);
    embedded_import: a_finding_is_imported_once(Mode::Embedded);
    server_http_import: a_finding_is_imported_once(Mode::ServerHttp);
    joined_import: a_finding_is_imported_once(Mode::Joined);
    embedded_many: many_with_failures(Mode::Embedded);
    server_http_many: many_with_failures(Mode::ServerHttp);
    joined_many: many_with_failures(Mode::Joined);
}

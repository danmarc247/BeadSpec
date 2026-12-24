//! The answers and the postponing of "Needs you", carried out by a real bd. Opt-in, in a
//! disposable project. Point HOME at an empty folder to keep bd away from your own settings.
//!
//! BEADSPEC_TEST_BD=/path/to/bd cargo test --test needs_you_writes -- --ignored
use beadspec_lib::bd::api::BeadsDataSource;
use beadspec_lib::commands::issue_changes::{
    change_all, undo, ChangeOutcome, IssueChange, IssueState, SeenIssue, Shown, UndoOutcome,
};
use beadspec_lib::commands::needs_you::{
    answer, close_unanswered, load_replies, AnswerOutcome, AnswerThen,
};
use chrono::Local;
use serde_json::Value;
use std::collections::HashMap;
use std::path::Path;
use std::process::Command;

fn bd(dir: &Path, actor: &str, args: &[&str]) -> String {
    let binary = std::env::var("BEADSPEC_TEST_BD").expect("BEADSPEC_TEST_BD: path of a bd binary");
    let output = Command::new(binary)
        .args(["--actor", actor])
        .args(args)
        .current_dir(dir)
        .output()
        .unwrap();
    assert!(output.status.success(), "{args:?}: {output:?}");
    String::from_utf8(output.stdout).unwrap()
}
fn seen(id: &str, status: &str, assignee: Option<&str>, is_question: bool) -> SeenIssue {
    let shown = Shown {
        is_question,
        updated_at: None,
    };
    SeenIssue {
        id: id.into(),
        status: status.into(),
        priority: 2,
        assignee: assignee.map(Into::into),
        value: None,
        shown: Some(shown),
    }
}
async fn change(source: &BeadsDataSource, seen: SeenIssue, change: &IssueChange) -> ChangeOutcome {
    let now = Local::now().fixed_offset();
    let mut results = change_all(source, &[seen], change, now).await.unwrap();
    results.remove(0).outcome
}
fn changed(outcome: ChangeOutcome) -> (IssueState, IssueState) {
    match outcome {
        ChangeOutcome::Changed { before, after } => (before, after),
        other => panic!("{other:?}"),
    }
}
fn create(dir: &Path, status: &str) -> String {
    let id = bd(
        dir,
        "agent",
        &["create", "Which colour?", "--labels=human", "--silent"],
    );
    let id = id.trim().to_owned();
    if status != "open" {
        bd(
            dir,
            "agent",
            &["update", &id, &format!("--status={status}")],
        );
    }
    id
}
async fn state(source: &BeadsDataSource, id: &str) -> (String, bool, Vec<String>, bool) {
    let issue = source.get_issue(id).await.unwrap();
    let strings = |value: &Value, key: Option<&str>| -> Vec<String> {
        value
            .as_array()
            .into_iter()
            .flatten()
            .map(|v| {
                key.map_or(v, |key| &v[key])
                    .as_str()
                    .unwrap()
                    .trim()
                    .to_owned()
            })
            .collect()
    };
    (
        issue["status"].as_str().unwrap().to_owned(),
        strings(&issue["labels"], None).contains(&"human".to_owned()),
        strings(&issue["comments"], Some("text")),
        issue["defer_until"].is_string(),
    )
}

#[tokio::test]
#[ignore = "needs a bd binary in BEADSPEC_TEST_BD"]
async fn answers_and_dates_do_what_the_view_says() {
    let project = tempfile::tempdir().unwrap();
    let dir = project.path();
    assert!(Command::new("git")
        .args(["init", "-q"])
        .current_dir(dir)
        .status()
        .unwrap()
        .success());
    bd(
        dir,
        "agent",
        &["init", "-p", "T", "-q", "--skip-agents", "--skip-hooks"],
    );
    let binary = std::env::var("BEADSPEC_TEST_BD").unwrap();
    let source = BeadsDataSource::connect(&dir.to_string_lossy(), &binary, "me")
        .await
        .unwrap();

    let closed = create(dir, "open");
    let done = answer(&source, &closed, "- yes", AnswerThen::Close, false).await;
    assert_eq!(done, Ok(AnswerOutcome::Done));
    let expected = ("closed".into(), true, vec!["Response: - yes".into()], false);
    assert_eq!(state(&source, &closed).await, expected);
    let again = answer(&source, &closed, "no", AnswerThen::Close, false).await;
    assert_eq!(
        again,
        Ok(AnswerOutcome::NotWaiting {
            status: "closed".into()
        })
    );
    // "Reopen" asks the question again.
    let reopen = IssueChange::Status {
        status: "open".into(),
    };
    changed(change(&source, seen(&closed, "closed", None, false), &reopen).await);
    assert_eq!(state(&source, &closed).await.0, "open");

    let back = create(dir, "in_progress");
    let done = answer(&source, &back, "--help", AnswerThen::HandBack, false).await;
    assert_eq!(done, Ok(AnswerOutcome::Done));
    let expected = ("in_progress".into(), false, vec!["--help".into()], false);
    assert_eq!(state(&source, &back).await, expected);

    let retry = create(dir, "open");
    let done = answer(&source, &retry, "x", AnswerThen::Close, true).await;
    assert_eq!(done, Ok(AnswerOutcome::Done));
    assert_eq!(
        state(&source, &retry).await,
        ("closed".into(), true, vec![], false)
    );

    // Somebody answered it. bd itself would close it all the same.
    let dismissed = close_unanswered(&source, &back).await;
    assert!(matches!(dismissed, Ok(AnswerOutcome::NotWaiting { .. })));
    assert_eq!(state(&source, &back).await.0, "in_progress");

    let held = create(dir, "open");
    bd(dir, "agent", &["update", &held, "--claim"]);
    let release = IssueChange::Release;
    let theirs = || seen(&held, "in_progress", Some("agent"), true);
    let (before, after) = changed(change(&source, theirs(), &release).await);
    assert_eq!((after.status.as_str(), &after.assignee), ("open", &None));
    let undone = undo(&source, &release, &before, &after).await;
    assert!(
        matches!(undone, Ok(UndoOutcome::Undone { .. })),
        "{undone:?}"
    );
    let (before, after) = changed(change(&source, theirs(), &release).await);
    bd(dir, "somebody", &["update", &held, "--claim"]);
    let late_undo = undo(&source, &release, &before, &after).await;
    assert!(matches!(late_undo, Ok(UndoOutcome::ChangedSince { .. })));
    let dismissed = close_unanswered(&source, &held).await;
    assert!(matches!(dismissed, Ok(AnswerOutcome::Done)));
    assert_eq!(state(&source, &held).await.0, "closed");

    let put_off = IssueChange::PutOff {
        until: Some("2099-01-04".into()),
    };
    for status in ["open", "in_progress", "blocked"] {
        let is_held = status == "in_progress";
        let id = create(dir, if is_held { "open" } else { status });
        if is_held {
            bd(dir, "agent", &["update", &id, "--claim"]);
        }
        let shown = seen(&id, status, None, true);
        let (before, after) = changed(change(&source, shown, &put_off).await);
        let expected = ("deferred".into(), true, vec![], true);
        assert_eq!(state(&source, &id).await, expected);
        let undone = undo(&source, &put_off, &before, &after).await;
        assert!(
            matches!(undone, Ok(UndoOutcome::Undone { .. })),
            "{undone:?}"
        );
        let expected = (status.into(), true, vec![], false);
        assert_eq!(state(&source, &id).await, expected);
    }
    // Answered in the meantime: the work that goes on is not put off.
    let late = change(&source, seen(&back, "in_progress", None, true), &put_off).await;
    assert!(matches!(late, ChangeOutcome::Conflict { .. }), "{late:?}");

    // An issue whose date has passed goes back to exactly that date.
    let late = create(dir, "open");
    bd(dir, "agent", &["defer", &late, "--until=2020-01-04"]);
    let date = source.get_issue(&late).await.unwrap()["defer_until"].clone();
    for next in [&put_off, &reopen] {
        let shown = seen(&late, "deferred", None, true);
        let (before, after) = changed(change(&source, shown, next).await);
        let undone = undo(&source, next, &before, &after).await;
        assert!(
            matches!(undone, Ok(UndoOutcome::Undone { .. })),
            "{undone:?}"
        );
        let now = source.get_issue(&late).await.unwrap();
        assert_eq!(
            (&now["status"], &now["defer_until"]),
            (&"deferred".into(), &date)
        );
    }

    assert_eq!(
        load_replies(&source, &mut HashMap::new())
            .await
            .unwrap()
            .items,
        []
    );
    bd(dir, "agent", &["comment", &back, "Done, please look."]);
    // Changes from outside are noticed after a few seconds.
    let mut replies = Vec::new();
    for _ in 0..20 {
        replies = load_replies(&source, &mut HashMap::new())
            .await
            .unwrap()
            .items;
        if !replies.is_empty() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    }
    assert_eq!(replies.len(), 1);
    assert_eq!(
        (replies[0].id.as_str(), replies[0].author.as_str()),
        (back.as_str(), "agent")
    );
    source.stop().await;
}

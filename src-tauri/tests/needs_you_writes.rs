//! The answers and the postponing of "Needs you", carried out by a real bd. Opt-in, in a
//! disposable project. Point HOME at an empty folder to keep bd away from your own settings.
//!
//! BEADSPEC_TEST_BD=/path/to/bd cargo test --test needs_you_writes -- --ignored
use beadspec_lib::bd::api::BeadsDataSource;
use beadspec_lib::commands::needs_you::{
    answer, bring_back, close_unanswered, load_replies, move_issue, put_off, AnswerOutcome,
    AnswerThen, MoveOutcome, PutOffOutcome, SeenAs,
};
use beadspec_lib::commands::write::set_issue_status;
use serde_json::Value;
use sqlx::types::chrono::Local;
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
fn seen(status: &str) -> SeenAs {
    SeenAs {
        status: status.into(),
        is_question: true,
        updated_at: None,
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
    set_issue_status(&source, &closed, "open", false)
        .await
        .unwrap();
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
    assert!(matches!(dismissed, Ok(MoveOutcome::Changed { .. })));
    assert_eq!(state(&source, &back).await.0, "in_progress");

    let held = create(dir, "open");
    bd(dir, "agent", &["update", &held, "--claim"]);
    let moved = move_issue(&source, &held, &seen("in_progress"), "open", Some("")).await;
    let previous_assignee = Some("agent".to_owned());
    assert_eq!(moved, Ok(MoveOutcome::Done { previous_assignee }));
    bd(dir, "somebody", &["update", &held, "--claim"]);
    let late_undo = move_issue(&source, &held, &seen("open"), "in_progress", Some("agent")).await;
    assert!(matches!(late_undo, Ok(MoveOutcome::Changed { .. })));
    let dismissed = close_unanswered(&source, &held).await;
    assert!(matches!(dismissed, Ok(MoveOutcome::Done { .. })));
    assert_eq!(state(&source, &held).await.0, "closed");

    let today = Local::now().date_naive();
    for status in ["open", "in_progress", "blocked"] {
        let id = create(dir, status);
        let done = put_off(&source, &id, "2099-01-04", today, &seen(status))
            .await
            .unwrap();
        let PutOffOutcome::Done {
            previous_status,
            previous_until,
        } = done
        else {
            panic!("{done:?}")
        };
        assert_eq!((previous_status.as_str(), &previous_until), (status, &None));
        assert_eq!(
            state(&source, &id).await,
            ("deferred".into(), true, vec![], true)
        );
        let undone = bring_back(&source, &id, &previous_status, None).await;
        assert!(
            matches!(undone, Ok(PutOffOutcome::Done { .. })),
            "{undone:?}"
        );
        assert_eq!(
            state(&source, &id).await,
            (status.into(), true, vec![], false)
        );
    }
    // An issue whose date has passed goes back to exactly that date.
    let late = create(dir, "open");
    bd(dir, "agent", &["defer", &late, "--until=2020-01-04"]);
    let PutOffOutcome::Done {
        previous_until: Some(before),
        ..
    } = put_off(&source, &late, "2099-01-04", today, &seen("deferred"))
        .await
        .unwrap()
    else {
        panic!("no date")
    };
    bring_back(&source, &late, "deferred", Some(&before))
        .await
        .unwrap();
    assert_eq!(
        source.get_issue(&late).await.unwrap()["defer_until"],
        before.as_str()
    );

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

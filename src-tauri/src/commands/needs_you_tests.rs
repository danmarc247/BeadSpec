use super::*;
use crate::bd::fake::FakeBd;
use serde_json::json;

fn issue(status: &str, labels: &[&str], comments: &[(&str, &str)]) -> Value {
    json!([{"id": "B-1", "title": "Which colour?", "status": status, "labels": labels,
        "comments": comments.iter().map(|(author, text)| json!({"author": author, "text": text,
            "created_at": "2026-01-01T00:00:00Z"})).collect::<Vec<_>>()}])
}
fn writes(fake: &FakeBd) -> Vec<String> {
    let mut calls = fake.calls();
    calls.retain(|call| !call.starts_with("show"));
    calls
}

#[tokio::test]
async fn answering_and_closing_uses_the_command_made_for_it() {
    let fake = FakeBd::new();
    fake.answer("show", &issue("open", &["human"], &[]));
    fake.write("human", "ok");
    let source = fake.connect().await;
    let outcome = answer(&source, "B-1", "- yes", AnswerThen::Close, false).await;
    assert_eq!(outcome, Ok(AnswerOutcome::Done));
    assert_eq!(writes(&fake), ["human respond B-1 --response=- yes"]);
}

#[tokio::test]
async fn handing_back_comments_first_and_then_removes_the_label() {
    let fake = FakeBd::new();
    fake.answer("show", &issue("open", &["human"], &[]));
    fake.write("comment", "ok");
    fake.write("update", "ok");
    fake.answer(
        "update.then-show",
        &issue("open", &[], &[("tester", "Yellow")]),
    );
    let source = fake.connect().await;
    let outcome = answer(&source, "B-1", "Yellow", AnswerThen::HandBack, false).await;
    assert_eq!(outcome, Ok(AnswerOutcome::Done));
    assert_eq!(
        writes(&fake),
        ["comment B-1 -- Yellow", "update B-1 --remove-label=human"]
    );
}

#[tokio::test]
async fn a_second_try_does_not_repeat_the_comment() {
    let fake = FakeBd::new();
    fake.answer("show", &issue("open", &["human"], &[]));
    fake.write("comment", "ok");
    fake.fail("update", "database is locked");
    let source = fake.connect().await;
    let first = answer(&source, "B-1", "Yellow", AnswerThen::HandBack, false)
        .await
        .unwrap();
    let AnswerOutcome::CommentOnly { error } = first else {
        panic!("{first:?}")
    };
    assert!(error.contains("database is locked"), "{error}");

    fake.recover("update");
    fake.write("update", "ok");
    fake.answer("update.then-show", &issue("open", &[], &[]));
    fake.forget_calls();
    let second = answer(&source, "B-1", "Yellow", AnswerThen::HandBack, true).await;
    assert_eq!(second, Ok(AnswerOutcome::Done));
    assert_eq!(writes(&fake), ["update B-1 --remove-label=human"]);
}

#[tokio::test]
async fn a_failed_comment_changes_nothing_else() {
    let fake = FakeBd::new();
    fake.answer("show", &issue("open", &["human"], &[]));
    fake.fail("comment", "disk full");
    let source = fake.connect().await;
    let outcome = answer(&source, "B-1", "Yellow", AnswerThen::HandBack, false).await;
    assert!(outcome.unwrap_err().contains("disk full"));
    assert_eq!(fake.count("update"), 0);
}

#[tokio::test]
async fn a_half_done_close_is_told_apart_from_a_failed_one() {
    let fake = FakeBd::new();
    fake.answer("show", &issue("open", &["human"], &[]));
    fake.fail("human", "cannot close: blocked by B-2");
    let source = fake.connect().await;
    let nothing = answer(&source, "B-1", "Yes", AnswerThen::Close, false).await;
    assert!(nothing.unwrap_err().contains("blocked by B-2"));

    // The comment arrived this time.
    fake.answer(
        "human.failed-show",
        &issue("open", &["human"], &[("tester", "Response: Yes")]),
    );
    let half = answer(&source, "B-1", "Yes", AnswerThen::Close, false).await;
    assert!(
        matches!(half, Ok(AnswerOutcome::CommentOnly { .. })),
        "{half:?}"
    );

    fake.write("close", "ok");
    fake.forget_calls();
    let retry = answer(&source, "B-1", "Yes", AnswerThen::Close, true).await;
    assert_eq!(retry, Ok(AnswerOutcome::Done));
    assert_eq!(writes(&fake), ["close B-1 --reason=Responded"]);
}

#[tokio::test]
async fn a_question_that_somebody_else_settled_is_left_alone() {
    let fake = FakeBd::new();
    let source = fake.connect().await;
    for (status, labels) in [("closed", &["human"][..]), ("open", &[])] {
        fake.answer("show", &issue(status, labels, &[]));
        for then in [AnswerThen::Close, AnswerThen::HandBack] {
            let outcome = answer(&source, "B-1", "Yes", then, false).await;
            let status = status.to_owned();
            assert_eq!(outcome, Ok(AnswerOutcome::NotWaiting { status }));
        }
    }
    assert_eq!(writes(&fake), [""; 0]);
}

/// bd can time out after it has written. Trying again would write the comment twice.
#[tokio::test]
async fn a_comment_that_arrived_in_spite_of_an_error_is_not_written_again() {
    let fake = FakeBd::new();
    fake.answer("show", &issue("open", &["human"], &[]));
    fake.fail("comment", "timed out");
    let arrived = issue("open", &["human"], &[("tester", "Yellow")]);
    fake.answer("comment.failed-show", &arrived);
    fake.write("update", "ok");
    fake.answer("update.then-show", &issue("open", &[], &[]));
    let source = fake.connect().await;
    let outcome = answer(&source, "B-1", "Yellow", AnswerThen::HandBack, false).await;
    assert_eq!(outcome, Ok(AnswerOutcome::Done));

    fake.answer("comment.failed-show", &arrived);
    assert_eq!(comment_once(&source, "B-1", "Yellow").await, Ok(()));
    let failed = comment_once(&source, "B-1", "Green").await;
    assert!(failed.unwrap_err().contains("timed out"));
}

#[tokio::test]
async fn closing_without_an_answer_leaves_an_answered_question_alone() {
    let fake = FakeBd::new();
    fake.answer("show", &issue("in_progress", &[], &[]));
    fake.write("human", "ok");
    let source = fake.connect().await;
    let changed = AnswerOutcome::NotWaiting {
        status: "in_progress".into(),
    };
    assert_eq!(close_unanswered(&source, "B-1").await, Ok(changed));
    assert_eq!(writes(&fake), [""; 0]);

    fake.answer("show", &issue("open", &["human"], &[]));
    fake.answer("human.then-show", &issue("closed", &["human"], &[]));
    let done = close_unanswered(&source, "B-1").await;
    assert_eq!(done, Ok(AnswerOutcome::Done));
    assert_eq!(writes(&fake), ["human dismiss B-1"]);
}

#[tokio::test]
async fn replies_are_read_together_and_only_when_a_count_changed() {
    let fake = FakeBd::new();
    fake.write(
        "list",
        include_str!("../../tests/fixtures/needs-you/list.json"),
    );
    fake.write(
        "show",
        include_str!("../../tests/fixtures/needs-you/comments.json"),
    );
    let source = fake.connect().await;
    let mut known = HashMap::new();
    // Everything in the recording was written to by "me", and here "tester" asks.
    let replies = load_replies(&source, &mut known).await.unwrap();
    assert_eq!(replies.items, []);
    assert_eq!(fake.count("show"), 1);
    load_replies(&source, &mut known).await.unwrap();
    assert_eq!(fake.count("show"), 1);

    known.get_mut("harbor-7qa").unwrap().0 = 1;
    load_replies(&source, &mut known).await.unwrap();
    let last = fake.calls().pop().unwrap();
    assert_eq!(last, "show harbor-7qa --include-comments --json");
}

#[tokio::test]
async fn joined_server_questions_use_cached_snapshot() {
    let fake = FakeBd::new();
    fake.answer(
        "context",
        &json!({
            "beads_dir": format!("{}/.beads", fake.path()),
            "backend": "http",
            "dolt_mode": "server",
            "database": "T"
        }),
    );
    fake.answer("ready", &json!([]));
    fake.answer(
        "list",
        &json!([
            {"id": "B-1", "title": "Waiting", "status": "open", "labels": ["human"], "description": "Pick A or B"},
            {"id": "B-2", "title": "Closed", "status": "closed", "labels": ["human"], "description": "Done"},
            {"id": "B-3", "title": "Deleted", "status": "deleted", "labels": ["human"], "description": "Gone"},
            {"id": "B-4", "title": "Normal", "status": "open", "labels": ["area:ui"], "description": "Regular"}
        ]),
    );
    let source = fake.connect().await;
    assert!(source.is_joined());

    let first = questions(&source).await.unwrap();
    let second = questions(&source).await.unwrap();
    assert_eq!(first.len(), 1);
    assert_eq!(first[0]["id"], "B-1");
    assert_eq!(first[0]["description"], "Pick A or B");
    assert_eq!(first, second);
    // Snapshot was populated once and reused on the second call.
    assert_eq!(fake.count("list"), 1);
}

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

fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 1, 5).unwrap()
}

#[tokio::test]
async fn putting_off_remembers_what_to_go_back_to() {
    let fake = FakeBd::new();
    fake.answer("show", &issue("in_progress", &[], &[]));
    fake.write("defer", "ok");
    fake.answer("defer.then-show", &issue("deferred", &[], &[]));
    let source = fake.connect().await;
    let outcome = put_off(&source, "B-1", "2026-01-06", today()).await;
    assert_eq!(
        outcome,
        Ok(PutOffOutcome::Done {
            previous_status: "in_progress".into(),
            previous_until: None
        })
    );
    assert_eq!(writes(&fake), ["defer B-1 --until=2026-01-06"]);

    fake.write("update", "ok");
    fake.answer("update.then-show", &issue("in_progress", &[], &[]));
    fake.forget_calls();
    let back = bring_back(&source, "B-1", "in_progress", None).await;
    assert!(matches!(back, Ok(PutOffOutcome::Done { .. })));
    assert_eq!(writes(&fake), ["update B-1 --status=in_progress --defer="]);
}

#[tokio::test]
async fn putting_off_never_opens_a_closed_issue() {
    let fake = FakeBd::new();
    fake.answer("show", &issue("closed", &["human"], &[]));
    let source = fake.connect().await;
    let changed = Ok(PutOffOutcome::Changed {
        status: "closed".into(),
    });
    assert_eq!(
        put_off(&source, "B-1", "2026-01-06", today()).await,
        changed
    );
    assert_eq!(bring_back(&source, "B-1", "open", None).await, changed);
    assert_eq!(writes(&fake), [""; 0]);
}

#[tokio::test]
async fn only_a_later_day_is_accepted() {
    let fake = FakeBd::new();
    let source = fake.connect().await;
    // bd reads "+1m" as one month, and takes past dates with a warning.
    for until in [
        "2026-01-05",
        "2025-12-31",
        "+1m",
        "tomorrow",
        "2026-02-30",
        "",
    ] {
        assert!(
            put_off(&source, "B-1", until, today()).await.is_err(),
            "{until}"
        );
    }
    assert_eq!(fake.calls(), [""; 0]);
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

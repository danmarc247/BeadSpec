use super::*;
#[cfg(unix)]
use serde_json::json;

#[test]
fn effect_of_distinguishes_reads_journaled_writes_and_unjournaled_writes() {
    assert_eq!(effect_of(&["list", "--json"]), Effect::None);
    assert_eq!(effect_of(&["show", "B-1", "--json"]), Effect::None);
    assert_eq!(effect_of(&["dep", "list", "B-1"]), Effect::None);
    assert_eq!(effect_of(&["export", "--all"]), Effect::None);
    assert_eq!(effect_of(&["import", "-"]), Effect::Unjournaled);
    assert_eq!(effect_of(&["vc", "status", "--json"]), Effect::None);
    assert_eq!(effect_of(&["doctor", "--json"]), Effect::None);
    assert_eq!(effect_of(&["doctor", "--fix"]), Effect::Unjournaled);
    assert_eq!(effect_of(&["comments", "list", "B-1"]), Effect::None);
    assert_eq!(
        effect_of(&["comments", "add", "B-1", "hi"]),
        Effect::Journaled
    );
    assert_eq!(effect_of(&["sql", "--json", DATABASE_HASH]), Effect::None);
    assert_eq!(
        effect_of(&["sql", "delete from issues"]),
        Effect::Unjournaled
    );
    assert_eq!(
        effect_of(&["update", "B-1", "--status=closed"]),
        Effect::Journaled
    );
    assert_eq!(effect_of(&["dep", "add", "B-1", "B-2"]), Effect::Journaled);
    assert_eq!(effect_of(&["import", "file.jsonl"]), Effect::Unjournaled);
    assert_eq!(effect_of(&["cook", "release", "--json"]), Effect::None);
    assert_eq!(
        effect_of(&["cook", "release", "--persist"]),
        Effect::Unjournaled
    );
    assert_eq!(
        effect_of(&["mol", "pour", "release", "--dry-run"]),
        Effect::None
    );
    assert_eq!(
        effect_of(&["mol", "pour", "release", "--json"]),
        Effect::Unjournaled
    );
}

#[test]
fn parse_page_accepts_cli_array_and_http_envelope() {
    let array: Page<Value> = parse_page(r#"[{"id":"B-1"}]"#).unwrap();
    assert_eq!(array.items.len(), 1);
    assert!(!array.has_more);
    assert_eq!(array.next_cursor, None);

    let envelope: Page<Value> = parse_page(
        r#"{"issues":[{"id":"B-1"},{"id":"B-2"}],"has_more":true,"next_cursor":"cur-2"}"#,
    )
    .unwrap();
    assert_eq!(envelope.items.len(), 2);
    assert!(envelope.has_more);
    assert_eq!(envelope.next_cursor.as_deref(), Some("cur-2"));

    assert!(parse_page::<Value>("not-json").is_err());
}

#[cfg(unix)]
#[tokio::test]
async fn concurrent_snapshot_reads_share_one_list_and_respect_read_window() {
    let fake = crate::bd::fake::FakeBd::new();
    fake.answer(
        "list",
        &json!([{"id":"B-1","title":"First","status":"open","priority":2}]),
    );
    fake.write("list.delay", "0.05");
    let source = fake.connect().await;

    let (a, b, c) = tokio::join!(source.snapshot(), source.snapshot(), source.snapshot());
    let (a, b, c) = (a.unwrap(), b.unwrap(), c.unwrap());
    assert_eq!(a.revision, b.revision);
    assert_eq!(b.revision, c.revision);
    assert_eq!(fake.count("list"), 1);

    // Subsequent call within READ_WINDOW reuses the cached snapshot.
    let d = source.snapshot().await.unwrap();
    assert_eq!(d.revision, a.revision);
    assert_eq!(fake.count("list"), 1);
}

#[cfg(unix)]
#[tokio::test]
async fn own_writes_mark_snapshot_stale_immediately() {
    let fake = crate::bd::fake::FakeBd::new();
    fake.answer(
        "list",
        &json!([{"id":"B-1","title":"Before","status":"open","priority":2}]),
    );
    fake.answer("update", &json!({"id":"B-1"}));
    let source = fake.connect().await;

    let before = source.snapshot().await.unwrap();
    assert_eq!(before.get("B-1").unwrap().task.title, "Before");
    assert_eq!(fake.count("list"), 1);

    // Simulate own write updating bd state.
    fake.answer(
        "list",
        &json!([{"id":"B-1","title":"After","status":"in_progress","priority":2}]),
    );
    source
        .run_cli(&["update", "B-1", "--status=in_progress"])
        .await
        .unwrap();

    // Even inside READ_WINDOW, the next snapshot() must reload immediately.
    let after = source.snapshot().await.unwrap();
    assert_eq!(after.get("B-1").unwrap().task.title, "After");
    assert_ne!(after.revision, before.revision);
    assert_eq!(fake.count("list"), 2);
}

#[cfg(unix)]
#[tokio::test]
async fn check_for_changes_uses_commit_fingerprint_and_reloads_when_commit_or_ephemeral_moves() {
    let fake = crate::bd::fake::FakeBd::new();
    fake.answer(
        "list",
        &json!([{"id":"B-1","title":"One","status":"open","priority":2}]),
    );
    fake.answer("commit", &json!({"branch":"main","commit":"c1"}));
    fake.answer("count", &json!({"count":1}));
    let source = fake.connect().await;

    let first = source.snapshot().await.unwrap();
    assert_eq!(fake.count("list"), 1);

    // Same commit + same count => no full list reload.
    let second = source.check_for_changes().await.unwrap();
    assert_eq!(second.revision, first.revision);
    assert_eq!(fake.count("list"), 1);

    // Commit moves with unchanged rows => reloads list but preserves revision.
    fake.answer("commit", &json!({"branch":"main","commit":"c2"}));
    let third = source.check_for_changes().await.unwrap();
    assert_eq!(fake.count("list"), 2);
    assert_eq!(third.revision, first.revision);

    // Commit moves with changed row => reloads list and bumps revision.
    fake.answer("commit", &json!({"branch":"main","commit":"c3"}));
    fake.answer(
        "list",
        &json!([{"id":"B-1","title":"Updated","status":"closed","priority":2}]),
    );
    let fourth = source.check_for_changes().await.unwrap();
    assert_eq!(fake.count("list"), 3);
    assert_ne!(fourth.revision, first.revision);
    assert_eq!(fourth.get("B-1").unwrap().task.status, "closed");

    // Ephemeral count increase forces reload even if commit did not move.
    fake.answer("count", &json!({"count":2}));
    fake.answer(
        "list",
        &json!([
            {"id":"B-1","title":"Updated","status":"closed","priority":2},
            {"id":"B-eph","title":"Ephemeral","status":"open","priority":2,"ephemeral":true}
        ]),
    );
    let fifth = source.check_for_changes().await.unwrap();
    assert_eq!(fake.count("list"), 4);
    assert_eq!(fifth.len(), 2);
}

#[cfg(unix)]
#[tokio::test]
async fn journal_following_patches_without_listing_and_reloads_on_gap() {
    let fake = crate::bd::fake::FakeBd::new();
    fake.answer(
        "list",
        &json!([{"id":"B-1","title":"One","status":"open","priority":2}]),
    );
    fake.answer("count", &json!({"count":1}));
    let source = fake.connect().await;

    let initial = source.snapshot().await.unwrap();
    assert_eq!(fake.count("list"), 1);

    let cursor = JournalCursor { seq: 0, last: None };
    source.follow_journal(&cursor).await;
    assert!(source.follows_journal());

    let rec1 = JournalRecord {
        seq: 1,
        ts: "2026-12-23T08:00:01Z".into(),
        op: "update".into(),
        issue_id: "B-1".into(),
        actor: Some("tester".into()),
        issue: Some(json!({"id":"B-1","title":"Patched","status":"in_progress","priority":2})),
        dep: None,
        comment: None,
    };
    let patched = source
        .absorb_journal(std::slice::from_ref(&rec1))
        .await
        .unwrap();
    assert_eq!(fake.count("list"), 1);
    assert_ne!(patched.revision, initial.revision);
    assert_eq!(patched.get("B-1").unwrap().task.title, "Patched");

    // A sequence gap (seq 3 when cursor is at 1) forces a full reload.
    fake.answer(
        "list",
        &json!([{"id":"B-1","title":"Reloaded","status":"closed","priority":2}]),
    );
    let gap = JournalRecord {
        seq: 3,
        ts: "2026-12-23T08:00:03Z".into(),
        op: "close".into(),
        issue_id: "B-1".into(),
        actor: Some("tester".into()),
        issue: Some(json!({"id":"B-1","title":"Reloaded","status":"closed","priority":2})),
        dep: None,
        comment: None,
    };
    let reloaded = source.absorb_journal(&[gap]).await.unwrap();
    assert_eq!(fake.count("list"), 2);
    assert_eq!(reloaded.get("B-1").unwrap().task.title, "Reloaded");

    source.stop_following_journal();
    assert!(!source.follows_journal());
}

#[cfg(unix)]
#[tokio::test]
async fn projects_with_different_beads_dirs_have_isolated_stores_and_same_workspace_shares_one() {
    let fake_a = crate::bd::fake::FakeBd::new();
    let fake_b = crate::bd::fake::FakeBd::new();
    fake_a.answer(
        "list",
        &json!([{"id":"A-1","title":"Alpha","status":"open"}]),
    );
    fake_b.answer(
        "list",
        &json!([{"id":"B-1","title":"Beta","status":"open"}]),
    );

    let source_a1 = fake_a.connect().await;
    let source_a2 = fake_a.connect().await;
    let source_b = fake_b.connect().await;

    let snap_a1 = source_a1.snapshot().await.unwrap();
    // Second handle to same workspace reuses the cached snapshot (0 extra list calls).
    let snap_a2 = source_a2.snapshot().await.unwrap();
    assert_eq!(snap_a1.revision, snap_a2.revision);
    assert_eq!(fake_a.count("list"), 1);

    // Distinct workspace has its own snapshot and never sees Alpha's rows.
    let snap_b = source_b.snapshot().await.unwrap();
    assert!(snap_b.get("B-1").is_some());
    assert!(snap_b.get("A-1").is_none());
    assert_eq!(fake_b.count("list"), 1);

    // Closing the last handle clears the store and rejects subsequent reads.
    source_b.stop().await;
    assert!(source_b.snapshot().await.is_err());
}

#[cfg(unix)]
#[tokio::test]
async fn failed_list_returns_error_instead_of_empty_snapshot() {
    let fake = crate::bd::fake::FakeBd::new();
    fake.fail("list", "database locked");
    let source = fake.connect().await;
    let err = source.snapshot().await.unwrap_err();
    assert!(err.contains("database locked"), "{err}");

    // Recovering lets the next snapshot succeed.
    fake.recover("list");
    fake.answer(
        "list",
        &json!([{"id":"B-1","title":"Recovered","status":"open"}]),
    );
    let snap = source.snapshot().await.unwrap();
    assert_eq!(snap.len(), 1);
}

#[cfg(unix)]
#[tokio::test]
#[ignore = "runs real bd 1.4.1 in a scratch workspace to verify journal patching parity"]
async fn real_bd_journal_patches_match_fresh_full_reload() {
    let scratch = tempfile::tempdir().unwrap();
    let home = tempfile::tempdir().unwrap();
    let project = scratch.path().to_string_lossy().into_owned();
    let run = |args: &[&str]| {
        let out = std::process::Command::new("bd")
            .current_dir(scratch.path())
            .env("HOME", home.path())
            .env("BD_NON_INTERACTIVE", "1")
            .args(args)
            .output()
            .expect("bd must be on PATH");
        assert!(
            out.status.success(),
            "bd {:?} failed: {}",
            args,
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8(out.stdout).unwrap()
    };

    run(&["init", "--prefix", "PARITY"]);
    run(&["config", "set", "events-journal", "true"]);

    let source = BeadsDataSource::connect(&project, "", "parity-test")
        .await
        .unwrap();
    let initial = source.snapshot().await.unwrap();
    let cursor = JournalCursor { seq: 0, last: None };
    source.follow_journal(&cursor).await;
    assert_eq!(initial.len(), 0);

    // Perform every journaled operation via real bd CLI:
    // create, update, label add, dep add, comment, close, dep remove.
    let created_a: Value = serde_json::from_str(&run(&[
        "create",
        "--title=Parent epic",
        "--type=epic",
        "--priority=1",
        "--json",
    ]))
    .unwrap();
    let id_a = created_a["id"].as_str().unwrap().to_owned();

    let created_b: Value = serde_json::from_str(&run(&[
        "create",
        "--title=Child task",
        "--type=task",
        "--priority=2",
        "--parent",
        &id_a,
        "--json",
    ]))
    .unwrap();
    let id_b = created_b["id"].as_str().unwrap().to_owned();

    run(&[
        "update",
        &id_b,
        "--status=in_progress",
        "--title=Child edited",
    ]);
    run(&["label", "add", &id_b, "openspec:parity"]);
    run(&["comments", "add", &id_b, "Looks good"]);
    run(&["close", &id_b, "--reason=done"]);

    let records = source.journal_since(&cursor).await.unwrap();
    assert!(!records.is_empty(), "expected journal records");
    let patched = source.absorb_journal(&records).await.unwrap();

    // Compare patched snapshot against a fresh uncached list_issues() load.
    let fresh_rows = source.list_issues().await.unwrap();
    let fresh = IssueSnapshot::from_values(&fresh_rows);
    assert!(
        patched.same_rows(&fresh),
        "patched snapshot diverged from fresh reload:\npatched={patched:#?}\nfresh={fresh:#?}"
    );
    source.stop().await;
}

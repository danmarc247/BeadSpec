//! The issues in the fixtures were made and listed by bd 1.4.1.
use super::*;
use crate::bd::snapshot::IssueSnapshot;
use serde_json::{json, Value};

const LIST: &str = include_str!("../../tests/fixtures/needs-you/list.json");
const COMMENTS: &str = include_str!("../../tests/fixtures/needs-you/comments.json");

fn at(time: &str) -> f64 {
    parse_ts_ms(time).unwrap()
}
fn recorded() -> IssueSnapshot {
    let rows: Vec<Value> = serde_json::from_str(LIST).unwrap();
    IssueSnapshot::from_values(&rows)
}
fn needs(rows: &[Value], now: &str) -> NeedsYou {
    needs_you(&IssueSnapshot::from_values(rows), &Times::new(), at(now))
}
fn row(id: &str, status: &str, more: Value) -> Value {
    let mut row = json!({"id": id, "title": id, "status": status, "issue_type": "task",
        "priority": 2, "created_at": "2026-01-01T00:00:00Z", "updated_at": "2026-01-01T00:00:00Z"});
    for (key, value) in more.as_object().unwrap() {
        row[key] = value.clone();
    }
    row
}
fn blocked_by(ids: &[&str]) -> Value {
    json!({"dependencies": ids.iter().map(|id| json!({"depends_on_id": id, "type": "blocks"}))
        .collect::<Vec<_>>()})
}
fn kinds(found: &NeedsYou) -> Vec<(&str, NeedKind)> {
    let mut kinds: Vec<_> = found
        .items
        .iter()
        .map(|item| (item.id.as_str(), item.kind))
        .collect();
    kinds.sort_by_key(|(id, _)| *id);
    kinds
}
const NOW: &str = "2026-01-02T00:00:00Z";

#[test]
fn recorded_project_shows_each_kind_once() {
    let found = needs_you(&recorded(), &Times::new(), at("2026-12-23T18:00:00Z"));
    assert_eq!(
        kinds(&found),
        [
            ("harbor-4fd", NeedKind::Question),
            // In progress, and without a change for more than four hours.
            ("harbor-7qa", NeedKind::Quiet),
            ("harbor-9k2.2", NeedKind::Quiet),
            ("harbor-c0e", NeedKind::Blocked),
            ("harbor-eb7", NeedKind::Question),
            ("harbor-n3v", NeedKind::Question),
            ("harbor-pht", NeedKind::Finished),
            ("harbor-s6j", NeedKind::Quiet),
            ("harbor-t1a", NeedKind::Quiet),
            ("harbor-t2b", NeedKind::Quiet),
            // Its date has passed, so it is back.
            ("harbor-xn3", NeedKind::Question),
        ]
    );
    let question = found.items.iter().find(|i| i.id == "harbor-eb7").unwrap();
    assert_eq!(question.holds, 1);
    assert!(question.text.as_deref().unwrap().contains("1. **Yellow**"));
    let finished = found.items.iter().find(|i| i.id == "harbor-pht").unwrap();
    assert_eq!(finished.finished_children, 2);
    assert_eq!(finished.text, None);

    let mut put_off: Vec<_> = found.put_off.iter().map(|p| p.id.as_str()).collect();
    put_off.sort_unstable();
    assert_eq!(put_off, ["harbor-3sc", "harbor-u5p"]);
    let waiting = waiting_work(&recorded(), &Times::new(), at("2026-12-23T18:00:00Z"));
    assert_eq!(found.waiting_total as usize, waiting.len());
    let mut waiting: Vec<_> = waiting.iter().map(|w| w.id.as_str()).collect();
    waiting.sort_unstable();
    assert_eq!(
        waiting,
        [
            "harbor-9k2.4",
            "harbor-9k2.5",
            "harbor-9k2.6",
            "harbor-j7n",
            "harbor-mnc"
        ]
    );
}

#[test]
fn started_work_is_quiet_after_four_hours_without_a_change() {
    let rows = [
        row(
            "B-1",
            "in_progress",
            json!({"updated_at": "2026-01-01T00:00:00Z"}),
        ),
        row(
            "B-2",
            "hooked",
            json!({"updated_at": "2026-01-01T00:00:01Z"}),
        ),
    ];
    assert_eq!(
        kinds(&needs(&rows, "2026-01-01T04:00:00Z")),
        [("B-1", NeedKind::Quiet)]
    );
}

#[test]
fn a_question_on_quiet_work_is_listed_only_as_a_question() {
    let rows = [row("B-1", "in_progress", json!({"labels": ["human"]}))];
    assert_eq!(
        kinds(&needs(&rows, "2026-02-01T00:00:00Z")),
        [("B-1", NeedKind::Question)]
    );
}

#[test]
fn blocked_without_a_known_blocker_needs_a_person_and_with_one_it_waits() {
    let mut waits = row("B-2", "blocked", blocked_by(&["B-3"]));
    waits["notes"] = json!("Paused: until the supplier calls");
    let mut paused = row("B-1", "blocked", blocked_by(&["B-9"]));
    paused["notes"] = json!("Paused: until the supplier calls");
    let rows = [paused, waits, row("B-3", "open", json!({}))];
    let found = needs(&rows, NOW);
    assert_eq!(kinds(&found), [("B-1", NeedKind::Blocked)]);
    assert_eq!(
        found.items[0].reason.as_deref(),
        Some("until the supplier calls")
    );
    assert_eq!(found.waiting_total, 1);
}

#[test]
fn a_circle_is_one_item_that_names_its_members() {
    let rows = [
        row("B-1", "open", blocked_by(&["B-2"])),
        row("B-2", "open", blocked_by(&["B-1"])),
        row("B-3", "open", blocked_by(&["B-2"])),
    ];
    let found = needs(&rows, NOW);
    assert_eq!(found.items.len(), 1);
    assert_eq!(found.items[0].kind, NeedKind::Circle);
    let mut members: Vec<_> = found.items[0]
        .circle
        .iter()
        .map(|i| i.id.as_str())
        .collect();
    members.sort_unstable();
    assert_eq!(members, ["B-1", "B-2"]);
    assert_eq!(found.items[0].holds, 1);
    let waiting = waiting_work(&IssueSnapshot::from_values(&rows), &Times::new(), at(NOW));
    assert_eq!(waiting.len(), 1);
    assert_eq!(waiting[0].id, "B-3");
}

#[test]
fn a_group_is_finished_only_when_nothing_inside_is_open() {
    let child = |id: &str, parent: &str, status: &str, more: Value| {
        let mut child = row(id, status, more);
        child["parent"] = json!(parent);
        child
    };
    let rows = [
        row("A", "open", json!({"issue_type": "epic"})),
        child(
            "A.1",
            "A",
            "closed",
            json!({"closed_at": "2026-01-05T00:00:00Z"}),
        ),
        child(
            "A.2",
            "A",
            "closed",
            json!({"closed_at": "2026-01-03T00:00:00Z"}),
        ),
        row("B", "open", json!({"issue_type": "epic"})),
        child("B.1", "B", "closed", json!({})),
        child("B.2", "B", "open", json!({})),
        // Nothing was done, everything was dropped.
        row("C", "open", json!({"issue_type": "epic"})),
        child("C.1", "C", "closed", json!({"close_reason": "wontfix"})),
        row("D", "closed", json!({"issue_type": "epic"})),
        child("D.1", "D", "closed", json!({})),
    ];
    let found = needs(&rows, "2026-01-06T00:00:00Z");
    assert_eq!(kinds(&found), [("A", NeedKind::Finished)]);
    assert_eq!(found.items[0].since, "2026-01-05T00:00:00Z");
}

#[test]
fn put_off_work_comes_back_on_its_date() {
    let rows = [
        row(
            "B-1",
            "deferred",
            json!({"defer_until": "2026-01-10T00:00:00Z"}),
        ),
        row("B-2", "deferred", json!({})),
    ];
    let before = needs(&rows, "2026-01-09T23:59:59Z");
    assert_eq!(before.items, []);
    assert_eq!(before.put_off.len(), 2);
    let after = needs(&rows, "2026-01-10T00:00:00Z");
    assert_eq!(kinds(&after), [("B-1", NeedKind::Due)]);
    assert_eq!(after.put_off.len(), 1);
}

#[test]
fn work_is_overdue_once_its_due_date_has_passed() {
    let due = "2026-01-01T12:34:00Z";
    let with = |more: Value| {
        let mut more = more;
        more["due_at"] = json!(due);
        more
    };
    let rows = [
        row("A", "open", with(json!({"issue_type": "epic"}))),
        row("A.1", "open", json!({"parent": "A"})),
        row("B-1", "in_progress", with(json!({}))),
        // Each is listed once, under what has to happen first.
        row("B-2", "open", with(json!({"labels": ["human"]}))),
        row("B-3", "blocked", with(json!({}))),
        // Its day has passed, so waiting for the other one is not enough.
        row("B-4", "open", with(blocked_by(&["B-1"]))),
        row("B-5", "closed", with(json!({}))),
        row("B-6", "deferred", with(json!({}))),
        row("C", "deferred", json!({"issue_type": "epic"})),
        row("C.1", "open", with(json!({"parent": "C"}))),
        row("D", "open", json!({"due_at": "2026-01-03T12:34:00Z"})),
    ];
    let before = needs(&rows, "2026-01-01T12:33:59Z");
    assert!(before.items.iter().all(|i| i.kind != NeedKind::Overdue));
    assert_eq!(before.waiting_total, 1);

    let found = needs(&rows, NOW);
    let expected = [
        ("A", NeedKind::Overdue),
        ("B-1", NeedKind::Overdue),
        ("B-2", NeedKind::Question),
        ("B-3", NeedKind::Blocked),
        ("B-4", NeedKind::Overdue),
    ];
    assert_eq!(kinds(&found), expected);
    assert_eq!(found.waiting_total, 0, "listed as overdue, so not here too");
    assert!(found.items.iter().all(|i| i.due_at.as_deref() == Some(due)));
    let started = found.items.iter().find(|i| i.id == "B-1").unwrap();
    assert_eq!(started.since, due);
}

#[test]
fn work_in_a_put_off_group_stays_quiet_but_its_question_does_not() {
    let rows = [
        row("A", "deferred", json!({"issue_type": "epic"})),
        row("A.1", "blocked", json!({"parent": "A"})),
        row("A.2", "open", json!({"parent": "A", "labels": ["human"]})),
    ];
    assert_eq!(kinds(&needs(&rows, NOW)), [("A.2", NeedKind::Question)]);
}

#[test]
fn work_in_a_group_goes_on_when_its_date_has_passed() {
    let until = json!({"issue_type": "epic", "defer_until": "2026-01-02T00:00:00Z"});
    let rows = [
        row("A", "deferred", until),
        row("A.1", "blocked", json!({"parent": "A"})),
        row(
            "B",
            "deferred",
            json!({"defer_until": "2026-01-02T00:00:00Z",
                "dependencies": [{"depends_on_id": "C", "type": "blocks"}]}),
        ),
        row("C", "open", json!({})),
    ];
    assert_eq!(needs(&rows, "2026-01-01T23:59:59Z").items, []);
    let found = needs(&rows, NOW);
    let expected = [
        ("A", NeedKind::Due),
        ("A.1", NeedKind::Blocked),
        ("B", NeedKind::Due),
    ];
    assert_eq!(kinds(&found), expected);
    assert_eq!(found.waiting_total, 0, "listed as due, so not here too");
}

#[test]
fn records_that_beads_keeps_for_itself_are_left_out() {
    let rows = [
        row("B-1", "pinned", json!({"labels": ["human"]})),
        row("B-2", "deleted", json!({"labels": ["human"]})),
        row("B-3", "closed", json!({"labels": ["human"]})),
        row("B-4", "blocked", json!({"issue_type": "molecule"})),
    ];
    let found = needs(&rows, NOW);
    assert_eq!(found.items, []);
    assert_eq!(found.put_off, []);
}

#[test]
fn waiting_work_names_what_it_waits_for_even_through_its_group() {
    let mut group = row("A", "open", blocked_by(&["B-1"]));
    group["issue_type"] = json!("epic");
    let rows = [
        group,
        row("A.1", "open", json!({"parent": "A"})),
        row("B-1", "open", json!({"labels": ["human"]})),
    ];
    let waiting = waiting_work(&IssueSnapshot::from_values(&rows), &Times::new(), at(NOW));
    assert_eq!(waiting.len(), 1);
    assert_eq!(waiting[0].id, "A.1");
    assert_eq!(waiting[0].waits_for[0].id, "B-1");
    // The reader can go to the question that holds it up.
    assert_eq!(waiting[0].needs_you.as_deref(), Some("B-1"));
}

fn comments_of(id: &str) -> Vec<Value> {
    let issues: Vec<Value> = serde_json::from_str(COMMENTS).unwrap();
    let issue = issues.iter().find(|issue| issue["id"] == id).unwrap();
    issue["comments"].as_array().unwrap().clone()
}

#[test]
fn a_reply_is_a_comment_by_somebody_else_after_yours() {
    let reply = latest_reply(&comments_of("harbor-7qa"), "me").unwrap();
    assert_eq!(reply.author, "harbor/coder-1");
    assert_eq!(
        reply.text,
        "No, also on Firefox. Should I block old sessions?"
    );
    assert_eq!(reply.your_text, "Is this only on Safari?");
    assert_eq!(latest_reply(&comments_of("harbor-t1a"), "me"), None);
    assert_eq!(latest_reply(&comments_of("harbor-4fd"), "me"), None);
    // Maya wrote last, and Priya wrote before.
    assert_eq!(latest_reply(&comments_of("harbor-9k2.2"), "maya"), None);
    assert!(latest_reply(&comments_of("harbor-9k2.2"), "priya").is_some());
}

#[test]
fn only_open_issues_with_a_conversation_are_read_for_replies() {
    let snapshot = recorded();
    let (ids, unchecked) = reply_candidates(&snapshot, 500);
    let mut ids: Vec<_> = ids.iter().map(|(id, _)| id.as_str()).collect();
    ids.sort_unstable();
    assert_eq!(ids, ["harbor-7qa", "harbor-9k2.2"]);
    assert_eq!(unchecked, 0);
    assert_eq!(reply_candidates(&snapshot, 1).1, 1);
}

#[test]
fn a_large_project_is_sorted_out_in_time() {
    let rows: Vec<Value> = (0..20_000)
        .map(|i| match i % 4 {
            0 => row(&format!("B-{i}"), "blocked", json!({})),
            1 => row(
                &format!("B-{i}"),
                "open",
                blocked_by(&[&format!("B-{}", i - 1)]),
            ),
            2 => row(&format!("B-{i}"), "open", json!({"labels": ["human"]})),
            _ => row(&format!("B-{i}"), "closed", json!({})),
        })
        .collect();
    let snapshot = IssueSnapshot::from_values(&rows);
    let started = std::time::Instant::now();
    let found = needs_you(&snapshot, &Times::new(), at(NOW));
    assert_eq!(found.items.len(), 10_000);
    assert_eq!(found.waiting_total, 5_000);
    assert!(started.elapsed().as_secs() < 5);
}

#[test]
fn the_steps_of_a_workflow_run_count_like_other_issues() {
    let in_run = |id: &str, status: &str, more: Value| {
        let mut step = row(id, status, more);
        step["parent"] = json!("B-mol");
        step
    };
    let rows = [
        row("B-mol", "open", json!({"issue_type": "molecule"})),
        in_run("B-ask", "open", json!({"labels": ["human"]})),
        in_run("B-stuck", "blocked", json!({})),
        in_run("B-gate", "open", json!({"issue_type": "gate"})),
    ];
    let snapshot = IssueSnapshot::from_values(&rows);
    // The issue list folds both steps under one row and names a question and a blocked step.
    assert!(snapshot
        .rows()
        .all(|row| row.task.run_id.as_deref() == Some("B-mol")));
    assert_eq!(
        kinds(&needs(&rows, NOW)),
        [
            ("B-ask", NeedKind::Question),
            ("B-stuck", NeedKind::Blocked)
        ]
    );
    let items = Items::new(snapshot.rows().collect(), at(NOW));
    let counted = items
        .roles
        .iter()
        .filter(|role| matches!(role, Role::Item(_)));
    assert_eq!(counted.count(), 2);
}

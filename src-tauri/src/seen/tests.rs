use super::*;
use crate::bd::api::JournalRecord;
use crate::bd::own_writes::OwnWrites;
use serde_json::{json, Value};

const W: &str = "/p/.beads#p";
const OTHER: &str = "/other/.beads#other";
const START: &str = "2026-01-02T08:00:00Z";
const HOUR_MS: f64 = 3_600_000.0;

fn ms(at: &str) -> f64 {
    parse_ts_ms(at).unwrap()
}
fn issue(id: &str, status: &str) -> Value {
    json!({"id": id, "title": id, "status": status, "issue_type": "task", "priority": 2,
        "description": "As it was", "comment_count": 0,
        "created_at": "2026-01-01T00:00:00Z", "updated_at": "2026-01-01T00:00:00Z"})
}
fn with(mut issue: Value, change: Value) -> Value {
    for (key, value) in change.as_object().unwrap() {
        issue[key] = value.clone();
    }
    issue
}
fn snapshot(issues: &[Value]) -> IssueSnapshot {
    IssueSnapshot::from_values(issues)
}
fn news(seen: &Seen, issues: &[Value]) -> Vec<UnseenIssue> {
    seen.issues(W, &snapshot(issues), &[], &[], ms(START))
        .issues
}
fn folder() -> (tempfile::TempDir, Seen) {
    let folder = tempfile::tempdir().unwrap();
    let seen = Seen::new(Some(folder.path()));
    (folder, seen)
}
fn own(args: &[&str], output: &str) -> Vec<OwnWrite> {
    let log = OwnWrites::default();
    log.begin(args).unwrap().done(output);
    log.take_done()
}
fn ids(group: &VisitGroup) -> Vec<&str> {
    group.items.iter().map(|item| item.id.as_str()).collect()
}

#[test]
fn says_what_changed_since_the_user_last_looked() {
    let (folder, seen) = folder();
    let before = [issue("a", "open"), issue("b", "open"), issue("c", "open")];
    assert_eq!(news(&seen, &before), [], "the first time, nothing is new");

    let after = [
        with(issue("a", "closed"), json!({"comment_count": 2})),
        with(
            issue("b", "open"),
            json!({"description": "Changed", "priority": 0}),
        ),
        with(issue("c", "open"), json!({"priority": 0, "labels": ["x"]})),
        issue("d", "open"),
        with(issue("gate", "open"), json!({"issue_type": "gate"})),
    ];
    let expected = [
        UnseenIssue {
            id: "a".into(),
            is_new: false,
            status_before: Some("open".into()),
            text: false,
            comments: 2,
        },
        UnseenIssue {
            id: "b".into(),
            is_new: false,
            status_before: None,
            text: true,
            comments: 0,
        },
        UnseenIssue {
            id: "d".into(),
            is_new: true,
            status_before: None,
            text: false,
            comments: 0,
        },
    ];
    let mut found = news(&seen, &after);
    found.sort_by(|a, b| a.id.cmp(&b.id));
    assert_eq!(found, expected);

    // It outlasts a restart, and looking at one issue leaves the others.
    let restarted = Seen::new(Some(folder.path()));
    restarted.see_issues(W, &["a".into(), "d".into()], &snapshot(&after), ms(START));
    let left: Vec<_> = news(&restarted, &after).into_iter().map(|n| n.id).collect();
    assert_eq!(left, ["b"]);
    // Another BeadSpec+ window reads what this one wrote.
    assert_eq!(news(&seen, &after).len(), 1);
    // Other workspaces have marks of their own.
    let other = restarted.issues(OTHER, &snapshot(&after), &[], &[], ms(START));
    assert_eq!(other.issues, []);
}

#[test]
fn everything_can_be_marked_as_seen_and_that_can_be_taken_back() {
    let (_folder, seen) = folder();
    news(&seen, &[issue("a", "open")]);
    let after = [issue("a", "closed"), issue("b", "open")];
    assert_eq!(news(&seen, &after).len(), 2);
    seen.see_all(W, Some(&snapshot(&after)), None, ms(START));
    assert_eq!(news(&seen, &after), []);
    assert!(!seen.undo_see_all(OTHER));
    assert!(seen.undo_see_all(W));
    assert_eq!(news(&seen, &after).len(), 2);
    assert!(!seen.undo_see_all(W), "only once");
}

#[test]
fn own_changes_are_no_news_but_what_others_did_to_the_same_issue_is() {
    let (_folder, seen) = folder();
    news(&seen, &[issue("B-1", "open")]);
    let now = chrono::Utc::now().to_rfc3339();
    let after = snapshot(&[
        with(
            issue("B-1", "blocked"),
            json!({"comment_count": 2, "description": "Changed"}),
        ),
        with(issue("B-2", "open"), json!({"created_at": now})),
        issue("B-0", "open"),
    ]);
    let mut writes = own(&["update", "B-1", "--status=blocked"], "");
    writes.extend(own(&["comment", "B-1", "--", "Mine"], ""));
    writes.extend(own(&["mol", "pour", "x"], "Created B-2, like B-0"));

    // While the commands still run, their results are not shown either.
    let while_running = seen.issues(W, &after, &[], &writes, ms(START)).issues;
    let done = seen.issues(W, &after, &writes, &[], ms(START)).issues;
    assert_eq!(while_running, done);
    assert_eq!(done.len(), 2);
    let old = done.iter().find(|news| news.id == "B-0").unwrap();
    assert!(old.is_new, "only named in the answer of bd");
    let changed = done.iter().find(|news| news.id == "B-1").unwrap();
    assert_eq!(changed.status_before, None);
    assert!(changed.text);
    assert_eq!(changed.comments, 1, "the other comment is not mine");
}

#[test]
fn comments_from_the_journal_are_counted_and_deleted_ones_do_not_hide_new_ones() {
    let (_folder, seen) = folder();
    let list = |count: i64| [with(issue("a", "open"), json!({"comment_count": count}))];
    news(&seen, &list(3));
    let comment = |seq: i64, id: &str| JournalRecord {
        seq,
        ts: START.into(),
        op: "comment".into(),
        issue_id: "a".into(),
        actor: None,
        issue: Some(issue("a", "open")),
        dep: None,
        comment: Some(json!({"id": id, "text": "Hello"})),
    };
    let records = [comment(1, "x"), comment(2, "y"), comment(2, "y")];
    let live = snapshot(&list(3)).with_records(&records).unwrap();
    let found = seen.issues(W, &live, &[], &[], ms(START)).issues;
    assert_eq!(found[0].comments, 2);
    seen.see_issues(W, &["a".into()], &live, ms(START));
    assert_eq!(news(&seen, &list(5)), []);

    assert_eq!(news(&seen, &list(4)), []);
    assert_eq!(news(&seen, &list(5))[0].comments, 1);
}

#[test]
fn the_memory_is_limited_and_old_issues_without_a_mark_are_no_news() {
    let (folder, seen) = folder();
    let many: Vec<Value> = (0..MAX_ISSUES + 5)
        .map(|n| {
            let updated = if n < 5 { "2025" } else { "2026" };
            with(
                issue(&format!("a-{n}"), "open"),
                json!({"updated_at": format!("{updated}-01-01T00:00:00Z")}),
            )
        })
        .collect();
    assert_eq!(news(&seen, &many), []);
    assert_eq!(news(&seen, &many), []);
    let mut more = many.clone();
    more.push(with(
        issue("new", "open"),
        json!({"created_at": "2026-01-02T09:00:00Z"}),
    ));
    assert_eq!(news(&seen, &more).len(), 1);
    seen.see_issues(W, &["new".into()], &snapshot(&more), ms(START));
    assert_eq!(news(&seen, &more), []);
    let files = || std::fs::read_dir(folder.path().join("seen")).unwrap();
    let size: u64 = files()
        .map(|file| file.unwrap().metadata().unwrap().len())
        .sum();
    assert!(size < 1_500_000, "{size}");

    for n in 0..40 {
        seen.issues(&format!("w{n}"), &snapshot(&[]), &[], &[], ms(START));
    }
    assert!(files().count() <= 31);
}

#[test]
fn a_plan_tells_new_text_ticks_and_that_it_is_closed() {
    let (_folder, seen) = folder();
    let plan = |text: u64, done: u32| PlanState {
        text: Some(text),
        done: Some(done),
        closed: false,
    };
    let closed = PlanState {
        closed: true,
        ..PlanState::default()
    };
    let plans = |list: &[(&str, &PlanState)]| -> BTreeMap<String, PlanState> {
        list.iter()
            .map(|(slug, plan)| ((*slug).to_owned(), (*plan).clone()))
            .collect()
    };
    assert_eq!(
        seen.plans(W, &plans(&[("a", &plan(1, 0)), ("b", &plan(1, 0))])),
        []
    );
    let after = plans(&[("a", &plan(2, 3)), ("b", &closed), ("c", &plan(1, 0))]);
    let found = seen.plans(W, &after);
    let told: Vec<_> = found
        .iter()
        .map(|p| (p.slug.as_str(), p.is_new, p.closed, p.text, p.tasks_done))
        .collect();
    assert_eq!(
        told,
        [
            ("a", false, false, true, 3),
            ("b", false, true, false, 0),
            ("c", true, false, false, 0)
        ]
    );
    seen.see_plans(W, &BTreeSet::from(["a".to_owned(), "b".to_owned()]), &after);
    assert_eq!(seen.plans(W, &after).len(), 1);
    // A worktree with the older version and the plan still open tells nothing new.
    let worktree = plans(&[("a", &plan(1, 0)), ("b", &plan(1, 0))]);
    assert_eq!(seen.plans(W, &worktree), []);
}

#[test]
fn a_visit_begins_after_a_pause_and_counts_what_others_did_since() {
    let (folder, seen) = folder();
    let start = ms(START);
    assert!(!seen.sign_of_user(W, start));
    assert!(!seen.sign_of_user(W, start + HOUR_MS / 4.0), "still there");
    let back = start + 3.0 * HOUR_MS;
    let at = |minutes: u32| format!("2026-01-02T09:{minutes:02}:00Z");
    let issues = [
        with(
            issue("done", "closed"),
            json!({"closed_at": at(1), "started_at": at(0)}),
        ),
        with(issue("mine", "closed"), json!({"closed_at": at(2)})),
        with(
            issue("old", "closed"),
            json!({"closed_at": "2026-01-02T08:10:00Z"}),
        ),
        with(
            issue("started", "in_progress"),
            json!({"started_at": at(3)}),
        ),
        with(issue("added", "open"), json!({"created_at": at(4)})),
        with(issue("later", "open"), json!({"created_at": at(5)})),
        with(
            issue("epic", "open"),
            json!({"created_at": at(5), "issue_type": "epic"}),
        ),
        with(issue("part", "open"), json!({"parent": "epic"})),
    ];
    let snapshot = snapshot(&issues);
    let visit = |seen: &Seen, own: &[OwnWrite]| seen.issues(W, &snapshot, own, &[], back).visit;
    assert_eq!(
        visit(&seen, &[]),
        None,
        "the first visit has nothing before it"
    );

    // The window can be closed in between.
    let seen = Seen::new(Some(folder.path()));
    assert!(seen.sign_of_user(W, back));
    let happened = visit(&seen, &own(&["close", "mine"], "")).unwrap();
    assert_eq!(happened.since_ms, start + HOUR_MS / 4.0);
    assert_eq!(ids(&happened.finished), ["done"]);
    assert_eq!(ids(&happened.started), ["started"]);
    assert_eq!(ids(&happened.added), ["later", "added"], "newest first");
    assert!(!seen.sign_of_user(W, back + 1.0), "the visit goes on");
    assert_eq!(visit(&seen, &[]).unwrap(), happened);
}

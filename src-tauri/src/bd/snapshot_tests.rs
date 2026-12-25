use super::*;
use serde_json::json;

fn rec(
    seq: i64,
    op: &str,
    issue_id: &str,
    issue: Option<Value>,
    dep: Option<Value>,
) -> JournalRecord {
    JournalRecord {
        seq,
        ts: format!("2026-12-23T08:00:{seq:02}Z"),
        op: op.to_owned(),
        issue_id: issue_id.to_owned(),
        actor: Some("tester".to_owned()),
        issue,
        dep,
        comment: None,
    }
}

#[test]
fn sorts_rows_in_bd_list_order_and_builds_indexes() {
    let rows = vec![
        json!({"id":"B-3","title":"Low","status":"open","priority":3,"created_at":"2026-12-20T00:00:00Z"}),
        json!({"id":"B-1","title":"High older","status":"open","priority":1,"created_at":"2026-12-20T00:00:00Z","labels":["openspec:alpha"]}),
        json!({"id":"B-2","title":"High newer","status":"open","priority":1,"created_at":"2026-12-22T00:00:00Z","labels":["openspec:alpha"],"parent":"B-1","dependencies":[{"issue_id":"B-2","depends_on_id":"B-1","type":"parent-child"},{"issue_id":"B-2","depends_on_id":"B-3","type":"blocks"}]}),
        json!({"id":"B-0","title":"Critical","status":"open","priority":0,"created_at":"2026-12-19T00:00:00Z"}),
        json!({"id":"B-del","title":"Deleted","status":"deleted","priority":1,"created_at":"2026-12-23T00:00:00Z","labels":["openspec:alpha"]}),
    ];
    let snap = IssueSnapshot::from_values(&rows);
    let ids: Vec<&str> = snap.rows().map(|r| r.task.id.as_str()).collect();
    assert_eq!(ids, ["B-0", "B-del", "B-2", "B-1", "B-3"]);
    assert_eq!(snap.get("B-2").unwrap().parent.as_deref(), Some("B-1"));
    assert_eq!(
        snap.edges("B-2"),
        &[
            Link {
                target: "B-1".into(),
                kind: "parent-child".into(),
            },
            Link {
                target: "B-3".into(),
                kind: "blocks".into(),
            },
        ]
    );
    let deps_of_b1: Vec<(&str, &str)> = snap
        .dependents("B-1")
        .map(|(row, kind)| (row.task.id.as_str(), kind))
        .collect();
    assert_eq!(deps_of_b1, [("B-2", "parent-child")]);
    // change_issues skips deleted rows
    let alpha_ids: Vec<&str> = snap
        .change_issues("alpha")
        .map(|r| r.task.id.as_str())
        .collect();
    assert_eq!(alpha_ids, ["B-2", "B-1"]);
}

#[test]
fn detects_missing_links_and_attaches_edges_with_parent_backfill() {
    let raw = json!([
        {"id":"B-e","title":"Epic","issue_type":"epic","status":"open","dependent_count":1},
        {"id":"B-1","title":"Child","status":"open","dependency_count":1}
    ]);
    let mut listed: Vec<ListedRow> = serde_json::from_value(raw).unwrap();
    assert!(links_missing_from_rows(&listed));

    let edges = vec![json!({"issue_id":"B-1","depends_on_id":"B-e","type":"parent-child"})];
    attach_links(&mut listed, &edges);
    assert_eq!(listed[1].row.parent.as_deref(), Some("B-e"));
    assert_eq!(
        listed[1].row.links,
        vec![Link {
            target: "B-e".into(),
            kind: "parent-child".into()
        }]
    );

    // When rows explicitly carry dependencies or have zero counts, fallback is not triggered.
    let with_links: Vec<ListedRow> = serde_json::from_value(json!([
        {"id":"B-1","title":"One","status":"open","dependency_count":1,"dependencies":[{"issue_id":"B-1","depends_on_id":"B-e","type":"blocks"}]}
    ]))
    .unwrap();
    assert!(!links_missing_from_rows(&with_links));

    let empty_counts: Vec<ListedRow> = serde_json::from_value(json!([
        {"id":"B-1","title":"One","status":"open","dependency_count":0,"dependent_count":0}
    ]))
    .unwrap();
    assert!(!links_missing_from_rows(&empty_counts));
}

#[test]
fn journal_patch_preserves_edges_parent_and_counts_across_updates_and_closes() {
    let base = IssueSnapshot::from_values(&[
        json!({
            "id":"B-epic","title":"Epic","issue_type":"epic","status":"open","priority":1,
            "created_at":"2026-12-20T00:00:00Z","comment_count":2
        }),
        json!({
            "id":"B-1","title":"Task 1","status":"open","priority":2,
            "created_at":"2026-12-20T01:00:00Z","parent":"B-epic","comment_count":3,
            "dependencies":[{"issue_id":"B-1","depends_on_id":"B-epic","type":"parent-child"}]
        }),
    ]);

    // Journal update omits dependencies, parent, and comment_count — all three must survive.
    let update = rec(
        1,
        "update",
        "B-1",
        Some(json!({
            "id":"B-1","title":"Task 1 edited","status":"in_progress","priority":1,
            "created_at":"2026-12-20T01:00:00Z","labels":["openspec:demo"]
        })),
        None,
    );
    let close = rec(
        2,
        "close",
        "B-1",
        Some(json!({
            "id":"B-1","title":"Task 1 edited","status":"closed","priority":1,
            "created_at":"2026-12-20T01:00:00Z","labels":["openspec:demo"]
        })),
        None,
    );
    let patched = base.with_records(&[update, close]).unwrap();
    let row = patched.get("B-1").unwrap();
    assert_eq!(row.task.status, "closed");
    assert_eq!(row.task.title, "Task 1 edited");
    assert_eq!(row.parent.as_deref(), Some("B-epic"));
    assert_eq!(
        row.links,
        vec![Link {
            target: "B-epic".into(),
            kind: "parent-child".into()
        }]
    );
    assert_eq!(row.comments, Some(3));
    assert_eq!(patched.change_issues("demo").count(), 1);

    // Parity with a fresh full load of the final state.
    let fresh = IssueSnapshot::from_values(&[
        json!({
            "id":"B-epic","title":"Epic","issue_type":"epic","status":"open","priority":1,
            "created_at":"2026-12-20T00:00:00Z","comment_count":2
        }),
        json!({
            "id":"B-1","title":"Task 1 edited","status":"closed","priority":1,
            "created_at":"2026-12-20T01:00:00Z","parent":"B-epic","comment_count":3,
            "labels":["openspec:demo"],
            "dependencies":[{"issue_id":"B-1","depends_on_id":"B-epic","type":"parent-child"}]
        }),
    ]);
    assert!(patched.same_rows(&fresh));
}

#[test]
fn journal_patch_maps_dep_add_and_dep_remove_kind_and_target_and_handles_create_comment_delete() {
    let base = IssueSnapshot::from_values(&[json!({
        "id":"B-1","title":"One","status":"open","priority":2,"created_at":"2026-12-20T00:00:00Z"
    })]);

    let records = vec![
        rec(
            1,
            "create",
            "B-2",
            Some(
                json!({"id":"B-2","title":"Two","status":"open","priority":1,"created_at":"2026-12-21T00:00:00Z"}),
            ),
            None,
        ),
        rec(
            2,
            "dep_add",
            "B-2",
            Some(
                json!({"id":"B-2","title":"Two","status":"open","priority":1,"created_at":"2026-12-21T00:00:00Z"}),
            ),
            Some(json!({"kind":"blocks","target":"B-1"})),
        ),
        rec(
            3,
            "dep_add",
            "B-2",
            Some(
                json!({"id":"B-2","title":"Two","status":"open","priority":1,"created_at":"2026-12-21T00:00:00Z"}),
            ),
            Some(json!({"kind":"parent-child","target":"B-epic"})),
        ),
        rec(
            4,
            "comment",
            "B-2",
            Some(
                json!({"id":"B-2","title":"Two","status":"open","priority":1,"created_at":"2026-12-21T00:00:00Z"}),
            ),
            None,
        ),
        rec(
            5,
            "dep_remove",
            "B-2",
            Some(
                json!({"id":"B-2","title":"Two","status":"open","priority":1,"created_at":"2026-12-21T00:00:00Z"}),
            ),
            Some(json!({"kind":"parent-child","target":"B-epic"})),
        ),
        rec(6, "delete", "B-1", None, None),
    ];

    let patched = base.with_records(&records).unwrap();
    assert!(patched.get("B-1").is_none());
    let b2 = patched.get("B-2").unwrap();
    assert_eq!(
        b2.links,
        vec![Link {
            target: "B-1".into(),
            kind: "blocks".into()
        }]
    );
    assert_eq!(b2.parent, None);
    assert_eq!(b2.comments, None);
    assert_eq!(patched.dependents("B-1").count(), 1);

    // Re-applying the same records is idempotent on the final row contents.
    let reapplied = patched.with_records(&records).unwrap();
    assert!(patched.same_rows(&reapplied));
}

#[test]
fn journal_patch_returns_none_on_unknown_or_malformed_records() {
    let base = IssueSnapshot::from_values(&[json!({"id":"B-1","title":"One","status":"open"})]);
    // Unknown op
    assert!(base
        .with_records(&[rec(
            1,
            "mystery",
            "B-1",
            Some(json!({"id":"B-1","title":"One","status":"open"})),
            None,
        )])
        .is_none());
    // Empty issue_id
    assert!(base
        .with_records(&[rec(
            1,
            "update",
            "",
            Some(json!({"id":"","title":"One","status":"open"})),
            None,
        )])
        .is_none());
    // Missing issue payload
    assert!(base
        .with_records(&[rec(1, "update", "B-1", None, None)])
        .is_none());
    // Mismatched issue_id
    assert!(base
        .with_records(&[rec(
            1,
            "update",
            "B-1",
            Some(json!({"id":"B-other","title":"Other","status":"open"})),
            None,
        )])
        .is_none());
}

fn runs(snapshot: &IssueSnapshot) -> Vec<(&str, Option<&str>)> {
    let mut runs: Vec<_> = snapshot
        .rows()
        .map(|row| (row.task.id.as_str(), row.task.run_id.as_deref()))
        .collect();
    runs.sort_unstable();
    runs
}

#[test]
fn issues_belong_to_the_outermost_workflow_run_around_them() {
    let child = |id: &str, parent: &str, kind: &str| {
        json!({"id":id,"title":id,"status":"open","issue_type":kind,"parent":parent,
            "dependencies":[{"issue_id":id,"depends_on_id":parent,"type":"parent-child"}]})
    };
    let snapshot = IssueSnapshot::from_values(&[
        json!({"id":"B-epic","title":"Epic","status":"open","issue_type":"epic"}),
        child("B-loose", "B-epic", "task"),
        // What `bd mol pour` creates, here inside an epic, with nested steps and a second run.
        child("B-mol", "B-epic", "molecule"),
        child("B-step", "B-mol", "epic"),
        child("B-sub", "B-step", "task"),
        child("B-gate", "B-mol", "gate"),
        child("B-inner", "B-step", "molecule"),
        child("B-inner-step", "B-inner", "task"),
        // Gas City keeps its steps flat and names the run in the metadata.
        json!({"id":"B-gc","title":"build","status":"in_progress","metadata":{"gc.kind":"workflow"}}),
        json!({"id":"B-gc-step","title":"Plan","status":"open","metadata":{"gc.root_bead_id":"B-gc","gc.kind":"task"}}),
        child("B-gc-sub", "B-gc-step", "bug"),
        // Without the issue it started with, there is no run to show.
        json!({"id":"B-orphan","title":"Plan","status":"open","metadata":{"gc.root_bead_id":"B-gone"}}),
        json!({"id":"B-gone","title":"gone","status":"deleted","metadata":{"gc.kind":"workflow"}}),
        // Damaged data must not hang.
        child("B-x", "B-y", "task"),
        child("B-y", "B-x", "task"),
    ]);
    assert_eq!(
        runs(&snapshot),
        [
            ("B-epic", None),
            ("B-gate", Some("B-mol")),
            ("B-gc", Some("B-gc")),
            ("B-gc-step", Some("B-gc")),
            ("B-gc-sub", Some("B-gc")),
            ("B-gone", None),
            ("B-inner", Some("B-mol")),
            ("B-inner-step", Some("B-mol")),
            ("B-loose", None),
            ("B-mol", Some("B-mol")),
            ("B-orphan", None),
            ("B-step", Some("B-mol")),
            ("B-sub", Some("B-mol")),
            ("B-x", None),
            ("B-y", None),
        ]
    );
}

#[test]
fn journal_records_move_issues_into_and_out_of_a_run() {
    let snapshot = IssueSnapshot::from_values(&[
        json!({"id":"B-mol","title":"Run","status":"open","issue_type":"molecule"}),
        json!({"id":"B-1","title":"Step","status":"open"}),
    ]);
    let dep = json!({"target":"B-mol","kind":"parent-child"});
    let step = json!({"id":"B-1","title":"Step","status":"open"});
    let inside = snapshot
        .with_records(&[rec(
            1,
            "dep_add",
            "B-1",
            Some(step.clone()),
            Some(dep.clone()),
        )])
        .unwrap();
    assert_eq!(
        runs(&inside),
        [("B-1", Some("B-mol")), ("B-mol", Some("B-mol"))]
    );
    let outside = inside
        .with_records(&[rec(2, "dep_remove", "B-1", Some(step), Some(dep))])
        .unwrap();
    assert_eq!(runs(&outside)[0], ("B-1", None));
    let gone = inside
        .with_records(&[rec(2, "delete", "B-mol", None, None)])
        .unwrap();
    assert_eq!(runs(&gone), [("B-1", None)]);
}

#[test]
fn direct_json_hashing_detects_text_and_metadata_changes_across_types() {
    let base = IssueSnapshot::from_values(&[json!({
        "id": "B-1",
        "title": "One",
        "status": "open",
        "description": "hello",
        "metadata": {"count": 1, "active": true, "tags": ["a", null], "nested": {"x": 1.5}}
    })]);
    let identical = IssueSnapshot::from_values(&[json!({
        "id": "B-1",
        "title": "One",
        "status": "open",
        "description": "hello",
        "metadata": {"count": 1, "active": true, "tags": ["a", null], "nested": {"x": 1.5}}
    })]);
    assert!(base.same_rows(&identical));

    for variant in [
        json!({"id":"B-1","title":"One","status":"open","description":"changed","metadata":{"count":1,"active":true,"tags":["a",null],"nested":{"x":1.5}}}),
        json!({"id":"B-1","title":"One","status":"open","description":"hello","metadata":{"count":2,"active":true,"tags":["a",null],"nested":{"x":1.5}}}),
        json!({"id":"B-1","title":"One","status":"open","description":"hello","metadata":{"count":1,"active":false,"tags":["a",null],"nested":{"x":1.5}}}),
        json!({"id":"B-1","title":"One","status":"open","description":"hello","metadata":{"count":1,"active":true,"tags":["a","b"],"nested":{"x":1.5}}}),
        json!({"id":"B-1","title":"One","status":"open","description":"hello","metadata":{"count":1,"active":true,"tags":["a",null],"nested":{"x":2.5}}}),
        json!({"id":"B-1","title":"One","status":"open","description":null,"metadata":{"count":1,"active":true,"tags":["a",null],"nested":{"x":1.5}}}),
        json!({"id":"B-1","title":"One","status":"open","metadata":{"count":1,"active":true,"tags":["a",null],"nested":{"x":1.5}}}),
    ] {
        let other = IssueSnapshot::from_values(std::slice::from_ref(&variant));
        assert!(!base.same_rows(&other), "should detect change in {variant}");
    }
}

#[test]
fn beads_for_changes_from_snapshot_matches_full_scan_including_unlabelled_links() {
    let snap = IssueSnapshot::from_values(&[
        json!({"id":"B-1","title":"1.1 Labelled","status":"closed","issue_type":"task","labels":["openspec:alpha"]}),
        json!({"id":"B-2","title":"1.2 Spec link only","status":"closed","issue_type":"task","spec_id":"openspec/changes/alpha/tasks.md#1.2~deadbeef"}),
        json!({"id":"B-3","title":"1.3 Spec overrides label","status":"closed","issue_type":"task","labels":["openspec:beta"],"spec_id":"openspec/changes/alpha/tasks.md#1.3~cafebabe"}),
        json!({"id":"B-4","title":"1.1 Meta only","status":"open","issue_type":"task","metadata":{"openspec_change":"gamma"}}),
        json!({"id":"B-5","title":"Epic","status":"open","issue_type":"epic","labels":["openspec:alpha"]}),
        json!({"id":"B-6","title":"Deleted","status":"deleted","issue_type":"task","labels":["openspec:alpha"]}),
        json!({"id":"B-7","title":"Unrelated","status":"open","issue_type":"task"}),
    ]);

    let full = crate::openspec_tasks::beads_by_change_from_snapshot(&snap);
    for subset in [
        HashSet::from(["alpha".to_string()]),
        HashSet::from(["beta".to_string()]),
        HashSet::from(["gamma".to_string()]),
        HashSet::from(["alpha".to_string(), "gamma".to_string()]),
        HashSet::from(["missing".to_string()]),
    ] {
        let partial = crate::openspec_tasks::beads_for_changes_from_snapshot(&snap, &subset);
        for slug in &subset {
            let expected = full.get(slug).map(Vec::len).unwrap_or(0);
            let actual = partial.get(slug).map(Vec::len).unwrap_or(0);
            assert_eq!(actual, expected, "slug={slug} subset={subset:?}");
        }
        assert!(partial.keys().all(|k| subset.contains(k)));
    }
}

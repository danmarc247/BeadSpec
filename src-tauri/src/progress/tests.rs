use super::*;
use crate::bd::snapshot::IssueSnapshot;
use serde_json::{json, Value};

const HOUR: f64 = 60.0 * MS_PER_MINUTE;

/// Boundaries `slot_ms` apart that end at `end_iso`.
fn slots_of(end_iso: &str, count: usize, slot_ms: f64) -> Vec<f64> {
    let end_ms = parse_ts_ms(end_iso).expect("valid end_iso");
    (0..=count)
        .map(|i| end_ms - ((count - i) as f64) * slot_ms)
        .collect()
}
fn make_day_starts(end_iso: &str, num_days: usize) -> Vec<f64> {
    slots_of(end_iso, num_days, 24.0 * HOUR)
}
/// The boundaries of the frontend: every period with the one before it, and clock hours.
fn slots_like_the_view(end_iso: &str) -> Vec<f64> {
    let mut all: Vec<f64> = [
        (24, 5.0 / 60.0),
        (48, 0.25),
        (48, 1.0),
        (56, 6.0),
        (60, 24.0),
    ]
    .into_iter()
    .flat_map(|(count, hours)| slots_of(end_iso, count, hours * HOUR))
    .chain(
        slots_of(end_iso, 720, HOUR)
            .into_iter()
            .map(|at| at - 0.4 * HOUR),
    )
    .collect();
    all.sort_by(f64::total_cmp);
    all.dedup();
    all
}

fn active_change(slug: &str, has_tasks: bool) -> ChangeInfo {
    ChangeInfo {
        name: slug.to_owned(),
        slug: slug.to_owned(),
        is_archived: false,
        has_proposal: true,
        has_design: true,
        has_tasks,
        task_files: has_tasks.then(|| "tasks.md".into()).into_iter().collect(),
        last_modified: None,
        specs: vec![],
    }
}

fn archived_change(folder: &str, slug: &str) -> ChangeInfo {
    ChangeInfo {
        name: folder.to_owned(),
        slug: slug.to_owned(),
        is_archived: true,
        has_proposal: true,
        has_design: false,
        has_tasks: true,
        task_files: vec!["tasks.md".into()],
        last_modified: None,
        specs: vec![],
    }
}

#[test]
fn real_recording_counts_and_filters_accurately() {
    let raw = include_str!("../../tests/fixtures/progress/list.json");
    let values: Vec<Value> = serde_json::from_str(raw).expect("valid fixture json");
    let snapshot = IssueSnapshot::from_values(&values);
    let rows: Vec<&IssueRow> = snapshot.rows().collect();

    let changes = vec![active_change("add-berth-reservations", true)];
    let mut checklists = HashMap::new();
    checklists.insert(
        "add-berth-reservations".to_owned(),
        ChecklistRead::Counted(ChangeProgress { done: 2, total: 5 }),
    );
    let days = make_day_starts("2026-12-24T00:00:00Z", 182);

    let overview = aggregate(
        &rows,
        &changes,
        &checklists,
        &days,
        None,
        None,
        snapshot.revision(),
        12,
        "http".to_owned(),
    );

    assert_eq!(overview.pieces.len(), 1);
    let berth = &overview.pieces[0];
    assert_eq!(berth.slug.as_deref(), Some("add-berth-reservations"));
    // Epic title starts with "OpenSpec: ", so it falls back to humanized slug.
    assert_eq!(berth.title, "Add berth reservations");
    assert_eq!(berth.counts.done, 1);
    assert_eq!(berth.counts.active, 1);
    assert_eq!(berth.counts.ready, 3);
    assert_eq!(berth.counts.waiting, 1);
    assert_eq!(berth.counts.stuck, 0);
    assert_eq!(berth.counts.total(), 6);

    // Active item is surfaced globally and on the plan, with leading task number stripped.
    assert_eq!(berth.active_items.len(), 1);
    assert_eq!(berth.active_items[0].id, "harbor-r3j.2");
    assert_eq!(
        berth.active_items[0].title,
        "Reject overlapping reservations"
    );
    assert!(overview
        .active_items
        .iter()
        .any(|item| item.id == "harbor-r3j.2"
            && item.piece_key.as_deref() == Some("plan:add-berth-reservations")));

    // System records (wisp, molecule, gate, milestone if present) are left out.
    assert!(overview.notes.system_count >= 3);
    // Dropped items (replaced, duplicate, dismissed, wontfix) are recorded.
    assert!(overview.notes.dropped_total >= 1);
}

#[test]
fn real_blocking_recording_handles_deferred_groups_and_waits_for() {
    let raw = include_str!("../../tests/fixtures/progress/blocking.json");
    let parsed: Value = serde_json::from_str(raw).expect("valid blocking fixture");
    let values = parsed["list"].as_array().expect("list array");
    let snapshot = IssueSnapshot::from_values(values);
    let rows: Vec<&IssueRow> = snapshot.rows().collect();
    let items = Items::new(rows, 0.0);

    let role_of = |id: &str| {
        let idx = items
            .rows
            .iter()
            .position(|r| r.task.id == id)
            .unwrap_or_else(|| panic!("missing {id}"));
        items.roles[idx]
    };

    // Child inside a deferred group is Postponed.
    assert_eq!(role_of("sem-bnn.1"), Role::Item(ItemState::Postponed));
    // `waits-for` a spawner whose child is already closed -> Ready.
    assert_eq!(role_of("sem-9lf"), Role::Item(ItemState::Ready));
}

#[test]
fn checklist_matches_openspec_checkbox_rules() {
    let md = "\
# Tasks
- [ ] 1.1 Unchecked numbered
- [x] 1.2 Checked lowercase
- [X] Checked uppercase
* [ ] Asterisk unchecked
+ [x] Plus checked
1. [ ] Ordered dot
2) [X] Ordered paren
  - [ ] Nested item
- [] Empty brackets
- [~] Tilde
- [A](https://example.com) Link, not a checkbox
- [ ](https://example.com) Blank box before link still counts
\r\n- [x] CRLF line\r\n";

    let progress = checklist::count(md);
    // Valid steps: 1.1(F), 1.2(T), Checked upper(T), Asterisk(F), Plus(T), 1.(F), 2)(T), Nested(F), [](F), [~](F), Blank box(F), CRLF(T) => 5 done / 12 total
    assert_eq!(progress.done, 5);
    assert_eq!(progress.total, 12);
}

#[test]
fn drop_rules_distinguish_duplicate_work_from_dropped_duplicates() {
    let values = vec![
        json!({
            "id": "t-1", "title": "Replaced item", "status": "closed", "priority": 2, "issue_type": "task",
            "created_at": "2026-12-01T10:00:00Z", "updated_at": "2026-12-02T10:00:00Z", "closed_at": "2026-12-02T10:00:00Z",
            "dependencies": [{"depends_on_id": "t-9", "type": "supersedes"}]
        }),
        json!({
            "id": "t-2", "title": "Dismissed question", "status": "closed", "priority": 2, "issue_type": "task",
            "labels": ["human"], "close_reason": "Dismissed",
            "created_at": "2026-12-01T10:00:00Z", "updated_at": "2026-12-02T10:00:00Z", "closed_at": "2026-12-02T10:00:00Z"
        }),
        json!({
            "id": "t-3", "title": "Wontfix bug", "status": "closed", "priority": 2, "issue_type": "bug",
            "close_reason": "wontfix: not a bug",
            "created_at": "2026-12-01T10:00:00Z", "updated_at": "2026-12-02T10:00:00Z", "closed_at": "2026-12-02T10:00:00Z"
        }),
        json!({
            "id": "t-4", "title": "Real cleanup", "status": "closed", "priority": 2, "issue_type": "task",
            "close_reason": "Duplicate rows removed",
            "created_at": "2026-12-01T10:00:00Z", "updated_at": "2026-12-02T10:00:00Z", "closed_at": "2026-12-02T10:00:00Z"
        }),
    ];
    let snapshot = IssueSnapshot::from_values(&values);
    let rows: Vec<&IssueRow> = snapshot.rows().collect();
    let items = Items::new(rows, 0.0);

    let role_of = |id: &str| items.roles[items.rows.iter().position(|r| r.task.id == id).unwrap()];
    assert_eq!(role_of("t-1"), Role::Dropped(DropRule::Replaced));
    assert_eq!(role_of("t-2"), Role::Dropped(DropRule::Dismissed));
    assert_eq!(role_of("t-3"), Role::Dropped(DropRule::NotPlanned));
    assert_eq!(role_of("t-4"), Role::Item(ItemState::Done));
}

#[test]
fn nested_groups_childless_epic_and_only_dropped_children() {
    let values = vec![
        // Nested group: epic -> sub-epic -> 2 tasks, plus 1 direct task = 3 items
        json!({"id": "e-1", "title": "Big group", "status": "open", "priority": 1, "issue_type": "epic", "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z"}),
        json!({"id": "e-1.1", "title": "Sub group", "status": "open", "priority": 1, "issue_type": "epic", "parent": "e-1", "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z"}),
        json!({"id": "e-1.1.1", "title": "Leaf A", "status": "closed", "priority": 2, "issue_type": "task", "parent": "e-1.1", "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-02T00:00:00Z", "closed_at": "2026-12-02T00:00:00Z"}),
        json!({"id": "e-1.1.2", "title": "Leaf B", "status": "open", "priority": 2, "issue_type": "task", "parent": "e-1.1", "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z"}),
        json!({"id": "e-1.2", "title": "Leaf C", "status": "open", "priority": 2, "issue_type": "task", "parent": "e-1", "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z"}),
        // Childless epic counts as 1 item
        json!({"id": "e-2", "title": "Unsplit epic", "status": "open", "priority": 2, "issue_type": "epic", "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z"}),
        // Group with only a dropped child counts as 1 item itself
        json!({"id": "e-3", "title": "Group with dropped child", "status": "open", "priority": 2, "issue_type": "epic", "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z"}),
        json!({"id": "e-3.1", "title": "Cancelled child", "status": "closed", "close_reason": "cancelled", "priority": 2, "issue_type": "task", "parent": "e-3", "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z"}),
    ];

    let snapshot = IssueSnapshot::from_values(&values);
    let rows: Vec<&IssueRow> = snapshot.rows().collect();
    let items = Items::new(rows.clone(), 0.0);

    let role_of = |id: &str| items.roles[items.rows.iter().position(|r| r.task.id == id).unwrap()];
    assert_eq!(role_of("e-1"), Role::Group);
    assert_eq!(role_of("e-1.1"), Role::Group);
    assert_eq!(role_of("e-1.1.1"), Role::Item(ItemState::Done));
    assert_eq!(role_of("e-2"), Role::Item(ItemState::Ready));
    assert_eq!(role_of("e-3"), Role::Item(ItemState::Ready));
    assert_eq!(role_of("e-3.1"), Role::Dropped(DropRule::NotPlanned));

    let days = make_day_starts("2026-12-24T00:00:00Z", 30);
    let overview = aggregate(
        &rows,
        &[],
        &HashMap::new(),
        &days,
        None,
        None,
        1,
        1,
        "http".into(),
    );
    // e-1 becomes a standalone Group piece with 3 items (1 done, 2 ready).
    assert_eq!(overview.pieces.len(), 1);
    assert_eq!(overview.pieces[0].kind, PieceKind::Group);
    assert_eq!(overview.pieces[0].counts.total(), 3);
    assert_eq!(overview.pieces[0].counts.done, 1);
    // e-2 and e-3 are outside items.
    assert_eq!(overview.outside.counts.ready, 2);
}

#[test]
fn causes_chains_circles_and_moving_chains_of_twenty() {
    let mut values = vec![
        // Decision -> mid1 -> mid2 -> leaf (3 blockers away)
        json!({"id": "q-1", "title": "Which bank pays?", "description": "Harbour or skipper.\nExtra details.", "status": "open", "priority": 1, "issue_type": "task", "labels": ["human"], "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z"}),
        json!({"id": "c-1", "title": "Step 1", "status": "open", "priority": 2, "issue_type": "task", "dependencies": [{"depends_on_id": "q-1", "type": "blocks"}], "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z"}),
        json!({"id": "c-2", "title": "Step 2", "status": "open", "priority": 2, "issue_type": "task", "dependencies": [{"depends_on_id": "c-1", "type": "blocks"}], "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z"}),
        json!({"id": "c-3", "title": "Step 3", "status": "open", "priority": 2, "issue_type": "task", "dependencies": [{"depends_on_id": "c-2", "type": "blocks"}], "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z"}),
        // Circle: cyc-a <-> cyc-b
        json!({"id": "cyc-a", "title": "Cycle A", "status": "open", "priority": 2, "issue_type": "task", "dependencies": [{"depends_on_id": "cyc-b", "type": "blocks"}], "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z"}),
        json!({"id": "cyc-b", "title": "Cycle B", "status": "open", "priority": 2, "issue_type": "task", "dependencies": [{"depends_on_id": "cyc-a", "type": "blocks"}], "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z"}),
        // Blocked item with Paused note
        json!({"id": "blk-1", "title": "Upgrade DB", "status": "blocked", "notes": "Earlier note\nPaused: Waiting for vendor build", "priority": 1, "issue_type": "task", "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z"}),
        // Item blocked by BOTH decision and marked blocked -> decision wins (CauseKind::Decision < Marked)
        json!({"id": "both-1", "title": "Needs both", "status": "open", "priority": 2, "issue_type": "task", "dependencies": [{"depends_on_id": "blk-1", "type": "blocks"}, {"depends_on_id": "q-1", "type": "blocks"}], "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z"}),
    ];

    // Moving chain of 20 items: m-0 is in_progress, m-1..m-19 block on previous -> 0 stuck!
    values.push(json!({"id": "m-0", "title": "Moving head", "status": "in_progress", "priority": 1, "issue_type": "task", "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-23T00:00:00Z"}));
    for n in 1..20 {
        values.push(json!({
            "id": format!("m-{n}"),
            "title": format!("Moving step {n}"),
            "status": "open",
            "priority": 2,
            "issue_type": "task",
            "dependencies": [{"depends_on_id": format!("m-{}", n - 1), "type": "blocks"}],
            "created_at": "2026-12-01T00:00:00Z",
            "updated_at": "2026-12-01T00:00:00Z"
        }));
    }

    let snapshot = IssueSnapshot::from_values(&values);
    let rows: Vec<&IssueRow> = snapshot.rows().collect();
    let days = make_day_starts("2026-12-24T00:00:00Z", 30);
    let overview = aggregate(
        &rows,
        &[],
        &HashMap::new(),
        &days,
        None,
        None,
        1,
        1,
        "http".into(),
    );

    // 19 moving items are Waiting, 1 is Active, 0 stuck from the moving chain!
    assert_eq!(overview.outside.counts.active, 1);
    assert_eq!(overview.outside.counts.waiting, 19);
    // Stuck items: q-1, c-1, c-2, c-3, both-1 (5), cyc-a, cyc-b (2), blk-1 (1) = 8
    assert_eq!(overview.outside.counts.stuck, 8);

    // Decision comes first and holds 4 downstream items (c-1, c-2, c-3, both-1).
    let q_cause = overview
        .causes
        .iter()
        .find(|c| c.id == "q-1")
        .expect("q-1 cause");
    assert_eq!(q_cause.kind, CauseKind::Decision);
    assert_eq!(q_cause.holds, 4);
    assert_eq!(q_cause.reason.as_deref(), Some("Harbour or skipper."));

    // Marked cause picks up last Paused: note.
    let blk_cause = overview
        .causes
        .iter()
        .find(|c| c.id == "blk-1")
        .expect("blk-1 cause");
    assert_eq!(blk_cause.kind, CauseKind::Marked);
    assert_eq!(
        blk_cause.reason.as_deref(),
        Some("Waiting for vendor build")
    );

    // Circle cause detected.
    assert!(overview.causes.iter().any(|c| c.kind == CauseKind::Circle));
}

#[test]
fn shared_items_paused_label_unknown_label_and_archived_plans() {
    let values = vec![
        // Item in two active plans
        json!({"id": "sh-1", "title": "Shared task", "status": "closed", "priority": 1, "issue_type": "task", "labels": ["openspec:plan-a", "openspec:plan-b", "openspec:paused", "openspec:ghost-plan"], "created_at": "2026-12-10T10:00:00Z", "updated_at": "2026-12-12T10:00:00Z", "closed_at": "2026-12-12T10:00:00Z"}),
        // Item in an archived plan that is still open
        json!({"id": "ar-1", "title": "Leftover archived task", "status": "open", "priority": 2, "issue_type": "task", "labels": ["openspec:old-plan"], "created_at": "2026-11-01T10:00:00Z", "updated_at": "2026-11-01T10:00:00Z"}),
        // Reopened item (closed_at absent) with bad updated_at
        json!({"id": "ro-1", "title": "Reopened", "status": "open", "priority": 2, "issue_type": "task", "labels": ["openspec:plan-a"], "created_at": "2026-12-15T10:00:00Z", "updated_at": "not-a-date"}),
    ];

    let changes = vec![
        active_change("plan-a", false),
        active_change("plan-b", false),
        archived_change("2026-12-18-old-plan", "old-plan"),
    ];
    let snapshot = IssueSnapshot::from_values(&values);
    let rows: Vec<&IssueRow> = snapshot.rows().collect();
    let days = make_day_starts("2026-12-24T00:00:00Z", 30);
    let overview = aggregate(
        &rows,
        &changes,
        &HashMap::new(),
        &days,
        None,
        None,
        1,
        1,
        "http".into(),
    );

    assert_eq!(overview.shared.len(), 1);
    assert_eq!(overview.shared[0].pieces, vec![0, 1]);
    assert_eq!(overview.shared[0].state, ItemState::Done);
    assert_eq!(overview.notes.shared_count, 1);

    // `openspec:paused` is NOT flagged as unknown, `openspec:ghost-plan` IS.
    assert_eq!(overview.notes.unknown_labels, vec!["openspec:ghost-plan"]);

    // Closed plan shows 1 item, 1 left open, and that open item counts in `outside`.
    assert_eq!(overview.closed_plans.len(), 1);
    assert_eq!(
        overview.closed_plans[0].closed_on.as_deref(),
        Some("2026-12-18")
    );
    assert_eq!(overview.closed_plans[0].items, 1);
    assert_eq!(overview.closed_plans[0].left_open, 1);
    assert_eq!(overview.outside.counts.ready, 1);
}

#[test]
fn handles_20000_items_accurately_and_stays_under_500kb() {
    let mut values = Vec::with_capacity(20_000);
    let mut changes = Vec::with_capacity(200);
    for p in 0..200 {
        changes.push(active_change(&format!("plan-{p:03}"), false));
    }
    for i in 0..20_000 {
        let plan = i % 200;
        let status = match i % 5 {
            0 => "closed",
            1 => "in_progress",
            _ => "open",
        };
        // Closed at different times, so that the rows do not share a few slots.
        let closed_at = (status == "closed").then(|| {
            format!(
                "2026-12-{:02}T{:02}:{:02}:00Z",
                4 + i % 20,
                i / 20 % 24,
                i / 480 % 60
            )
        });
        values.push(json!({
            "id": format!("bulk-{i}"),
            "title": format!("Item {i}"),
            "status": status,
            "priority": i % 4,
            "issue_type": "task",
            "labels": [format!("openspec:plan-{plan:03}")],
            "created_at": "2026-11-10T10:00:00Z",
            "updated_at": "2026-12-22T10:00:00Z",
            "started_at": (status != "open").then_some("2026-12-03T10:00:00Z"),
            "closed_at": closed_at
        }));
    }

    let snapshot = IssueSnapshot::from_values(&values);
    let rows: Vec<&IssueRow> = snapshot.rows().collect();
    let days = slots_like_the_view("2026-12-24T00:00:00Z");

    let overview = aggregate(
        &rows,
        &changes,
        &HashMap::new(),
        &days,
        None,
        None,
        1,
        1,
        "http".into(),
    );
    assert_eq!(overview.pieces.len(), 200);
    let total_done: u32 = overview.pieces.iter().map(|p| p.counts.done).sum();
    let total_active: u32 = overview.pieces.iter().map(|p| p.counts.active).sum();
    let total_items: u32 = overview.pieces.iter().map(|p| p.counts.total()).sum();
    assert_eq!(total_items, 20_000);
    assert_eq!(total_done, 4_000);
    assert_eq!(total_active, 4_000);

    let serialized = serde_json::to_vec(&overview).expect("serializable");
    assert!(
        serialized.len() < 500_000,
        "serialized overview was {} bytes (limit 500,000)",
        serialized.len()
    );
}

#[test]
fn plans_error_falls_back_to_labels_without_false_unknown_labels_and_rejects_bad_archive_dates() {
    let values = vec![json!({
        "id": "fb-1",
        "title": "Fallback task",
        "status": "blocked",
        "priority": 1,
        "issue_type": "task",
        "labels": ["openspec:alpha-plan"],
        "notes": format!("  Paused: {}", "x".repeat(220)),
        "created_at": "2026-12-10T10:00:00Z",
        "updated_at": "2026-12-12T10:00:00Z"
    })];
    let snapshot = IssueSnapshot::from_values(&values);
    let rows: Vec<&IssueRow> = snapshot.rows().collect();
    let days = make_day_starts("2026-12-24T00:00:00Z", 30);

    let overview = aggregate(
        &rows,
        &[],
        &HashMap::new(),
        &days,
        None,
        Some("openspec unreadable".into()),
        1,
        1,
        "http".into(),
    );
    assert_eq!(overview.pieces.len(), 1);
    assert_eq!(overview.pieces[0].slug.as_deref(), Some("alpha-plan"));
    assert!(
        overview.notes.unknown_labels.is_empty(),
        "plans_error should not flag every label as unknown"
    );
    assert_eq!(overview.causes.len(), 1);
    let reason = overview.causes[0].reason.as_deref().unwrap();
    assert!(reason.chars().count() <= 161 && reason.ends_with('…'));

    // Invalid calendar archive date returns (None, None).
    let bad_archived = vec![archived_change("9999-99-99-bogus", "bogus")];
    let overview2 = aggregate(
        &[],
        &bad_archived,
        &HashMap::new(),
        &days,
        None,
        None,
        1,
        1,
        "http".into(),
    );
    assert_eq!(overview2.closed_plans.len(), 1);
    assert_eq!(overview2.closed_plans[0].closed_on, None);
}

#[test]
fn sorts_times_into_slots_of_any_length() {
    let minute = MS_PER_MINUTE;
    // An hour, then two slots of five minutes.
    let starts = [0.0, 60.0 * minute, 65.0 * minute, 70.0 * minute];
    let slot = |minutes: f64| slot_of(minutes * minute, &starts);
    assert_eq!(slot(-1.0), None);
    assert_eq!(slot(0.0), Some(0));
    assert_eq!(slot(59.9), Some(0));
    assert_eq!(slot(60.0), Some(1), "a boundary belongs to the later slot");
    assert_eq!(slot(69.0), Some(2));
    assert_eq!(slot(500.0), Some(2), "a clock that was set back");
    assert_eq!(slot_of(1.0, &[0.0]), None);
}

#[test]
fn counts_quiet_and_late_work_in_minutes() {
    let row = |id: &str, status: &str, created: &str, more: Value| {
        let mut row = json!({"id": id, "title": id, "status": status, "priority": 2,
            "issue_type": "task", "labels": ["openspec:a"], "created_at": created,
            "updated_at": created});
        for (key, value) in more.as_object().unwrap() {
            row[key] = value.clone();
        }
        row
    };
    let values = vec![
        row("first", "open", "2026-12-23T08:00:00Z", json!({})),
        // One hour later still belongs to the plan as it was written.
        row("same", "open", "2026-12-23T09:00:00Z", json!({})),
        row("later", "open", "2026-12-23T09:00:01Z", json!({})),
        row(
            "fresh",
            "in_progress",
            "2026-12-23T08:00:00Z",
            json!({"updated_at": "2026-12-23T11:24:30Z"}),
        ),
        row(
            "quiet",
            "in_progress",
            "2026-12-23T08:00:00Z",
            json!({"updated_at": "2026-12-23T07:00:00Z"}),
        ),
        // Written by a computer whose clock is ahead.
        row(
            "ahead",
            "in_progress",
            "2026-12-23T08:00:00Z",
            json!({"updated_at": "2026-12-23T12:30:00Z"}),
        ),
        row(
            "done",
            "closed",
            "2026-12-23T08:00:00Z",
            json!({"started_at": "2026-12-23T11:00:00Z", "closed_at": "2026-12-23T11:41:50Z"}),
        ),
        // bd records no start when an issue is closed straight away.
        row(
            "at-once",
            "closed",
            "2026-12-23T08:00:00Z",
            json!({"closed_at": "2026-12-23T11:44:00Z"}),
        ),
    ];
    let snapshot = IssueSnapshot::from_values(&values);
    let rows: Vec<&IssueRow> = snapshot.rows().collect();
    let overview = aggregate(
        &rows,
        &[active_change("a", false)],
        &HashMap::new(),
        &slots_of("2026-12-23T12:00:00Z", 24, 5.0 * MS_PER_MINUTE),
        None,
        None,
        1,
        1,
        "cli".into(),
    );
    let piece = &overview.pieces[0];
    // Two hours of slots: the plan was written before that.
    assert_eq!(piece.series.before.added, 8);
    assert_eq!(piece.series.before.added_later, 1);
    assert_eq!(
        piece.series.slots,
        [SlotCount {
            slot: 20,
            finished: 2,
            took_minutes: vec![41],
            ..SlotCount::default()
        }]
    );
    let quiet: Vec<_> = piece
        .quiet
        .iter()
        .map(|item| (item.id.as_str(), item.quiet_minutes))
        .collect();
    assert_eq!(quiet, [("quiet", 300), ("fresh", 35), ("ahead", 0)]);
    let active = overview
        .active_items
        .iter()
        .find(|item| item.id == "fresh")
        .unwrap();
    assert_eq!(active.quiet_minutes, 35);
}

#[test]
fn work_put_off_until_a_time_goes_on_when_that_time_has_passed() {
    let row = |id: &str, more: Value| {
        let mut row = json!({"id": id, "title": id, "status": "open", "priority": 2, "issue_type": "task",
            "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z"});
        for (key, value) in more.as_object().unwrap() {
            row[key] = value.clone();
        }
        row
    };
    let until = "2026-12-23T15:00:00Z";
    let snapshot = IssueSnapshot::from_values(&[
        row("a", json!({"status": "deferred", "defer_until": until})),
        row(
            "b",
            json!({"dependencies": [{"depends_on_id": "a", "type": "blocks"}]}),
        ),
        row(
            "g",
            json!({"status": "deferred", "defer_until": until, "issue_type": "epic"}),
        ),
        row("g.1", json!({"parent": "g"})),
        row("later", json!({"status": "deferred"})),
    ]);
    let rows: Vec<&IssueRow> = snapshot.rows().collect();
    let at = |now: &str| {
        let slots = slots_of(now, 4, HOUR);
        let transport = "http".into();
        let overview = aggregate(
            &rows,
            &[],
            &HashMap::new(),
            &slots,
            None,
            None,
            1,
            1,
            transport,
        );
        let mut counts = overview.outside.counts;
        for piece in &overview.pieces {
            counts.ready += piece.counts.ready;
            counts.postponed += piece.counts.postponed;
        }
        (counts, overview.causes.len(), overview.next_return_ms)
    };
    let counts = |ready, waiting, stuck, postponed| StateCounts {
        ready,
        waiting,
        stuck,
        postponed,
        ..StateCounts::default()
    };
    let returns = parse_ts_ms(until);
    assert_eq!(at("2026-12-23T14:59:59Z"), (counts(0, 0, 1, 3), 1, returns));
    assert_eq!(at(until), (counts(2, 1, 0, 1), 0, None));
}

#[test]
fn due_work_is_listed_with_its_plan_and_the_longest_overdue_first() {
    let row = |id: &str, due: &str, more: Value| {
        let mut row = json!({"id": id, "title": id, "status": "open", "priority": 2, "issue_type": "task",
            "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z",
            "due_at": format!("2026-12-{due}T12:34:00Z")});
        for (key, value) in more.as_object().unwrap() {
            row[key] = value.clone();
        }
        row
    };
    let epic = |more: Value| {
        let mut more = more;
        more["issue_type"] = json!("epic");
        more
    };
    let snapshot = IssueSnapshot::from_values(&[
        row("soon", "27", json!({})),
        row("far", "28", json!({})),
        row("late", "18", json!({"status": "in_progress"})),
        row("done", "18", json!({"status": "closed"})),
        row("later", "18", json!({"status": "deferred"})),
        row("g", "19", epic(json!({}))),
        row("g.1", "20", json!({"parent": "g"})),
        row("p", "21", epic(json!({"labels": ["openspec:tides"]}))),
        row("p.1", "20", json!({"parent": "p"})),
        row("q", "18", epic(json!({"status": "deferred"}))),
        row("q.1", "18", json!({"parent": "q"})),
    ]);
    let rows: Vec<&IssueRow> = snapshot.rows().collect();
    let slots = slots_of("2026-12-20T13:00:00Z", 4, HOUR);
    let overview = aggregate(
        &rows,
        &[active_change("tides", true)],
        &HashMap::new(),
        &slots,
        None,
        None,
        1,
        1,
        "http".into(),
    );
    let keys = |pieces: &[u32]| -> Vec<&str> {
        let key = |&at: &u32| overview.pieces[at as usize].key.as_str();
        pieces.iter().map(key).collect()
    };
    let found: Vec<_> = overview
        .due
        .iter()
        .map(|item| (item.id.as_str(), keys(&item.pieces)))
        .collect();
    let expected = [
        ("late", vec![]),
        ("g", vec!["group:g"]),
        ("g.1", vec!["group:g"]),
        ("p.1", vec!["plan:tides"]),
        ("p", vec!["plan:tides"]),
        ("soon", vec![]),
    ];
    assert_eq!(found, expected);
}

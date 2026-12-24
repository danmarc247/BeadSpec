//! Fixtures: a real import, recorded with bd 1.4.1 and OpenSpec 2.4.2.
use super::import::*;
use super::*;
use serde_json::json;

const CHANGE: &str = "add-greeting";

fn sample_tasks() -> String {
    include_str!("../../tests/fixtures/openspec-import/tasks.md").replace("\r\n", "\n")
}

/// The recorded issues, with the named ones closed.
fn sample_issues(closed: &[&str]) -> Vec<Value> {
    let mut issues: Vec<Value> = serde_json::from_str(include_str!(
        "../../tests/fixtures/openspec-import/issues.json"
    ))
    .unwrap();
    for issue in &mut issues {
        if closed.contains(&issue["id"].as_str().unwrap()) {
            issue["status"] = "closed".into();
        }
    }
    issues
}

/// The same issues as this version imports them: linked through `spec_id`.
fn linked_issues(closed: &[&str]) -> Vec<Value> {
    let mut issues = sample_issues(closed);
    for issue in &mut issues {
        let title = issue["title"].as_str().unwrap().to_owned();
        if let (Some(number), text) = split_number(&title) {
            issue["spec_id"] = spec_id(CHANGE, "tasks.md", number, text).into();
        }
    }
    issues
}

/// The import of a change with one task file.
fn import_plan(content: &str, issues: &[Value]) -> ImportPreview {
    let files = TaskText::new([("tasks.md".to_owned(), content.to_owned())]);
    plan_import(CHANGE, &files, issues)
}

fn issue(id: &str, title: &str, status: &str) -> Value {
    json!({"id": id, "title": title, "status": status, "issue_type": "task",
        "labels": ["openspec:add-greeting"]})
}

fn plan(content: &str, issues: &[Value]) -> SyncPlan {
    let beads = beads_by_change(issues).remove(CHANGE).unwrap_or_default();
    plan_sync(CHANGE, &parse_tasks(content), &beads)
}

/// The file after a sync, and what the sync reported.
fn synced(content: &str, issues: &[Value]) -> (String, Vec<TaskDifference>) {
    let plan = plan(content, issues);
    let bytes = tick(content, &plan.ticks);
    (String::from_utf8(bytes).unwrap(), plan.differences)
}

fn kinds(differences: &[TaskDifference]) -> Vec<(DifferenceKind, Option<&str>, Vec<&str>)> {
    differences
        .iter()
        .map(|d| {
            (
                d.kind,
                d.task.as_deref(),
                d.issue_ids.iter().map(String::as_str).collect(),
            )
        })
        .collect()
}

fn created(plan: &ImportPreview) -> Vec<String> {
    in_state(plan, &[ImportTaskState::New])
}

/// Tasks that an issue may stand for already.
fn held(plan: &ImportPreview) -> Vec<String> {
    in_state(
        plan,
        &[ImportTaskState::Rewritten, ImportTaskState::Unclear],
    )
}

fn in_state(plan: &ImportPreview, states: &[ImportTaskState]) -> Vec<String> {
    let tasks = plan.tasks.iter();
    let chosen = tasks.filter(|task| states.contains(&task.state));
    chosen
        .map(|task| format!("{} {}", task.number, task.text))
        .collect()
}

fn task<'a>(plan: &'a ImportPreview, number: &str) -> &'a ImportTask {
    plan.tasks
        .iter()
        .find(|task| task.number == number)
        .unwrap()
}

// ── Reading tasks.md ──────────────────────────────────────────────────────────

#[test]
fn reads_numbered_checkboxes_only() {
    let tasks = parse_tasks(
        "## 1. Setup\n- [x] 1.1 Done\n  - [X] 1.1.1  Nested  \n- [ ] No number\n- [ ] 1. Dot\n- [ ] .1 Dot\n* [ ] 1.2 Star\n- [ ] 10.2 Last",
    );
    let read: Vec<_> = tasks
        .iter()
        .map(|task| (task.line, task.checked, task.number, task.text.as_str()))
        .collect();
    assert_eq!(
        read,
        [
            (2, true, "1.1", "Done"),
            (3, true, "1.1.1", "Nested"),
            (8, false, "10.2", "Last"),
        ]
    );
}

#[test]
fn issue_titles_carry_the_number_in_several_forms() {
    for title in [
        "2.2 Escape HTML",
        "2.2: Escape HTML",
        "2.2. Escape HTML",
        "2.2) Escape HTML",
    ] {
        assert_eq!(split_number(title), (Some("2.2"), "Escape HTML"), "{title}");
    }
    assert_eq!(
        split_number("Escape HTML in 2.2"),
        (None, "Escape HTML in 2.2")
    );
    assert_eq!(split_number("2 Escape"), (None, "2 Escape"));
    assert_eq!(split_number("2.2"), (Some("2.2"), ""));
}

#[test]
fn a_tick_changes_one_byte_and_nothing_else() {
    let unix = sample_tasks();
    let mixed = unix.replacen('\n', "\r\n", 4);
    for content in [
        unix.clone(),
        unix.replace('\n', "\r\n"),
        mixed,
        unix.trim_end().to_owned(),
        format!("\u{feff}{unix}"),
        format!("\u{feff}- [ ] 1.0 Très tôt — 早い\r\n{unix}"),
        unix.replace("- [ ] 1.2 Add", "  - [ ] 1.2 Add"),
        unix.replace("Page", "Página 🎉"),
    ] {
        let (after, _) = synced(&content, &sample_issues(&["bs-o4i.1"]));
        let changed: Vec<_> = content
            .bytes()
            .zip(after.bytes())
            .enumerate()
            .filter(|(_, (old, new))| old != new)
            .collect();
        assert_eq!(content.len(), after.len());
        assert_eq!(changed.len(), 1, "{content:?}");
        assert_eq!(changed[0].1, (b' ', b'x'));
        assert!(after.contains("- [x] 1.2 Add the greeting file"));
        assert!(plan(&after, &sample_issues(&["bs-o4i.1"])).ticks.is_empty());
    }
}

#[test]
fn a_task_on_the_first_line_after_a_byte_order_mark_is_ticked() {
    let (after, _) = synced(
        "\u{feff}- [ ] 1.1 First\r\n",
        &[issue("b-1", "1.1 First", "closed")],
    );
    assert_eq!(after, "\u{feff}- [x] 1.1 First\r\n");
}

// ── Which task belongs to which issue ─────────────────────────────────────────

#[test]
fn a_renumbered_task_is_ticked_and_the_new_one_is_not() {
    let content = sample_tasks().replace("2.2 Escape", "2.3 Escape").replace(
        "- [ ] 2.1 Show",
        "- [ ] 2.1 Add a page layout\n- [ ] 2.2 Show",
    );
    for issues in [sample_issues(&["bs-o4i.3"]), linked_issues(&["bs-o4i.3"])] {
        let (after, differences) = synced(&content, &issues);
        assert!(after.contains("- [ ] 2.1 Add a page layout"));
        assert!(after.contains("- [x] 2.2 Show the greeting"));
        assert!(after.contains("- [ ] 2.3 Escape"));
        assert!(differences.is_empty(), "{differences:?}");
        let import = import_plan(&content, &issues);
        assert_eq!(created(&import), ["2.1 Add a page layout"]);
        assert!(held(&import).is_empty());
    }
}

#[test]
fn reordered_tasks_keep_their_issue() {
    let content: String = sample_tasks()
        .lines()
        .rev()
        .map(|line| format!("{line}\n"))
        .collect();
    let (after, differences) = synced(&content, &linked_issues(&["bs-o4i.4"]));
    assert!(after.contains("- [x] 2.2 Escape"));
    assert_eq!(after.matches("[x]").count(), 2);
    assert!(differences.is_empty());
}

#[test]
fn a_tick_set_by_hand_stays_and_is_reported() {
    let content = sample_tasks().replace("- [ ] 1.2", "- [x] 1.2");
    let (after, differences) = synced(&content, &sample_issues(&[]));
    assert_eq!(after, content);
    assert_eq!(
        kinds(&differences),
        [(
            DifferenceKind::TickedButOpen,
            Some("1.2 Add the greeting file"),
            vec!["bs-o4i.1"]
        )]
    );
    assert_eq!(differences[0].line, Some(4));
}

#[test]
fn a_reworded_task_is_neither_ticked_nor_imported_twice() {
    let content = sample_tasks().replace(
        "Escape HTML in the visitor name",
        "Escape every HTML character",
    );
    for issues in [sample_issues(&["bs-o4i.4"]), linked_issues(&["bs-o4i.4"])] {
        let (after, differences) = synced(&content, &issues);
        assert_eq!(after, content);
        let expected = [(
            DifferenceKind::TextChanged,
            Some("2.2 Escape every HTML character"),
            vec!["bs-o4i.4"],
        )];
        assert_eq!(kinds(&differences), expected);
        let import = import_plan(&content, &issues);
        assert!(created(&import).is_empty());
        let row = task(&import, "2.2");
        assert_eq!(row.state, ImportTaskState::Rewritten);
        assert_eq!(row.issues[0].id, "bs-o4i.4");
        // The issue is closed: under the new text it would count as finished work.
        assert_eq!(row.new_title, None);
    }
}

#[test]
fn an_issue_title_brought_in_line_with_the_new_text_links_again() {
    let content = sample_tasks().replace("Escape HTML in the visitor name", "Escape everything");
    let mut issues = linked_issues(&["bs-o4i.4"]);
    let row = issues.iter_mut().find(|v| v["id"] == "bs-o4i.4").unwrap();
    row["title"] = "2.2 Escape everything".into();
    let (after, differences) = synced(&content, &issues);
    assert!(after.contains("- [x] 2.2 Escape everything"));
    assert!(differences.is_empty());
}

#[test]
fn a_deleted_task_is_reported_with_its_issue() {
    let content = sample_tasks().replace("- [ ] 3.1 Write tests for the greeting page\n", "");
    let (after, differences) = synced(&content, &sample_issues(&[]));
    assert_eq!(after, content);
    assert_eq!(
        kinds(&differences),
        [(DifferenceKind::NotInTasks, None, vec!["bs-o4i.5"])]
    );
}

#[test]
fn the_link_survives_an_edited_title_and_lost_labels_and_metadata() {
    // A pull from Linear or Jira can do all three.
    let mut issues = linked_issues(&["bs-o4i.4"]);
    let row = issues.iter_mut().find(|v| v["id"] == "bs-o4i.4").unwrap();
    row["title"] = "Edited in the tracker".into();
    row.as_object_mut().unwrap().remove("labels");
    row.as_object_mut().unwrap().remove("metadata");
    let (after, differences) = synced(&sample_tasks(), &issues);
    assert!(after.contains("- [x] 2.2 Escape"));
    assert!(differences.is_empty());
}

#[test]
fn a_description_from_the_import_skill_names_the_task() {
    let content = "- [ ] 1.1 Run `openspec validate`, then stop\n- [ ] 1.2 Other\n";
    let mut row = issue("b-1", "1.1: Validate", "closed");
    row["metadata"] = json!({"openspec_change": CHANGE, "task_ref": "1.1"});
    row["description"] =
        "openspec/changes/add-greeting/tasks.md §1.1. Run `openspec validate`, then stop.\n\nMore"
            .into();
    let (after, _) = synced(content, &[row.clone()]);
    assert!(after.starts_with("- [x] 1.1"));

    // Quoted from another change, or only mentioned: not evidence.
    row["description"] =
        "openspec/changes/other/tasks.md §1.1. Run `openspec validate`, then stop.".into();
    assert_eq!(synced(content, &[row.clone()]).0, content);
    row["description"] = "After: Run `openspec validate`, then stop".into();
    assert_eq!(synced(content, &[row]).0, content);
}

#[test]
fn a_title_with_a_colon_ticks_its_task() {
    let content = sample_tasks();
    let mut issues = sample_issues(&["bs-o4i.4"]);
    let row = issues.iter_mut().find(|v| v["id"] == "bs-o4i.4").unwrap();
    row["title"] = "2.2: Escape HTML in the visitor name".into();
    row.as_object_mut().unwrap().remove("metadata");
    assert!(synced(&content, &issues).0.contains("- [x] 2.2 Escape"));
}

#[test]
fn the_number_alone_never_ticks_a_task() {
    let mut row = issue("b-1", "2.1 A summary somebody wrote", "closed");
    row["metadata"] = json!({"openspec_change": CHANGE, "task_ref": "2.1"});
    let (after, differences) = synced(&sample_tasks(), &[row]);
    assert_eq!(after, sample_tasks());
    assert_eq!(differences[0].kind, DifferenceKind::TextChanged);
}

#[test]
fn equal_texts_are_told_apart_by_number_only_while_the_numbers_fit() {
    let issues = [
        issue("b-1", "2.1 Write tests", "closed"),
        issue("b-2", "2.2 Write tests", "open"),
    ];
    let before = "- [ ] 2.1 Write tests\n- [ ] 2.2 Write tests\n";
    let (after, differences) = synced(before, &issues);
    assert_eq!(after, "- [x] 2.1 Write tests\n- [ ] 2.2 Write tests\n");
    assert!(differences.is_empty());

    // After an insertion, 2.2 may be either of them.
    let shifted = "- [ ] 2.1 New\n- [ ] 2.2 Write tests\n- [ ] 2.3 Write tests\n";
    let (after, differences) = synced(shifted, &issues);
    assert_eq!(after, shifted);
    assert_eq!(
        kinds(&differences),
        [
            (
                DifferenceKind::Unclear,
                Some("2.2 Write tests"),
                vec!["b-1", "b-2"]
            ),
            (
                DifferenceKind::Unclear,
                Some("2.3 Write tests"),
                vec!["b-1", "b-2"]
            ),
        ]
    );
    let import = import_plan(shifted, &issues);
    assert_eq!(created(&import), ["2.1 New"]);
    assert_eq!(held(&import).len(), 2);
}

#[test]
fn one_more_task_with_an_equal_text_can_still_be_imported() {
    let issues = [
        issue("b-1", "1.1 Write tests", "closed"),
        issue("b-2", "2.1 Write tests", "open"),
    ];
    let content = "- [ ] 1.1 Write tests\n- [ ] 2.1 Write tests\n- [ ] 3.1 Write tests\n";
    assert_eq!(synced(content, &issues).0, content);
    let import = import_plan(content, &issues);
    assert_eq!(created(&import), ["3.1 Write tests"]);
    assert!(held(&import).is_empty());

    let mut issues = issues.to_vec();
    issues.push(issue("b-3", "3.1 Write tests", "open"));
    assert!(synced(content, &issues).0.starts_with("- [x] 1.1"));
}

#[test]
fn an_equal_text_that_was_done_before_the_import_does_not_block_the_other() {
    let content = "- [x] 1.1 Write tests\n- [ ] 2.1 Write tests\n";
    let (after, differences) = synced(content, &[issue("b-1", "2.1 Write tests", "closed")]);
    assert_eq!(after, "- [x] 1.1 Write tests\n- [x] 2.1 Write tests\n");
    assert!(differences.is_empty());
}

#[test]
fn duplicates_left_by_older_versions_tick_only_when_all_are_closed() {
    let content = "- [ ] 1.1 First\n";
    let mut issues = [
        issue("b-1", "1.1 First", "closed"),
        issue("b-2", "1.1 First", "open"),
    ];
    let (after, differences) = synced(content, &issues);
    assert_eq!(after, content);
    assert_eq!(
        kinds(&differences),
        [(
            DifferenceKind::Unclear,
            Some("1.1 First"),
            vec!["b-1", "b-2"]
        )]
    );
    issues[1]["status"] = "closed".into();
    assert_eq!(synced(content, &issues).0, "- [x] 1.1 First\n");
}

#[test]
fn deleted_issues_epics_and_other_changes_are_ignored() {
    let content = "- [ ] 1.1 First\n";
    let mut epic = issue("b-1", "1.1 First", "closed");
    epic["issue_type"] = "epic".into();
    let mut other = issue("b-3", "1.1 First", "closed");
    other["labels"] = json!(["openspec:other"]);
    // Linked to another change, whatever its label says.
    let mut moved = issue("b-4", "1.1 First", "closed");
    moved["spec_id"] = spec_id("other", "tasks.md", "1.1", "First").into();
    for row in [epic, issue("b-2", "1.1 First", "deleted"), other, moved] {
        let (after, differences) = synced(content, &[row]);
        assert_eq!(after, content);
        assert!(differences.is_empty());
    }
}

#[test]
fn follow_up_issues_without_a_task_are_not_differences() {
    let mut row = issue("b-1", "Fix a regression", "open");
    row["spec_id"] = "openspec/changes/add-greeting/proposal.md".into();
    let plan = plan(&sample_tasks(), &[row]);
    assert_eq!(plan.unmatched, 1);
    assert!(plan.differences.is_empty());
}

// ── Import ────────────────────────────────────────────────────────────────────

#[test]
fn a_first_import_links_every_open_task_through_spec_id() {
    let preview = import_plan(&sample_tasks(), &[]);
    assert_eq!(created(&preview).len(), 5);
    assert_eq!(task(&preview, "1.1").state, ImportTaskState::Done);
    assert_eq!(task(&preview, "2.1").section.as_deref(), Some("2. Page"));
    let plan = graph_plan(CHANGE, &preview, &preview.default_choices())
        .unwrap()
        .unwrap();
    let nodes = plan["nodes"].as_array().unwrap();
    assert_eq!(nodes.len(), 6);
    assert_eq!(nodes[0]["title"], "OpenSpec: add-greeting");
    assert_eq!(nodes[1]["title"], "1.2 Add the greeting file");
    assert_eq!(nodes[1]["parent_key"], "epic");
    assert_eq!(nodes[1]["metadata"]["task_ref"], "1.2");
    // printf 'Add the greeting file' | sha256sum | cut -c1-8
    assert_eq!(
        nodes[1]["spec_id"],
        "openspec/changes/add-greeting/tasks.md#1.2~bf463774"
    );
    // The text says "(after 1.2, 1.3)".
    let edges: Vec<_> = plan["edges"]
        .as_array()
        .unwrap()
        .iter()
        .map(|edge| (edge["from_key"].clone(), edge["to_key"].clone()))
        .collect();
    let [file, name, page] =
        ["1.2", "1.3", "2.1"].map(|number| task_key(task(&preview, number).line));
    assert_eq!(
        edges,
        [(json!(page), json!(file)), (json!(page), json!(name))]
    );
}

#[test]
fn an_order_is_read_from_the_texts_of_the_tasks() {
    let content =
        "- [x] 1.1 One\n- [ ] 1.2 Two, after 1.1\n- [ ] 1.3 Three (needs 1.2 and task 1.4)\n\
        - [ ] 1.4 Four depends on 1.3\n- [ ] 2.1 Ship once 1.2 - 1.4 are done\n\
        - [ ] 2.2 Update from 1.2 to 1.3\n- [ ] 2.3 Requires 9.9, blocked by 2.3\n\
        - [ ] 2.4 Run after 2.1, and 2.2.\n";
    let preview = import_plan(content, &[]);
    let after = |number: &str| -> Vec<&str> {
        let lines = &task(&preview, number).after;
        let tasks = preview.tasks.iter();
        tasks
            .filter(|task| lines.contains(&task.line))
            .map(|task| task.number.as_str())
            .collect()
    };
    // Finished work holds nothing up.
    assert!(after("1.2").is_empty());
    assert_eq!(after("1.3"), ["1.2", "1.4"]);
    // 1.3 already waits for 1.4.
    assert!(after("1.4").is_empty());
    assert_eq!(after("2.1"), ["1.2", "1.3", "1.4"]);
    assert!(after("2.2").is_empty());
    assert!(after("2.3").is_empty());
    assert_eq!(after("2.4"), ["2.1", "2.2"]);
}

#[test]
fn a_second_import_shows_what_differs_and_adds_to_the_same_epic() {
    let content = sample_tasks()
        .replace("- [ ] 2.2 Escape HTML in the visitor name\n", "")
        .replace("- [ ] 2.1 Show", "- [ ] 2.1 Add a layout\n- [ ] 2.2 Show")
        .replace(
            "Write tests for the greeting page",
            "Test the page after 1.2, 2.1",
        );
    let mut issues = linked_issues(&["bs-o4i.2"]);
    issues.push(issue("bs-x", "Follow-up without a number", "open"));
    let preview = import_plan(&content, &issues);
    let states: Vec<_> = preview
        .tasks
        .iter()
        .map(|task| (task.number.as_str(), task.state))
        .collect();
    use ImportTaskState::*;
    assert_eq!(
        states,
        [
            ("1.1", Done),
            ("1.2", Linked),
            ("1.3", Linked),
            ("2.1", New),
            ("2.2", Renumbered),
            ("3.1", Rewritten)
        ]
    );
    let ids = |issues: &[ImportIssue]| -> Vec<String> {
        issues.iter().map(|issue| issue.id.clone()).collect()
    };
    assert_eq!(ids(&preview.removed), ["bs-o4i.4"]);
    assert_eq!(ids(&preview.other), ["bs-x"]);
    let shown = task(&preview, "2.2").new_title.as_deref();
    assert_eq!(
        shown,
        Some("2.2 Show the greeting on the page (after 1.2, 1.3)")
    );

    let mut choices = preview.default_choices();
    let plan = graph_plan(CHANGE, &preview, &choices).unwrap().unwrap();
    assert_eq!(plan["nodes"].as_array().unwrap().len(), 1);
    assert_eq!(plan["nodes"][0]["parent_id"], "bs-o4i");

    // A rewritten task can take over its issue or get a new one, which waits for old and new ones.
    let rewritten = task(&preview, "3.1");
    choices.rename = vec!["bs-o4i.5".into(), "bs-o4i.3".into()];
    let renamed = renames(CHANGE, &preview, &choices).unwrap();
    assert_eq!(renamed[0].title, "3.1 Test the page after 1.2, 2.1");
    assert_eq!(
        renamed[0].spec_id,
        spec_id(CHANGE, "tasks.md", "3.1", "Test the page after 1.2, 2.1")
    );
    choices.create.push(NewTaskIssue {
        line: rewritten.line,
        after: rewritten.after.clone(),
    });
    assert!(renames(CHANGE, &preview, &choices).is_err());
    let plan = graph_plan(CHANGE, &preview, &choices).unwrap().unwrap();
    let new = task_key(task(&preview, "2.1").line);
    assert_eq!(
        plan["edges"],
        json!([
            {"from_key": task_key(rewritten.line), "to_id": "bs-o4i.1", "type": "blocks"},
            {"from_key": task_key(rewritten.line), "to_key": new, "type": "blocks"},
        ])
    );
}

#[test]
fn tasks_in_several_files_are_linked_to_their_file() {
    let files = TaskText::new([
        (
            "work/api.md".to_owned(),
            "- [ ] 1.1 Route\n- [x] 1.2 Store".to_owned(),
        ),
        (
            "work/page.md".to_owned(),
            "# Page\n- [ ] 2.1 Form\n".to_owned(),
        ),
    ]);
    let preview = plan_import(CHANGE, &files, &[]);
    assert_eq!(preview.tasks[2].file, "work/page.md");
    let plan = graph_plan(CHANGE, &preview, &preview.default_choices())
        .unwrap()
        .unwrap();
    let link = plan["nodes"][2]["spec_id"].as_str().unwrap();
    assert!(link.starts_with("openspec/changes/add-greeting/work/page.md#2.1~"));
    assert_eq!(linked_change(link), Some(CHANGE));

    let linked = |id: &str, file: &str, number: &str, text: &str, status: &str| {
        json!({"id": id, "title": "Shortened", "status": status, "issue_type": "task",
            "spec_id": spec_id(CHANGE, file, number, text)})
    };
    let issues = [
        linked("b-1", "work/api.md", "1.2", "Store", "open"),
        linked("b-2", "work/page.md", "2.1", "Form", "closed"),
    ];
    let beads = beads_by_change(&issues).remove(CHANGE).unwrap();
    let plan = plan_files(CHANGE, &files, &beads);
    let ticks: Vec<_> = files.split(&plan.ticks).collect();
    assert_eq!(ticks.len(), 1);
    let (file, text, markers) = &ticks[0];
    assert_eq!(*file, "work/page.md");
    assert_eq!(tick(text, markers), b"# Page\n- [x] 2.1 Form\n");
    let [difference] = &plan.differences[..] else {
        panic!("{:?}", plan.differences)
    };
    assert_eq!(difference.file.as_deref(), Some("work/api.md"));
    assert_eq!(difference.line, Some(2));
}

#[test]
fn only_a_task_file_links_an_issue_to_a_task() {
    for (link, change) in [
        ("openspec/changes/a/tasks.md#1.2~bf463774", Some("a")),
        ("openspec/changes/a/work/x.md#1.2", Some("a")),
        ("openspec/changes/a/specs/x/spec.md#1.2", None),
        ("openspec/changes/a/tasks.md#intro", None),
        ("openspec/changes/a#1.2", None),
        ("docs/tasks.md#1.2", None),
    ] {
        assert_eq!(linked_change(link), change, "{link}");
    }
}

#[test]
fn choices_that_do_not_fit_the_preview_are_refused() {
    let preview = import_plan(
        "- [ ] 1.1 A\n- [ ] 1.2 B\n- [x] 1.3 C\n- [ ] 1.4 D\n",
        &[issue("b-4", "1.4 D", "open")],
    );
    let create = |chosen: &[(u32, &[u32])]| {
        let create = chosen
            .iter()
            .map(|(line, after)| NewTaskIssue {
                line: *line,
                after: after.to_vec(),
            })
            .collect();
        let choices = ImportChoices {
            fingerprint: String::new(),
            create,
            rename: Vec::new(),
        };
        graph_plan(CHANGE, &preview, &choices)
    };
    assert_eq!(create(&[]), Ok(None));
    assert!(create(&[(1, &[2, 4]), (2, &[])]).is_ok());
    let circle = create(&[(1, &[2]), (2, &[1])]).unwrap_err();
    assert_eq!(circle, "1.1 and 1.2 would wait for each other");
    for (chosen, problem) in [
        ((1, &[2][..]), "waits for a task that was left out"),
        ((1, &[3]), "waits for finished work"),
        ((1, &[9]), "waits for an unknown task"),
        ((1, &[1]), "waits for itself"),
        ((3, &[]), "is finished"),
        ((4, &[]), "has an issue"),
    ] {
        assert!(create(&[chosen]).is_err(), "{problem}");
    }
}

#[test]
fn a_task_longer_than_a_title_keeps_its_text_in_the_description() {
    let text = "Very löng — 早い. ".repeat(60);
    let preview = import_plan(&format!("- [ ] 1.1 {text}\n"), &[]);
    let plan = graph_plan(CHANGE, &preview, &preview.default_choices())
        .unwrap()
        .unwrap();
    let node = &plan["nodes"][1];
    // bd counts bytes, not characters.
    assert!((497..=500).contains(&node["title"].as_str().unwrap().len()));
    assert_eq!(node["description"], text.trim());
    assert_eq!(node["spec_id"], spec_id(CHANGE, "tasks.md", "1.1", &text));
}

#[test]
fn the_fingerprint_follows_the_tasks_and_the_issues() {
    let before = import_plan(&sample_tasks(), &sample_issues(&[])).fingerprint;
    let mut issues = sample_issues(&[]);
    issues.reverse();
    let same = import_plan(&sample_tasks(), &issues);
    assert_eq!(same.fingerprint, before);
    let closed = import_plan(&sample_tasks(), &sample_issues(&["bs-o4i.1"]));
    assert_ne!(closed.fingerprint, before);
    let edited = import_plan(&sample_tasks().replace("file", "text"), &issues);
    assert_ne!(edited.fingerprint, before);
}

#[test]
fn closed_issues_are_not_imported_again() {
    let mut issues = sample_issues(&["bs-o4i.1", "bs-o4i.2"]);
    let plan = import_plan(&sample_tasks(), &issues);
    assert!(created(&plan).is_empty() && held(&plan).is_empty());
    for issue in &mut issues {
        issue["status"] = "closed".into();
    }
    let plan = import_plan(&sample_tasks(), &issues);
    assert!(created(&plan).is_empty());
    let epic = plan.epic.unwrap();
    assert_eq!(
        (epic.id.as_str(), epic.status.as_str()),
        ("bs-o4i", "closed")
    );
}

#[test]
fn the_import_epic_is_the_open_one_that_carries_the_change_name() {
    let epic = |id: &str, title: &str, kind: &str, status: &str, created: &str| {
        json!({
        "id": id, "title": title, "issue_type": kind, "status": status, "created_at": created,
        "labels": ["openspec:add-greeting"]})
    };
    let mut issues = vec![
        epic(
            "b-1",
            "A follow-up epic",
            "epic",
            "open",
            "2026-01-01T00:00:00Z",
        ),
        epic(
            "b-2",
            "OpenSpec: add-greeting",
            "epic",
            "closed",
            "2026-01-02T00:00:00Z",
        ),
        epic(
            "b-4",
            "OpenSpec: add-greeting",
            "epic",
            "open",
            "2026-01-04T00:00:00Z",
        ),
        epic(
            "b-3",
            "OpenSpec: add-greeting",
            "epic",
            "open",
            "2026-01-03T00:00:00Z",
        ),
    ];
    let id = |issues: &[Value]| import_plan("", issues).epic.map(|epic| epic.id);
    assert_eq!(id(&issues).as_deref(), Some("b-3"));
    issues.truncate(2);
    assert_eq!(id(&issues).as_deref(), Some("b-2"));
    // Older imports used a feature as the parent; other features are just work.
    let feature = epic("b-5", "OpenSpec: add-greeting", "feature", "open", "");
    assert_eq!(id(&[feature]).as_deref(), Some("b-5"));
    assert_eq!(id(&[epic("b-6", "Add SSH", "feature", "open", "")]), None);
}

#[test]
fn a_quoted_task_counts_more_than_a_shortened_title() {
    let content = "- [ ] 1.1 Write tests for the parser\n- [ ] 3.1 Tests\n";
    let mut row = issue("b-1", "1.1: Tests", "closed");
    row["description"] =
        "openspec/changes/add-greeting/tasks.md §1.1. Write tests for the parser".into();
    let (after, _) = synced(content, &[row]);
    assert_eq!(
        after,
        "- [x] 1.1 Write tests for the parser\n- [ ] 3.1 Tests\n"
    );
}

#[test]
fn equal_texts_are_not_imported_after_a_renumbering() {
    // A new first section: the old 1.1 and 1.2 are now 2.1 and 2.2.
    let issues = [
        issue("b-1", "1.1 Write tests", "closed"),
        issue("b-2", "1.2 Ship", "open"),
    ];
    let content = "- [ ] 1.1 Write tests\n- [ ] 2.1 Write tests\n- [ ] 2.2 Ship\n";
    assert_eq!(synced(content, &issues).0, content);
    let import = import_plan(content, &issues);
    assert!(created(&import).is_empty(), "{import:?}");
    assert_eq!(held(&import).len(), 2);

    // Wording that tells them apart settles it.
    let content = content.replacen("Write tests", "Write parser tests", 1);
    let import = import_plan(&content, &issues);
    assert_eq!(created(&import), ["1.1 Write parser tests"]);
    assert!(held(&import).is_empty());
    assert!(synced(&content, &issues)
        .0
        .contains("- [x] 2.1 Write tests"));
}

/// Random edits with a known answer: a tick may only land on a task whose own
/// issue is closed, no tick may disappear, and no task may get a second issue.
#[test]
fn random_edits_never_tick_the_wrong_task() {
    let mut seed: u64 = 7;
    let mut random = move |below: usize| {
        // Knuth's MMIX generator; the high bits are the good ones.
        seed = seed
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        (seed >> 33) as usize % below
    };
    let write = |rows: &[(usize, bool)]| -> String {
        let line = |(index, (id, checked)): (usize, &(usize, bool))| {
            let mark = if *checked { 'x' } else { ' ' };
            let (section, number) = (index / 4 + 1, index % 4 + 1);
            format!("- [{mark}] {section}.{number} Task number {id} of the plan\n")
        };
        rows.iter().enumerate().map(line).collect()
    };
    for _ in 0..500 {
        let mut rows: Vec<(usize, bool)> = (0..12).map(|id| (id, random(4) == 0)).collect();
        let content = write(&rows);
        let imported = import_plan(&content, &[]);
        let mut closed = HashSet::new();
        let mut issues = Vec::new();
        let task_id = |title: &str| -> usize { title.split(' ').nth(3).unwrap().parse().unwrap() };
        for title in created(&imported) {
            let id = task_id(&title);
            let done = random(2) == 0;
            if done {
                closed.insert(id);
            }
            let status = if done { "closed" } else { "open" };
            let mut row = issue(&format!("b-{id}"), &title, status);
            if random(2) == 0 {
                let (number, text) = title.split_once(' ').unwrap();
                row["spec_id"] = spec_id(CHANGE, "tasks.md", number, text).into();
            }
            issues.push(row);
        }
        for next in 100..100 + random(6) {
            let at = random(rows.len());
            match random(4) {
                0 => rows.insert(at, (next, false)),
                1 => drop(rows.remove(at)),
                2 => rows.swap(at, 0),
                _ => rows[at].1 = true,
            }
        }
        let content = write(&rows);
        let (after, _) = synced(&content, &issues);
        for (task, &(id, checked)) in parse_tasks(&after).iter().zip(&rows) {
            assert_eq!(task.checked, checked || closed.contains(&id), "{after}");
        }
        let again = import_plan(&content, &issues);
        let old: Vec<usize> = created(&imported)
            .iter()
            .map(|title| task_id(title))
            .collect();
        for title in created(&again) {
            assert!(!old.contains(&task_id(&title)), "{title} twice\n{content}");
        }
    }
}

// ── Safe file writing ─────────────────────────────────────────────────────────

#[test]
fn replace_if_unchanged_replaces_atomically_and_leaves_no_temp_files() {
    let dir = tempfile::tempdir().unwrap();
    let change_dir = dir.path().join("openspec/changes/add-greeting");
    std::fs::create_dir_all(&change_dir).unwrap();
    let tasks = change_dir.join("tasks.md");
    let before = b"- [ ] 1.1 First\r\n";
    let after = b"- [x] 1.1 First\r\n";
    std::fs::write(&tasks, before).unwrap();

    let outcome = replace_if_unchanged(dir.path(), &tasks, before, after).unwrap();
    assert_eq!(outcome, WriteOutcome::Written);
    assert_eq!(std::fs::read(&tasks).unwrap(), after);

    let entries: Vec<_> = std::fs::read_dir(&change_dir)
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    assert_eq!(entries, [std::ffi::OsStr::new("tasks.md")]);
}

#[test]
fn replace_if_unchanged_does_not_clobber_concurrent_edits() {
    let dir = tempfile::tempdir().unwrap();
    let change_dir = dir.path().join("openspec/changes/add-greeting");
    std::fs::create_dir_all(&change_dir).unwrap();
    let tasks = change_dir.join("tasks.md");
    let before = b"- [ ] 1.1 First\n";
    let edited = b"- [ ] 1.1 First\n- [ ] 1.2 Added concurrently\n";
    let after = b"- [x] 1.1 First\n";
    std::fs::write(&tasks, before).unwrap();

    // Another writer edits the file between read and replace.
    std::fs::write(&tasks, edited).unwrap();

    let outcome = replace_if_unchanged(dir.path(), &tasks, before, after).unwrap();
    assert_eq!(outcome, WriteOutcome::ChangedSinceRead);
    assert_eq!(std::fs::read(&tasks).unwrap(), edited);

    let entries: Vec<_> = std::fs::read_dir(&change_dir)
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    assert_eq!(entries, [std::ffi::OsStr::new("tasks.md")]);
}

#[cfg(unix)]
#[test]
fn replace_if_unchanged_refuses_symlinks_escaping_project_root() {
    let outside = tempfile::tempdir().unwrap();
    let secret = outside.path().join("secret.md");
    std::fs::write(&secret, b"- [ ] 1.1 Outside\n").unwrap();

    let project = tempfile::tempdir().unwrap();
    let change_dir = project.path().join("openspec/changes/add-greeting");
    std::fs::create_dir_all(&change_dir).unwrap();

    // File symlink escaping project directory.
    let link_file = change_dir.join("tasks.md");
    std::os::unix::fs::symlink(&secret, &link_file).unwrap();
    assert!(resolve_inside_project(project.path(), &link_file).is_err());
    assert!(replace_if_unchanged(
        project.path(),
        &link_file,
        b"- [ ] 1.1 Outside\n",
        b"- [x] 1.1 Outside\n",
    )
    .is_err());
    assert_eq!(std::fs::read(&secret).unwrap(), b"- [ ] 1.1 Outside\n");

    // Directory symlink escaping project directory.
    let outside_change = outside.path().join("escaped-change");
    std::fs::create_dir_all(&outside_change).unwrap();
    let outside_tasks = outside_change.join("tasks.md");
    std::fs::write(&outside_tasks, b"- [ ] 1.1 Outside dir\n").unwrap();
    let link_dir = project.path().join("openspec/changes/escaped");
    std::os::unix::fs::symlink(&outside_change, &link_dir).unwrap();
    assert!(resolve_inside_project(project.path(), &link_dir.join("tasks.md")).is_err());
    assert!(replace_if_unchanged(
        project.path(),
        &link_dir.join("tasks.md"),
        b"- [ ] 1.1 Outside dir\n",
        b"- [x] 1.1 Outside dir\n",
    )
    .is_err());
    assert_eq!(
        std::fs::read(&outside_tasks).unwrap(),
        b"- [ ] 1.1 Outside dir\n"
    );

    // Symlink staying inside the project directory is allowed.
    let real_inside = project.path().join("shared-tasks.md");
    std::fs::write(&real_inside, b"- [ ] 1.1 Inside\n").unwrap();
    let in_project_dir = project.path().join("openspec/changes/in-project");
    std::fs::create_dir_all(&in_project_dir).unwrap();
    let in_project_link = in_project_dir.join("tasks.md");
    std::os::unix::fs::symlink(&real_inside, &in_project_link).unwrap();
    assert_eq!(
        replace_if_unchanged(
            project.path(),
            &in_project_link,
            b"- [ ] 1.1 Inside\n",
            b"- [x] 1.1 Inside\n",
        )
        .unwrap(),
        WriteOutcome::Written
    );
    assert_eq!(std::fs::read(&real_inside).unwrap(), b"- [x] 1.1 Inside\n");
}

#[test]
fn beads_by_change_from_snapshot_matches_raw_json_beads_by_change() {
    let issues = linked_issues(&["p-b"]);
    let raw_map = beads_by_change(&issues);
    let snap = crate::bd::snapshot::IssueSnapshot::from_values(&issues);
    let snap_map = beads_by_change_from_snapshot(&snap);

    assert_eq!(raw_map.len(), snap_map.len());
    for (change, mut raw_beads) in raw_map {
        let mut snap_beads = snap_map.get(&change).cloned().unwrap_or_default();
        raw_beads.sort_by(|a, b| a.id.cmp(&b.id));
        snap_beads.sort_by(|a, b| a.id.cmp(&b.id));
        let project = |b: &Bead| {
            (
                b.id.clone(),
                b.closed,
                b.number.clone(),
                b.hash.clone(),
                b.texts.clone(),
            )
        };
        let raw_proj: Vec<_> = raw_beads.iter().map(project).collect();
        let snap_proj: Vec<_> = snap_beads.iter().map(project).collect();
        assert_eq!(raw_proj, snap_proj, "mismatch for change {change}");
    }
}

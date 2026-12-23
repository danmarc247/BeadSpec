//! What the OpenSpec commands ask of bd, counted with a fake one.
use super::*;
use crate::bd::fake::FakeBd;
use serde_json::json;

/// Changes `up` and `down`, where the epic of `down` waits for the epic of `up`.
fn linked_changes() -> Value {
    json!([
        {"id":"T-up","issue_type":"epic","status":"open","labels":["openspec:up"],"dependent_count":1},
        {"id":"T-down","issue_type":"epic","status":"open","labels":["openspec:down"],
            "dependency_count":1,
            "dependencies":[{"issue_id":"T-down","depends_on_id":"T-up","type":"blocks"}]}
    ])
}

#[tokio::test]
async fn change_links_take_one_list_and_no_dependency_reads() {
    let fake = FakeBd::new();
    fake.answer("list", &linked_changes());
    let source = fake.connect().await;
    let links = load_change_dependencies(&source, "down").await.unwrap();
    assert_eq!(links.upstream[0].slug, "up");
    let links = load_change_dependencies(&source, "up").await.unwrap();
    assert_eq!(links.downstream[0].slug, "down");
    assert_eq!(fake.count("dep list"), 0);
}

#[tokio::test]
async fn change_links_ask_for_edges_when_the_rows_lack_them() {
    let fake = FakeBd::new();
    let mut rows = linked_changes();
    let edges = rows[1]
        .as_object_mut()
        .unwrap()
        .remove("dependencies")
        .unwrap();
    fake.answer("list", &rows);
    fake.answer("edges", &edges);
    let source = fake.connect().await;
    let links = load_change_dependencies(&source, "down").await.unwrap();
    assert_eq!(links.upstream[0].slug, "up");
    assert_eq!(fake.calls().last().unwrap(), "dep list T-up T-down --json");
}

#[tokio::test]
async fn a_project_without_edges_is_not_asked_for_them() {
    let fake = FakeBd::new();
    fake.answer(
        "list",
        &json!([{"id":"T-1","issue_type":"epic","status":"open","labels":["openspec:one"],
            "dependency_count":0,"dependent_count":0}]),
    );
    let source = fake.connect().await;
    let links = load_change_dependencies(&source, "one").await.unwrap();
    assert!(links.upstream.is_empty() && links.downstream.is_empty());
    assert_eq!(fake.count("dep list"), 0);
}

#[tokio::test]
async fn opening_200_imported_changes_makes_one_list_and_zero_dep_list_calls() {
    let fake = FakeBd::new();
    let base = std::path::Path::new(&fake.path()).join("openspec/changes");
    let mut rows = Vec::with_capacity(600);
    for i in 0..200 {
        let slug = format!("change-{i:03}");
        let dir = base.join(&slug);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("tasks.md"),
            "- [x] 1.1 Done task\n- [ ] 1.2 Open task\n",
        )
        .unwrap();
        let epic_id = format!("T-e{i:03}");
        let mut deps = Vec::new();
        if i > 0 {
            deps.push(json!({
                "issue_id": epic_id,
                "depends_on_id": format!("T-e{:03}", i - 1),
                "type": "blocks"
            }));
        }
        rows.push(json!({
            "id": epic_id,
            "title": format!("OpenSpec: {slug}"),
            "issue_type": "epic",
            "status": "open",
            "labels": [format!("openspec:{slug}")],
            "dependencies": deps,
        }));
        rows.push(json!({
            "id": format!("T-a{i:03}"),
            "title": "1.1 Done task",
            "issue_type": "task",
            "status": "closed",
            "labels": [format!("openspec:{slug}")],
        }));
        rows.push(json!({
            "id": format!("T-b{i:03}"),
            "title": "1.2 Open task",
            "issue_type": "task",
            "status": "open",
            "labels": [format!("openspec:{slug}")],
        }));
    }
    fake.answer("list", &Value::Array(rows));
    let source = fake.connect().await;

    let response = load_change_summaries(&fake.path(), Some(&source))
        .await
        .unwrap();
    assert_eq!(response.changes.len(), 200);
    assert!(response.beads_error.is_none());
    assert!(response.revision > 0);
    assert_eq!(
        response.changes[0].tasks,
        TaskProgressState::Counted { done: 1, total: 2 }
    );
    assert_eq!(
        response.changes[1].beads,
        BeadsChangeState::Imported {
            done: 1,
            total: 2,
            epic_id: Some("T-e001".into()),
            upstream: vec![ChangeDepLink {
                slug: "change-000".into(),
                epic_id: "T-e000".into(),
            }],
            downstream: vec![ChangeDepLink {
                slug: "change-002".into(),
                epic_id: "T-e002".into(),
            }],
        }
    );
    assert_eq!(fake.count("list"), 1);
    assert_eq!(fake.count("dep list"), 0);
}

#[tokio::test]
async fn change_summaries_reports_unknown_beads_state_when_bd_fails() {
    let fake = FakeBd::new();
    let dir = std::path::Path::new(&fake.path()).join("openspec/changes/alpha");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("tasks.md"), "- [ ] 1.1 Task\n").unwrap();
    fake.fail("list", "server unavailable");
    let source = fake.connect().await;

    let response = load_change_summaries(&fake.path(), Some(&source))
        .await
        .unwrap();
    assert_eq!(response.changes.len(), 1);
    assert!(response
        .beads_error
        .as_deref()
        .is_some_and(|err| err.contains("server unavailable")));
    assert!(matches!(
        response.changes[0].beads,
        BeadsChangeState::Unknown { .. }
    ));
}

/// Prints what the list of changes costs. Point `BEADSPEC_TEST_PROJECT` at a project from
/// `bun run test-data --changes 200`, also as a WSL path, and run it with `--ignored`.
#[tokio::test]
#[ignore = "measures a real project"]
async fn cost_of_change_summaries() {
    let path = std::env::var("BEADSPEC_TEST_PROJECT").unwrap();
    let source = BeadsDataSource::connect(&path, "", "measure").await.ok();
    for run in 0..8 {
        let start = std::time::Instant::now();
        let response = load_change_summaries(&path, source.as_ref()).await.unwrap();
        let elapsed = start.elapsed();
        let counted = response
            .changes
            .iter()
            .filter(|change| matches!(change.tasks, TaskProgressState::Counted { .. }))
            .count();
        println!(
            "run {run}: {elapsed:?}, {} changes, {counted} counted, {} bytes",
            response.changes.len(),
            serde_json::to_vec(&response).unwrap().len()
        );
        tokio::time::sleep(std::time::Duration::from_secs(2)).await;
    }
    if let Some(source) = source {
        source.stop().await;
    }
}

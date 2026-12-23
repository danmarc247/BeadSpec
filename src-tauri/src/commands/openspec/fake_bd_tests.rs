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

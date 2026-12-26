//! The browser demo repeats the rules of `filter_tasks`. Both sides run the same cases,
//! see src/demo/filterTasks.test.ts.
use super::*;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Case {
    name: String,
    filters: Option<TaskFilters>,
    status_filter: Option<Vec<String>>,
    label_filter: Option<Vec<String>>,
    sort_col: Option<String>,
    sort_dir: Option<String>,
    expected: Vec<String>,
}

#[derive(serde::Deserialize)]
struct Cases {
    issues: Vec<Value>,
    cases: Vec<Case>,
}

#[test]
fn list_tasks_follows_the_cases_shared_with_the_demo() {
    let Cases { issues, cases } =
        serde_json::from_str(include_str!("../../../test-data/list-tasks-cases.json")).unwrap();
    assert!(!cases.is_empty());
    let tasks: Vec<_> = issues.iter().map(task_from_issue).collect();
    for case in cases {
        let response = filter_tasks(
            tasks.iter(),
            case.filters,
            case.status_filter,
            case.label_filter,
            case.sort_col,
            case.sort_dir,
        );
        let ids: Vec<_> = response.tasks.iter().map(|task| task.id.clone()).collect();
        assert_eq!(ids, case.expected, "{}", case.name);
        assert_eq!(response.total_count as usize, ids.len(), "{}", case.name);
    }
}

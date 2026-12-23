use crate::bd::api::BeadsDataSource;
use crate::bd::snapshot::IssueSnapshot;
use crate::commands::workers::{parse_worker_provenance, WorkerProvenance};
use crate::db::pool::ProjectRegistry;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;
use tauri::State;

// ── Data types ────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct Task {
    pub id: String,
    pub title: String,
    pub status: String,
    pub priority: i32,
    pub task_type: String,
    pub assignee: Option<String>,
    pub labels: Vec<String>,
    pub worker_provenance: Option<WorkerProvenance>,
    /// True for records Beads and Gas City keep for themselves, not work items.
    pub is_system: bool,
    pub created_at: String,
    pub updated_at: String,
}

/// One row of `bd ready`, with the reason Beads gives when it gives one.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ReadyIssue {
    pub task: Task,
    pub reason: Option<String>,
    /// Closed blockers that used to hold this issue back.
    pub unblocked_by: Vec<String>,
    /// Blocked issues that are waiting for this one.
    pub unblocks: Vec<String>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct TaskDetail {
    pub id: String,
    pub title: String,
    pub status: String,
    pub priority: i32,
    pub task_type: String,
    pub assignee: Option<String>,
    pub description: Option<String>,
    pub labels: Vec<String>,
    pub dependencies: Vec<String>, // IDs of issues this task depends on
    pub dependents: Vec<String>,   // IDs of issues that depend on this task
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct HistoryEntry {
    pub id: String,
    pub field: String,
    pub old_value: Option<String>,
    pub new_value: Option<String>,
    pub actor: String,
    pub timestamp: String,
    pub entry_type: String,   // "field_change" | "comment" | "label_change"
    pub body: Option<String>, // For comments
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct TaskFilters {
    pub status: Vec<String>,
    pub priority: Vec<i32>,
    pub labels: Vec<String>, // e.g. ["branch:main", "repo:BeadSpec"]
    pub search: Option<String>,
}

// ── Helpers ───────────────────────────────────────────────────────────────────

fn not_connected(project_path: &str) -> String {
    format!("Project not connected — call connect_project first for '{project_path}'")
}

// ── Response types ────────────────────────────────────────────────────────────

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct TasksResponse {
    pub tasks: Vec<Task>,
    pub total_count: u32,
    pub revision: u32,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct TasksPageResponse {
    pub tasks: Vec<Task>,
    pub total_count: u32,
    pub offset: u32,
    pub limit: u32,
    pub has_more: bool,
    pub revision: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct TaskSummary {
    pub id: String,
    pub title: String,
    pub status: String,
    pub priority: i32,
    pub task_type: String,
    pub dependencies: Vec<String>,
    pub dependents: Vec<String>,
    /// The same neighbours with the kind of each edge. Only some kinds mean "has to be
    /// finished first"; a parent or a related issue does not hold anything up.
    pub links: Vec<TaskLink>,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct TaskLink {
    pub id: String,
    /// The edge type of Beads, such as "blocks", "parent-child" or "related".
    pub kind: String,
    /// True when this issue points at `id`, false when `id` points at this issue.
    pub outgoing: bool,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct TaskSummariesResponse {
    pub revision: u32,
    pub tasks: Vec<TaskSummary>,
    pub missing: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct TaskCounts {
    pub revision: u32,
    pub total: u32,
    pub by_status: BTreeMap<String, u32>,
    pub by_priority: BTreeMap<i32, u32>,
}

pub(crate) fn string_field(value: &Value, field: &str) -> String {
    value[field].as_str().unwrap_or_default().to_string()
}

pub(crate) fn compare_timestamps(a: &str, b: &str) -> std::cmp::Ordering {
    use sqlx::types::chrono::DateTime;
    match (
        DateTime::parse_from_rfc3339(a),
        DateTime::parse_from_rfc3339(b),
    ) {
        (Ok(a), Ok(b)) => a.cmp(&b),
        _ => a.cmp(b),
    }
}

pub(crate) fn issue_labels(value: &Value) -> Vec<String> {
    let mut labels: Vec<_> = value["labels"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(ToOwned::to_owned)
        .collect();
    labels.sort();
    labels.dedup();
    labels
}

/// Issue types used for coordination between agents rather than for work.
const SYSTEM_TYPES: [&str; 9] = [
    "gate", "molecule", "event", "message", "session", "convoy", "agent", "role", "rig",
];

fn is_system_issue(value: &Value) -> bool {
    // Wisps are the ephemeral rows; templates are never worked on directly.
    value["ephemeral"].as_bool() == Some(true)
        || value["is_template"].as_bool() == Some(true)
        || value["issue_type"]
            .as_str()
            .is_some_and(|kind| SYSTEM_TYPES.contains(&kind))
}

pub(crate) fn task_from_issue(value: &Value) -> Task {
    Task {
        id: string_field(value, "id"),
        title: string_field(value, "title"),
        status: string_field(value, "status"),
        priority: value["priority"].as_i64().unwrap_or(2) as i32,
        task_type: value["issue_type"].as_str().unwrap_or("task").to_string(),
        assignee: value["assignee"].as_str().map(ToOwned::to_owned),
        labels: issue_labels(value),
        worker_provenance: value["notes"].as_str().and_then(parse_worker_provenance),
        is_system: is_system_issue(value),
        created_at: string_field(value, "created_at"),
        updated_at: string_field(value, "updated_at"),
    }
}

fn merge_filters(direct: Option<Vec<String>>, legacy: Option<&Vec<String>>) -> Vec<String> {
    let mut values = direct.unwrap_or_default();
    for value in legacy.into_iter().flatten() {
        if !values.contains(value) {
            values.push(value.clone());
        }
    }
    values
}

fn filter_tasks(
    mut tasks: Vec<Task>,
    filters: Option<TaskFilters>,
    status_filter: Option<Vec<String>>,
    label_filter: Option<Vec<String>>,
    sort_col: Option<String>,
    sort_dir: Option<String>,
) -> TasksResponse {
    let statuses = merge_filters(status_filter, filters.as_ref().map(|f| &f.status));
    let labels = merge_filters(label_filter, filters.as_ref().map(|f| &f.labels));
    let search = filters
        .as_ref()
        .and_then(|f| f.search.as_ref())
        .map(|query| query.to_lowercase());
    tasks.retain(|task| {
        task.status != "deleted"
            && (statuses.is_empty() || statuses.contains(&task.status))
            && labels.iter().all(|label| task.labels.contains(label))
            && filters.as_ref().is_none_or(|f| {
                (f.priority.is_empty() || f.priority.contains(&task.priority))
                    && search.as_ref().is_none_or(|query| {
                        task.id.to_lowercase().contains(query)
                            || task.title.to_lowercase().contains(query)
                    })
            })
    });
    let ascending = sort_dir
        .as_deref()
        .is_some_and(|s| s.eq_ignore_ascii_case("asc"));
    tasks.sort_by(|a, b| {
        let primary = match sort_col.as_deref().unwrap_or("priority") {
            "status" => a.status.to_lowercase().cmp(&b.status.to_lowercase()),
            "title" => a.title.to_lowercase().cmp(&b.title.to_lowercase()),
            "created_at" => compare_timestamps(&a.created_at, &b.created_at),
            _ => a.priority.cmp(&b.priority),
        };
        let primary = if ascending {
            primary
        } else {
            primary.reverse()
        };
        primary
            .then_with(|| compare_timestamps(&b.created_at, &a.created_at))
            .then_with(|| a.id.cmp(&b.id))
    });
    TasksResponse {
        total_count: tasks.len() as u32,
        tasks,
        revision: 0,
    }
}

#[allow(clippy::too_many_arguments)]
fn page_tasks(
    tasks: Vec<Task>,
    filters: Option<TaskFilters>,
    status_filter: Option<Vec<String>>,
    label_filter: Option<Vec<String>>,
    sort_col: Option<String>,
    sort_dir: Option<String>,
    offset: u32,
    limit: u32,
    revision: u32,
) -> TasksPageResponse {
    let filtered = filter_tasks(
        tasks,
        filters,
        status_filter,
        label_filter,
        sort_col,
        sort_dir,
    );
    let total = filtered.tasks.len();
    let start = (offset as usize).min(total);
    let end = start.saturating_add(limit as usize).min(total);
    let page = filtered.tasks[start..end].to_vec();
    let has_more = end < total;
    TasksPageResponse {
        tasks: page,
        total_count: filtered.total_count,
        offset,
        limit,
        has_more,
        revision,
    }
}

pub(crate) fn summaries_from_snapshot(
    snapshot: &IssueSnapshot,
    ids: &[String],
) -> TaskSummariesResponse {
    let mut seen = HashSet::new();
    let mut tasks = Vec::new();
    let mut missing = Vec::new();
    for id in ids {
        if !seen.insert(id.as_str()) {
            continue;
        }
        let Some(row) = snapshot.get(id).filter(|row| !row.is_deleted()) else {
            missing.push(id.clone());
            continue;
        };
        let mut links = Vec::new();
        let mut dependencies = Vec::new();
        for link in &row.links {
            links.push(TaskLink {
                id: link.target.clone(),
                kind: link.kind.clone(),
                outgoing: true,
            });
            if !dependencies.contains(&link.target) {
                dependencies.push(link.target.clone());
            }
        }
        let mut dependents = Vec::new();
        for (dep_row, kind) in snapshot.dependents(id) {
            if dep_row.is_deleted() {
                continue;
            }
            links.push(TaskLink {
                id: dep_row.task.id.clone(),
                kind: kind.to_owned(),
                outgoing: false,
            });
            if !dependents.contains(&dep_row.task.id) {
                dependents.push(dep_row.task.id.clone());
            }
        }
        tasks.push(TaskSummary {
            id: row.task.id.clone(),
            title: row.task.title.clone(),
            status: row.task.status.clone(),
            priority: row.task.priority,
            task_type: row.task.task_type.clone(),
            dependencies,
            dependents,
            links,
        });
    }
    TaskSummariesResponse {
        revision: snapshot.revision,
        tasks,
        missing,
    }
}

pub(crate) fn counts_from_snapshot(snapshot: &IssueSnapshot, labels: &[String]) -> TaskCounts {
    let mut total: u32 = 0;
    let mut by_status: BTreeMap<String, u32> = BTreeMap::new();
    let mut by_priority: BTreeMap<i32, u32> = BTreeMap::new();
    for row in snapshot.rows().filter(|row| !row.is_deleted()) {
        if !labels.iter().all(|label| row.task.labels.contains(label)) {
            continue;
        }
        total = total.saturating_add(1);
        *by_status.entry(row.task.status.clone()).or_insert(0) += 1;
        *by_priority.entry(row.task.priority).or_insert(0) += 1;
    }
    TaskCounts {
        revision: snapshot.revision,
        total,
        by_status,
        by_priority,
    }
}

#[tauri::command]
#[specta::specta]
pub async fn list_tasks(
    project_path: String,
    filters: Option<TaskFilters>,
    status_filter: Option<Vec<String>>,
    label_filter: Option<Vec<String>>,
    sort_col: Option<String>,
    sort_dir: Option<String>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<TasksResponse, String> {
    let source = match registry.get(&project_path).await {
        Ok(source) => source,
        Err(_) if registry.is_open_without_beads(&project_path).await => {
            return Ok(TasksResponse {
                tasks: Vec::new(),
                total_count: 0,
                revision: 0,
            });
        }
        Err(_) => return Err(not_connected(&project_path)),
    };
    let snapshot = source.snapshot().await?;
    let tasks = snapshot.rows().map(|row| row.task.clone()).collect();
    let mut response = filter_tasks(
        tasks,
        filters,
        status_filter,
        label_filter,
        sort_col,
        sort_dir,
    );
    response.revision = snapshot.revision;
    Ok(response)
}

#[tauri::command]
#[specta::specta]
#[allow(clippy::too_many_arguments)]
pub async fn list_tasks_page(
    project_path: String,
    filters: Option<TaskFilters>,
    status_filter: Option<Vec<String>>,
    label_filter: Option<Vec<String>>,
    sort_col: Option<String>,
    sort_dir: Option<String>,
    offset: u32,
    limit: u32,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<TasksPageResponse, String> {
    let source = match registry.get(&project_path).await {
        Ok(source) => source,
        Err(_) if registry.is_open_without_beads(&project_path).await => {
            return Ok(TasksPageResponse {
                tasks: Vec::new(),
                total_count: 0,
                offset,
                limit,
                has_more: false,
                revision: 0,
            });
        }
        Err(_) => return Err(not_connected(&project_path)),
    };
    let snapshot = source.snapshot().await?;
    let tasks = snapshot.rows().map(|row| row.task.clone()).collect();
    Ok(page_tasks(
        tasks,
        filters,
        status_filter,
        label_filter,
        sort_col,
        sort_dir,
        offset,
        limit,
        snapshot.revision,
    ))
}

pub(crate) fn ready_issues(ready: &[Value], blocked: &[Value]) -> Vec<ReadyIssue> {
    let mut unblocks: HashMap<&str, Vec<String>> = HashMap::new();
    for issue in blocked {
        for blocker in issue["blocked_by"].as_array().into_iter().flatten() {
            if let Some(id) = blocker["id"].as_str() {
                unblocks
                    .entry(id)
                    .or_default()
                    .push(string_field(issue, "id"));
            }
        }
    }
    ready
        .iter()
        .map(|issue| {
            let task = task_from_issue(issue);
            ReadyIssue {
                reason: issue["reason"].as_str().map(ToOwned::to_owned),
                unblocked_by: issue["resolved_blockers"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .map(ToOwned::to_owned)
                    .collect(),
                unblocks: unblocks.remove(task.id.as_str()).unwrap_or_default(),
                task,
            }
        })
        .collect()
}

/// Issues Beads itself considers ready to start.
#[tauri::command]
#[specta::specta]
pub async fn list_ready_issues(
    project_path: String,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<Vec<ReadyIssue>, String> {
    let source = match registry.get(&project_path).await {
        Ok(source) => source,
        Err(_) if registry.is_open_without_beads(&project_path).await => {
            return Ok(Vec::new());
        }
        Err(_) => return Err(not_connected(&project_path)),
    };
    let (ready, blocked) = source.ready_explained().await?;
    Ok(ready_issues(&ready, &blocked))
}

#[tauri::command]
#[specta::specta]
pub async fn get_task_summaries(
    project_path: String,
    ids: Vec<String>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<TaskSummariesResponse, String> {
    let source = match registry.get(&project_path).await {
        Ok(source) => source,
        Err(_) if registry.is_open_without_beads(&project_path).await => {
            return Ok(TaskSummariesResponse {
                revision: 0,
                tasks: Vec::new(),
                missing: ids,
            });
        }
        Err(_) => return Err(not_connected(&project_path)),
    };
    let snapshot = source.snapshot().await?;
    Ok(summaries_from_snapshot(&snapshot, &ids))
}

#[tauri::command]
#[specta::specta]
pub async fn get_task_counts(
    project_path: String,
    labels: Option<Vec<String>>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<TaskCounts, String> {
    let source = match registry.get(&project_path).await {
        Ok(source) => source,
        Err(_) if registry.is_open_without_beads(&project_path).await => {
            return Ok(TaskCounts {
                revision: 0,
                total: 0,
                by_status: BTreeMap::new(),
                by_priority: BTreeMap::new(),
            });
        }
        Err(_) => return Err(not_connected(&project_path)),
    };
    let snapshot = source.snapshot().await?;
    Ok(counts_from_snapshot(
        &snapshot,
        labels.as_deref().unwrap_or(&[]),
    ))
}

#[tauri::command]
#[specta::specta]
pub async fn get_issue_revision(
    project_path: String,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<u32, String> {
    let source = match registry.get(&project_path).await {
        Ok(source) => source,
        Err(_) if registry.is_open_without_beads(&project_path).await => return Ok(0),
        Err(_) => return Err(not_connected(&project_path)),
    };
    Ok(source.check_for_changes().await?.revision)
}

pub(crate) fn dependency_ids(edges: &[Value], issue_id: &str) -> (Vec<String>, Vec<String>) {
    let mut dependencies = Vec::new();
    let mut dependents = Vec::new();
    for edge in edges {
        let from = edge["issue_id"].as_str().unwrap_or_default();
        let to = edge["depends_on_id"].as_str().unwrap_or_default();
        if from == issue_id && !dependencies.iter().any(|id| id == to) {
            dependencies.push(to.to_string());
        }
        if to == issue_id && !dependents.iter().any(|id| id == from) {
            dependents.push(from.to_string());
        }
    }
    (dependencies, dependents)
}

#[tauri::command]
#[specta::specta]
pub async fn get_task(
    project_path: String,
    issue_id: String,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<TaskDetail, String> {
    let source = registry
        .get(&project_path)
        .await
        .map_err(|_| not_connected(&project_path))?;
    load_task_detail(&source, &issue_id).await
}

pub async fn load_task_detail(
    source: &BeadsDataSource,
    issue_id: &str,
) -> Result<TaskDetail, String> {
    let issue = source.get_issue(issue_id).await?;
    // Keep raw outbound targets (including missing/external issues). The detail
    // read already requests incoming neighbors through include_dependents.
    let edges = source.dependencies(&[issue_id.to_owned()]).await?;
    let (dependencies, mut dependents) = dependency_ids(&edges, issue_id);
    for dependent in issue["dependents"].as_array().into_iter().flatten() {
        if let Some(id) = dependent["id"].as_str() {
            if !dependents.iter().any(|existing| existing == id) {
                dependents.push(id.to_owned());
            }
        }
    }
    let task = task_from_issue(&issue);
    Ok(TaskDetail {
        id: task.id,
        title: task.title,
        status: task.status,
        priority: task.priority,
        task_type: task.task_type,
        assignee: task.assignee,
        description: issue["description"].as_str().map(ToOwned::to_owned),
        labels: task.labels,
        dependencies,
        dependents,
        created_at: task.created_at,
        updated_at: task.updated_at,
    })
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct SearchResult {
    pub id: String,
    pub title: String,
    pub status: String,
    pub score: u32, // higher = better match
}

fn fuzzy_match(haystack: &str, needle: &str) -> bool {
    if needle.is_empty() {
        return true;
    }
    let mut hi = haystack.chars();
    'outer: for nc in needle.chars() {
        loop {
            match hi.next() {
                None => return false,
                Some(hc) if hc == nc => continue 'outer,
                Some(_) => {}
            }
        }
    }
    true
}

fn best_matches<'a>(tasks: impl Iterator<Item = &'a Task>, query: &str) -> Vec<SearchResult> {
    if query.trim().is_empty() {
        return Vec::new();
    }
    let q = query.to_lowercase();
    let mut results: Vec<_> = tasks
        .filter(|task| task.status != "deleted")
        .filter_map(|task| {
            let id_lower = task.id.to_lowercase();
            let title_lower = task.title.to_lowercase();
            let score = if id_lower == q || title_lower == q {
                100
            } else if id_lower.starts_with(&q) || title_lower.starts_with(&q) {
                80
            } else if id_lower.contains(&q) || title_lower.contains(&q) {
                60
            } else if fuzzy_match(&title_lower, &q) || fuzzy_match(&id_lower, &q) {
                40
            } else {
                return None;
            };
            Some(SearchResult {
                id: task.id.clone(),
                title: task.title.clone(),
                status: task.status.clone(),
                score,
            })
        })
        .collect();
    results.sort_by_key(|a| std::cmp::Reverse(a.score));
    results.truncate(20);
    results
}

#[tauri::command]
#[specta::specta]
pub async fn search_tasks(
    project_path: String,
    query: String,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<Vec<SearchResult>, String> {
    if query.trim().is_empty() {
        return Ok(Vec::new());
    }
    let source = match registry.get(&project_path).await {
        Ok(source) => source,
        Err(_) if registry.is_open_without_beads(&project_path).await => {
            return Ok(Vec::new());
        }
        Err(_) => return Err(not_connected(&project_path)),
    };
    let snapshot = source.snapshot().await?;
    Ok(best_matches(snapshot.rows().map(|row| &row.task), &query))
}

fn value_text(value: &Value) -> Option<String> {
    match value {
        Value::Null => None,
        Value::String(s) => Some(s.clone()),
        _ => Some(value.to_string()),
    }
}

fn event_value(value: &Value, field: &str) -> Option<String> {
    let raw = value.as_str()?;
    match serde_json::from_str::<Value>(raw) {
        Ok(Value::Object(object)) => object.get(field).and_then(value_text),
        _ => Some(raw.to_string()),
    }
}

pub(crate) fn task_history_from_values(
    events: &[Value],
    snapshots: &[Value],
    comments: &[Value],
) -> Vec<HistoryEntry> {
    let mut entries: Vec<_> = comments
        .iter()
        .map(|comment| HistoryEntry {
            id: value_text(&comment["id"]).unwrap_or_default(),
            field: "comment".to_string(),
            old_value: None,
            new_value: None,
            actor: comment["author"].as_str().unwrap_or("unknown").to_string(),
            timestamp: string_field(comment, "created_at"),
            entry_type: "comment".to_string(),
            body: comment["text"].as_str().map(ToOwned::to_owned),
        })
        .collect();
    for event in events {
        let event_type = event["event_type"].as_str().unwrap_or_default();
        // Native comments are the source of comment IDs; audit rows would duplicate them.
        if event_type == "commented" {
            continue;
        }
        let fields: &[&str] = match event_type {
            "created" | "status_changed" | "closed" | "reopened" => &["status"],
            "claimed" => &["status", "assignee"],
            "label_added" | "label_removed" => &["labels"],
            "dependency_added" | "dependency_removed" => &["dependencies"],
            "updated" => &[
                "title",
                "status",
                "priority",
                "assignee",
                "description",
                "notes",
            ],
            _ => &[],
        };
        for field in fields {
            if matches!(event_type, "updated" | "claimed") {
                let patch = event["new_value"]
                    .as_str()
                    .and_then(|raw| serde_json::from_str::<Value>(raw).ok());
                if !patch
                    .as_ref()
                    .and_then(Value::as_object)
                    .is_some_and(|object| object.contains_key(*field))
                {
                    continue;
                }
            }
            let old = event_value(&event["old_value"], field);
            let new = event_value(&event["new_value"], field);
            if old == new {
                continue;
            }
            entries.push(HistoryEntry {
                id: format!(
                    "event-{}-{field}",
                    value_text(&event["id"]).unwrap_or_default()
                ),
                field: (*field).to_string(),
                old_value: old,
                new_value: new,
                actor: event["actor"].as_str().unwrap_or("beads").to_string(),
                timestamp: string_field(event, "created_at"),
                entry_type: if *field == "labels" {
                    "label_change"
                } else {
                    "field_change"
                }
                .to_string(),
                body: None,
            });
        }
    }
    // Audit old/new values are absent for some writers; snapshots fill those status gaps.
    let mut snapshots: Vec<_> = snapshots
        .iter()
        .filter(|v| v["Issue"].is_object())
        .collect();
    snapshots.sort_by(|a, b| {
        compare_timestamps(
            &string_field(a, "CommitDate"),
            &string_field(b, "CommitDate"),
        )
    });
    let mut previous: Option<String> = None;
    let mut previous_time = None;
    for snapshot in snapshots {
        let new = snapshot["Issue"]["status"].as_str().map(ToOwned::to_owned);
        let timestamp = string_field(snapshot, "CommitDate");
        let commit_time = sqlx::types::chrono::DateTime::parse_from_rfc3339(&timestamp)
            .ok()
            .map(|date| date.timestamp());
        // Commit dates have second precision; audit events can retain subsecond precision.
        let covered_by_audit = entries.iter().any(|entry| {
            entry.field == "status"
                && entry.id.starts_with("event-")
                && entry.old_value == previous
                && entry.new_value == new
                && match (
                    sqlx::types::chrono::DateTime::parse_from_rfc3339(&entry.timestamp).ok(),
                    commit_time,
                ) {
                    (Some(event_time), Some(commit_time)) => {
                        event_time.timestamp() <= commit_time + 1
                            && previous_time.is_none_or(|previous_time| {
                                event_time.timestamp() >= previous_time - 1
                            })
                    }
                    _ => entry.timestamp == timestamp,
                }
        });
        if new != previous && !covered_by_audit {
            entries.push(HistoryEntry {
                id: format!("commit-status-{}", string_field(snapshot, "CommitHash")),
                field: "status".to_string(),
                old_value: previous.clone(),
                new_value: new.clone(),
                actor: snapshot["Committer"]
                    .as_str()
                    .unwrap_or("beads")
                    .to_string(),
                timestamp,
                entry_type: "field_change".to_string(),
                body: None,
            });
        }
        previous = new;
        previous_time = commit_time;
    }
    entries.sort_by(|a, b| {
        compare_timestamps(&a.timestamp, &b.timestamp).then_with(|| a.id.cmp(&b.id))
    });
    entries
}

async fn cli_values(source: &BeadsDataSource, args: &[&str]) -> Result<Vec<Value>, String> {
    let value: Value = serde_json::from_str(&source.run_cli(args).await?)
        .map_err(|e| format!("Invalid bd JSON: {e}"))?;
    if value.is_null() {
        return Ok(Vec::new());
    }
    value
        .as_array()
        .cloned()
        .ok_or_else(|| "Invalid bd JSON: expected an array".to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn get_task_history(
    project_path: String,
    issue_id: String,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<Vec<HistoryEntry>, String> {
    let source = match registry.get(&project_path).await {
        Ok(source) => source,
        Err(_) if registry.is_open_without_beads(&project_path).await => {
            return Ok(Vec::new());
        }
        Err(_) => return Err(not_connected(&project_path)),
    };
    let events = cli_values(&source, &["history", &issue_id, "--events", "--json"]).await?;
    let comments = cli_values(&source, &["comments", &issue_id, "--json"]).await?;
    let snapshots = cli_values(&source, &["history", &issue_id, "--json"])
        .await
        .unwrap_or_default();
    Ok(task_history_from_values(&events, &snapshots, &comments))
}

#[cfg(test)]
#[path = "read_cases_test.rs"]
mod cases_test;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn api_issue_keeps_gate_type_labels_and_first_line_worker_provenance() {
        let task = task_from_issue(
            &json!({"id":"B-gate","title":"Gate","issue_type":"gate","status":"closed","priority":0,
            "labels":["z","a"], "notes":"Auto-filed by ruflo-alpha worker on 2026-05-17\nFull notes","created_at":"2026-05-17T00:00:00Z"}),
        );
        assert_eq!(task.task_type, "gate");
        assert_eq!(task.labels, ["a", "z"]);
        assert_eq!(task.status, "closed");
        assert_eq!(
            task.worker_provenance.unwrap().notes_first_line,
            "Auto-filed by ruflo-alpha worker on 2026-05-17"
        );
    }

    /// The frontend tests run on what these commands really return for the recorded
    /// issues. Set UPDATE_FIXTURES=1 to write the file again after a change here.
    #[test]
    fn frontend_fixture_is_what_the_commands_return() {
        let list = fixture(include_str!("../../tests/fixtures/beads/list-all.json"));
        let explain = fixture(include_str!(
            "../../tests/fixtures/beads/ready-explain.json"
        ));
        let tasks: Vec<_> = list
            .as_array()
            .unwrap()
            .iter()
            .map(task_from_issue)
            .collect();
        let expected = json!({
            "tasks": tasks,
            "ready": ready_issues(
                explain["ready"].as_array().unwrap(),
                explain["blocked"].as_array().unwrap(),
            ),
        });
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../src/test/fixtures/harbor.json");
        if std::env::var_os("UPDATE_FIXTURES").is_some() {
            let text = serde_json::to_string_pretty(&expected).unwrap() + "\n";
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, text).unwrap();
        }
        assert_eq!(fixture(&std::fs::read_to_string(&path).unwrap()), expected);
    }

    fn fixture(text: &str) -> Value {
        serde_json::from_str(text).unwrap()
    }

    #[test]
    fn system_records_are_marked_in_a_real_ledger() {
        let list = fixture(include_str!("../../tests/fixtures/beads/list-all.json"));
        let (system, work): (Vec<_>, Vec<_>) = list
            .as_array()
            .unwrap()
            .iter()
            .map(task_from_issue)
            .partition(|task| task.is_system);
        assert_eq!(system.len(), 9);
        assert!(work.iter().all(|task| !task.id.contains("wisp")));
        // The steps of a poured molecule are real work; only its bookkeeping is hidden.
        assert!(work.iter().any(|task| task.title == "Design dock"));
        assert_eq!(work.len(), 12);
    }

    #[test]
    fn templates_and_agent_records_are_system_items() {
        for issue in [
            json!({"id":"a","issue_type":"epic","is_template":true}),
            json!({"id":"b","issue_type":"session"}),
            json!({"id":"c","issue_type":"convoy"}),
            json!({"id":"d","issue_type":"agent"}),
        ] {
            assert!(task_from_issue(&issue).is_system, "{issue}");
        }
        assert!(!task_from_issue(&json!({"id":"e","issue_type":"decision"})).is_system);
        assert!(!task_from_issue(&json!({"id":"f"})).is_system);
    }

    #[test]
    fn ready_rows_carry_reasons_resolved_blockers_and_waiting_issues() {
        let explain = fixture(include_str!(
            "../../tests/fixtures/beads/ready-explain.json"
        ));
        let rows = ready_issues(
            explain["ready"].as_array().unwrap(),
            explain["blocked"].as_array().unwrap(),
        );
        let by_title = |title: &str| rows.iter().find(|row| row.task.title == title).unwrap();
        let scheduler = by_title("Dock scheduler accepts overlapping berths");
        assert_eq!(
            scheduler.reason.as_deref(),
            Some("no blocking dependencies")
        );
        assert_eq!(scheduler.unblocks, ["harbor-yrh", "harbor-hpn"]);
        let plan = by_title("Print berth plan");
        assert_eq!(plan.unblocked_by, ["harbor-bdz"]);
        assert!(plan.unblocks.is_empty());
        assert!(!rows
            .iter()
            .any(|row| row.task.title == "Berth conflict report"));
    }

    #[test]
    fn snapshot_filter_uses_status_or_labels_and_and_descending_priority_with_ties() {
        let issues = json!([
            {"id":"B-a","title":"Alpha","status":"open","priority":4,"labels":["x","y"],"created_at":"2026-05-18T00:00:00Z"},
            {"id":"B-b","title":"Beta","status":"closed","priority":4,"labels":["x","y"],"created_at":"2026-05-18T00:00:00Z"},
            {"id":"B-c","title":"Older","status":"open","priority":4,"labels":["x","y"],"created_at":"2026-05-17T00:00:00Z"},
            {"id":"B-d","title":"Urgent","status":"closed","priority":0,"labels":["x","y"]},
            {"id":"B-one-label","status":"open","priority":5,"labels":["x"]},
            {"id":"B-deleted","status":"deleted","priority":5,"labels":["x","y"]}
        ]);
        let response = filter_tasks(
            issues
                .as_array()
                .unwrap()
                .iter()
                .map(task_from_issue)
                .collect(),
            Some(TaskFilters {
                status: vec!["closed".into()],
                priority: vec![],
                labels: vec!["y".into()],
                search: None,
            }),
            Some(vec!["open".into()]),
            Some(vec!["x".into()]),
            None,
            None,
        );
        assert_eq!(response.total_count, 4);
        assert_eq!(
            response
                .tasks
                .iter()
                .map(|t| t.id.as_str())
                .collect::<Vec<_>>(),
            ["B-a", "B-b", "B-c", "B-d"]
        );
    }

    #[test]
    fn raw_edges_keep_external_targets_reverse_edges_and_all_dependency_types() {
        let edges = json!([
            {"issue_id":"B-task","depends_on_id":"other:missing","type":"related"},
            {"issue_id":"B-task","depends_on_id":"B-epic","type":"parent-child"},
            {"issue_id":"B-child","depends_on_id":"B-task","type":"blocks"}
        ]);
        let (dependencies, dependents) = dependency_ids(edges.as_array().unwrap(), "B-task");
        assert_eq!(dependencies, ["other:missing", "B-epic"]);
        assert_eq!(dependents, ["B-child"]);
    }

    #[test]
    fn timestamp_ties_sort_chronologically_with_fractional_seconds_and_offsets() {
        let issues = json!([
            {"id":"B-zero","status":"open","priority":2,"created_at":"2026-05-18T00:00:00Z"},
            {"id":"B-newer","status":"open","priority":2,"created_at":"2026-05-18T00:00:00.900Z"},
            {"id":"B-old","status":"open","priority":2,"created_at":"2026-05-18T01:00:00+02:00"}
        ]);
        let response = filter_tasks(
            issues
                .as_array()
                .unwrap()
                .iter()
                .map(task_from_issue)
                .collect(),
            None,
            None,
            None,
            None,
            None,
        );
        assert_eq!(
            response
                .tasks
                .iter()
                .map(|task| task.id.as_str())
                .collect::<Vec<_>>(),
            ["B-newer", "B-zero", "B-old"]
        );
    }

    #[test]
    fn fuzzy_search_covers_complete_snapshot_and_keeps_legacy_scores() {
        let mut issues = vec![json!({"id":"B-no","title":"unrelated","status":"open"}); 2001];
        issues.extend([
            json!({"id":"B-exact","title":"needle","status":"closed"}),
            json!({"id":"B-prefix","title":"Needle extension","status":"open"}),
            json!({"id":"B-sub","title":"A needle here","status":"open"}),
            json!({"id":"B-fuzzy","title":"n e e d l e","status":"open"}),
        ]);
        let tasks: Vec<_> = issues.iter().map(task_from_issue).collect();
        let results = best_matches(tasks.iter(), "needle");
        assert_eq!(
            results.iter().map(|r| r.score).collect::<Vec<_>>(),
            [100, 80, 60, 40]
        );
        assert_eq!(results[0].status, "closed");
        assert!(best_matches(tasks.iter(), "  ").is_empty());
    }

    #[test]
    fn native_history_uses_pascal_case_snapshot_fields_and_comments_without_duplicates() {
        let events = json!([{"id":"e-comment","event_type":"commented","comment":"A note","created_at":"2026-05-18T12:00:00Z"},
            {"id":"e-close","event_type":"closed","actor":"alice","created_at":"2026-05-19T00:00:00Z"}]);
        let snapshots = json!([
            {"CommitHash":"new","Committer":"alice","CommitDate":"2026-05-19T00:00:00Z","Issue":{"status":"closed"}},
            {"CommitHash":"old","Committer":"bob","CommitDate":"2026-05-17T00:00:00Z","Issue":{"status":"open"}}
        ]);
        let comments =
            json!([{"id":7,"author":"alice","text":"A note","created_at":"2026-05-18T12:00:00Z"}]);
        let history = task_history_from_values(
            events.as_array().unwrap(),
            snapshots.as_array().unwrap(),
            comments.as_array().unwrap(),
        );
        assert_eq!(history.len(), 3);
        assert_eq!(history[1].id, "7");
        assert_eq!(history[1].entry_type, "comment");
        assert_eq!(history[2].old_value.as_deref(), Some("open"));
        assert_eq!(history[2].new_value.as_deref(), Some("closed"));
        assert_eq!(history[2].actor, "alice");
    }

    #[test]
    fn native_update_history_only_reports_fields_present_in_patch() {
        let events = json!([{"id":"updated","event_type":"updated","actor":"alice","old_value":"{\"title\":\"Before\",\"status\":\"open\",\"priority\":2,\"description\":\"Keep\"}","new_value":"{\"title\":\"After\"}","created_at":"2026-05-18T00:00:00Z"}]);
        let history = task_history_from_values(events.as_array().unwrap(), &[], &[]);
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].field, "title");
        assert_eq!(history[0].old_value.as_deref(), Some("Before"));
        assert_eq!(history[0].new_value.as_deref(), Some("After"));
    }

    #[test]
    fn native_history_merges_snapshot_gaps_with_audit_status_without_duplicate_transition() {
        let events = json!([{"id":"close","event_type":"closed","actor":"alice","old_value":"{\"status\":\"open\"}","new_value":"{\"status\":\"closed\"}","created_at":"2026-05-19T00:00:00.123Z"}]);
        let snapshots = json!([
            {"CommitHash":"new","Committer":"alice","CommitDate":"2026-05-19T00:00:00Z","Issue":{"status":"closed"}},
            {"CommitHash":"old","Committer":"bob","CommitDate":"2026-05-17T00:00:00Z","Issue":{"status":"open"}}
        ]);
        let history = task_history_from_values(
            events.as_array().unwrap(),
            snapshots.as_array().unwrap(),
            &[],
        );
        assert_eq!(history.len(), 2);
        assert_eq!(history[0].new_value.as_deref(), Some("open"));
        assert_eq!(history[1].id, "event-close-status");
    }

    #[test]
    fn list_tasks_page_filters_and_sorts_before_slicing() {
        let rows = json!([
            {"id":"B-1","title":"Alpha","status":"open","priority":2,"created_at":"2026-12-20T00:00:00Z"},
            {"id":"B-2","title":"Beta","status":"closed","priority":1,"created_at":"2026-12-21T00:00:00Z"},
            {"id":"B-3","title":"Gamma","status":"open","priority":0,"created_at":"2026-12-22T00:00:00Z"},
            {"id":"B-4","title":"Delta","status":"open","priority":1,"created_at":"2026-12-23T00:00:00Z"},
            {"id":"B-5","title":"Epsilon","status":"deleted","priority":0,"created_at":"2026-12-24T00:00:00Z"}
        ]);
        let snapshot = IssueSnapshot::from_values(rows.as_array().unwrap());
        let tasks: Vec<Task> = snapshot.rows().map(|r| r.task.clone()).collect();

        // Filter to open only, sort priority asc (B-3 P0, B-4 P1, B-1 P2), page offset=1 limit=1 -> B-4
        let page = page_tasks(
            tasks.clone(),
            None,
            Some(vec!["open".into()]),
            None,
            Some("priority".into()),
            Some("asc".into()),
            1,
            1,
            snapshot.revision,
        );
        assert_eq!(page.total_count, 3);
        assert_eq!(page.tasks.len(), 1);
        assert_eq!(page.tasks[0].id, "B-4");
        assert!(page.has_more);
        assert_eq!(page.revision, snapshot.revision);

        let last_page = page_tasks(
            tasks,
            None,
            Some(vec!["open".into()]),
            None,
            Some("priority".into()),
            Some("asc".into()),
            2,
            5,
            snapshot.revision,
        );
        assert_eq!(last_page.tasks.len(), 1);
        assert_eq!(last_page.tasks[0].id, "B-1");
        assert!(!last_page.has_more);
    }

    #[test]
    fn summaries_and_unfiltered_counts_read_from_snapshot_including_p0_and_deferred() {
        let rows = json!([
            {"id":"B-0","title":"Urgent","status":"open","priority":0,"issue_type":"bug","labels":["repo:demo"],
                "dependencies":[{"issue_id":"B-0","depends_on_id":"B-2","type":"blocks"}]},
            {"id":"B-1","title":"Deferred","status":"deferred","priority":2,"issue_type":"task","labels":["repo:demo"],
                "dependencies":[{"issue_id":"B-1","depends_on_id":"B-0","type":"parent-child"}]},
            {"id":"B-2","title":"Closed","status":"closed","priority":3,"issue_type":"task","labels":["repo:other"]},
            {"id":"B-del","title":"Gone","status":"deleted","priority":1,"issue_type":"task","labels":["repo:demo"]}
        ]);
        let snapshot = IssueSnapshot::from_values(rows.as_array().unwrap());

        let summaries = summaries_from_snapshot(
            &snapshot,
            &[
                "B-0".into(),
                "B-0".into(),
                "B-del".into(),
                "B-missing".into(),
            ],
        );
        assert_eq!(summaries.revision, snapshot.revision);
        assert_eq!(summaries.tasks.len(), 1);
        assert_eq!(summaries.tasks[0].id, "B-0");
        assert_eq!(summaries.tasks[0].dependencies, ["B-2"]);
        assert_eq!(summaries.tasks[0].dependents, ["B-1"]);
        let link = |id: &str, kind: &str, outgoing| TaskLink {
            id: id.into(),
            kind: kind.into(),
            outgoing,
        };
        assert_eq!(
            summaries.tasks[0].links,
            [
                link("B-2", "blocks", true),
                link("B-1", "parent-child", false)
            ]
        );
        assert_eq!(summaries.missing, ["B-del", "B-missing"]);

        let all_counts = counts_from_snapshot(&snapshot, &[]);
        assert_eq!(all_counts.total, 3);
        assert_eq!(all_counts.by_status.get("open"), Some(&1));
        assert_eq!(all_counts.by_status.get("deferred"), Some(&1));
        assert_eq!(all_counts.by_status.get("closed"), Some(&1));
        assert_eq!(all_counts.by_priority.get(&0), Some(&1));
        assert_eq!(all_counts.by_priority.get(&2), Some(&1));
        assert_eq!(all_counts.by_priority.get(&3), Some(&1));

        let scoped_counts = counts_from_snapshot(&snapshot, &["repo:demo".into()]);
        assert_eq!(scoped_counts.total, 2);
        assert_eq!(scoped_counts.by_status.get("closed"), None);
    }
}

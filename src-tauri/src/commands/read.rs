use crate::bd::api::BeadsDataSource;
use crate::bd::snapshot::IssueSnapshot;
use crate::commands::issue_fields::IssueField;
use crate::commands::workers::{parse_worker_provenance, WorkerProvenance};
use crate::db::pool::ProjectRegistry;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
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
    /// The workflow run this issue belongs to, as the id of the issue the run started with.
    /// That issue belongs to its own run. Needs the other issues, so it is only known in lists.
    pub run_id: Option<String>,
    /// When it has to be done. See `issue_fields::due_end_ms` for a day without a time.
    pub due_at: Option<String>,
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
    pub design: Option<String>,
    pub acceptance_criteria: Option<String>,
    pub notes: Option<String>,
    pub due_at: Option<String>,
    pub defer_until: Option<String>,
    pub estimated_minutes: Option<u32>,
    /// Where the work is tracked elsewhere, such as `gh-9` or a web address.
    pub external_ref: Option<String>,
    pub parent: Option<String>,
    pub labels: Vec<String>,
    pub dependencies: Vec<String>, // IDs of issues this task depends on
    pub dependents: Vec<String>,   // IDs of issues that depend on this task
    /// The same neighbours with the kind of each link.
    pub links: Vec<TaskLink>,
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

pub(crate) fn string_field(value: &Value, field: &str) -> String {
    value[field].as_str().unwrap_or_default().to_string()
}

pub(crate) fn compare_timestamps(a: &str, b: &str) -> std::cmp::Ordering {
    use chrono::DateTime;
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
        run_id: None,
        due_at: IssueField::Due.read(value),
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

/// Zero-allocation ASCII case-insensitive substring match, falling back to full Unicode
/// lowercasing only when non-ASCII bytes are present.
#[inline]
fn contains_case_insensitive(haystack: &str, needle_lower: &str) -> bool {
    if needle_lower.is_empty() {
        return true;
    }
    if haystack.is_ascii() && needle_lower.is_ascii() {
        let h = haystack.as_bytes();
        let n = needle_lower.as_bytes();
        if n.len() > h.len() {
            return false;
        }
        return h.windows(n.len()).any(|window| {
            window
                .iter()
                .zip(n)
                .all(|(a, b)| a.to_ascii_lowercase() == *b)
        });
    }
    haystack.to_lowercase().contains(needle_lower)
}

/// Zero-allocation ASCII case-insensitive ordering, falling back to full Unicode lowercasing
/// only when either operand contains non-ASCII bytes.
#[inline]
fn cmp_case_insensitive(a: &str, b: &str) -> std::cmp::Ordering {
    if a.is_ascii() && b.is_ascii() {
        for (&x, &y) in a.as_bytes().iter().zip(b.as_bytes()) {
            let ord = x.to_ascii_lowercase().cmp(&y.to_ascii_lowercase());
            if ord != std::cmp::Ordering::Equal {
                return ord;
            }
        }
        return a.len().cmp(&b.len());
    }
    a.to_lowercase().cmp(&b.to_lowercase())
}

pub(crate) fn filter_tasks<'a>(
    tasks: impl Iterator<Item = &'a Task>,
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
    let mut tasks: Vec<_> = tasks
        .filter(|task| {
            task.status != "deleted"
                && (statuses.is_empty() || statuses.contains(&task.status))
                && labels.iter().all(|label| task.labels.contains(label))
                && filters.as_ref().is_none_or(|f| {
                    (f.priority.is_empty() || f.priority.contains(&task.priority))
                        && search.as_deref().is_none_or(|query| {
                            contains_case_insensitive(&task.id, query)
                                || contains_case_insensitive(&task.title, query)
                        })
                })
        })
        .collect();
    let ascending = sort_dir
        .as_deref()
        .is_some_and(|s| s.eq_ignore_ascii_case("asc"));
    let col = sort_col.as_deref().unwrap_or("priority");
    tasks.sort_by(|a, b| {
        let primary = match col {
            "status" => cmp_case_insensitive(&a.status, &b.status),
            "title" => cmp_case_insensitive(&a.title, &b.title),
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
        tasks: tasks.into_iter().cloned().collect(),
        revision: 0,
    }
}

pub(crate) fn summaries_from_snapshot(
    snapshot: &IssueSnapshot,
    ids: &[String],
) -> TaskSummariesResponse {
    let mut seen = HashSet::with_capacity(ids.len());
    let mut tasks = Vec::with_capacity(ids.len());
    let mut missing = Vec::new();
    for id in ids {
        if !seen.insert(id.as_str()) {
            continue;
        }
        let Some(row) = snapshot.get(id).filter(|row| !row.is_deleted()) else {
            missing.push(id.clone());
            continue;
        };
        let mut links = Vec::with_capacity(row.links.len());
        for link in &row.links {
            links.push(TaskLink {
                id: link.target.clone(),
                kind: link.kind.clone(),
                outgoing: true,
            });
        }
        for (dep_row, kind) in snapshot.dependents(id) {
            if dep_row.is_deleted() {
                continue;
            }
            links.push(TaskLink {
                id: dep_row.task.id.clone(),
                kind: kind.to_owned(),
                outgoing: false,
            });
        }
        let (dependencies, dependents) = dependency_ids(&links);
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

#[tauri::command]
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
    let tasks = snapshot.rows().map(|row| &row.task);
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
pub async fn list_ready_issues(
    project_path: String,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<Vec<ReadyIssue>, String> {
    load_ready_issues(project_path, &registry).await
}

pub(crate) async fn load_ready_issues(
    project_path: String,
    registry: &ProjectRegistry,
) -> Result<Vec<ReadyIssue>, String> {
    let source = match registry.get(&project_path).await {
        Ok(source) => source,
        Err(_) if registry.is_open_without_beads(&project_path).await => {
            return Ok(Vec::new());
        }
        Err(_) => return Err(not_connected(&project_path)),
    };
    let (ready, blocked) = source.ready_explained().await?;
    let mut issues = ready_issues(&ready, &blocked);
    let snapshot = source.snapshot().await?;
    add_runs(&mut issues, &snapshot);
    Ok(issues)
}

/// `bd ready` answers without the issues around each row, which decide about its run.
fn add_runs(ready: &mut [ReadyIssue], snapshot: &IssueSnapshot) {
    for ReadyIssue { task, .. } in ready {
        task.run_id = snapshot
            .get(&task.id)
            .and_then(|row| row.task.run_id.clone());
    }
}

#[tauri::command]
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

/// Keep the first occurrence of each neighbour in each direction, even on hubs
/// with many kinds of link to the same issue.
fn dependency_ids(links: &[TaskLink]) -> (Vec<String>, Vec<String>) {
    let mut dependencies = Vec::new();
    let mut dependents = Vec::new();
    let mut seen = HashSet::new();
    for link in links {
        if seen.insert((link.outgoing, link.id.as_str())) {
            if link.outgoing {
                dependencies.push(link.id.clone());
            } else {
                dependents.push(link.id.clone());
            }
        }
    }
    (dependencies, dependents)
}

#[tauri::command]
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
    let issue = source.detail_issue(issue_id).await?;
    // A missing dependencies array alone is ambiguous: bd omits unresolvable
    // targets but still counts them. Skip opening the embedded database again
    // only when the issue explicitly declares no outbound edges.
    let no_edges = issue["dependency_count"].as_u64() == Some(0)
        && issue
            .get("dependencies")
            .is_none_or(|deps| deps.as_array().is_some_and(Vec::is_empty))
        && issue
            .get("unresolvable_dependencies")
            .is_none_or(|count| count.as_u64() == Some(0))
        && IssueField::Parent.read(&issue).is_none();
    let edges = if no_edges {
        Vec::new()
    } else {
        source.dependencies(&[issue_id.to_owned()]).await?
    };
    let links = links_of(&issue, &edges, issue_id);
    let (dependencies, dependents) = dependency_ids(&links);
    let task = task_from_issue(&issue);
    Ok(TaskDetail {
        id: task.id,
        title: task.title,
        status: task.status,
        priority: task.priority,
        task_type: task.task_type,
        assignee: task.assignee,
        description: issue["description"].as_str().map(ToOwned::to_owned),
        design: IssueField::Design.read(&issue),
        acceptance_criteria: IssueField::AcceptanceCriteria.read(&issue),
        notes: IssueField::Notes.read(&issue),
        due_at: task.due_at,
        defer_until: issue["defer_until"]
            .as_str()
            .filter(|date| !date.is_empty())
            .map(ToOwned::to_owned),
        estimated_minutes: issue["estimated_minutes"]
            .as_u64()
            .filter(|minutes| *minutes > 0)
            .and_then(|minutes| minutes.try_into().ok()),
        external_ref: IssueField::ExternalRef.read(&issue),
        parent: IssueField::Parent.read(&issue).or_else(|| {
            let mut parents = links
                .iter()
                .filter(|link| link.outgoing && link.kind == "parent-child");
            parents.next().map(|link| link.id.clone())
        }),
        labels: task.labels,
        dependencies,
        dependents,
        links,
        created_at: task.created_at,
        updated_at: task.updated_at,
    })
}

/// Every link of an issue: its own from the raw edges, which also name issues of other
/// projects, and those of other issues from the issue itself.
fn links_of(issue: &Value, edges: &[Value], issue_id: &str) -> Vec<TaskLink> {
    let own = edges.iter().filter(|edge| edge["issue_id"] == issue_id);
    let own = own.map(|edge| (&edge["depends_on_id"], &edge["type"], true));
    let others = edges
        .iter()
        .filter(|edge| edge["depends_on_id"] == issue_id);
    let others = others.map(|edge| (&edge["issue_id"], &edge["type"], false));
    let dependents = issue["dependents"].as_array().into_iter().flatten();
    let dependents = dependents.map(|other| (&other["id"], &other["dependency_type"], false));
    let mut links = Vec::new();
    let mut seen = HashSet::new();
    for (id, kind, outgoing) in own.chain(others).chain(dependents) {
        let Some(id) = id.as_str() else { continue };
        let kind = kind.as_str().unwrap_or("blocks");
        if seen.insert((id, kind, outgoing)) {
            links.push(TaskLink {
                id: id.to_owned(),
                kind: kind.to_owned(),
                outgoing,
            });
        }
    }
    links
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

pub(crate) fn best_matches<'a>(
    tasks: impl Iterator<Item = &'a Task>,
    query: &str,
) -> Vec<SearchResult> {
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

/// An issue that may be about the same thing as a new one.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct SimilarIssue {
    pub id: String,
    pub title: String,
    pub status: String,
}

const MAX_SIMILAR: usize = 5;
/// An open issue is more useful than a closed one that is a little closer.
const CLOSED_WEIGHT: f32 = 0.85;

pub(crate) fn similar_issues(snapshot: &IssueSnapshot, title: &str) -> Vec<SimilarIssue> {
    let mut found = snapshot.similar_titles(title);
    for (row, score) in &mut found {
        if row.task.status == "closed" {
            *score *= CLOSED_WEIGHT;
        }
    }
    found.sort_by(|(_, a), (_, b)| b.total_cmp(a));
    found
        .into_iter()
        .take(MAX_SIMILAR)
        .map(|(row, _)| SimilarIssue {
            id: row.task.id.clone(),
            title: row.task.title.clone(),
            status: row.task.status.clone(),
        })
        .collect()
}

/// Issues with a title like this one, for the forms that create an issue.
#[tauri::command]
pub async fn find_similar_issues(
    project_path: String,
    title: String,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<Vec<SimilarIssue>, String> {
    let source = registry.get(&project_path).await?;
    Ok(similar_issues(&*source.snapshot().await?, &title))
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
        let commit_time = chrono::DateTime::parse_from_rfc3339(&timestamp)
            .ok()
            .map(|date| date.timestamp());
        // Commit dates have second precision; audit events can retain subsecond precision.
        let covered_by_audit = entries.iter().any(|entry| {
            entry.field == "status"
                && entry.id.starts_with("event-")
                && entry.old_value == previous
                && entry.new_value == new
                && match (
                    chrono::DateTime::parse_from_rfc3339(&entry.timestamp).ok(),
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
        // Beads has dates to the second, and an issue is there before its first comment.
        compare_timestamps(&a.timestamp, &b.timestamp)
            .then_with(|| (a.body.is_some(), &a.id).cmp(&(b.body.is_some(), &b.id)))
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
    task_history(&source, &issue_id).await
}

/// The comments and changes of an issue, the oldest first.
pub async fn task_history(source: &BeadsDataSource, id: &str) -> Result<Vec<HistoryEntry>, String> {
    let comments = cli_values(source, &["comments", id, "--json"]).await?;
    if source.is_joined() {
        // `bd history` does not work over a shared server. The issue itself has the two dates.
        let events = known_events(&source.get_issue(id).await?);
        return Ok(task_history_from_values(&events, &[], &comments));
    }
    let events = cli_values(source, &["history", id, "--events", "--json"]).await?;
    let snapshots = cli_values(source, &["history", id, "--json"])
        .await
        .unwrap_or_default();
    Ok(task_history_from_values(&events, &snapshots, &comments))
}

/// When an issue was created and closed, in the form of `bd history --events`.
fn known_events(issue: &Value) -> Vec<Value> {
    let event = |kind: &str, status: &str, actor: &Value, at: &Value| {
        at.is_string().then(|| {
            json!({"id": kind, "event_type": kind, "new_value": status, "actor": actor, "created_at": at})
        })
    };
    [
        event(
            "created",
            "open",
            &issue["created_by"],
            &issue["created_at"],
        ),
        // Beads does not say who closed it.
        event("closed", "closed", &Value::Null, &issue["closed_at"]),
    ]
    .into_iter()
    .flatten()
    .collect()
}

#[cfg(test)]
#[path = "read_cases_test.rs"]
mod cases_test;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn similar_issues_prefer_open_ones_and_leave_out_deleted_and_system_ones() {
        let issue = |id: &str, status: &str| {
            json!({"id": id, "title": "Reject overlapping reservations", "status": status,
                "issue_type": "task", "priority": 2, "created_at": "2026-12-24T10:00:00Z"})
        };
        let mut agent = issue("B-0", "open");
        agent["issue_type"] = json!("agent");
        let snapshot = IssueSnapshot::from_values(&[
            agent,
            issue("B-1", "closed"),
            issue("B-2", "open"),
            issue("B-3", "deleted"),
        ]);
        let found = similar_issues(&snapshot, "Reject overlapping reservation");
        let ids: Vec<_> = found.iter().map(|issue| issue.id.as_str()).collect();
        assert_eq!(ids, ["B-2", "B-1"]);
    }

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

    #[test]
    fn a_comment_of_the_same_second_follows_the_creation() {
        let at = "2026-12-24T08:00:00Z";
        let created = json!({"id":"9","event_type":"created","new_value":"open","created_at":at});
        let comment = json!({"id":"0-first-by-id","author":"a","text":"Hello","created_at":at});
        let history = task_history_from_values(&[created], &[], &[comment]);
        let kinds: Vec<_> = history.iter().map(|entry| &entry.entry_type).collect();
        assert_eq!(kinds, ["field_change", "comment"]);
    }

    /// The frontend tests run on what these commands really return for the recorded
    /// issues. Set UPDATE_FIXTURES=1 to write the file again after a change here.
    #[test]
    fn frontend_fixture_is_what_the_commands_return() {
        let list = fixture(include_str!("../../tests/fixtures/beads/list-all.json"));
        let explain = fixture(include_str!(
            "../../tests/fixtures/beads/ready-explain.json"
        ));
        let list = list.as_array().unwrap();
        let snapshot = IssueSnapshot::from_values(list);
        let tasks: Vec<_> = list
            .iter()
            .map(|issue| &snapshot.get(issue["id"].as_str().unwrap()).unwrap().task)
            .collect();
        let mut ready = ready_issues(
            explain["ready"].as_array().unwrap(),
            explain["blocked"].as_array().unwrap(),
        );
        add_runs(&mut ready, &snapshot);
        let expected = json!({ "tasks": tasks, "ready": ready });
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
                .collect::<Vec<_>>()
                .iter(),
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
        let links = links_of(&Value::Null, edges.as_array().unwrap(), "B-task");
        let (dependencies, dependents) = dependency_ids(&links);
        assert_eq!(dependencies, ["other:missing", "B-epic"]);
        assert_eq!(dependents, ["B-child"]);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn detail_skips_a_second_database_open_only_for_confirmed_empty_edges() {
        let fake = crate::bd::fake::FakeBd::new();
        let source = fake.connect().await;
        fake.answer("show", &json!([{
            "id":"B-task","title":"Updated externally","description":"Body","dependency_count":0,
            "dependents":[{"id":"B-child","dependency_type":"parent-child"}]
        }]));
        let detail = load_task_detail(&source, "B-task").await.unwrap();
        assert_eq!(detail.title, "Updated externally");
        assert_eq!(detail.description.as_deref(), Some("Body"));
        assert_eq!(detail.dependents, ["B-child"]);
        assert_eq!(
            fake.calls(),
            ["show B-task --json --brief-deps --include-dependents --readonly"]
        );

        fake.answer("edges", &json!([{"issue_id":"B-task","depends_on_id":"external:other:missing","type":"blocks"}]));
        for issue in [
            json!({"id":"B-task"}),
            json!({"id":"B-task","dependency_count":1}),
            json!({"id":"B-task","dependency_count":0,"unresolvable_dependencies":1}),
            json!({"id":"B-task","dependency_count":0,"dependencies":[{"id":"B-other"}]}),
            json!({"id":"B-task","dependency_count":0,"parent":"B-epic"}),
        ] {
            fake.answer("show", &issue);
            let detail = load_task_detail(&source, "B-task").await.unwrap();
            assert_eq!(detail.dependencies, ["external:other:missing"]);
        }
        assert_eq!(fake.count("dep list"), 5);
    }

    #[test]
    fn hub_links_keep_order_type_and_direction_while_deduplicating() {
        let mut dependents: Vec<_> = (0..10_000)
            .map(|n| json!({"id":format!("B-{n}"),"dependency_type":"blocks"}))
            .collect();
        dependents.push(json!({"id":"B-0","dependency_type":"related"}));
        let issue = json!({"dependents":dependents});
        let edges = [
            json!({"issue_id":"B-hub","depends_on_id":"B-0","type":"blocks"}),
            json!({"issue_id":"B-0","depends_on_id":"B-hub","type":"blocks"}),
        ];
        let links = links_of(&issue, &edges, "B-hub");
        assert_eq!(links.len(), 10_002);
        assert!(links[0].outgoing);
        assert!(!links[1].outgoing);
        assert_eq!(links.last().unwrap().kind, "related");
        let (dependencies, dependents) = dependency_ids(&links);
        assert_eq!(dependencies, ["B-0"]);
        assert_eq!(dependents.len(), 10_000);
        assert_eq!(dependents[0], "B-0");
        assert_eq!(dependents[9_999], "B-9999");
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
                .collect::<Vec<_>>()
                .iter(),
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
    fn summaries_name_links_and_missing_issues_once() {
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
    }
}

//! Everything the app lists, counts and searches, read from bd once and kept in memory.
//!
//! A snapshot never changes: applying journal records produces a new one. Its rows are kept
//! in bd's own list order, so a patched snapshot equals a freshly loaded one.
use super::api::JournalRecord;
use crate::commands::read::{task_from_issue, Task};
use crate::similar::{Match, TitleIndex};
use chrono::DateTime;
use serde::{Deserialize, Deserializer};
use serde_json::Value;
use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, OnceLock};

/// An edge from the issue that holds it to `target`, which may be in another project.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct Link {
    pub target: String,
    pub kind: String,
}

#[derive(Debug, Clone)]
pub struct IssueRow {
    pub task: Task,
    /// Direct parent issue ID, if any (kept across journal updates, which omit `parent`).
    pub parent: Option<String>,
    /// Outbound edges, sorted. bd allows one edge per pair of issues.
    pub links: Vec<Link>,
    /// `spec_id` link (e.g. `openspec/changes/<slug>/tasks.md#1.2~hash`), if set.
    pub spec_id: Option<String>,
    /// Where the issue is tracked elsewhere (e.g. `gh-9` or a pull request URL), if set.
    pub external_ref: Option<String>,
    /// `metadata.task_ref`, if set.
    pub task_ref: Option<String>,
    /// `metadata.openspec_change`, if set.
    pub openspec_change: Option<String>,
    /// Set by Gas City on every step of a workflow, and here also on the issue it started with.
    workflow_root: Option<String>,
    /// `metadata.gc.routed_to`: the Gas City agent the issue was handed to, if any.
    pub routed_to: Option<String>,
    /// `metadata.code_finding`: the finding of a code scan it was created from, if any.
    pub code_finding: Option<String>,
    /// First non-empty line of `description`, used by OpenSpec task linking.
    pub description_first_line: Option<String>,
    /// The whole `description`, kept only for issues that wait for an answer.
    pub question: Option<String>,
    /// RFC 3339 timestamp when work on the issue began. bd sets it with `in_progress`, so it
    /// is missing for issues that were closed straight away.
    pub started_at: Option<String>,
    /// RFC 3339 timestamp when the issue was closed, if closed.
    pub closed_at: Option<String>,
    /// Reason recorded when the issue was closed, if any.
    pub close_reason: Option<String>,
    /// Date/timestamp until which a deferred issue is postponed, if set.
    pub defer_until: Option<String>,
    /// Last `Paused: ...` line in `notes`, if present.
    pub paused_note: Option<String>,
    /// Whether bd commits this issue to Dolt history. It never does that for ephemeral ones.
    committed: bool,
    /// Text shown only in the issue itself, so that editing it still counts as a change.
    text_hash: u64,
    /// Unknown after a journaled comment: the journal carries the comment, not the count.
    comments: Option<i64>,
    /// The last known count, and the IDs of the comments that the journal brought since then.
    comments_before: i64,
    new_comments: Vec<String>,
    /// Of the title and the texts, the same whichever way the issue was read and after a restart.
    text_mark: u64,
}

/// FNV-1a. The hasher of the standard library can change with a new Rust version.
pub fn stable_hash<'a>(parts: impl IntoIterator<Item = &'a str>) -> u64 {
    const START: u64 = 0xcbf2_9ce4_8422_2325;
    let step = |hash: u64, byte: u8| (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3);
    parts
        .into_iter()
        // 0xff is in no UTF-8 text, so it separates the parts.
        .fold(START, |hash, part| {
            step(part.bytes().fold(hash, step), 0xff)
        })
}

fn hash_json_value(value: Option<&Value>, hasher: &mut impl Hasher) {
    match value {
        None => 0u8.hash(hasher),
        Some(value) => hash_value(value, hasher),
    }
}

fn hash_value(value: &Value, hasher: &mut impl Hasher) {
    match value {
        Value::Null => 1u8.hash(hasher),
        Value::Bool(flag) => {
            2u8.hash(hasher);
            flag.hash(hasher);
        }
        Value::Number(number) => {
            if let Some(value) = number.as_i64() {
                3u8.hash(hasher);
                value.hash(hasher);
            } else if let Some(value) = number.as_u64() {
                4u8.hash(hasher);
                value.hash(hasher);
            } else if let Some(value) = number.as_f64() {
                5u8.hash(hasher);
                value.to_bits().hash(hasher);
            } else {
                6u8.hash(hasher);
            }
        }
        Value::String(text) => {
            7u8.hash(hasher);
            text.hash(hasher);
        }
        Value::Array(items) => {
            8u8.hash(hasher);
            items.len().hash(hasher);
            for item in items {
                hash_value(item, hasher);
            }
        }
        Value::Object(entries) => {
            9u8.hash(hasher);
            entries.len().hash(hasher);
            for (key, entry) in entries {
                key.hash(hasher);
                hash_value(entry, hasher);
            }
        }
    }
}

fn parse_paused_note(notes: &str) -> Option<String> {
    let mut last: Option<String> = None;
    for line in notes.lines() {
        if let Some(rest) = line.trim_start().strip_prefix("Paused:") {
            let reason = rest.trim();
            if !reason.is_empty() {
                last = Some(reason.to_owned());
            }
        }
    }
    last
}

impl IssueRow {
    fn from_value(value: &Value) -> Self {
        let mut links: Vec<_> = value["dependencies"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|edge| {
                Some(Link {
                    target: edge["depends_on_id"].as_str()?.to_owned(),
                    kind: edge["type"].as_str().unwrap_or("blocks").to_owned(),
                })
            })
            .collect();
        links.sort();
        links.dedup();
        let parent = value["parent"]
            .as_str()
            .filter(|id| !id.is_empty())
            .map(str::to_owned)
            .or_else(|| {
                links
                    .iter()
                    .find(|link| link.kind == "parent-child")
                    .map(|link| link.target.clone())
            });
        let spec_id = value["spec_id"]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let external_ref = value["external_ref"]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let task_ref = value["metadata"]["task_ref"]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let openspec_change = value["metadata"]["openspec_change"]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let workflow_root = if value["metadata"]["gc.kind"] == "workflow" {
            value["id"].as_str()
        } else {
            value["metadata"]["gc.root_bead_id"].as_str()
        }
        .map(str::to_owned);
        let routed_to = value["metadata"]["gc.routed_to"]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let code_finding = value["metadata"]["code_finding"]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let description_first_line = value["description"]
            .as_str()
            .and_then(|d| d.trim_start().lines().next())
            .filter(|line| !line.is_empty())
            .map(str::to_owned);
        let task = task_from_issue(value);
        let question = value["description"]
            .as_str()
            .filter(|text| !text.trim().is_empty())
            .filter(|_| task.status != "closed" && task.labels.iter().any(|l| l == "human"))
            .map(str::to_owned);
        let started_at = value["started_at"]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let closed_at = value["closed_at"]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let close_reason = value["close_reason"]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let defer_until = value["defer_until"]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let paused_note = value["notes"].as_str().and_then(parse_paused_note);
        let mut hasher = DefaultHasher::new();
        for key in [
            "description",
            "design",
            "acceptance_criteria",
            "notes",
            "close_reason",
            "external_ref",
            "due_at",
            "defer_until",
            "spec_id",
            "metadata",
        ] {
            hash_json_value(value.get(key), &mut hasher);
        }
        Self {
            task,
            parent,
            links,
            spec_id,
            external_ref,
            task_ref,
            openspec_change,
            workflow_root,
            routed_to,
            code_finding,
            description_first_line,
            question,
            started_at,
            closed_at,
            close_reason,
            defer_until,
            paused_note,
            committed: value["ephemeral"] != true && value["no_history"] != true,
            text_hash: hasher.finish(),
            comments: value["comment_count"].as_i64(),
            comments_before: value["comment_count"].as_i64().unwrap_or(0),
            new_comments: Vec::new(),
            text_mark: stable_hash(
                [
                    "title",
                    "description",
                    "design",
                    "acceptance_criteria",
                    "notes",
                ]
                .map(|key| value[key].as_str().unwrap_or("")),
            ),
        }
    }

    fn same_as(&self, other: &Self) -> bool {
        self.task == other.task
            && self.parent == other.parent
            && self.links == other.links
            && self.spec_id == other.spec_id
            && self.external_ref == other.external_ref
            && self.task_ref == other.task_ref
            && self.openspec_change == other.openspec_change
            && self.workflow_root == other.workflow_root
            && self.routed_to == other.routed_to
            && self.code_finding == other.code_finding
            && self.description_first_line == other.description_first_line
            && self.question == other.question
            && self.started_at == other.started_at
            && self.closed_at == other.closed_at
            && self.close_reason == other.close_reason
            && self.defer_until == other.defer_until
            && self.paused_note == other.paused_note
            && self.committed == other.committed
            && self.text_hash == other.text_hash
            && (self.comments == other.comments
                || self.comments.is_none()
                || other.comments.is_none())
    }

    /// `None` when a comment came in without a new count.
    pub fn comment_count(&self) -> Option<i64> {
        self.comments
    }
    /// The number of comments, counted from the journal while bd has not been asked again.
    pub fn comments_so_far(&self) -> i64 {
        self.comments
            .unwrap_or(self.comments_before + self.new_comments.len() as i64)
    }
    pub fn text_mark(&self) -> u64 {
        self.text_mark
    }
    pub fn is_deleted(&self) -> bool {
        self.task.status == "deleted"
    }
    /// Epics and features stand for a whole change; everything else is one of its tasks.
    pub fn is_epic(&self) -> bool {
        matches!(self.task.task_type.as_str(), "epic" | "feature")
    }
    /// The changes this issue belongs to, from its `openspec:<slug>` labels.
    pub fn change_slugs(&self) -> impl Iterator<Item = &str> {
        self.task
            .labels
            .iter()
            .filter_map(|label| label.strip_prefix("openspec:"))
            .filter(|slug| !slug.is_empty())
    }
}

/// One row as bd lists it. Parsing row by row keeps the memory for the raw JSON small.
pub(super) struct ListedRow {
    pub row: IssueRow,
    has_links: bool,
    counts_links: bool,
    pub(super) may_have_outgoing: bool,
}
impl ListedRow {
    fn from_value(value: &Value) -> Self {
        let counts = |key: &str| value[key].as_i64().unwrap_or(0) > 0;
        let parent = value["parent"].as_str().is_some_and(|id| !id.is_empty());
        Self {
            row: IssueRow::from_value(value),
            has_links: value.get("dependencies").is_some(),
            counts_links: parent || counts("dependency_count") || counts("dependent_count"),
            // Missing counts are ambiguous on older transports. Only skip
            // confirmed leaves when fetching raw outbound edges in batches.
            may_have_outgoing: parent || value["dependency_count"].as_u64() != Some(0),
        }
    }
}
impl<'de> Deserialize<'de> for ListedRow {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        Value::deserialize(deserializer).map(|value| Self::from_value(&value))
    }
}

/// Beads 1.3.0 and 1.4.1 put `dependencies` in each list row and leave it out for issues
/// without any. A version that drops the field still counts its edges, which gives it away.
pub(super) fn links_missing_from_rows(rows: &[ListedRow]) -> bool {
    !rows.iter().any(|row| row.has_links) && rows.iter().any(|row| row.counts_links)
}

/// Put edges from `bd dep list` into rows that came without them.
pub(super) fn attach_links(rows: &mut [ListedRow], edges: &[Value]) {
    let mut by_issue: HashMap<&str, Vec<Link>> = HashMap::new();
    for edge in edges {
        if let (Some(from), Some(target)) =
            (edge["issue_id"].as_str(), edge["depends_on_id"].as_str())
        {
            by_issue.entry(from).or_default().push(Link {
                target: target.to_owned(),
                kind: edge["type"].as_str().unwrap_or("blocks").to_owned(),
            });
        }
    }
    for listed in rows {
        if let Some(mut links) = by_issue.remove(listed.row.task.id.as_str()) {
            links.sort();
            links.dedup();
            if listed.row.parent.is_none() {
                listed.row.parent = links
                    .iter()
                    .find(|link| link.kind == "parent-child")
                    .map(|link| link.target.clone());
            }
            listed.row.links = links;
        }
    }
}

#[derive(Debug)]
pub struct IssueSnapshot {
    /// Differs whenever anything in the project may look different. Never reused, not even
    /// by another project, so equal revisions always mean equal data.
    pub revision: u32,
    rows: Vec<Arc<IssueRow>>,
    by_id: HashMap<String, usize>,
    /// Inbound edges: target ID to (row, kind).
    inbound: HashMap<String, Vec<(usize, String)>>,
    by_change: HashMap<String, Vec<usize>>,
    /// Rows linked to a change via `spec_id` or `metadata.openspec_change` without a matching label.
    by_unlabelled_change: HashMap<String, Vec<usize>>,
    /// Built when the first title is compared.
    titles: OnceLock<TitleIndex>,
}

fn next_revision() -> u32 {
    static REVISION: AtomicU32 = AtomicU32::new(0);
    REVISION.fetch_add(1, Ordering::Relaxed) + 1
}

/// Deeper nesting only happens in damaged data, such as an issue inside itself.
const MAX_DEPTH: usize = 64;

/// Sets `run_id` of every row to the outermost workflow run around it.
fn assign_runs(rows: &mut [Arc<IssueRow>], by_id: &HashMap<String, usize>) {
    let find = |id: &str| by_id.get(id).copied();
    // The issue that the run of this one started with, if this one says so itself.
    let named = |rows: &[Arc<IssueRow>], at: usize| {
        let row = &rows[at];
        let root = match &row.workflow_root {
            Some(id) => find(id)?,
            None if row.task.task_type == "molecule" => at,
            None => return None,
        };
        (!rows[root].is_deleted()).then_some(root)
    };
    for index in 0..rows.len() {
        let (mut at, mut run) = (index, None);
        for _ in 0..MAX_DEPTH {
            if let Some(root) = named(rows, at) {
                (at, run) = (root, Some(root));
            }
            match rows[at].parent.as_deref().and_then(find) {
                Some(parent) => at = parent,
                None => break,
            }
        }
        let run = run.map(|root| rows[root].task.id.clone());
        if rows[index].task.run_id != run {
            Arc::make_mut(&mut rows[index]).task.run_id = run;
        }
    }
}

impl IssueSnapshot {
    pub(super) fn new(rows: impl IntoIterator<Item = IssueRow>) -> Self {
        Self::build(rows.into_iter().map(Arc::new).collect())
    }

    /// From rows as `bd list --json` prints them.
    #[cfg(test)]
    pub(crate) fn from_values(rows: &[Value]) -> Self {
        Self::new(rows.iter().map(IssueRow::from_value))
    }

    fn build(mut rows: Vec<Arc<IssueRow>>) -> Self {
        // bd's default list order.
        rows.sort_by_cached_key(|row| {
            let created = DateTime::parse_from_rfc3339(&row.task.created_at).ok();
            (row.task.priority, Reverse(created), row.task.id.clone())
        });
        let mut by_id = HashMap::with_capacity(rows.len());
        for (index, row) in rows.iter().enumerate() {
            by_id.insert(row.task.id.clone(), index);
        }
        assign_runs(&mut rows, &by_id);
        let mut inbound: HashMap<String, Vec<(usize, String)>> = HashMap::new();
        let mut by_change: HashMap<String, Vec<usize>> = HashMap::new();
        let mut by_unlabelled_change: HashMap<String, Vec<usize>> = HashMap::new();
        for (index, row) in rows.iter().enumerate() {
            for link in &row.links {
                let edges = inbound.entry(link.target.clone()).or_default();
                edges.push((index, link.kind.clone()));
            }
            let mut has_label = false;
            for slug in row.change_slugs() {
                has_label = true;
                by_change.entry(slug.to_owned()).or_default().push(index);
            }
            if let Some(linked) = row
                .spec_id
                .as_deref()
                .and_then(crate::openspec_tasks::linked_change)
            {
                if !row.change_slugs().any(|slug| slug == linked) {
                    by_unlabelled_change
                        .entry(linked.to_owned())
                        .or_default()
                        .push(index);
                }
            } else if !has_label {
                if let Some(change) = row.openspec_change.as_deref().filter(|s| !s.is_empty()) {
                    by_unlabelled_change
                        .entry(change.to_owned())
                        .or_default()
                        .push(index);
                }
            }
        }
        Self {
            revision: next_revision(),
            rows,
            by_id,
            inbound,
            by_change,
            by_unlabelled_change,
            titles: OnceLock::new(),
        }
    }

    /// Every row, in bd's list order, including those with status `deleted`.
    pub fn rows(&self) -> impl Iterator<Item = &IssueRow> {
        self.rows.iter().map(Arc::as_ref)
    }
    pub fn revision(&self) -> u32 {
        self.revision
    }
    pub fn len(&self) -> usize {
        self.rows.len()
    }
    pub fn is_empty(&self) -> bool {
        self.rows.is_empty()
    }
    pub fn get(&self, id: &str) -> Option<&IssueRow> {
        self.by_id.get(id).map(|index| self.rows[*index].as_ref())
    }
    /// Outbound edges from `id`, sorted by `(target, kind)`.
    pub fn edges(&self, id: &str) -> &[Link] {
        self.get(id).map_or(&[], |row| row.links.as_slice())
    }
    /// The issues that point at `id`, with the kind of each edge.
    pub fn dependents(&self, id: &str) -> impl Iterator<Item = (&IssueRow, &str)> {
        self.inbound
            .get(id)
            .into_iter()
            .flatten()
            .map(|(index, kind)| (self.rows[*index].as_ref(), kind.as_str()))
    }
    /// The issues labelled `openspec:<slug>`, without deleted ones.
    pub fn change_issues(&self, slug: &str) -> impl Iterator<Item = &IssueRow> {
        self.by_change
            .get(slug)
            .into_iter()
            .flatten()
            .map(|index| self.rows[*index].as_ref())
            .filter(|row| !row.is_deleted())
    }

    /// Every non-deleted issue that may belong to `slug` via label, `spec_id`, or `openspec_change`.
    pub(crate) fn change_candidates(&self, slug: &str) -> impl Iterator<Item = &IssueRow> {
        self.by_change
            .get(slug)
            .into_iter()
            .flatten()
            .chain(self.by_unlabelled_change.get(slug).into_iter().flatten())
            .map(|index| self.rows[*index].as_ref())
            .filter(|row| !row.is_deleted())
    }

    /// Issues whose title resembles this one, closest first, with a score from 0 to 1.
    /// Without deleted issues and the records of tools.
    pub fn similar_titles(&self, title: &str) -> Vec<(&IssueRow, f32)> {
        let titles = self.titles.get_or_init(|| {
            TitleIndex::new(self.rows().map(|row| {
                let is_issue = !row.is_deleted() && !row.task.is_system;
                if is_issue {
                    row.task.title.as_str()
                } else {
                    ""
                }
            }))
        });
        let matches = titles.similar(title);
        let row = |found: Match| (self.rows[found.title].as_ref(), found.score);
        matches.into_iter().map(row).collect()
    }

    pub(super) fn same_rows(&self, other: &Self) -> bool {
        self.rows.len() == other.rows.len()
            && self
                .rows
                .iter()
                .zip(&other.rows)
                .all(|(a, b)| Arc::ptr_eq(a, b) || a.same_as(b))
    }

    /// Whether every change to these issues shows up in the Dolt history.
    pub(super) fn is_fully_committed(&self) -> bool {
        self.rows.iter().all(|row| row.committed)
    }

    /// The snapshot after `records`, or `None` when they cannot be applied reliably and
    /// everything has to be read again. Applying a record twice changes nothing.
    pub(crate) fn with_records(&self, records: &[JournalRecord]) -> Option<Self> {
        let mut changed: HashMap<&str, Option<IssueRow>> = HashMap::new();
        for record in records {
            let id = record.issue_id.as_str();
            if id.is_empty() {
                return None;
            }
            if record.op == "delete" {
                changed.insert(id, None);
                continue;
            }
            // `issue` is the state after the change, but without its edges, parent, or counts.
            let mut row = IssueRow::from_value(record.issue.as_ref().filter(|v| v.is_object())?);
            if row.task.id != id {
                return None;
            }
            let before = match changed.get(id) {
                Some(row) => row.as_ref(),
                None => self.get(id),
            };
            if row.links.is_empty() {
                row.links = before.map(|row| row.links.clone()).unwrap_or_default();
            }
            row.parent = row
                .parent
                .or_else(|| before.and_then(|row| row.parent.clone()));
            row.comments = before.map_or(Some(0), |row| row.comments);
            if let Some(before) = before {
                row.comments_before = before.comments_before;
                row.new_comments.clone_from(&before.new_comments);
            }
            match record.op.as_str() {
                "create" | "update" | "close" => {}
                "comment" => {
                    row.comments = None;
                    let id = record
                        .comment
                        .as_ref()
                        .map_or("", |c| c["id"].as_str().unwrap_or(""));
                    if !row.new_comments.iter().any(|known| known == id) {
                        row.new_comments.push(id.to_owned());
                    }
                }
                "dep_add" | "dep_remove" => {
                    let dep = record.dep.as_ref()?;
                    let target = dep["target"]
                        .as_str()
                        .or_else(|| dep["depends_on_id"].as_str())?;
                    row.links.retain(|link| link.target != target);
                    if record.op == "dep_add" {
                        let kind = dep["kind"].as_str().or_else(|| dep["type"].as_str())?;
                        row.links.push(Link {
                            target: target.to_owned(),
                            kind: kind.to_owned(),
                        });
                        row.links.sort();
                        if kind == "parent-child" {
                            row.parent = Some(target.to_owned());
                        }
                    } else if row.parent.as_deref() == Some(target) {
                        row.parent = row
                            .links
                            .iter()
                            .find(|link| link.kind == "parent-child")
                            .map(|link| link.target.clone());
                    }
                }
                _ => return None,
            }
            changed.insert(id, Some(row));
        }
        let ids: HashSet<&str> = changed.keys().copied().collect();
        let rows = self
            .rows
            .iter()
            .filter(|row| !ids.contains(row.task.id.as_str()))
            .cloned()
            .chain(changed.into_values().flatten().map(Arc::new))
            .collect();
        Some(Self::build(rows))
    }
}

#[cfg(test)]
#[path = "snapshot_tests.rs"]
mod tests;

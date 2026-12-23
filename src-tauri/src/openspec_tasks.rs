//! Which `tasks.md` line belongs to which Beads issue, and what follows from it.
//!
//! OpenSpec owns the text and numbers of tasks, Beads owns their state. An issue
//! is linked by the text its task had at import, kept as a hash in `spec_id`:
//!
//! ```text
//! openspec/changes/add-greeting/tasks.md#1.2~bf463774
//! ```
//!
//! A number is never enough: inserting a task renumbers all that follow. What
//! cannot be decided is reported as a [`TaskDifference`] and left alone.
use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::commands::read::{issue_labels, string_field};

// ── tasks.md ──────────────────────────────────────────────────────────────────

/// A numbered checkbox line: `- [ ] 1.2 Text`.
#[derive(Debug, Clone, PartialEq)]
pub struct Task<'a> {
    /// Counted from 1.
    pub line: u32,
    /// Offset in the file of the character between the brackets, always one byte.
    marker: usize,
    pub checked: bool,
    pub number: &'a str,
    /// Without the number, runs of white space read as one space.
    pub text: String,
    /// Number and text as written.
    title: &'a str,
}

/// Read the numbered checkboxes. Checkboxes without a number are not tasks here:
/// they are acceptance criteria or manual checks and are never imported.
pub fn parse_tasks(content: &str) -> Vec<Task<'_>> {
    let mut tasks = Vec::new();
    let mut start = 0;
    for (index, line) in content.split_inclusive('\n').enumerate() {
        let body = line.strip_prefix('\u{feff}').unwrap_or(line).trim_start();
        let marker = start + line.len() - body.len() + "- [".len();
        start += line.len();
        let (checked, title) = if let Some(title) = body.strip_prefix("- [ ] ") {
            (false, title.trim_end())
        } else if let Some(title) = body
            .strip_prefix("- [x] ")
            .or_else(|| body.strip_prefix("- [X] "))
        {
            (true, title.trim_end())
        } else {
            continue;
        };
        let (number, text) = title.split_once(' ').unwrap_or((title, ""));
        if is_task_number(number) {
            tasks.push(Task {
                line: u32::try_from(index + 1).unwrap_or(u32::MAX),
                marker,
                checked,
                number,
                text: collapse(text),
                title,
            });
        }
    }
    tasks
}

/// Tick the boxes at these offsets. Every other byte stays as it is.
pub fn tick(content: &str, markers: &[usize]) -> Vec<u8> {
    let mut bytes = content.as_bytes().to_vec();
    for &marker in markers {
        bytes[marker] = b'x';
    }
    bytes
}

// ── Safe file writing ─────────────────────────────────────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WriteOutcome {
    Written,
    ChangedSinceRead,
}

struct TempFileGuard(Option<PathBuf>);

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        if let Some(path) = self.0.take() {
            let _ = std::fs::remove_file(path);
        }
    }
}

/// Resolve `path` and verify that it stays inside `project_root`.
/// Returns `Ok(None)` when `path` does not exist at all.
pub fn resolve_inside_project(project_root: &Path, path: &Path) -> Result<Option<PathBuf>, String> {
    match std::fs::symlink_metadata(path) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("cannot inspect path: {error}")),
        Ok(_) => {}
    }
    let root = std::fs::canonicalize(project_root)
        .map_err(|error| format!("cannot resolve project directory: {error}"))?;
    let resolved =
        std::fs::canonicalize(path).map_err(|error| format!("cannot resolve path: {error}"))?;
    if !resolved.starts_with(&root) {
        return Err("refuses to follow symlink outside project directory".into());
    }
    let parent = resolved
        .parent()
        .ok_or_else(|| "path has no parent directory".to_string())?;
    if !parent.starts_with(&root) {
        return Err("refuses to follow symlink outside project directory".into());
    }
    if !resolved.is_file() {
        return Err("path is not a regular file".into());
    }
    Ok(Some(resolved))
}

/// Replace `path` with `updated` only if it stays inside `project_root` and its
/// current bytes still match `expected`. Writes through a unique temp file in
/// the same directory before renaming into place.
pub fn replace_if_unchanged(
    project_root: &Path,
    path: &Path,
    expected: &[u8],
    updated: &[u8],
) -> Result<WriteOutcome, String> {
    static WRITE_LOCK: Mutex<()> = Mutex::new(());
    static TEMP_SEQ: AtomicU64 = AtomicU64::new(0);

    let _guard = WRITE_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    let resolved = resolve_inside_project(project_root, path)?
        .ok_or_else(|| "file no longer exists".to_string())?;
    let current = std::fs::read(&resolved).map_err(|error| format!("read failed: {error}"))?;
    if current != expected {
        return Ok(WriteOutcome::ChangedSinceRead);
    }

    let parent = resolved
        .parent()
        .ok_or_else(|| "path has no parent directory".to_string())?;
    let stem = resolved
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("tasks.md");
    let pid = std::process::id();
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();

    let mut created = None;
    for _ in 0..32 {
        let seq = TEMP_SEQ.fetch_add(1, Ordering::Relaxed);
        let candidate = parent.join(format!(".{stem}.{pid}.{nanos}.{seq}.tmp"));
        match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(file) => {
                created = Some((candidate, file));
                break;
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(format!("temp file create failed: {error}")),
        }
    }
    let (tmp_path, mut file) = created
        .ok_or_else(|| "temp file create failed: could not allocate unique name".to_string())?;
    let mut cleanup = TempFileGuard(Some(tmp_path.clone()));

    #[cfg(unix)]
    if let Ok(meta) = std::fs::metadata(&resolved) {
        let _ = file.set_permissions(meta.permissions());
    }
    file.write_all(updated)
        .map_err(|error| format!("write failed: {error}"))?;
    file.flush()
        .map_err(|error| format!("flush failed: {error}"))?;
    drop(file);

    // Re-check right before renaming to narrow any concurrent edit or symlink swap.
    let rechecked = resolve_inside_project(project_root, path)?
        .ok_or_else(|| "file no longer exists".to_string())?;
    if rechecked != resolved {
        return Ok(WriteOutcome::ChangedSinceRead);
    }
    let current = std::fs::read(&rechecked).map_err(|error| format!("read failed: {error}"))?;
    if current != expected {
        return Ok(WriteOutcome::ChangedSinceRead);
    }

    std::fs::rename(&tmp_path, &rechecked).map_err(|error| format!("rename failed: {error}"))?;
    cleanup.0 = None;
    Ok(WriteOutcome::Written)
}

/// `1.2` or `1.2.3`, but not `1`, `1.` or `.1`.
fn is_task_number(text: &str) -> bool {
    text.contains('.')
        && text
            .split('.')
            .all(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()))
}

fn collapse(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Split `1.2 Text`, `1.2: Text`, `1.2. Text` or `1.2) Text`.
fn split_number(title: &str) -> (Option<&str>, &str) {
    let title = title.trim();
    let (first, rest) = title.split_once(char::is_whitespace).unwrap_or((title, ""));
    let number = first.strip_suffix([':', '.', ')']).unwrap_or(first);
    if is_task_number(number) {
        (Some(number), rest.trim_start())
    } else {
        (None, title)
    }
}

// ── Beads ─────────────────────────────────────────────────────────────────────

fn text_hash(text: &str) -> String {
    Sha256::digest(collapse(text).as_bytes())[..4]
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// The link from an issue to its task.
pub fn spec_id(change: &str, number: &str, text: &str) -> String {
    format!(
        "openspec/changes/{change}/tasks.md#{number}~{}",
        text_hash(text)
    )
}

/// Change, number and text hash of a `spec_id` that points at a task.
fn parse_spec_id(spec_id: &str) -> Option<(&str, &str, Option<&str>)> {
    let (change, anchor) = spec_id
        .strip_prefix("openspec/changes/")?
        .split_once("/tasks.md#")?;
    let (number, hash) = match anchor.split_once('~') {
        Some((number, hash)) => (number, Some(hash)),
        None => (anchor, None),
    };
    is_task_number(number).then_some((change, number, hash))
}

/// What an issue says about the task it was made from.
#[derive(Debug, Clone)]
pub struct Bead {
    id: String,
    closed: bool,
    number: Option<String>,
    hash: Option<String>,
    /// Texts the task may have, best evidence first.
    texts: Vec<String>,
}

/// Sort the issues by the OpenSpec change they belong to. Deleted issues and the
/// epics that hold a change together are left out.
pub fn beads_by_change(issues: &[Value]) -> HashMap<String, Vec<Bead>> {
    let mut changes: HashMap<String, Vec<Bead>> = HashMap::new();
    for issue in issues.iter().filter(|issue| issue["status"] != "deleted") {
        let link = issue["spec_id"].as_str().and_then(parse_spec_id);
        let reference = issue["metadata"]["task_ref"]
            .as_str()
            .filter(|reference| is_task_number(reference));
        let is_parent = issue["issue_type"] == "epic"
            || (issue["issue_type"] == "feature" && link.is_none() && reference.is_none());
        if is_parent {
            continue;
        }
        let names = match link {
            Some((change, ..)) => vec![change.to_owned()],
            None => changes_named_by(issue),
        };
        let (title_number, title_text) = split_number(issue["title"].as_str().unwrap_or(""));
        for change in names {
            let mut texts = quoted_task(issue, &change);
            texts.push(collapse(title_text));
            let bead = Bead {
                id: string_field(issue, "id"),
                closed: issue["status"] == "closed",
                number: link
                    .map(|(_, number, _)| number)
                    .or(reference)
                    .or(title_number)
                    .map(str::to_owned),
                hash: link.and_then(|(.., hash)| hash).map(str::to_owned),
                texts,
            };
            changes.entry(change).or_default().push(bead);
        }
    }
    changes
}

/// The changes of an issue without a task link in `spec_id`.
fn changes_named_by(issue: &Value) -> Vec<String> {
    let labels: Vec<String> = issue_labels(issue)
        .iter()
        .filter_map(|label| label.strip_prefix("openspec:"))
        .filter(|change| !change.is_empty())
        .map(str::to_owned)
        .collect();
    if labels.is_empty() {
        let change = string_field(&issue["metadata"], "openspec_change");
        return (!change.is_empty()).then_some(change).into_iter().collect();
    }
    labels
}

/// Sort the issues in an [`IssueSnapshot`] by the OpenSpec change they belong to.
/// Matches [`beads_by_change`] without needing raw JSON rows.
pub fn beads_by_change_from_snapshot(
    snapshot: &crate::bd::snapshot::IssueSnapshot,
) -> HashMap<String, Vec<Bead>> {
    let mut changes: HashMap<String, Vec<Bead>> = HashMap::new();
    for row in snapshot.rows().filter(|row| !row.is_deleted()) {
        let link = row.spec_id.as_deref().and_then(parse_spec_id);
        let reference = row
            .task_ref
            .as_deref()
            .filter(|reference| is_task_number(reference));
        let is_parent = row.task.task_type == "epic"
            || (row.task.task_type == "feature" && link.is_none() && reference.is_none());
        if is_parent {
            continue;
        }
        let names = match link {
            Some((change, ..)) => vec![change.to_owned()],
            None => {
                let labels: Vec<String> = row.change_slugs().map(str::to_owned).collect();
                if labels.is_empty() {
                    row.openspec_change
                        .as_deref()
                        .filter(|s| !s.is_empty())
                        .map(str::to_owned)
                        .into_iter()
                        .collect()
                } else {
                    labels
                }
            }
        };
        let (title_number, title_text) = split_number(&row.task.title);
        for change in names {
            let mut texts = quoted_task_line(row.description_first_line.as_deref(), &change);
            texts.push(collapse(title_text));
            let bead = Bead {
                id: row.task.id.clone(),
                closed: row.task.status == "closed",
                number: link
                    .map(|(_, number, _)| number)
                    .or(reference)
                    .or(title_number)
                    .map(str::to_owned),
                hash: link.and_then(|(.., hash)| hash).map(str::to_owned),
                texts,
            };
            changes.entry(change).or_default().push(bead);
        }
    }
    changes
}

/// The openspec-beads-import skill shortens titles, but its descriptions start with
/// `openspec/changes/<change>/tasks.md §1.2. <the whole task>`, often with a full
/// stop added at the end.
fn quoted_task(issue: &Value, change: &str) -> Vec<String> {
    let first_line = issue["description"]
        .as_str()
        .and_then(|description| description.trim_start().lines().next());
    quoted_task_line(first_line, change)
}

fn quoted_task_line(first_line: Option<&str>, change: &str) -> Vec<String> {
    let quoted = first_line
        .and_then(|line| line.strip_prefix("openspec/changes/"))
        .and_then(|line| line.strip_prefix(change))
        .and_then(|line| line.strip_prefix("/tasks.md §"))
        .map(split_number);
    let Some((Some(_), text)) = quoted else {
        return Vec::new();
    };
    let text = collapse(text);
    let bare = text.strip_suffix('.').map(str::to_owned);
    std::iter::once(text).chain(bare).collect()
}

// ── Linking ───────────────────────────────────────────────────────────────────

/// Positions in the task and bead lists given to [`link`].
#[derive(Default)]
struct Links {
    /// The beads of each task.
    of_task: Vec<Vec<usize>>,
    /// Tasks with the same text whose beads cannot be told apart.
    unclear: Vec<Group>,
    /// A bead has the task's number but another text.
    changed: Vec<Group>,
    /// Beads whose task is not in the file.
    gone: Vec<usize>,
    /// Beads that never had a task, such as follow-up bugs.
    other: usize,
}

struct Group {
    tasks: Vec<usize>,
    beads: Vec<usize>,
}

fn link(tasks: &[Task], beads: &[Bead]) -> Links {
    let mut by_text: HashMap<&str, Vec<usize>> = HashMap::new();
    for (index, task) in tasks.iter().enumerate() {
        by_text.entry(&task.text).or_default().push(index);
    }
    let by_hash: HashMap<String, &str> = by_text
        .keys()
        .map(|text| (text_hash(text), *text))
        .collect();

    let mut links = Links {
        of_task: vec![Vec::new(); tasks.len()],
        ..Links::default()
    };
    // Keyed by the first task, so that results follow the order of the file.
    let mut groups: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    let mut loose = Vec::new();
    for (index, bead) in beads.iter().enumerate() {
        let linked = bead
            .hash
            .as_ref()
            .and_then(|hash| by_hash.get(hash).copied());
        let text = linked.or_else(|| {
            bead.texts
                .iter()
                .map(String::as_str)
                .find(|text| by_text.contains_key(text))
        });
        match text {
            Some(text) => groups.entry(by_text[text][0]).or_default().push(index),
            None => loose.push(index),
        }
    }

    for (first, members) in groups {
        let same_text = &by_text[tasks[first].text.as_str()];
        if let [task] = same_text[..] {
            links.of_task[task] = members;
        } else if numbers_fit(tasks, same_text, beads, &members) {
            for bead in members {
                let number = beads[bead].number.as_deref();
                if let Some(&task) = same_text
                    .iter()
                    .find(|&&task| Some(tasks[task].number) == number)
                {
                    links.of_task[task].push(bead);
                }
            }
        } else {
            links.unclear.push(Group {
                tasks: same_text.clone(),
                beads: members,
            });
        }
    }

    let taken: HashSet<usize> = links
        .unclear
        .iter()
        .flat_map(|group| group.tasks.iter().copied())
        .collect();
    let mut free: HashMap<&str, usize> = HashMap::new();
    for (index, task) in tasks.iter().enumerate() {
        if links.of_task[index].is_empty() && !taken.contains(&index) {
            free.entry(task.number).or_insert(index);
        }
    }
    let mut changed: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    for index in loose {
        match beads[index].number.as_deref() {
            None => links.other += 1,
            Some(number) => match free.get(number) {
                Some(&task) => changed.entry(task).or_default().push(index),
                None => links.gone.push(index),
            },
        }
    }
    links.changed = changed
        .into_iter()
        .map(|(task, beads)| Group {
            tasks: vec![task],
            beads,
        })
        .collect();
    links
}

/// Whether numbers may tell tasks with the same text apart. They may not once the
/// tasks were renumbered: then a number is missing, or an open task has no bead.
fn numbers_fit(tasks: &[Task], same_text: &[usize], beads: &[Bead], members: &[usize]) -> bool {
    let lines: HashSet<&str> = same_text.iter().map(|&task| tasks[task].number).collect();
    let linked: HashSet<&str> = members
        .iter()
        .map(|&bead| beads[bead].number.as_deref().unwrap_or(""))
        .collect();
    lines.len() == same_text.len()
        && linked.is_subset(&lines)
        && same_text
            .iter()
            .all(|&task| tasks[task].checked || linked.contains(tasks[task].number))
}

// ── Differences ───────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum DifferenceKind {
    /// The box is ticked, but an issue of the task is not closed.
    TickedButOpen,
    /// An issue has the number of this task, but the text of the two differs.
    TextChanged,
    /// The task of this issue is no longer in `tasks.md`.
    NotInTasks,
    /// Several tasks or issues fit, or the issues of one task disagree.
    Unclear,
}

/// Something `tasks.md` and Beads do not agree on, which only a person can settle.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct TaskDifference {
    pub change: String,
    pub kind: DifferenceKind,
    /// Line in `tasks.md`, counted from 1.
    pub line: Option<u32>,
    /// Number and text of the task.
    pub task: Option<String>,
    pub issue_ids: Vec<String>,
}

fn difference(
    change: &str,
    kind: DifferenceKind,
    task: Option<&Task>,
    beads: impl Iterator<Item = impl AsRef<str>>,
) -> TaskDifference {
    let mut issue_ids: Vec<String> = beads.map(|id| id.as_ref().to_owned()).collect();
    issue_ids.sort();
    TaskDifference {
        change: change.to_owned(),
        kind,
        line: task.map(|task| task.line),
        task: task.map(|task| task.title.to_owned()),
        issue_ids,
    }
}

fn group_differences(
    change: &str,
    kind: DifferenceKind,
    group: &Group,
    tasks: &[Task],
    beads: &[Bead],
) -> Vec<TaskDifference> {
    group
        .tasks
        .iter()
        .map(|&task| {
            let ids = group.beads.iter().map(|&bead| &beads[bead].id);
            difference(change, kind, Some(&tasks[task]), ids)
        })
        .collect()
}

// ── Sync ──────────────────────────────────────────────────────────────────────

#[derive(Debug, Default)]
pub struct SyncPlan {
    /// Offsets for [`tick`].
    pub ticks: Vec<usize>,
    pub already_correct: u32,
    /// Issues of the change that belong to no task.
    pub unmatched: u32,
    pub differences: Vec<TaskDifference>,
}

/// Tick the tasks whose issues are all closed. Nothing is ever unticked: a tick
/// that Beads does not confirm was set by a person or an agent.
pub fn plan_sync(change: &str, tasks: &[Task], beads: &[Bead]) -> SyncPlan {
    let links = link(tasks, beads);
    let mut plan = SyncPlan::default();
    let mut linked = 0;
    for (task, members) in tasks.iter().zip(&links.of_task) {
        if members.is_empty() {
            continue;
        }
        linked += members.len();
        let open: Vec<&str> = members
            .iter()
            .filter(|&&bead| !beads[bead].closed)
            .map(|&bead| beads[bead].id.as_str())
            .collect();
        let task_with = |kind, ids: Vec<&str>| difference(change, kind, Some(task), ids.iter());
        if task.checked && !open.is_empty() {
            plan.differences
                .push(task_with(DifferenceKind::TickedButOpen, open));
        } else if task.checked || open.len() == members.len() {
            plan.already_correct += 1;
        } else if open.is_empty() {
            plan.ticks.push(task.marker);
        } else {
            let all = members.iter().map(|&bead| beads[bead].id.as_str());
            plan.differences
                .push(task_with(DifferenceKind::Unclear, all.collect()));
        }
    }
    for group in &links.unclear {
        let kind = DifferenceKind::Unclear;
        plan.differences
            .extend(group_differences(change, kind, group, tasks, beads));
    }
    for group in &links.changed {
        let kind = DifferenceKind::TextChanged;
        plan.differences
            .extend(group_differences(change, kind, group, tasks, beads));
    }
    plan.differences.sort_by_key(|difference| difference.line);
    for &bead in &links.gone {
        let id = std::iter::once(&beads[bead].id);
        plan.differences
            .push(difference(change, DifferenceKind::NotInTasks, None, id));
    }
    plan.unmatched = u32::try_from(beads.len() - linked).unwrap_or(u32::MAX);
    plan
}

// ── Import ────────────────────────────────────────────────────────────────────

#[derive(Debug, PartialEq)]
pub struct NewTask {
    pub number: String,
    pub title: String,
    pub spec_id: String,
}

#[derive(Debug, PartialEq)]
pub struct ImportEpic {
    pub id: String,
    pub closed: bool,
}

#[derive(Debug, Default)]
pub struct ImportPlan {
    /// The parent an earlier import made.
    pub epic: Option<ImportEpic>,
    pub create: Vec<NewTask>,
    /// Open tasks that an existing issue may already stand for.
    pub held: Vec<TaskDifference>,
}

/// Decide which open tasks still need an issue. `issues` must include closed ones.
pub fn plan_import(change: &str, tasks: &[Task], issues: &[Value]) -> ImportPlan {
    let beads = beads_by_change(issues).remove(change).unwrap_or_default();
    let links = link(tasks, &beads);
    let mut plan = ImportPlan {
        epic: import_epic(change, issues),
        ..ImportPlan::default()
    };
    // Once tasks were renumbered, a number no longer shows which of two equal
    // texts is the new one.
    let renumbered = tasks.iter().zip(&links.of_task).any(|(task, members)| {
        members
            .iter()
            .any(|&bead| beads[bead].number.as_deref() != Some(task.number))
    });
    let mut covered: HashSet<usize> = HashSet::new();
    let mut doubtful: HashMap<usize, TaskDifference> = HashMap::new();
    for group in &links.unclear {
        let numbers: HashSet<&str> = group
            .beads
            .iter()
            .map(|&bead| beads[bead].number.as_deref().unwrap_or(""))
            .collect();
        let numbered = group
            .tasks
            .iter()
            .copied()
            .filter(|&task| numbers.contains(tasks[task].number));
        // If every bead still finds its number, the other tasks were added.
        if !renumbered && numbered.clone().count() == numbers.len() {
            covered.extend(numbered);
        } else {
            let kind = DifferenceKind::Unclear;
            let differences = group_differences(change, kind, group, tasks, &beads);
            doubtful.extend(group.tasks.iter().copied().zip(differences));
        }
    }
    for group in &links.changed {
        let kind = DifferenceKind::TextChanged;
        let differences = group_differences(change, kind, group, tasks, &beads);
        doubtful.extend(group.tasks.iter().copied().zip(differences));
    }
    for (index, task) in tasks.iter().enumerate() {
        if task.checked || covered.contains(&index) || !links.of_task[index].is_empty() {
            continue;
        }
        if let Some(difference) = doubtful.remove(&index) {
            plan.held.push(difference);
        } else {
            plan.create.push(NewTask {
                number: task.number.to_owned(),
                title: task.title.to_owned(),
                spec_id: spec_id(change, task.number, &task.text),
            });
        }
    }
    plan
}

fn import_epic(change: &str, issues: &[Value]) -> Option<ImportEpic> {
    let title = format!("OpenSpec: {change}");
    let label = format!("openspec:{change}");
    issues
        .iter()
        .filter(|issue| {
            issue["status"] != "deleted"
                && issue_labels(issue).contains(&label)
                && (issue["issue_type"] == "epic"
                    || (issue["issue_type"] == "feature" && issue["title"] == title.as_str()))
        })
        .min_by_key(|issue| {
            (
                issue["title"] != title.as_str(),
                issue["status"] == "closed",
                string_field(issue, "created_at"),
                string_field(issue, "id"),
            )
        })
        .map(|issue| ImportEpic {
            id: string_field(issue, "id"),
            closed: issue["status"] == "closed",
        })
}

#[cfg(all(test, unix))]
mod real_tools_tests;
#[cfg(test)]
mod tests;

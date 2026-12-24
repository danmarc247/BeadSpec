//! What an import of a change into Beads creates and changes. Nothing here reads or writes:
//! the plan is shown first, and the import runs only what was chosen from it.
use super::*;
use regex::Regex;
use serde_json::json;
use std::sync::LazyLock;

/// The longest title bd accepts, in bytes.
const MAX_TITLE: usize = 500;

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ImportTaskState {
    /// There is no issue yet.
    New,
    /// The task has at least one issue.
    Linked,
    /// The task has an issue, whose title has the number the task had before.
    Renumbered,
    /// An issue has the number of this task, but another text.
    Rewritten,
    /// Several tasks and issues have the same text, and the numbers do not tell them apart.
    Unclear,
    /// Ticked in `tasks.md`, without an issue. Finished work is not imported.
    Done,
}

/// An issue that exists already.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ImportIssue {
    pub id: String,
    pub title: String,
    pub status: String,
    pub labels: Vec<String>,
    /// Issues that have to be closed first.
    pub waits_for: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ImportTask {
    /// The file of the task, from the change folder.
    pub file: String,
    /// Line in the task files, counted from 1. Names the task in [`ImportChoices`].
    pub line: u32,
    pub number: String,
    pub text: String,
    /// The heading above the task.
    pub section: Option<String>,
    /// Ticked in `tasks.md`.
    pub done: bool,
    pub state: ImportTaskState,
    pub issues: Vec<ImportIssue>,
    /// The title that brings the issue in line with the task. Only for one open issue that differs.
    pub new_title: Option<String>,
    /// Lines of the tasks that the text names as coming first, such as "(after 1.2)".
    pub after: Vec<u32>,
}

/// What an import would do, and what is there already.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ImportPreview {
    /// The epic an earlier import made.
    pub epic: Option<ImportIssue>,
    pub epic_title: String,
    /// Labels of every new issue.
    pub labels: Vec<String>,
    pub tasks: Vec<ImportTask>,
    /// Issues whose task is no longer in `tasks.md`.
    pub removed: Vec<ImportIssue>,
    /// Issues of the change that never had a task, such as follow-ups.
    pub other: Vec<ImportIssue>,
    /// Identifies the tasks and issues this preview is about.
    pub fingerprint: String,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct NewTaskIssue {
    /// Line of the task.
    pub line: u32,
    /// Lines of the tasks that have to be finished first.
    pub after: Vec<u32>,
}

impl ImportPreview {
    /// An issue for each new task, in the order that the texts name.
    pub fn default_choices(&self) -> ImportChoices {
        let new = self
            .tasks
            .iter()
            .filter(|task| task.state == ImportTaskState::New);
        ImportChoices {
            fingerprint: self.fingerprint.clone(),
            create: new
                .map(|task| NewTaskIssue {
                    line: task.line,
                    after: task.after.clone(),
                })
                .collect(),
            rename: Vec::new(),
        }
    }
}

/// What the user chose from an [`ImportPreview`].
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ImportChoices {
    pub fingerprint: String,
    pub create: Vec<NewTaskIssue>,
    /// Issues that get the number and text of their task.
    pub rename: Vec<String>,
}

#[derive(Debug, PartialEq)]
pub struct Rename {
    pub id: String,
    pub title: String,
    pub spec_id: String,
}

impl ImportIssue {
    fn of(issue: &Value) -> Self {
        let edges = issue["dependencies"].as_array().into_iter().flatten();
        Self {
            id: string_field(issue, "id"),
            title: string_field(issue, "title"),
            status: string_field(issue, "status"),
            labels: issue_labels(issue),
            waits_for: edges
                .filter(|edge| edge["type"] == "blocks")
                .map(|edge| string_field(edge, "depends_on_id"))
                .collect(),
        }
    }
    fn is_open(&self) -> bool {
        self.status != "closed"
    }
}

impl ImportTask {
    fn title(&self) -> String {
        shorten(format!("{} {}", self.number, self.text))
    }
    /// The issue of a rewritten task may stand for something else, so another one is possible.
    fn can_be_created(&self) -> bool {
        !self.done
            && matches!(
                self.state,
                ImportTaskState::New | ImportTaskState::Rewritten
            )
    }
    /// The issues that others can wait for.
    fn open_issues(&self) -> impl Iterator<Item = &ImportIssue> {
        let known = self.state != ImportTaskState::Unclear;
        self.issues
            .iter()
            .filter(move |issue| known && issue.is_open())
    }
}

fn shorten(title: String) -> String {
    if title.len() <= MAX_TITLE {
        return title;
    }
    let end = title.floor_char_boundary(MAX_TITLE - '…'.len_utf8());
    format!("{}…", &title[..end])
}

/// Compare the tasks of a change with its issues. `issues` must include closed ones.
pub fn plan_import(change: &str, files: &TaskText, issues: &[Value]) -> ImportPreview {
    let content = files.text.as_str();
    let tasks = parse_tasks(content);
    let beads = beads_by_change(issues).remove(change).unwrap_or_default();
    let links = link(&tasks, &beads);
    let rows: HashMap<&str, &Value> = issues
        .iter()
        .filter_map(|issue| Some((issue["id"].as_str()?, issue)))
        .collect();
    let issue = |&bead: &usize| ImportIssue::of(rows[beads[bead].id.as_str()]);

    // Once tasks were renumbered, a number no longer shows which of two equal texts is the new one.
    let renumbered = tasks.iter().zip(&links.of_task).any(|(task, members)| {
        members
            .iter()
            .any(|&bead| beads[bead].number.as_deref() != Some(task.number))
    });
    let mut found: HashMap<usize, (ImportTaskState, Vec<usize>)> = HashMap::new();
    for group in &links.unclear {
        let number = |bead: usize| beads[bead].number.as_deref().unwrap_or("");
        let numbers: HashSet<&str> = group.beads.iter().map(|&bead| number(bead)).collect();
        let numbered = group
            .tasks
            .iter()
            .filter(|&&task| numbers.contains(tasks[task].number));
        // If every bead still finds its number, the other tasks were added.
        if !renumbered && numbered.clone().count() == numbers.len() {
            for &task in numbered {
                let of_task = |bead: &usize| number(*bead) == tasks[task].number;
                let members = group.beads.iter().copied().filter(of_task).collect();
                found.insert(task, (ImportTaskState::Linked, members));
            }
        } else {
            for &task in &group.tasks {
                found.insert(task, (ImportTaskState::Unclear, group.beads.clone()));
            }
        }
    }
    for group in &links.changed {
        for &task in &group.tasks {
            found.insert(task, (ImportTaskState::Rewritten, group.beads.clone()));
        }
    }

    let sections = sections(content);
    let mut planned: Vec<ImportTask> = Vec::with_capacity(tasks.len());
    for (index, task) in tasks.iter().enumerate() {
        let (state, members) = match (&links.of_task[index][..], found.remove(&index)) {
            ([], Some(found)) => found,
            ([], None) if task.checked => (ImportTaskState::Done, Vec::new()),
            ([], None) => (ImportTaskState::New, Vec::new()),
            (members, _) => {
                let moved = matches!(members, [bead]
                    if beads[*bead].number.as_deref().is_some_and(|number| number != task.number));
                let state = if moved {
                    ImportTaskState::Renumbered
                } else {
                    ImportTaskState::Linked
                };
                (state, members.to_vec())
            }
        };
        let mut row = ImportTask {
            file: files.place(task.line).0.to_owned(),
            line: task.line,
            number: task.number.to_owned(),
            text: task.text.clone(),
            section: sections
                .iter()
                .rev()
                .find(|(line, _)| *line < task.line)
                .map(|(_, title)| title.clone()),
            done: task.checked,
            state,
            issues: members.iter().map(issue).collect(),
            new_title: None,
            after: Vec::new(),
        };
        // A closed issue under a new text would mark work as finished that nobody has done.
        if let [issue] = &row.issues[..] {
            if issue.is_open() {
                row.new_title = match state {
                    ImportTaskState::Rewritten => Some(row.title()),
                    // The text may have been shortened on purpose, so only the number changes.
                    ImportTaskState::Renumbered => match split_number(&issue.title) {
                        (Some(_), text) => Some(shorten(format!("{} {text}", task.number))),
                        (None, _) => None,
                    },
                    _ => None,
                };
            }
        }
        planned.push(row);
    }
    suggest_order(&mut planned);

    ImportPreview {
        epic: import_epic(change, issues).map(ImportIssue::of),
        epic_title: epic_title(change),
        labels: vec![format!("openspec:{change}")],
        tasks: planned,
        removed: links.gone.iter().map(issue).collect(),
        other: links.other.iter().map(issue).collect(),
        fingerprint: fingerprint(content, issues),
    }
}

/// The second-level headings, with their lines.
fn sections(content: &str) -> Vec<(u32, String)> {
    let heading = |(index, line): (usize, &str)| {
        let title = line.strip_prefix("## ")?.trim();
        Some((u32::try_from(index + 1).ok()?, title.to_owned()))
    };
    content.lines().enumerate().filter_map(heading).collect()
}

fn fingerprint(content: &str, issues: &[Value]) -> String {
    let mut rows: Vec<String> = issues
        .iter()
        .map(|issue| {
            json!([
                issue["id"],
                issue["title"],
                issue["status"],
                issue["issue_type"],
                issue["spec_id"],
                issue_labels(issue)
            ])
            .to_string()
        })
        .collect();
    rows.sort_unstable();
    Sha256::digest(json!([content, rows]).to_string().as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

// ── Order ─────────────────────────────────────────────────────────────────────

static NAMES_FIRST: LazyLock<Regex> = LazyLock::new(|| {
    let next = r"(?:\s*,\s*(?:and\s+)?|\s*&\s*|\s+and\s+|\s+to\s+|\s*[-–]\s*)";
    let number = r"(?:tasks?\s+)?\d+(?:\.\d+)+";
    Regex::new(&format!(
        r"(?i)\b(?:after|depends on|depending on|needs|requires|blocked by|waits for|once)\s+({number}(?:{next}{number})*)"
    ))
    .expect("a valid expression")
});
static NUMBER: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\d+(?:\.\d+)+").expect("a valid expression"));

/// Positions of the tasks that a text says come first: "after 1.2, 1.3" or "needs 2.1-2.4".
fn named_first(text: &str, position: &HashMap<&str, usize>) -> Vec<usize> {
    let mut named = Vec::new();
    for list in NAMES_FIRST
        .captures_iter(text)
        .filter_map(|found| found.get(1))
    {
        let list = list.as_str();
        let mut last: Option<(usize, usize)> = None;
        for number in NUMBER.find_iter(list) {
            let Some(&task) = position.get(number.as_str()) else {
                last = None;
                continue;
            };
            let is_range = last.is_some_and(|(_, end)| {
                let between = list[end..number.start()].to_lowercase();
                between.contains(['-', '–']) || between.trim().starts_with("to")
            });
            match last {
                Some((from, _)) if is_range && from < task => named.extend(from + 1..=task),
                _ => named.push(task),
            }
            last = Some((task, number.end()));
        }
    }
    named.sort_unstable();
    named.dedup();
    named
}

/// Whether `from` waits for `target`, directly or through others.
fn waits_for(after: &HashMap<u32, Vec<u32>>, from: u32, target: u32) -> bool {
    let mut seen = HashSet::new();
    let mut next = vec![from];
    while let Some(line) = next.pop() {
        if line == target {
            return true;
        }
        if seen.insert(line) {
            next.extend(after.get(&line).into_iter().flatten());
        }
    }
    false
}

fn suggest_order(tasks: &mut [ImportTask]) {
    let mut position: HashMap<&str, usize> = HashMap::new();
    for (index, task) in tasks.iter().enumerate() {
        position.entry(&task.number).or_insert(index);
    }
    let mut after: HashMap<u32, Vec<u32>> = HashMap::new();
    for task in tasks.iter().filter(|task| task.can_be_created()) {
        for first in named_first(&task.text, &position) {
            let first = &tasks[first];
            let is_open = first.can_be_created() || first.open_issues().next().is_some();
            // Two texts that name each other cannot both be right. The first one counts.
            if is_open && !waits_for(&after, first.line, task.line) {
                after.entry(task.line).or_default().push(first.line);
            }
        }
    }
    for task in tasks {
        task.after = after.remove(&task.line).unwrap_or_default();
    }
}

// ── Choices ───────────────────────────────────────────────────────────────────

pub const EPIC_KEY: &str = "epic";

pub fn task_key(line: u32) -> String {
    format!("task-{line}")
}

/// The chosen issues as a plan for `bd create --graph`, or `None` when nothing is created.
pub fn graph_plan(
    change: &str,
    preview: &ImportPreview,
    choices: &ImportChoices,
) -> Result<Option<Value>, String> {
    if choices.create.is_empty() {
        return Ok(None);
    }
    let tasks: HashMap<u32, &ImportTask> =
        preview.tasks.iter().map(|task| (task.line, task)).collect();
    let mut after: HashMap<u32, Vec<u32>> = HashMap::new();
    for choice in &choices.create {
        let task = tasks.get(&choice.line);
        if !task.is_some_and(|task| task.can_be_created()) {
            return Err(format!("The task on line {} has an issue", choice.line));
        }
        if after.insert(choice.line, choice.after.clone()).is_some() {
            return Err(format!("The task on line {} was chosen twice", choice.line));
        }
    }

    let mut nodes = Vec::with_capacity(choices.create.len() + 1);
    let mut edges = Vec::new();
    if preview.epic.is_none() {
        nodes.push(json!({
            "key": EPIC_KEY, "title": preview.epic_title, "type": "epic", "priority": 2,
            "labels": preview.labels, "metadata": {"openspec_change": change, "local_key": "epic"},
        }));
    }
    for choice in &choices.create {
        let task = tasks[&choice.line];
        let key = task_key(task.line);
        let mut node = json!({
            "key": key, "title": task.title(), "type": "task", "priority": 2,
            "labels": preview.labels, "spec_id": spec_id(change, &task.file, &task.number, &task.text),
            "metadata": {
                "openspec_change": change, "task_ref": task.number,
                "local_key": format!("task-{}", task.number.replace('.', "-")),
            },
        });
        if format!("{} {}", task.number, task.text) != task.title() {
            node["description"] = json!(task.text);
        }
        match &preview.epic {
            Some(epic) => node["parent_id"] = json!(epic.id),
            None => node["parent_key"] = json!(EPIC_KEY),
        }
        nodes.push(node);

        let mut lines = choice.after.clone();
        lines.sort_unstable();
        lines.dedup();
        for line in lines {
            let first = tasks
                .get(&line)
                .ok_or_else(|| format!("There is no task on line {line}"))?;
            if after.contains_key(&line) {
                if waits_for(&after, line, task.line) {
                    return Err(format!(
                        "{} and {} would wait for each other",
                        task.number, first.number
                    ));
                }
                edges.push(json!({"from_key": key, "to_key": task_key(line), "type": "blocks"}));
                continue;
            }
            let mut open = first.open_issues().peekable();
            if open.peek().is_none() {
                return Err(format!(
                    "{} cannot wait for {}, which has no open issue",
                    task.number, first.number
                ));
            }
            edges.extend(
                open.map(|issue| json!({"from_key": key, "to_id": issue.id, "type": "blocks"})),
            );
        }
    }
    Ok(Some(json!({"nodes": nodes, "edges": edges})))
}

/// The new title and link of each issue that is brought in line with its task.
pub fn renames(
    change: &str,
    preview: &ImportPreview,
    choices: &ImportChoices,
) -> Result<Vec<Rename>, String> {
    let of_issue = |id: &String| {
        let task = preview.tasks.iter().find(|task| {
            task.issues.iter().any(|issue| issue.id == *id)
                && !choices.create.iter().any(|new| new.line == task.line)
        });
        let title = task.and_then(|task| task.new_title.clone().map(|title| (task, title)));
        let (task, title) = title.ok_or_else(|| format!("{id} cannot take over a task"))?;
        Ok(Rename {
            id: id.clone(),
            title,
            spec_id: spec_id(change, &task.file, &task.number, &task.text),
        })
    };
    choices.rename.iter().map(of_issue).collect()
}

fn epic_title(change: &str) -> String {
    format!("OpenSpec: {change}")
}

fn import_epic<'a>(change: &str, issues: &'a [Value]) -> Option<&'a Value> {
    let title = epic_title(change);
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
}

//! Changes to issues that can be checked and undone, one by one, and creating issues.
//!
//! Every change reads the issue first, writes only if it is still that version, and reads it
//! again: bd also reports success for changes it did not make. Labels, links and the parent do not
//! move an issue's revision, so for them the value itself is compared.

use crate::bd::api::{encode_segment, BeadsDataSource};
use crate::commands::external::is_valid_issue_id;
use crate::commands::issue_fields::{IssueField, MAX_TITLE};
use crate::commands::read::{issue_labels, TaskLink};
use crate::db::pool::ProjectRegistry;
use crate::needs_you::reminders::{Project, Reminders};
use crate::permissions::{require_write_for_source, require_write_state};
use crate::progress::parse_ts_ms;
use crate::settings::AppSettings;
use chrono::{DateTime, FixedOffset, Local, NaiveDate};
use serde_json::{json, Map, Value};
use std::collections::BTreeSet;
use std::sync::{Arc, Mutex};
use tauri::State;

/// How often an edit is sent again, because the issue changed in another place. Only bd's guard
/// refuses it then, so nothing was written.
const EDIT_TRIES: usize = 3;
/// bd keeps these links in both directions, with commands of their own.
const RELATES_TO: &str = "relates-to";

/// An issue belongs to a plan by the label `openspec:<name of the plan>`.
const PLAN_PREFIX: &str = "openspec:";
/// Says that the work rests, and names no plan.
const PAUSED_LABEL: &str = "openspec:paused";

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum IssueChange {
    Status {
        status: String,
    },
    Priority {
        priority: u8,
    },
    /// `None` takes the assignee away.
    Assignee {
        assignee: Option<String>,
    },
    AddLabel {
        label: String,
    },
    RemoveLabel {
        label: String,
    },
    /// Moves the issue to another plan, which is kept as a label. `None` takes it out of its plan.
    Plan {
        plan: Option<String>,
    },
    /// Gives up work that somebody started: open again, with no name on it. bd keeps an issue
    /// from everybody else for as long as it has a name.
    Release,
    /// `until` is a day in local time, as YYYY-MM-DD, or a moment, as an RFC 3339 timestamp.
    /// `None` brings the issue back now.
    PutOff {
        until: Option<String>,
    },
    /// `None` empties the field.
    Edit {
        field: IssueField,
        value: Option<String>,
    },
    AddLink {
        link: TaskLink,
    },
    RemoveLink {
        link: TaskLink,
    },
    /// `force` also closes an issue that is blocked, has open children or is held by somebody else.
    Close {
        reason: Option<String>,
        force: bool,
    },
}

/// Everything a change here can touch, and the version it was read at.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct IssueState {
    pub id: String,
    pub issue_type: String,
    pub status: String,
    pub priority: i32,
    pub assignee: Option<String>,
    pub labels: Vec<String>,
    pub defer_until: Option<String>,
    pub close_reason: Option<String>,
    /// `None` before bd 1.4, which has no guard against a write in between.
    pub revision: Option<String>,
    /// What this change is about: the value of the field for an edit, and for a link its kind,
    /// if there is one between the two issues.
    #[serde(default)]
    pub value: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
}

/// The issue as the person saw it when they chose the change.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct SeenIssue {
    pub id: String,
    pub status: String,
    pub priority: i32,
    pub assignee: Option<String>,
    /// For an edit: what was in the field.
    #[serde(default)]
    pub value: Option<String>,
    /// What else the choice was based on, if anything.
    #[serde(default)]
    pub shown: Option<Shown>,
}

/// Why the issue was shown to the person. A change only goes ahead while this still holds.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct Shown {
    /// It waits for an answer.
    pub is_question: bool,
    /// Its last change, where any change makes a difference.
    pub updated_at: Option<String>,
}

impl Shown {
    fn still_holds(&self, now: &IssueState) -> bool {
        (!self.is_question || now.has_label("human"))
            && (self.updated_at.is_none() || is_same_second(&self.updated_at, &now.updated_at))
    }
}

/// The sources differ in how many decimals they write.
fn is_same_second(a: &Option<String>, b: &Option<String>) -> bool {
    let second = |time: &Option<String>| {
        let ms = parse_ts_ms(time.as_deref()?)?;
        Some((ms / 1000.0).floor())
    };
    second(a).is_some_and(|a| second(b) == Some(a))
}

/// Everything that stands in the way of closing, because `force` overrides all of it at once.
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct CloseRefusal {
    pub blockers: Vec<String>,
    pub open_children: Vec<String>,
    pub held_by: Option<String>,
}

// A handful of these live at a time, so a box would only add noise.
#[allow(clippy::large_enum_variant)]
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ChangeOutcome {
    Changed {
        before: IssueState,
        after: IssueState,
    },
    /// It already was like that. Nothing was written, so there is nothing to undo.
    Unchanged,
    /// Somebody else changed it first. Nothing was written.
    Conflict { now: Option<IssueState> },
    Failed {
        error: String,
        refusal: Option<CloseRefusal>,
    },
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ChangeResult {
    pub id: String,
    pub outcome: ChangeOutcome,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum UndoOutcome {
    Undone {
        now: IssueState,
    },
    /// The issue is not as the change left it. Nothing was written.
    ChangedSince {
        now: Option<IssueState>,
    },
    Failed {
        error: String,
    },
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct NewIssue {
    pub title: String,
    pub description: Option<String>,
    pub issue_type: String,
    pub priority: u8,
    pub assignee: Option<String>,
    pub labels: Vec<String>,
    pub parent: Option<String>,
}

impl IssueState {
    fn of(issue: &Value) -> Self {
        let text = |key: &str| {
            let value = issue[key].as_str().filter(|value| !value.is_empty());
            value.map(str::to_owned)
        };
        Self {
            id: text("id").unwrap_or_default(),
            issue_type: text("issue_type").unwrap_or_else(|| "task".into()),
            status: text("status").unwrap_or_default(),
            priority: issue["priority"].as_i64().unwrap_or(2) as i32,
            assignee: text("assignee"),
            labels: issue_labels(issue),
            defer_until: text("defer_until"),
            close_reason: text("close_reason"),
            revision: match &issue["revision"] {
                Value::String(revision) => Some(revision.clone()),
                Value::Number(revision) => Some(revision.to_string()),
                _ => None,
            },
            value: None,
            updated_at: text("updated_at"),
        }
    }
    fn for_change(issue: &Value, change: &IssueChange) -> Self {
        let mut state = Self::of(issue);
        if let IssueChange::Edit { field, .. } = change {
            state.value = field.read(issue);
        }
        state
    }
    fn has_label(&self, label: &str) -> bool {
        self.labels.iter().any(|own| own == label)
    }
    fn plan_labels(&self) -> BTreeSet<&str> {
        let labels = self.labels.iter().map(String::as_str);
        labels
            .filter(|label| label.starts_with(PLAN_PREFIX) && *label != PAUSED_LABEL)
            .collect()
    }
    /// The undo of an action of a tool puts an issue back as it was, with its time, but bd gives
    /// it a new revision. A change that was made in the same second is not overwritten either:
    /// only the fields are written that are compared as well.
    fn is_version(&self, other: &Self) -> bool {
        self.revision == other.revision || is_same_second(&self.updated_at, &other.updated_at)
    }
    fn same_fields(&self, other: &Self) -> bool {
        self.status == other.status
            && self.priority == other.priority
            && self.assignee == other.assignee
            && self.defer_until == other.defer_until
    }
}

impl IssueChange {
    fn link(&self) -> Option<&TaskLink> {
        match self {
            Self::AddLink { link } | Self::RemoveLink { link } => Some(link),
            _ => None,
        }
    }

    fn check(&self, issues: &[&str], now: DateTime<FixedOffset>) -> Result<(), String> {
        issues.iter().try_for_each(|id| check_id(id))?;
        match self {
            Self::Edit { field, value } => issues
                .iter()
                .try_for_each(|id| field.check(id, value.as_deref())),
            Self::AddLink { link } | Self::RemoveLink { link } => {
                if !is_word(&link.kind) {
                    return Err(format!("'{}' is not a kind of link", link.kind));
                }
                if issues.contains(&link.id.as_str()) {
                    return Err("An issue cannot be linked to itself".into());
                }
                match self {
                    // Links to other projects look like external:project:name.
                    Self::RemoveLink { .. } if link.id.starts_with("external:") => Ok(()),
                    _ => check_id(&link.id),
                }
            }
            Self::Status { status } if !is_word(status) => {
                Err(format!("'{status}' is not a status"))
            }
            Self::Priority { priority } if *priority > 4 => {
                Err(format!("'{priority}' is not a priority from 0 to 4"))
            }
            Self::Assignee {
                assignee: Some(name),
            } if name.trim().is_empty() => Err("Enter a name".into()),
            Self::AddLabel { label } | Self::RemoveLabel { label } => check_label(label),
            Self::Plan { plan: Some(plan) } => {
                let label = format!("{PLAN_PREFIX}{plan}");
                if plan.is_empty() || plan.contains(char::is_whitespace) || label == PAUSED_LABEL {
                    return Err(format!("'{plan}' is not the name of a plan"));
                }
                check_label(&label)
            }
            Self::PutOff { until: Some(until) } => {
                if let Some(at) = parse_ts_ms(until) {
                    return if at <= now.timestamp_millis() as f64 {
                        Err("Choose a time after now".into())
                    } else {
                        Ok(())
                    };
                }
                let day = NaiveDate::parse_from_str(until, "%Y-%m-%d")
                    .map_err(|_| format!("'{until}' is not a date"))?;
                if day <= now.date_naive() {
                    return Err("Choose a day after today".into());
                }
                Ok(())
            }
            _ => Ok(()),
        }
    }

    fn is_done(&self, issue: &IssueState) -> bool {
        match self {
            // Open with a date in the future would still stay out of the ready list.
            Self::Status { status } if status == "open" => {
                issue.status == "open" && issue.defer_until.is_none()
            }
            Self::Status { status } => issue.status == *status,
            Self::Priority { priority } => issue.priority == i32::from(*priority),
            Self::Assignee { assignee } => issue.assignee == *assignee,
            Self::AddLabel { label } => issue.has_label(label),
            Self::RemoveLabel { label } => !issue.has_label(label),
            Self::Plan { plan } => {
                let label = plan.as_ref().map(|plan| format!("{PLAN_PREFIX}{plan}"));
                issue.plan_labels() == label.as_deref().into_iter().collect()
            }
            Self::Release => {
                issue.status == "open" && issue.assignee.is_none() && issue.defer_until.is_none()
            }
            Self::PutOff { until: Some(_) } => {
                issue.status == "deferred" && issue.defer_until.is_some()
            }
            Self::PutOff { until: None } => {
                issue.status != "deferred" && issue.defer_until.is_none()
            }
            Self::Edit { field, value } => field.is_same(value.as_deref(), issue.value.as_deref()),
            Self::AddLink { link } => issue.value.as_deref() == Some(&link.kind),
            Self::RemoveLink { .. } => issue.value.is_none(),
            Self::Close { .. } => issue.status == "closed",
        }
    }

    /// A new date can still replace an old one.
    fn is_done_before(&self, issue: &IssueState) -> bool {
        !matches!(self, Self::PutOff { until: Some(_) }) && self.is_done(issue)
    }

    /// Whether something the person based this change on is different now.
    fn is_outdated(&self, seen: &SeenIssue, now: &IssueState) -> bool {
        match self {
            // Whatever else happened to the issue, the field is still the one that was edited.
            Self::Edit { field, .. } => {
                return !field.is_same(seen.value.as_deref(), now.value.as_deref())
            }
            // There is a link between the two already, of another kind.
            Self::AddLink { .. } => return now.value.is_some(),
            Self::RemoveLink { link } => return now.value.as_deref() != Some(&link.kind),
            _ => {}
        }
        // A label can be added or removed whatever else happened to the issue.
        !matches!(
            self,
            Self::AddLabel { .. } | Self::RemoveLabel { .. } | Self::Plan { .. }
        ) && seen.status != now.status
            || matches!(self, Self::Priority { .. }) && seen.priority != now.priority
            || matches!(self, Self::Assignee { .. } | Self::Release)
                && seen.assignee != now.assignee
            || seen
                .shown
                .as_ref()
                .is_some_and(|shown| !shown.still_holds(now))
    }

    fn write(&self, issue: &IssueState) -> Write {
        let id = &issue.id;
        let write = match self {
            Self::Status { status } if status == "closed" => Write::close(id, None, false),
            Self::Close { reason, force } => Write::close(id, reason.as_deref(), *force),
            Self::Status { status } if status == "open" && issue.status == "closed" => {
                Write::reopen(id)
            }
            Self::Status { status } => {
                let mut write = Write::update(id).text("status", "status", status);
                if status == "open" && issue.defer_until.is_some() {
                    write = write.native("--defer=".into());
                }
                write
            }
            Self::Priority { priority } => Write::update(id).priority(i32::from(*priority)),
            Self::Assignee { assignee } => {
                Write::update(id).text("assignee", "assignee", assignee.as_deref().unwrap_or(""))
            }
            Self::AddLabel { label } => return Write::label(id, label, true),
            Self::RemoveLabel { label } => return Write::label(id, label, false),
            Self::Plan { plan } => {
                let label = plan.as_ref().map(|plan| format!("{PLAN_PREFIX}{plan}"));
                return Write::plans(issue, &label.as_deref().into_iter().collect());
            }
            // In one command, so that never only half of it happens. Without --force, bd leaves
            // work in progress to its holder. That it was given up is what the person says here.
            Self::Release => {
                let write = Write::update(id)
                    .text("status", "status", "open")
                    .text("assignee", "assignee", "")
                    .native("--force".into());
                match issue.defer_until {
                    Some(_) => write.native("--defer=".into()),
                    None => write,
                }
            }
            Self::PutOff { until: Some(until) } => Write::update(id)
                .text("status", "status", "deferred")
                .native(format!("--defer={until}")),
            // Work that was started meanwhile keeps its status.
            Self::PutOff { until: None } if issue.status != "deferred" => {
                Write::update(id).native("--defer=".into())
            }
            Self::PutOff { until: None } => Write::update(id)
                .text("status", "status", "open")
                .native("--defer=".into()),
            Self::Edit { field, value } => {
                let write = Write::edit(id, *field, value.as_deref());
                if !field.is_guarded() {
                    return write;
                }
                write
            }
            Self::AddLink { link } => return Write::link(id, link, true),
            Self::RemoveLink { link } => return Write::link(id, link, false),
        };
        write.guarded(issue.revision.as_deref())
    }
}

/// One write, as a bd command and, where Beads' HTTP API can do the same, as a request.
struct Write {
    args: Vec<String>,
    request: Option<(&'static str, &'static str, String, Map<String, Value>)>,
}

impl Write {
    fn new(
        command: &str,
        id: &str,
        capability: &'static str,
        method: &'static str,
        action: &str,
    ) -> Self {
        let path = format!("/issues/{}{action}", encode_segment(id));
        Self {
            args: vec![command.into(), id.into()],
            request: Some((capability, method, path, Map::new())),
        }
    }
    fn update(id: &str) -> Self {
        let mut write = Self::new("update", id, "issues.update", "PATCH", "");
        write.body("patch", json!({}));
        write
    }
    fn close(id: &str, reason: Option<&str>, force: bool) -> Self {
        let mut write = Self::new("close", id, "issues.close", "POST", ":close");
        if let Some(reason) = reason.filter(|reason| !reason.trim().is_empty()) {
            write.args.push(format!("--reason={reason}"));
            write.body("reason", json!(reason));
        }
        if force {
            write.args.push("--force".into());
            write.body("force", json!(true));
        }
        write
    }
    fn reopen(id: &str) -> Self {
        Self::new("reopen", id, "issues.reopen", "POST", ":reopen")
    }
    /// Replaces the plan labels of the issue, in one command.
    fn plans(now: &IssueState, wanted: &BTreeSet<&str>) -> Self {
        let own = now.plan_labels();
        let mut write = Self::update(&now.id);
        for (add, labels) in [(true, wanted - &own), (false, &own - wanted)] {
            if !labels.is_empty() {
                write.change_labels(&labels.into_iter().collect::<Vec<_>>(), add);
            }
        }
        write
    }
    fn label(id: &str, label: &str, add: bool) -> Self {
        let mut write = Self::update(id);
        write.change_labels(&[label], add);
        write
    }
    fn change_labels(&mut self, labels: &[&str], add: bool) {
        let (flag, key) = if add {
            ("--add-label", "add_labels")
        } else {
            ("--remove-label", "remove_labels")
        };
        for label in labels {
            self.args.push(format!("{flag}={}", list_value(label)));
        }
        self.patch(key, json!(labels));
    }
    fn edit(id: &str, field: IssueField, value: Option<&str>) -> Self {
        let mut write = Self::update(id);
        let edit = field.write(value);
        write.args.extend(edit.args);
        match edit.patch {
            Some((key, value)) => {
                // What --force is to the command.
                if key == "notes" && !value.is_empty() {
                    write.body("force_notes_overwrite", json!(true));
                }
                write.patch(key, json!(value));
            }
            None => write.request = None,
        }
        write
    }
    fn link(id: &str, link: &TaskLink, add: bool) -> Self {
        let (from, to) = ends(id, link);
        let command = |words: &[&str]| words.iter().map(|word| (*word).to_owned()).collect();
        if link.kind == RELATES_TO {
            let verb = if add { "relate" } else { "unrelate" };
            return Self {
                args: command(&["dep", verb, from, to]),
                request: None,
            };
        }
        let mut edge = json!({"issue_id": from, "depends_on_id": to});
        if !add {
            return Self {
                args: command(&["dep", "remove", from, to]),
                request: Some((
                    "dependencies.remove",
                    "POST",
                    "/dependencies:remove".into(),
                    edge.as_object().cloned().unwrap_or_default(),
                )),
            };
        }
        edge["type"] = json!(link.kind);
        let mut body = Map::new();
        body.insert("edges".into(), json!([edge]));
        Self {
            args: command(&["dep", "add", from, to, &format!("--type={}", link.kind)]),
            request: Some(("dependencies.add", "POST", "/dependencies:add".into(), body)),
        }
    }
    fn body(&mut self, key: &str, value: Value) {
        if let Some((_, _, _, body)) = &mut self.request {
            body.insert(key.into(), value);
        }
    }
    fn patch(&mut self, key: &str, value: Value) {
        if let Some((_, _, _, body)) = &mut self.request {
            body["patch"][key] = value;
        }
    }
    fn text(mut self, flag: &str, key: &str, value: &str) -> Self {
        self.args.push(format!("--{flag}={value}"));
        self.patch(key, json!(value));
        self
    }
    fn priority(mut self, priority: i32) -> Self {
        self.args.push(format!("--priority={priority}"));
        self.patch("priority", json!(priority));
        self
    }
    /// Something only the bd command can do.
    fn native(mut self, arg: String) -> Self {
        self.args.push(arg);
        self.request = None;
        self
    }
    fn guarded(mut self, revision: Option<&str>) -> Self {
        if let Some(revision) = revision {
            self.args.push(format!("--if-revision={revision}"));
            self.body("expected_version", json!(revision));
        }
        self
    }
    async fn send(self, source: &BeadsDataSource) -> Result<String, String> {
        let args: Vec<&str> = self.args.iter().map(String::as_str).collect();
        match self.request {
            Some((capability, method, path, body)) => {
                source
                    .write(&args, capability, method, &path, Value::Object(body))
                    .await
            }
            None => source.run_cli(&args).await,
        }
    }
}

/// The issue that depends on the other one, and that other one.
fn ends<'a>(id: &'a str, link: &'a TaskLink) -> (&'a str, &'a str) {
    if link.outgoing {
        (id, &link.id)
    } else {
        (&link.id, id)
    }
}

/// bd reads its label flags as a list of comma separated values.
fn list_value(value: &str) -> String {
    if value.contains([',', '"']) {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_owned()
    }
}

fn is_word(text: &str) -> bool {
    text.starts_with(|c: char| c.is_alphanumeric())
        && text
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '-' | '_'))
}

fn check_label(label: &str) -> Result<(), String> {
    if label.trim().is_empty() {
        return Err("Enter a label".into());
    }
    if label.trim() != label || label.chars().any(char::is_control) {
        return Err(format!("'{}' cannot be used as a label", label.trim()));
    }
    Ok(())
}

fn check_id(id: &str) -> Result<(), String> {
    if is_valid_issue_id(id) {
        Ok(())
    } else {
        Err(format!("'{id}' is not an issue ID"))
    }
}

fn is_stale(error: &str) -> bool {
    error.contains("precondition failed") || error.contains("precondition guard did not match")
}

fn is_missing(error: &str) -> bool {
    let error = error.to_lowercase();
    error.contains("not found")
        || error.contains("no issue found")
        || error.contains("no issue or wisp")
}

async fn read_issue(source: &BeadsDataSource, id: &str) -> Result<Option<Value>, String> {
    match source.get_issue(id).await {
        Ok(issue) => Ok(Some(issue)),
        Err(error) if is_missing(&error) => Ok(None),
        Err(error) => Err(error),
    }
}

async fn read_state(
    source: &BeadsDataSource,
    id: &str,
    change: &IssueChange,
) -> Result<Option<IssueState>, String> {
    let Some(issue) = read_issue(source, id).await? else {
        return Ok(None);
    };
    let mut state = IssueState::for_change(&issue, change);
    if let Some(link) = change.link() {
        let (from, to) = ends(id, link);
        let edges = source.dependencies(&[from.to_owned()]).await?;
        state.value = edges
            .iter()
            .find(|edge| edge["issue_id"] == from && edge["depends_on_id"] == to)
            .and_then(|edge| edge["type"].as_str().map(str::to_owned));
    }
    Ok(Some(state))
}

/// One bd command for all of them where every command costs a process.
async fn read_states(
    source: &BeadsDataSource,
    ids: &[&str],
    change: &IssueChange,
) -> Result<Vec<Option<IssueState>>, String> {
    if ids.len() > 1 && !source.is_http() && change.link().is_none() {
        let args = [&["show"], ids, &["--json"]].concat();
        // bd leaves out the ones it does not know, unless it knows none.
        if let Ok(text) = source.run_cli(&args).await {
            let rows: Vec<Value> = serde_json::from_str(&text)
                .map_err(|error| format!("Invalid Beads JSON: {error}"))?;
            let find = |id: &&str| rows.iter().find(|row| row["id"] == **id);
            let state = |issue| IssueState::for_change(issue, change);
            return Ok(ids.iter().map(|id| find(id).map(state)).collect());
        }
    }
    let mut states = Vec::with_capacity(ids.len());
    for id in ids {
        states.push(read_state(source, id, change).await?);
    }
    Ok(states)
}

async fn close_refusal(source: &BeadsDataSource, id: &str, error: &str) -> Option<CloseRefusal> {
    let refused = [
        "blocked",
        "open child",
        "assignee is",
        "assigned to another",
        "pinned",
    ];
    if !refused.iter().any(|reason| error.contains(reason)) {
        return None;
    }
    let issue = source.get_issue(id).await.ok()?;
    let is_open_child =
        |child: &&Value| child["dependency_type"] == "parent-child" && child["status"] != "closed";
    let children = issue["dependents"].as_array().into_iter().flatten();
    let state = IssueState::of(&issue);
    Some(CloseRefusal {
        blockers: source.open_blockers(id).await.unwrap_or_default(),
        open_children: children
            .filter(is_open_child)
            .filter_map(|child| child["id"].as_str().map(str::to_owned))
            .collect(),
        held_by: state
            .assignee
            .filter(|name| state.status == "in_progress" && name != source.actor()),
    })
}

/// Write one change. `None` when it was written and still has to be read back. `state` is the
/// issue as it was right before.
async fn write_change(
    source: &BeadsDataSource,
    seen: &SeenIssue,
    state: &mut Option<IssueState>,
    change: &IssueChange,
) -> Option<ChangeOutcome> {
    let tries = match change {
        IssueChange::Edit { .. } => EDIT_TRIES,
        _ => 1,
    };
    let mut error = String::new();
    for _ in 0..tries {
        let Some(before) = state else {
            return Some(ChangeOutcome::Conflict { now: None });
        };
        if change.is_done_before(before) {
            return Some(ChangeOutcome::Unchanged);
        }
        if change.is_outdated(seen, before) {
            return Some(ChangeOutcome::Conflict {
                now: Some(before.clone()),
            });
        }
        error = change.write(before).send(source).await.err()?;
        if !is_stale(&error) {
            break;
        }
        // Nothing was written. An edit still fits when something else changed.
        *state = read_state(source, &seen.id, change).await.unwrap_or(None);
    }
    if is_stale(&error) {
        return Some(ChangeOutcome::Conflict { now: state.clone() });
    }
    let closes = matches!(change, IssueChange::Close { .. })
        || matches!(change, IssueChange::Status { status } if status == "closed");
    let refusal = if closes {
        close_refusal(source, &seen.id, &error).await
    } else {
        None
    };
    Some(ChangeOutcome::Failed { error, refusal })
}

/// Apply one change to several issues, one after another. An issue that fails does not stop
/// the others, and nothing is tried twice.
pub async fn change_all(
    source: &BeadsDataSource,
    issues: &[SeenIssue],
    change: &IssueChange,
    now: DateTime<FixedOffset>,
) -> Result<Vec<ChangeResult>, String> {
    let ids: Vec<&str> = issues.iter().map(|issue| issue.id.as_str()).collect();
    change.check(&ids, now)?;
    if issues.is_empty() {
        return Ok(Vec::new());
    }
    let mut before = read_states(source, &ids, change).await?;
    let mut outcomes = Vec::with_capacity(issues.len());
    for (issue, before) in issues.iter().zip(&mut before) {
        outcomes.push(write_change(source, issue, before, change).await);
    }

    let written: Vec<&str> = ids
        .iter()
        .zip(&outcomes)
        .filter(|(_, outcome)| outcome.is_none())
        .map(|(id, _)| *id)
        .collect();
    let mut after = if written.is_empty() {
        Ok(Vec::new())
    } else {
        read_states(source, &written, change).await
    }
    .map(Vec::into_iter);
    let results = issues.iter().zip(before).zip(outcomes);
    Ok(results
        .map(|((issue, before), outcome)| ChangeResult {
            id: issue.id.clone(),
            outcome: outcome.unwrap_or_else(|| match &mut after {
                Ok(states) => confirmed(change, before, states.next().flatten()),
                Err(error) => failed(format!(
                    "The change was sent, but it could not be confirmed: {error}"
                )),
            }),
        })
        .collect())
}

fn failed(error: String) -> ChangeOutcome {
    ChangeOutcome::Failed {
        error,
        refusal: None,
    }
}

fn confirmed(
    change: &IssueChange,
    before: Option<IssueState>,
    after: Option<IssueState>,
) -> ChangeOutcome {
    match (before, after) {
        (Some(before), Some(after)) if change.is_done(&after) => {
            ChangeOutcome::Changed { before, after }
        }
        (_, Some(after))
            if matches!(change, IssueChange::Edit { .. }) || change.link().is_some() =>
        {
            failed(format!(
                "bd accepted the change, but {} is as it was before",
                after.id
            ))
        }
        (_, Some(after)) => failed(format!(
            "bd accepted the change, but {} is still {}",
            after.id, after.status
        )),
        _ => failed("The change was sent, but the issue is gone".into()),
    }
}

/// Put an issue back to `before`, unless it is not as this change left it any more.
pub async fn undo(
    source: &BeadsDataSource,
    change: &IssueChange,
    before: &IssueState,
    after: &IssueState,
) -> Result<UndoOutcome, String> {
    check_id(&after.id)?;
    if before.id != after.id {
        return Err("These are two different issues".into());
    }
    if before.issue_type == "gate" && after.status == "closed" {
        return Err(
            "Closing a gate cannot be undone: it already released the work behind it".into(),
        );
    }
    let Some(now) = read_state(source, &after.id, change).await? else {
        return Ok(UndoOutcome::ChangedSince { now: None });
    };
    let write = match change {
        IssueChange::AddLabel { label } if now.has_label(label) => {
            Write::label(&now.id, label, false)
        }
        IssueChange::RemoveLabel { label } if !now.has_label(label) => {
            Write::label(&now.id, label, true)
        }
        IssueChange::AddLabel { .. } | IssueChange::RemoveLabel { .. } => {
            return Ok(UndoOutcome::ChangedSince { now: Some(now) });
        }
        IssueChange::Plan { .. } if now.plan_labels() == after.plan_labels() => {
            Write::plans(&now, &before.plan_labels())
        }
        IssueChange::Edit { field, .. }
            if field.is_same(now.value.as_deref(), after.value.as_deref()) =>
        {
            let write = Write::edit(&now.id, *field, before.value.as_deref());
            if field.is_guarded() {
                write.guarded(now.revision.as_deref())
            } else {
                write
            }
        }
        IssueChange::AddLink { link } | IssueChange::RemoveLink { link }
            if now.value == after.value =>
        {
            Write::link(
                &now.id,
                link,
                matches!(change, IssueChange::RemoveLink { .. }),
            )
        }
        IssueChange::Plan { .. }
        | IssueChange::Edit { .. }
        | IssueChange::AddLink { .. }
        | IssueChange::RemoveLink { .. } => {
            return Ok(UndoOutcome::ChangedSince { now: Some(now) });
        }
        _ if !now.is_version(after) || !now.same_fields(after) => {
            return Ok(UndoOutcome::ChangedSince { now: Some(now) });
        }
        _ => restore(before, after).guarded(now.revision.as_deref()),
    };
    if let Err(error) = write.send(source).await {
        return Ok(if is_stale(&error) {
            let now = read_state(source, &after.id, change).await.ok().flatten();
            UndoOutcome::ChangedSince { now }
        } else {
            UndoOutcome::Failed { error }
        });
    }
    let now = read_state(source, &after.id, change)
        .await
        .map_err(|error| format!("The undo was sent, but it could not be confirmed: {error}"))?;
    let is_back = |now: &IssueState| match change {
        IssueChange::AddLabel { label } => !now.has_label(label),
        IssueChange::RemoveLabel { label } => now.has_label(label),
        IssueChange::Plan { .. } => now.plan_labels() == before.plan_labels(),
        IssueChange::Edit { field, .. } => {
            field.is_same(now.value.as_deref(), before.value.as_deref())
        }
        IssueChange::AddLink { .. } | IssueChange::RemoveLink { .. } => now.value == before.value,
        // Opening a closed issue also removed a date that no longer meant anything.
        _ if before.status == "closed" => now.status == "closed",
        _ => now.same_fields(before),
    };
    Ok(match now {
        Some(now) if is_back(&now) => UndoOutcome::Undone { now },
        _ => UndoOutcome::Failed {
            error: format!(
                "bd accepted the undo, but {} is not as it was before",
                after.id
            ),
        },
    })
}

fn restore(before: &IssueState, after: &IssueState) -> Write {
    if before.status == "closed" {
        return Write::close(&before.id, before.close_reason.as_deref(), false);
    }
    let mut write = Write::update(&before.id);
    if before.status != after.status {
        write = write.text("status", "status", &before.status);
    }
    if before.priority != after.priority {
        write = write.priority(before.priority);
    }
    if before.assignee != after.assignee {
        let assignee = before.assignee.as_deref().unwrap_or("");
        write = write.text("assignee", "assignee", assignee);
        // bd protects somebody's running work. This takes back what we just gave them, so
        // naming them is enough and nothing has to be forced.
        if let Some(holder) = after.assignee.as_deref() {
            write.args.push(format!("--if-assignee={holder}"));
            write.body("expected_assignee", json!(holder));
        }
    }
    if before.defer_until != after.defer_until {
        let until = before.defer_until.as_deref().unwrap_or("");
        write = write.native(format!("--defer={until}"));
    }
    write
}

impl NewIssue {
    fn check(&self) -> Result<(), String> {
        if self.title.trim().is_empty() {
            return Err("Enter a title".into());
        }
        if self.title.chars().count() > MAX_TITLE {
            return Err(format!("The title is longer than {MAX_TITLE} characters"));
        }
        if !is_word(&self.issue_type) {
            return Err(format!("'{}' is not an issue type", self.issue_type));
        }
        if self.priority > 4 {
            return Err(format!("'{}' is not a priority from 0 to 4", self.priority));
        }
        self.labels
            .iter()
            .try_for_each(|label| check_label(label))?;
        self.parent.as_deref().map_or(Ok(()), check_id)
    }

    fn write(&self) -> (Vec<String>, Value) {
        let title = self.title.trim();
        let mut args = vec![
            "create".into(),
            "--json".into(),
            format!("--title={title}"),
            format!("--type={}", self.issue_type),
            format!("--priority={}", self.priority),
        ];
        let mut body = json!({
            "title": title, "issue_type": self.issue_type, "priority": self.priority,
        });
        let filled = |text: &Option<String>| text.clone().filter(|text| !text.trim().is_empty());
        if let Some(description) = filled(&self.description) {
            args.push(format!("--description={description}"));
            body["description"] = json!(description);
        }
        if let Some(assignee) = filled(&self.assignee) {
            args.push(format!("--assignee={}", assignee.trim()));
            body["assignee"] = json!(assignee.trim());
        }
        if !self.labels.is_empty() {
            let labels: Vec<_> = self.labels.iter().map(|label| list_value(label)).collect();
            args.push(format!("--labels={}", labels.join(",")));
            body["labels"] = json!(self.labels);
        }
        if let Some(parent) = &self.parent {
            args.push(format!("--parent={parent}"));
            body["parent_id"] = json!(parent);
        }
        (args, body)
    }
}

/// Create an issue and return its ID. Never tried twice: after a lost reply the issue may exist.
pub async fn create(source: &BeadsDataSource, issue: &NewIssue) -> Result<String, String> {
    issue.check()?;
    let (args, body) = issue.write();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let output = source
        .write(&args, "issues.create", "POST", "/issues", body)
        .await?;
    created_id(&output).ok_or_else(|| {
        "bd created an issue but did not say which; its outcome may be uncertain".into()
    })
}

/// `create` with metadata, which only the command line takes.
pub(crate) async fn create_with_metadata(
    source: &BeadsDataSource,
    issue: &NewIssue,
    metadata: &Value,
) -> Result<String, String> {
    issue.check()?;
    let (mut args, _) = issue.write();
    args.push(format!("--metadata={metadata}"));
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let output = source.run_cli(&args).await?;
    created_id(&output).ok_or_else(|| "bd created an issue but did not say which".into())
}

/// From `bd create --json`, or from the line the HTTP transport returns.
fn created_id(output: &str) -> Option<String> {
    let id = match serde_json::from_str::<Value>(output) {
        Ok(value) => value["id"].as_str()?.to_owned(),
        Err(_) => output.trim().strip_prefix("Created issue: ")?.to_owned(),
    };
    is_valid_issue_id(&id).then_some(id)
}

#[tauri::command]
pub async fn change_issues(
    project_path: String,
    issues: Vec<SeenIssue>,
    change: IssueChange,
    registry: State<'_, Arc<ProjectRegistry>>,
    reminders: State<'_, Reminders>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<Vec<ChangeResult>, String> {
    require_write_state(&settings, &project_path)?;
    let source = registry.get(&project_path).await?;
    require_write_for_source(&settings, &source)?;
    let project = Project {
        workspace: source.workspace(),
        folder: &project_path,
    };
    let before = reminders.times(project);
    let results = change_all(&source, &issues, &change, Local::now().fixed_offset()).await?;
    reminders.after_change(project, &change, &before, &results);
    Ok(results)
}

#[tauri::command]
pub async fn undo_issue_change(
    project_path: String,
    change: IssueChange,
    before: IssueState,
    after: IssueState,
    registry: State<'_, Arc<ProjectRegistry>>,
    reminders: State<'_, Reminders>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<UndoOutcome, String> {
    require_write_state(&settings, &project_path)?;
    let source = registry.get(&project_path).await?;
    require_write_for_source(&settings, &source)?;
    let outcome = undo(&source, &change, &before, &after).await?;
    let project = Project {
        workspace: source.workspace(),
        folder: &project_path,
    };
    reminders.after_undo(project, &change, &outcome);
    Ok(outcome)
}

#[tauri::command]
pub async fn create_issue(
    project_path: String,
    issue: NewIssue,
    registry: State<'_, Arc<ProjectRegistry>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<String, String> {
    require_write_state(&settings, &project_path)?;
    let source = registry.get(&project_path).await?;
    require_write_for_source(&settings, &source)?;
    create(&source, &issue).await
}

#[cfg(test)]
#[path = "issue_changes_tests.rs"]
mod tests;

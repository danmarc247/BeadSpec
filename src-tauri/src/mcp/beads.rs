//! Beads issues. Everything goes through the project's own `bd`.
use super::page::{page, text_page, Page};
use super::projects::Project;
use super::reply::{clip, compact, Problem, Reply};
use super::Server;
use crate::bd::snapshot::{IssueRow, IssueSnapshot};
use crate::commands::external::{human_respond_args, is_valid_issue_id};
use crate::commands::read::{ready_issues, task_from_issue, Task};
use crate::db::pool::BeadsDataSource;
use rmcp::schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{json, Value};

/// Characters of one text when several are shown together.
const PREVIEW: usize = 2_000;
/// Arguments have to fit on a command line, which is short on Windows.
const LONGEST_TEXT: usize = 20_000;
/// Issues in the lists inside another answer.
const MANY: usize = 50;

pub(super) async fn source(server: &Server, project: &Project) -> Result<BeadsDataSource, Problem> {
    let bd = server.settings().settings.binary_paths.bd;
    let source = server
        .registry
        .get_or_connect(&project.path, &bd, &server.actor)
        .await
        .map_err(Problem::from_tool)?;
    let owned = server
        .owns_beads(project, source.beads_dir())
        .await
        .map_err(|error| {
            Problem::new("unreachable", "The project cannot be reached.").detail(error)
        })?;
    if !owned {
        return Err(Problem::new(
            "other_project",
            "The Beads data of this folder belongs to another project. Nothing was read or written.",
        )
        .hint("Choose that project instead, or ask the person."));
    }
    Ok(source)
}

fn invalid(message: impl Into<String>) -> Problem {
    Problem::new("invalid_arguments", message)
}

fn check_id(id: &str) -> Result<(), Problem> {
    if is_valid_issue_id(id) {
        return Ok(());
    }
    Err(invalid("This is not an issue id.").hint("Ids look like bd-a1b2. issue_list shows them."))
}

fn check_text(name: &str, text: &str) -> Result<(), Problem> {
    if text.trim().is_empty() {
        return Err(invalid(format!("`{name}` is empty.")));
    }
    if text.chars().count() > LONGEST_TEXT {
        return Err(invalid(format!(
            "`{name}` is longer than {LONGEST_TEXT} characters."
        )));
    }
    Ok(())
}

/// `bd` splits labels at commas, so one label with a comma would become two.
fn check_labels(labels: &[String]) -> Result<(), Problem> {
    let fits = |label: &String| {
        !label.trim().is_empty()
            && label.trim() == label
            && !label.contains(|c: char| c == ',' || c.is_control())
    };
    match labels.iter().all(fits) {
        true => Ok(()),
        false => Err(invalid(
            "A label must have text, and no comma, line break or space around it.",
        )),
    }
}

fn check_priority(priority: Option<u8>) -> Result<(), Problem> {
    match priority {
        Some(5..) => Err(invalid("`priority` goes from 0 (most urgent) to 4.")),
        _ => Ok(()),
    }
}

/// The version of an issue that `--if-revision` compares. It covers the fields of the issue,
/// not its labels, comments or dependencies. Older Beads have none.
fn revision_of(issue: &Value) -> Option<String> {
    match &issue["revision"] {
        Value::String(revision) => Some(revision.clone()),
        Value::Number(revision) => Some(revision.to_string()),
        _ => None,
    }
}

/// Refuse to go on when the issue is not the one the caller has seen.
fn check_revision(issue: &Value, expected: Option<&str>) -> Result<Option<String>, Problem> {
    let current = revision_of(issue);
    match (expected, &current) {
        (Some(_), None) => Err(Problem::new(
            "unsupported",
            "This version of Beads has no revisions. Nothing was written.",
        )
        .hint("Leave out `expected_revision`, or ask the person to update Beads.")),
        (Some(expected), Some(current)) if expected != current => Err(Problem::new(
            "conflict",
            "The issue changed since you read it. Nothing was written.",
        )
        .hint("Read it again with issue_show, then decide whether your change still fits.")),
        _ => Ok(current),
    }
}

async fn run(source: &BeadsDataSource, args: &[String]) -> Result<String, Problem> {
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    source.run_cli(&args).await.map_err(Problem::from_tool)
}

pub(super) async fn read(source: &BeadsDataSource, id: &str) -> Result<Value, Problem> {
    check_id(id)?;
    let issue = source.get_issue(id).await.map_err(Problem::from_tool)?;
    match issue["id"].as_str() {
        // Beads completes the start of an id, which could be some other issue.
        Some(found) if found == id => Ok(issue),
        Some(_) => Err(
            Problem::new("not_found", "There is no issue with exactly this id.")
                .hint("Use the whole id from issue_list."),
        ),
        None => Err(Problem::from_tool("issue not found".into())),
    }
}

pub(super) fn row(task: &Task) -> Value {
    let labels: Vec<_> = task
        .labels
        .iter()
        .take(MANY)
        .map(|l| clip(l, 200))
        .collect();
    compact(json!({
        "id": task.id,
        "title": clip(&task.title, 200),
        "status": clip(&task.status, 100),
        "priority": task.priority,
        "type": clip(&task.task_type, 100),
        "assignee": task.assignee.as_deref().map(|who| clip(who, 200)),
        "labels": labels,
        "labels_total": (task.labels.len() > MANY).then_some(task.labels.len()),
        "updated_at": task.updated_at,
    }))
}

/// Most urgent first, then oldest first.
pub(super) fn sort_key(task: &Task) -> String {
    format!("{:03}\0{}\0{}", task.priority, task.created_at, task.id)
}

/// A page of issues as an answer.
pub(super) fn issues_reply<T>(page: Page<T>, row: impl Fn(&T) -> Value) -> Reply {
    let rows: Vec<Value> = page.rows.iter().map(row).collect();
    Reply::data(json!({"issues": rows}))
        .fact("total", page.total)
        .fact("next_cursor", page.next_cursor)
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct ListArgs {
    /// Only these statuses, such as open, in_progress, blocked, deferred or closed.
    #[serde(default)]
    status: Vec<String>,
    /// Only these priorities, from 0 (most urgent) to 4.
    #[serde(default)]
    priority: Vec<u8>,
    /// Only issues with all of these labels.
    #[serde(default)]
    labels: Vec<String>,
    /// Only these types, such as bug, feature, task or epic.
    #[serde(default)]
    types: Vec<String>,
    /// Only issues of this person or agent. An empty text means nobody.
    assignee: Option<String>,
    /// Only children of this issue.
    parent: Option<String>,
    /// Part of an id or title.
    search: Option<String>,
    /// Rows per answer, up to 100. Default 25.
    limit: Option<u32>,
    /// `next_cursor` of the previous answer. Keep the other arguments the same.
    cursor: Option<String>,
}

impl ListArgs {
    fn fits(&self, issue: &IssueRow, search: &str) -> bool {
        let task = &issue.task;
        let status = match self.status.is_empty() {
            true => task.status != "closed",
            false => self.status.contains(&task.status),
        };
        // Records that Beads and Gas City keep for themselves show up only when asked for.
        let kind = match self.types.is_empty() {
            true => !task.is_system,
            false => self.types.contains(&task.task_type),
        };
        status
            && kind
            && !issue.is_deleted()
            && (self.priority.is_empty()
                || self.priority.iter().any(|p| i32::from(*p) == task.priority))
            && self.labels.iter().all(|label| task.labels.contains(label))
            && self
                .assignee
                .as_ref()
                .is_none_or(|who| task.assignee.as_deref().unwrap_or_default() == who)
            && self
                .parent
                .as_ref()
                .is_none_or(|parent| issue.parent.as_ref() == Some(parent))
            && (task.id.to_lowercase().contains(search)
                || task.title.to_lowercase().contains(search))
    }
}

pub async fn list(server: &Server, project: &Project, args: ListArgs) -> Result<Reply, Problem> {
    let snapshot = fresh(&source(server, project).await?).await?;
    let search = args.search.as_deref().unwrap_or_default().to_lowercase();
    let rows = snapshot
        .rows()
        .filter(|issue| args.fits(issue, &search))
        .map(|issue| (sort_key(&issue.task), &issue.task))
        .collect();
    let query = json!([
        "issues",
        project.id,
        args.status,
        args.priority,
        args.labels,
        args.types,
        args.assignee,
        args.parent,
        search
    ]);
    let page = page(rows, &query.to_string(), args.limit, args.cursor.as_deref())?;
    Ok(issues_reply(page, |task| row(task)))
}

/// Issues as they are now. An agent may have changed them a second ago with `bd` itself.
pub(super) async fn fresh(
    source: &BeadsDataSource,
) -> Result<std::sync::Arc<IssueSnapshot>, Problem> {
    source.check_for_changes().await.map_err(Problem::from_tool)
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct ReadyArgs {
    /// Only issues with all of these labels.
    #[serde(default)]
    labels: Vec<String>,
    /// Rows per answer, up to 100. Default 25.
    limit: Option<u32>,
    /// `next_cursor` of the previous answer. Keep the other arguments the same.
    cursor: Option<String>,
}

pub async fn ready(server: &Server, project: &Project, args: ReadyArgs) -> Result<Reply, Problem> {
    let source = source(server, project).await?;
    let (ready, blocked) = source.ready_explained().await.map_err(Problem::from_tool)?;
    let rows = ready_issues(&ready, &blocked)
        .into_iter()
        .filter(|issue| {
            let labels = &issue.task.labels;
            !issue.task.is_system && args.labels.iter().all(|label| labels.contains(label))
        })
        .map(|issue| (sort_key(&issue.task), issue))
        .collect();
    let query = json!(["ready", project.id, args.labels]);
    let page = page(rows, &query.to_string(), args.limit, args.cursor.as_deref())?;
    Ok(issues_reply(page, |issue| {
        let mut row = row(&issue.task);
        row["reason"] = json!(issue.reason);
        row["unblocked_by"] = json!(issue.unblocked_by);
        row["unblocks"] = json!(issue.unblocks);
        compact(row)
    }))
}

#[derive(Clone, Copy, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
#[schemars(crate = "rmcp::schemars")]
pub enum Field {
    Description,
    Design,
    AcceptanceCriteria,
    Notes,
    CloseReason,
    Comments,
}

impl Field {
    const TEXTS: [(Self, &'static str); 5] = [
        (Self::Description, "description"),
        (Self::Design, "design"),
        (Self::AcceptanceCriteria, "acceptance_criteria"),
        (Self::Notes, "notes"),
        (Self::CloseReason, "close_reason"),
    ];

    fn read(self, issue: &Value) -> String {
        let name = Self::TEXTS
            .iter()
            .find(|(field, _)| *field as u8 == self as u8);
        match name {
            Some((_, name)) => issue[*name].as_str().unwrap_or_default().to_owned(),
            None => comments(issue)
                .map(|comment| {
                    let part = |name: &str| comment[name].as_str().unwrap_or_default();
                    format!(
                        "{} {}\n{}\n\n",
                        part("created_at"),
                        part("author"),
                        part("text")
                    )
                })
                .collect(),
        }
    }
}

fn comments(issue: &Value) -> impl DoubleEndedIterator<Item = &Value> {
    issue["comments"].as_array().into_iter().flatten()
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct ShowArgs {
    /// Id of the issue.
    id: String,
    /// Read only this text, in full.
    field: Option<Field>,
    /// `next_cursor` of the previous answer, to go on in a long text.
    cursor: Option<String>,
}

pub async fn show(server: &Server, project: &Project, args: ShowArgs) -> Result<Reply, Problem> {
    let source = source(server, project).await?;
    let issue = read(&source, &args.id).await?;
    let revision = revision_of(&issue);
    if let Some(field) = args.field {
        let text = field.read(&issue);
        let part = text_page(&text, args.cursor.as_deref())?;
        return Ok(Reply::data(json!({"id": issue["id"], "text": part.text}))
            .fact("revision", revision)
            .fact("next_cursor", part.next_cursor));
    }
    if args.cursor.is_some() {
        return Err(invalid("`cursor` needs `field`."));
    }

    let mut shown = row(&task_from_issue(&issue));
    shown["title"] = clip(issue["title"].as_str().unwrap_or_default(), PREVIEW).into();
    for name in ["created_at", "closed_at", "defer_until", "due_at", "parent"] {
        shown[name] = issue[name].clone();
    }
    let mut cut = Vec::new();
    for (_, name) in Field::TEXTS {
        let text = issue[name].as_str().unwrap_or_default();
        shown[name] = clip(text, PREVIEW).into();
        if text.chars().count() > PREVIEW {
            cut.push(name);
        }
    }
    let total = comments(&issue).count();
    let mut latest: Vec<Value> = comments(&issue)
        .rev()
        .take(5)
        .map(|comment| {
            let text = comment["text"].as_str().unwrap_or_default();
            if text.chars().count() > 500 && !cut.contains(&"comments") {
                cut.push("comments");
            }
            json!({
                "author": clip(comment["author"].as_str().unwrap_or_default(), 200),
                "created_at": comment["created_at"],
                "text": clip(text, 500),
            })
        })
        .collect();
    latest.reverse();
    if total > latest.len() && !cut.contains(&"comments") {
        cut.push("comments");
    }
    shown["comments"] = latest.into();

    let snapshot = fresh(&source).await?;
    let neighbour = |id: &str, kind: &str| {
        let task = snapshot.get(id).map(|row| &row.task);
        compact(json!({
            "id": id,
            "type": kind,
            "title": task.map(|task| clip(&task.title, 200)),
            "status": task.map(|task| &task.status),
        }))
    };
    let outbound = snapshot.edges(&args.id);
    let inbound: Vec<_> = snapshot.dependents(&args.id).collect();
    shown["depends_on"] = outbound
        .iter()
        .take(MANY)
        .map(|link| neighbour(&link.target, &link.kind))
        .collect();
    shown["needed_by"] = inbound
        .iter()
        .take(MANY)
        .map(|(row, kind)| neighbour(&row.task.id, kind))
        .collect();
    Ok(Reply::data(compact(shown))
        .fact("revision", revision)
        .fact("cut_fields", cut)
        .fact("comments_total", total)
        .fact("depends_on_total", outbound.len())
        .fact("needed_by_total", inbound.len()))
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct CreateArgs {
    title: String,
    /// Why this is needed and what has to be done. Markdown.
    description: Option<String>,
    /// Such as task, bug, feature, epic or decision. Default task.
    #[serde(rename = "type")]
    kind: Option<String>,
    /// From 0 (most urgent) to 4. Default 2.
    priority: Option<u8>,
    #[serde(default)]
    labels: Vec<String>,
    assignee: Option<String>,
    /// Id of the issue this one is a part of.
    parent: Option<String>,
}

pub async fn create(
    server: &Server,
    project: &Project,
    args: CreateArgs,
) -> Result<Reply, Problem> {
    check_text("title", &args.title)?;
    check_labels(&args.labels)?;
    check_priority(args.priority)?;
    let mut command = vec![
        "create".into(),
        "--json".into(),
        format!("--title={}", args.title),
    ];
    if let Some(text) = &args.description {
        check_text("description", text)?;
        command.push(format!("--description={text}"));
    }
    if let Some(parent) = &args.parent {
        check_id(parent)?;
        command.push(format!("--parent={parent}"));
    }
    if let Some(kind) = &args.kind {
        command.push(format!("--type={kind}"));
    }
    if let Some(priority) = args.priority {
        command.push(format!("--priority={priority}"));
    }
    if let Some(assignee) = &args.assignee {
        command.push(format!("--assignee={assignee}"));
    }
    if !args.labels.is_empty() {
        command.push(format!("--labels={}", args.labels.join(",")));
    }
    let source = source(server, project).await?;
    if let Some(parent) = &args.parent {
        read(&source, parent).await?;
    }
    let output = run(&source, &command).await?;
    let created: Value = serde_json::from_str(&output).unwrap_or_default();
    let created = created.get(0).unwrap_or(&created);
    let Some(id) = created["id"].as_str() else {
        return Err(Problem::new(
            "outcome_unknown",
            "Beads did not say which issue it created.",
        )
        .hint("Look for it with issue_list before you try again.")
        .detail(output));
    };
    written(&source, id).await
}

/// The answer to a change: the issue as it is now.
async fn written(source: &BeadsDataSource, id: &str) -> Result<Reply, Problem> {
    let issue = source.get_issue(id).await.map_err(unconfirmed)?;
    Ok(shown_after(&issue))
}

fn unconfirmed(error: String) -> Problem {
    Problem::new(
        "outcome_unknown",
        "The change was made, but could not be read back.",
    )
    .hint("Look at the issue with issue_show before you try again.")
    .detail(error)
}

fn shown_after(issue: &Value) -> Reply {
    Reply::data(row(&task_from_issue(issue))).fact("revision", revision_of(issue))
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct UpdateArgs {
    /// Id of the issue.
    id: String,
    /// `revision` from issue_show. If the issue changed since, nothing is written.
    expected_revision: Option<String>,
    /// Such as open, in_progress, blocked, deferred or closed. Close in a call of its own.
    status: Option<String>,
    /// Why the issue is closed. Only together with the status closed.
    reason: Option<String>,
    /// From 0 (most urgent) to 4.
    priority: Option<u8>,
    /// Name of the person or agent. An empty text removes the assignee.
    assignee: Option<String>,
    #[serde(default)]
    add_labels: Vec<String>,
    #[serde(default)]
    remove_labels: Vec<String>,
}

impl UpdateArgs {
    fn has_other_fields(&self) -> bool {
        self.priority.is_some()
            || self.assignee.is_some()
            || !self.add_labels.is_empty()
            || !self.remove_labels.is_empty()
    }

    fn check(&self) -> Result<(), Problem> {
        check_labels(&self.add_labels)?;
        check_labels(&self.remove_labels)?;
        check_priority(self.priority)?;
        let status = self.status.as_deref();
        let closing = status == Some("closed");
        if let Some("deleted" | "tombstone" | "") = status {
            return Err(invalid("This status cannot be set here."));
        }
        if status.is_none() && !self.has_other_fields() {
            return Err(invalid("There is nothing to change."));
        }
        if closing && self.has_other_fields() {
            return Err(invalid("Close an issue in a call of its own."));
        }
        if let Some(reason) = &self.reason {
            check_text("reason", reason)?;
            if !closing {
                return Err(invalid("`reason` belongs to the status closed."));
            }
        }
        if self
            .add_labels
            .iter()
            .any(|label| self.remove_labels.contains(label))
        {
            return Err(invalid("The same label is added and removed."));
        }
        Ok(())
    }

    fn command(&self, issue: &Value, revision: Option<&str>) -> Vec<String> {
        let mut command = match self.status.as_deref() {
            Some("closed") => {
                let mut command = vec!["close".into(), self.id.clone()];
                command.extend(self.reason.iter().map(|text| format!("--reason={text}")));
                command
            }
            status => {
                let mut command = vec!["update".into(), self.id.clone()];
                // Beads guards only fields. Writing the status it already has puts a change
                // of labels under the same guard.
                let guard = match self.priority.is_none() && self.assignee.is_none() {
                    true => issue["status"].as_str(),
                    false => None,
                };
                if let Some(status) = status.or(guard) {
                    command.push(format!("--status={status}"));
                }
                if status == Some("open") {
                    // Otherwise it would stay hidden until the date it was deferred to.
                    command.push("--defer=".into());
                }
                if let Some(priority) = self.priority {
                    command.push(format!("--priority={priority}"));
                }
                if let Some(assignee) = &self.assignee {
                    command.push(format!("--assignee={assignee}"));
                }
                command.extend(self.add_labels.iter().map(|l| format!("--add-label={l}")));
                command.extend(
                    self.remove_labels
                        .iter()
                        .map(|l| format!("--remove-label={l}")),
                );
                command
            }
        };
        command.extend(revision.map(|revision| format!("--if-revision={revision}")));
        command
    }

    /// Beads also reports success for a change it did not make.
    fn missing_in(&self, issue: &Value) -> Vec<&'static str> {
        let task = task_from_issue(issue);
        let has = |label: &String| task.labels.contains(label);
        let checks = [
            (
                "status",
                self.status.as_ref().is_none_or(|s| *s == task.status),
            ),
            (
                "priority",
                self.priority.is_none_or(|p| i32::from(p) == task.priority),
            ),
            (
                "assignee",
                self.assignee
                    .as_ref()
                    .is_none_or(|who| task.assignee.as_deref().unwrap_or_default() == who),
            ),
            (
                "labels",
                self.add_labels.iter().all(has) && !self.remove_labels.iter().any(has),
            ),
        ];
        checks
            .into_iter()
            .filter(|(_, ok)| !ok)
            .map(|(name, _)| name)
            .collect()
    }
}

pub async fn update(
    server: &Server,
    project: &Project,
    args: UpdateArgs,
) -> Result<Reply, Problem> {
    args.check()?;
    let source = source(server, project).await?;
    change(&source, &args).await
}

async fn change(source: &BeadsDataSource, args: &UpdateArgs) -> Result<Reply, Problem> {
    let issue = read(source, &args.id).await?;
    let revision = check_revision(&issue, args.expected_revision.as_deref())?;
    // Even without `expected_revision` this closes the gap between reading and writing.
    run(source, &args.command(&issue, revision.as_deref())).await?;
    let now = source.get_issue(&args.id).await.map_err(unconfirmed)?;
    let missing = args.missing_in(&now);
    if !missing.is_empty() {
        return Err(Problem::new(
            "not_applied",
            format!(
                "Beads accepted the change, but not everything took effect: {}.",
                missing.join(", ")
            ),
        )
        .hint("Look at the issue with issue_show.")
        .detail(row(&task_from_issue(&now))));
    }
    Ok(shown_after(&now))
}

pub(super) async fn add_label(
    server: &Server,
    project: &Project,
    id: String,
    label: String,
    expected_revision: Option<String>,
) -> Result<Reply, Problem> {
    let args = UpdateArgs {
        id,
        expected_revision,
        status: None,
        reason: None,
        priority: None,
        assignee: None,
        add_labels: vec![label],
        remove_labels: Vec::new(),
    };
    update(server, project, args).await
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct CommentArgs {
    /// Id of the issue.
    id: String,
    /// The comment. Markdown.
    text: String,
}

pub async fn comment(
    server: &Server,
    project: &Project,
    args: CommentArgs,
) -> Result<Reply, Problem> {
    check_text("text", &args.text)?;
    let source = source(server, project).await?;
    read(&source, &args.id).await?;
    // Nothing after "--" is an option, whatever it looks like.
    run(
        &source,
        &["comment".into(), args.id.clone(), "--".into(), args.text],
    )
    .await?;
    written(&source, &args.id).await
}

#[derive(Clone, Copy, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "kebab-case")]
#[schemars(crate = "rmcp::schemars")]
pub enum LinkKind {
    /// The issue cannot start before the other one is closed.
    #[default]
    Blocks,
    /// The issue is a part of the other one.
    ParentChild,
    /// The issue was found while working on the other one.
    DiscoveredFrom,
    Related,
}

impl LinkKind {
    fn name(self) -> &'static str {
        match self {
            Self::Blocks => "blocks",
            Self::ParentChild => "parent-child",
            Self::DiscoveredFrom => "discovered-from",
            Self::Related => "related",
        }
    }
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct LinkArgs {
    /// Id of the issue that depends on the other one.
    id: String,
    /// Id of the other issue.
    depends_on: String,
    /// Default `blocks`: the other issue has to be closed first.
    #[serde(default, rename = "type")]
    kind: LinkKind,
}

async fn edges(source: &BeadsDataSource, id: &str, target: &str) -> Result<Vec<Value>, Problem> {
    let edges = source
        .dependencies(&[id.to_owned()])
        .await
        .map_err(Problem::from_tool)?;
    let fits = |edge: &Value| edge["issue_id"] == id && edge["depends_on_id"] == target;
    Ok(edges.into_iter().filter(fits).collect())
}

pub async fn link(server: &Server, project: &Project, args: LinkArgs) -> Result<Reply, Problem> {
    check_id(&args.id)?;
    check_id(&args.depends_on)?;
    let source = source(server, project).await?;
    for id in [&args.id, &args.depends_on] {
        read(&source, id).await?;
    }
    let command = [
        "dep".into(),
        "add".into(),
        args.id.clone(),
        args.depends_on.clone(),
        format!("--type={}", args.kind.name()),
    ];
    run(&source, &command).await?;
    Ok(Reply::data(json!({
        "id": args.id,
        "depends_on": args.depends_on,
        "type": args.kind.name(),
    }))
    .fact("linked", true))
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct UnlinkArgs {
    /// Id of the issue that depends on the other one.
    id: String,
    /// Id of the other issue.
    depends_on: String,
}

pub async fn unlink(
    server: &Server,
    project: &Project,
    args: UnlinkArgs,
) -> Result<Reply, Problem> {
    check_id(&args.id)?;
    check_id(&args.depends_on)?;
    let source = source(server, project).await?;
    // Beads reports success when there was nothing to remove.
    if edges(&source, &args.id, &args.depends_on).await?.is_empty() {
        return Err(Problem::new("not_found", "There is no such dependency.")
            .hint("issue_show lists the dependencies of an issue."));
    }
    let command = ["dep", "remove", &args.id, &args.depends_on].map(str::to_owned);
    run(&source, &command).await?;
    Ok(Reply::data(json!({"id": args.id, "depends_on": args.depends_on})).fact("linked", false))
}

async fn waiting(source: &BeadsDataSource) -> Result<Vec<Value>, Problem> {
    let text = source
        .run_cli(&["human", "list", "--json"])
        .await
        .map_err(Problem::from_tool)?;
    // `null` when nothing waits.
    let rows: Option<Vec<Value>> = serde_json::from_str(&text).map_err(|_| {
        Problem::new("failed", "Beads did not return a list of decisions.").detail(text)
    })?;
    let mut rows = rows.unwrap_or_default();
    rows.retain(|issue| issue["status"] != "closed");
    Ok(rows)
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct DecisionsArgs {
    /// Rows per answer, up to 100. Default 25.
    limit: Option<u32>,
    /// `next_cursor` of the previous answer.
    cursor: Option<String>,
}

pub async fn decisions(
    server: &Server,
    project: &Project,
    args: DecisionsArgs,
) -> Result<Reply, Problem> {
    let source = source(server, project).await?;
    let rows = waiting(&source)
        .await?
        .into_iter()
        .map(|issue| (sort_key(&task_from_issue(&issue)), issue))
        .collect();
    let query = format!("decisions\0{}", project.id);
    let page = page(rows, &query, args.limit, args.cursor.as_deref())?;
    Ok(issues_reply(page, |issue| {
        let mut row = row(&task_from_issue(issue));
        row["question"] = clip(issue["description"].as_str().unwrap_or_default(), 1000).into();
        compact(row)
    }))
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct AnswerArgs {
    /// Id of the issue from decision_list.
    id: String,
    /// What the person decided.
    answer: String,
    /// `revision` from issue_show. If the issue changed since, nothing is written.
    expected_revision: Option<String>,
}

/// Leaves the same as `bd human respond`, which cannot compare revisions. Closing comes first:
/// of two answers at the same moment only one closes the issue, and only that one is saved.
async fn respond(
    source: &BeadsDataSource,
    id: &str,
    answer: &str,
    revision: &str,
) -> Result<(), Problem> {
    // `bd human respond` closes pinned and blocked issues too.
    let close = [
        "close".into(),
        id.to_owned(),
        "--reason=Responded".into(),
        "--force".into(),
        format!("--if-revision={revision}"),
    ];
    run(source, &close).await?;
    let comment = ["comment", id, "--", &format!("Response: {answer}")].map(str::to_owned);
    match source
        .run_cli(&comment.each_ref().map(String::as_str))
        .await
    {
        Ok(_) => Ok(()),
        Err(error) => Err(Problem::new(
            "partly_done",
            "The issue was closed, but the answer may not have been saved.",
        )
        .hint("Look for the answer with issue_show. If it is missing, add it with issue_comment.")
        .detail(error)),
    }
}

pub async fn answer(
    server: &Server,
    project: &Project,
    args: AnswerArgs,
) -> Result<Reply, Problem> {
    check_text("answer", &args.answer)?;
    let source = source(server, project).await?;
    let issue = read(&source, &args.id).await?;
    let revision = check_revision(&issue, args.expected_revision.as_deref())?;
    if !waiting(&source)
        .await?
        .iter()
        .any(|row| row["id"] == args.id)
    {
        return Err(
            Problem::new("not_waiting", "This issue does not wait for a decision.")
                .hint("decision_list shows the issues that do."),
        );
    }
    match revision {
        Some(revision) => respond(&source, &args.id, &args.answer, &revision).await?,
        None => {
            run(&source, &human_respond_args(&args.id, &args.answer)).await?;
        }
    }
    written(&source, &args.id).await
}

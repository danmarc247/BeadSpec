//! OpenSpec changes and the issues that belong to them.
use super::beads;
use super::page::{page, text_page};
use super::projects::{Module, Modules, Presence, Project};
use super::reply::{clip, compact, Problem, Reply};
use super::Server;
use crate::commands::openspec::{
    list_changes, load_change_summaries, validate_open_spec_with_path, BeadsChangeState,
    ChangeInfo, ChangeSummary, TaskProgressState,
};
use crate::commands::project::owns_path;
use crate::commands::spec_review::files::{read_change_source, SpecFile};
use crate::commands::spec_review::remote::RemoteFolder;
use crate::openspec_home;
use rmcp::schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::Path;

fn failed(error: String) -> Problem {
    Problem::new("failed", "The OpenSpec files could not be read.").detail(error)
}

/// Whether a part of a change belongs to the project. A link can lead to another one, whose
/// change names and task counts are nobody's business here. The list of a project on another
/// machine leaves links out on its own.
/// `folder` is where the changes of the project are, which can be a store.
fn is_own(folder: &str, change: &ChangeInfo, file: &str) -> bool {
    let archive = if change.is_archived { "archive/" } else { "" };
    let path = format!("openspec/changes/{archive}{}/{file}", change.name);
    let root = Path::new(folder);
    !matches!(RemoteFolder::parse(folder), Ok(None)) || owns_path(root, &root.join(path))
}

/// Finds the changes with the OpenSpec command that is set in the app. A store that a person only
/// chose to look at in the app does not count: OpenSpec does not use it in this project either.
async fn folder(server: &Server, project: &Project) -> Result<String, Problem> {
    openspec_home::use_program(&server.settings().settings.binary_paths.openspec);
    openspec_home::folder(&project.path).await.map_err(failed)
}

/// The change with this name. Only names from the list are used, so a name is never a path.
pub(super) async fn find(
    server: &Server,
    project: &Project,
    wanted: &str,
) -> Result<ChangeInfo, Problem> {
    let folder = folder(server, project).await?;
    let changes = list_changes(project.path.clone()).await.map_err(failed)?;
    changes
        .into_iter()
        .find(|change| change.name == wanted && is_own(&folder, change, ""))
        .ok_or_else(|| {
            Problem::new("not_found", "There is no such change in this project.")
                .hint("Use the name from change_list.")
        })
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct ListArgs {
    /// Show archived changes instead of active ones.
    #[serde(default)]
    archived: bool,
    /// Part of a name.
    search: Option<String>,
    /// Rows per answer, up to 100. Default 25.
    limit: Option<u32>,
    /// `next_cursor` of the previous answer. Keep the other arguments the same.
    cursor: Option<String>,
}

fn row(change: &ChangeSummary) -> Value {
    let progress = |done: &u32, total: &u32| json!({"done": done, "total": total});
    let tasks = match &change.tasks {
        TaskProgressState::Missing => Value::Null,
        TaskProgressState::Counted { done, total } => progress(done, total),
        TaskProgressState::Unreadable { error } => json!({"error": clip(error, 200)}),
    };
    let mut row = json!({
        "name": change.info.name,
        "tasks": tasks,
        "last_modified": change.info.last_modified,
    });
    if let BeadsChangeState::Imported {
        done,
        total,
        epic_id,
        upstream,
        downstream,
    } = &change.beads
    {
        let names = |links: &[crate::commands::openspec::ChangeDepLink]| -> Vec<String> {
            links.iter().map(|link| link.slug.clone()).collect()
        };
        row["issues"] = progress(done, total);
        row["epic"] = json!(epic_id);
        row["needs_changes"] = json!(names(upstream));
        row["needed_by_changes"] = json!(names(downstream));
    }
    compact(row)
}

pub async fn list(server: &Server, project: &Project, args: ListArgs) -> Result<Reply, Problem> {
    let modules = Modules::of(server, project).await?;
    // Changes are worth showing even when their issues cannot be read.
    let (source, mut beads_error) = match modules.get(Module::Beads) {
        Presence::On => match beads::source(server, project).await {
            Ok(source) => (Some(source), None),
            Err(problem) => (None, Some(problem.code)),
        },
        _ => (None, None),
    };
    let folder = folder(server, project).await?;
    let summaries = load_change_summaries(&project.path, source.as_ref())
        .await
        .map_err(failed)?;
    if summaries.beads_error.is_some() {
        beads_error = Some("failed");
    }
    let search = args.search.unwrap_or_default().to_lowercase();
    let rows = summaries
        .changes
        .into_iter()
        .filter(|change| change.info.is_archived == args.archived)
        .filter(|change| change.info.name.to_lowercase().contains(&search))
        .filter(|change| is_own(&folder, &change.info, ""))
        .map(|mut change| {
            let counted = !matches!(change.tasks, TaskProgressState::Missing);
            let mut files = change.info.task_files.iter();
            if counted && !files.all(|file| is_own(&folder, &change.info, file)) {
                change.tasks = TaskProgressState::Missing;
            }
            change
        })
        .map(|change| (change.info.name.clone(), change))
        .collect();
    let query = json!(["changes", project.id, args.archived, search]).to_string();
    let page = page(rows, &query, args.limit, args.cursor.as_deref())?;
    let rows: Vec<Value> = page.rows.iter().map(row).collect();
    let mut reply = Reply::data(json!({"changes": rows}))
        .fact("total", page.total)
        .fact("next_cursor", page.next_cursor);
    if let Some(error) = beads_error {
        reply = reply.fact("issues_unavailable", error);
    }
    Ok(reply)
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct ReadArgs {
    /// Name of the change from change_list.
    change: String,
    /// Path of a document from the list this tool gives without `path`.
    path: Option<String>,
    /// `next_cursor` of the previous answer, to go on in a long document.
    cursor: Option<String>,
}

pub async fn read(server: &Server, project: &Project, args: ReadArgs) -> Result<Reply, Problem> {
    let change = find(server, project, &args.change).await?;
    let source = read_change_source(project.path.clone(), change.name)
        .await
        .map_err(failed)?;
    let mut files: Vec<(&str, SpecFile)> = Vec::new();
    files.extend(source.documents.into_iter().map(|file| ("document", file)));
    for capability in source.capabilities {
        files.push(("spec_change", capability.delta));
        files.extend(capability.main.map(|file| ("current_spec", file)));
    }
    let Some(path) = args.path else {
        if args.cursor.is_some() {
            return Err(Problem::new("invalid_arguments", "`cursor` needs `path`."));
        }
        let rows: Vec<Value> = files
            .iter()
            .map(|(kind, file)| {
                json!({"path": file.path, "kind": kind, "characters": file.text.chars().count()})
            })
            .collect();
        return Ok(Reply::data(json!({"documents": rows})));
    };
    // The path only picks from the files that belong to the change. It never reaches the disk.
    let Some((_, file)) = files.iter().find(|(_, file)| file.path == path) else {
        return Err(
            Problem::new("not_found", "This is not a document of the change.")
                .hint("Call change_read without `path` for the list."),
        );
    };
    let part = text_page(&file.text, args.cursor.as_deref())?;
    Ok(Reply::data(json!({"path": file.path, "text": part.text}))
        .fact("next_cursor", part.next_cursor))
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct ValidateArgs {
    /// Name of an active change from change_list.
    change: String,
}

pub async fn validate(
    server: &Server,
    project: &Project,
    args: ValidateArgs,
) -> Result<Reply, Problem> {
    let change = active(server, project, &args.change).await?;
    let openspec = server.settings().settings.binary_paths.openspec;
    let result = validate_open_spec_with_path(&project.path, &change.name, &openspec)
        .await
        .map_err(|error| {
            Problem::new("failed", "OpenSpec could not check the change.")
                .hint("The person may have to install OpenSpec or set its path in BeadSpec+.")
                .detail(error)
        })?;
    let errors: Vec<String> = result
        .errors
        .iter()
        .take(50)
        .map(|error| clip(error, 500))
        .collect();
    Ok(Reply::data(json!({"errors": errors}))
        .fact("valid", result.valid)
        .fact("total", result.errors.len()))
}

async fn active(server: &Server, project: &Project, name: &str) -> Result<ChangeInfo, Problem> {
    let change = find(server, project, name).await?;
    match change.is_archived {
        true => Err(Problem::new("archived", "This change is archived.")),
        false => Ok(change),
    }
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct IssuesArgs {
    /// Name of the change from change_list.
    change: String,
    /// Rows per answer, up to 100. Default 25.
    limit: Option<u32>,
    /// `next_cursor` of the previous answer. Keep the other arguments the same.
    cursor: Option<String>,
}

pub async fn issues(
    server: &Server,
    project: &Project,
    args: IssuesArgs,
) -> Result<Reply, Problem> {
    let change = find(server, project, &args.change).await?;
    let snapshot = beads::fresh(&beads::source(server, project).await?).await?;
    let rows = snapshot
        .change_issues(&change.slug)
        .map(|issue| (beads::sort_key(&issue.task), &issue.task))
        .collect();
    let query = json!(["change issues", project.id, change.name]).to_string();
    let page = page(rows, &query, args.limit, args.cursor.as_deref())?;
    Ok(beads::issues_reply(page, |task| beads::row(task)))
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct LinkArgs {
    /// Name of an active change from change_list.
    change: String,
    /// Id of the issue.
    id: String,
    /// `revision` from issue_show. If the issue changed since, nothing is written.
    expected_revision: Option<String>,
}

pub async fn link_issue(
    server: &Server,
    project: &Project,
    args: LinkArgs,
) -> Result<Reply, Problem> {
    let change = active(server, project, &args.change).await?;
    let label = format!("openspec:{}", change.slug);
    beads::add_label(server, project, args.id, label, args.expected_revision).await
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct TaskContextArgs {
    /// Name of an active change from change_list.
    change: String,
    /// Task number from tasks.md (for example `1.1`).
    task: String,
    /// Optional character budget (1000..=64000, default 8000).
    budget: Option<u32>,
}

pub async fn task_context(
    server: &Server,
    project: &Project,
    args: TaskContextArgs,
) -> Result<Reply, Problem> {
    let change = active(server, project, &args.change).await?;
    if project.path.starts_with("ssh://") {
        return Err(Problem::new(
            "unsupported",
            "Task context packs are available for local and WSL projects only.",
        ));
    }
    let root = project.path.clone();
    let slug = change.slug.clone();
    let task = args.task.trim().to_string();
    let budget = args.budget;
    let pack = tokio::task::spawn_blocking(move || {
        crate::spec_guard::build_task_context_pack(Path::new(&root), &slug, &task, budget)
    })
    .await
    .map_err(|e| failed(e.to_string()))?
    .map_err(|e| Problem::new("not_found", e))?;

    Ok(Reply::data(json!({ "context": pack.rendered }))
        .fact("change", pack.change_slug)
        .fact("task", pack.task_num)
        .fact("budget_chars", pack.budget_chars)
        .fact("used_chars", pack.used_chars)
        .fact("requirement_ids", pack.requirement_ids)
        .fact("omitted", pack.omitted))
}

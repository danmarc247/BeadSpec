//! `/api/invoke/<command>` JSON dispatcher for the Web View companion & full React SPA.

use serde::Deserialize;
use tokio::net::TcpStream;

use crate::commands::read::{TaskFilters, TasksResponse};

use super::http::write_json_response;
use super::{observer, ServerContext, WebCompanionStatus};

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct InvokeProjectArgs {
    #[serde(alias = "project_path")]
    project_path: Option<String>,
    #[serde(alias = "issue_id")]
    issue_id: Option<String>,
    #[serde(alias = "change_slug")]
    change_slug: Option<String>,
    #[serde(alias = "task_num")]
    task_num: Option<String>,
    #[serde(alias = "budget_chars")]
    budget_chars: Option<u32>,
    #[serde(alias = "status_filter")]
    status_filter: Option<Vec<String>>,
    #[serde(alias = "label_filter")]
    label_filter: Option<Vec<String>>,
    #[serde(alias = "sort_col")]
    sort_col: Option<String>,
    #[serde(alias = "sort_dir")]
    sort_dir: Option<String>,
    #[serde(alias = "slot_starts")]
    slot_starts: Option<Vec<f64>>,
    #[serde(alias = "include_plans")]
    include_plans: Option<bool>,
    filters: Option<TaskFilters>,
}

pub(super) async fn resolve_source(
    ctx: &ServerContext,
    project_path: &str,
) -> Result<Option<crate::db::pool::BeadsDataSource>, String> {
    if project_path.trim().is_empty() {
        return Err("Missing project_path".into());
    }
    match ctx.registry.get(project_path).await {
        Ok(source) => Ok(Some(source)),
        Err(_) if ctx.registry.is_open_without_beads(project_path).await => Ok(None),
        Err(_) => {
            let local = std::path::Path::new(project_path);
            let is_remote =
                project_path.starts_with("ssh://") || project_path.starts_with("wsl://");
            if !is_remote && !local.join(".beads").is_dir() {
                let _ = ctx.registry.register_without_beads(project_path).await;
                Ok(None)
            } else {
                ctx.registry
                    .get_or_connect(project_path, "", "")
                    .await
                    .map(Some)
            }
        }
    }
}

pub(crate) async fn handle_invoke(
    stream: &mut TcpStream,
    command: &str,
    body: &[u8],
    ctx: &ServerContext,
    editor: Option<&super::Editor>,
    keep_alive: bool,
) -> std::io::Result<()> {
    let args: serde_json::Value = if body.is_empty() {
        serde_json::json!({})
    } else {
        match serde_json::from_slice(body) {
            Ok(v) => v,
            Err(_) => {
                return write_json_response(
                    stream,
                    400,
                    "Bad Request",
                    &serde_json::json!({ "status": "error", "error": "Invalid JSON body." }),
                    keep_alive,
                )
                .await;
            }
        }
    };

    // Encode the large task list directly. Building a JSON value first would
    // allocate another object and string keys for every row in the snapshot.
    if command == "list_tasks" {
        return write_result(stream, list_tasks(ctx, args).await, keep_alive).await;
    }

    let result = match command {
        "web_project_permission"
        | "create_issue"
        | "change_issues"
        | "add_comment"
        | "send_comment"
        | "answer_question"
        | "get_city_needs"
        | "get_session_question"
        | "answer_city_session" => super::editor::dispatch(editor, ctx, command, args).await,
        _ => dispatch_invoke(command, args, ctx).await,
    };

    write_result(stream, result, keep_alive).await
}

async fn list_tasks(ctx: &ServerContext, args: serde_json::Value) -> Result<TasksResponse, String> {
    let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
    let path = parsed.project_path.unwrap_or_default();
    let Some(source) = resolve_source(ctx, &path).await? else {
        return Ok(TasksResponse {
            tasks: Vec::new(),
            total_count: 0,
            revision: 0,
        });
    };
    let snapshot = source.snapshot().await?;
    let mut response = crate::commands::read::filter_tasks(
        snapshot.rows().map(|row| &row.task),
        parsed.filters,
        parsed.status_filter,
        parsed.label_filter,
        parsed.sort_col,
        parsed.sort_dir,
    );
    response.revision = snapshot.revision;
    Ok(response)
}

async fn write_result<T: serde::Serialize + Sync>(
    stream: &mut TcpStream,
    result: Result<T, String>,
    keep_alive: bool,
) -> std::io::Result<()> {
    #[derive(serde::Serialize)]
    struct Success<T> {
        status: &'static str,
        data: T,
    }
    match result {
        Ok(data) => {
            write_json_response(
                stream,
                200,
                "OK",
                &Success { status: "ok", data },
                keep_alive,
            )
            .await
        }
        Err(error) => {
            write_json_response(
                stream,
                400,
                "Bad Request",
                &serde_json::json!({ "status": "error", "error": error }),
                keep_alive,
            )
            .await
        }
    }
}

pub(super) struct ScopedProject {
    pub path: String,
    #[cfg(unix)]
    pub directory: std::fs::File,
}

pub(super) async fn scoped_project(
    ctx: &ServerContext,
    args: &serde_json::Value,
) -> Result<ScopedProject, String> {
    let denied = "Project metadata is not available for this path.";
    let path = args["projectPath"].as_str().ok_or(denied)?;
    let granted = ctx
        .host_projects
        .read()
        .await
        .get(path)
        .cloned()
        .ok_or(denied)?;
    if !ctx
        .observed_projects
        .read()
        .await
        .iter()
        .any(|entry| entry == path)
        || crate::paths::file_identity(path.as_ref()) != Some(granted.clone())
        || crate::db::pool::canonical_path(path).as_deref() != Ok(path)
    {
        return Err(denied.into());
    }
    // Check the opened directory itself. A concurrent rename must not redirect
    // Git or city metadata reads between authorization and opening a child.
    #[cfg(unix)]
    let directory = {
        use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
        let file = std::fs::OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW)
            .open(path)
            .map_err(|_| denied)?;
        let meta = file.metadata().map_err(|_| denied)?;
        if granted
            != (crate::paths::FileIdentity::Unix {
                dev: meta.dev(),
                ino: meta.ino(),
            })
        {
            return Err(denied.into());
        }
        file
    };
    Ok(ScopedProject {
        path: path.to_owned(),
        #[cfg(unix)]
        directory,
    })
}

async fn issue_lookup(
    ctx: &ServerContext,
    command: &str,
    args: serde_json::Value,
) -> Result<serde_json::Value, String> {
    use crate::commands::read;
    use serde_json::json;

    let project = scoped_project(ctx, &args).await?;
    enum Lookup {
        Search(String),
        Similar(String),
        Summaries(Vec<String>),
    }
    let text = |name: &str| {
        args[name]
            .as_str()
            .filter(|s| s.len() <= 4096)
            .map(str::to_owned)
            .ok_or("Expected up to 4096 bytes of text.")
    };
    let lookup = match command {
        "search_tasks" => Lookup::Search(text("query")?),
        "find_similar_issues" => Lookup::Similar(text("title")?),
        "get_task_summaries" => {
            let ids = args["ids"]
                .as_array()
                .filter(|ids| ids.len() <= 512)
                .ok_or("Expected up to 512 issue IDs.")?;
            Lookup::Summaries(
                ids.iter()
                    .map(|id| {
                        id.as_str()
                            .filter(|s| !s.is_empty() && s.len() <= 512)
                            .map(str::to_owned)
                            .ok_or("Invalid issue ID.")
                    })
                    .collect::<Result<_, _>>()?,
            )
        }
        _ => return Err("Unknown lookup".into()),
    };
    let Some(source) = resolve_source(ctx, &project.path).await? else {
        return Ok(match lookup {
            Lookup::Summaries(ids) => json!({"revision":0, "tasks":[], "missing":ids}),
            _ => json!([]),
        });
    };
    let snapshot = source.snapshot().await?;
    tokio::task::spawn_blocking(move || match lookup {
        Lookup::Search(query) => json!(read::best_matches(
            snapshot.rows().map(|row| &row.task),
            &query
        )),
        Lookup::Similar(title) => json!(read::similar_issues(&snapshot, &title)),
        Lookup::Summaries(ids) => json!(read::summaries_from_snapshot(&snapshot, &ids)),
    })
    .await
    .map_err(|_| "Could not look up issues.".to_owned())
}

async fn dispatch_invoke(
    command: &str,
    args: serde_json::Value,
    ctx: &ServerContext,
) -> Result<serde_json::Value, String> {
    match command {
        "search_tasks" | "find_similar_issues" | "get_task_summaries" => {
            issue_lookup(ctx, command, args).await
        }
        "web_git_summary" => super::git::summary(ctx, args).await,
        "web_city_overview" => super::city::overview(ctx, args).await,
        "web_run_costs" => super::costs::summary(ctx, args).await,
        "web_companion_status" => {
            let observed = ctx.observed_projects.read().await.clone();
            let spa_available = ctx
                .static_dir
                .as_ref()
                .is_some_and(|dir| dir.join("index.html").is_file());
            let status = WebCompanionStatus::running_on(
                ctx.addr,
                ctx.token.as_ref().clone(),
                observed,
                spa_available,
            );
            serde_json::to_value(status).map_err(|e| e.to_string())
        }
        "list_observed_projects" => {
            let list = ctx.observed_projects.read().await.clone();
            serde_json::to_value(list).map_err(|e| e.to_string())
        }
        "add_observed_project" => {
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let path = parsed.project_path.unwrap_or_default();
            match observer::add_observed_project_inner(&ctx.observed_projects, &path).await {
                Ok(list) => {
                    let payload = serde_json::json!({
                        "project_count": list.len(),
                        "action": "added"
                    })
                    .to_string();
                    let _ = ctx
                        .events_tx
                        .send(format!("event: projects-updated\ndata: {payload}\n\n"));
                    serde_json::to_value(list).map_err(|e| e.to_string())
                }
                Err(err) => Err(err),
            }
        }
        "remove_observed_project" => {
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let path = parsed.project_path.unwrap_or_default();
            let list = observer::remove_observed_project_inner(&ctx.observed_projects, &path).await;
            let payload = serde_json::json!({
                "project_count": list.len(),
                "action": "removed"
            })
            .to_string();
            let _ = ctx
                .events_tx
                .send(format!("event: projects-updated\ndata: {payload}\n\n"));
            serde_json::to_value(list).map_err(|e| e.to_string())
        }
        "list_installed_tools" => {
            serde_json::to_value(crate::tools::installed_here().await).map_err(|e| e.to_string())
        }
        "get_multi_project_overview" => {
            let overview =
                observer::collect_multi_project_overview(&ctx.registry, &ctx.observed_projects)
                    .await;
            serde_json::to_value(overview).map_err(|e| e.to_string())
        }
        "list_projects" => {
            let observed = ctx.observed_projects.read().await.clone();
            if observed.is_empty() {
                crate::commands::project::list_projects()
                    .await
                    .and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string()))
            } else {
                let metas: Vec<crate::commands::project::ProjectMeta> = observed
                    .iter()
                    .map(|path| crate::commands::project::ProjectMeta {
                        project_path: path.clone(),
                        project_id: crate::commands::project::project_id_from_path(path),
                        name: observer::project_display_name(path),
                        prefix: String::new(),
                        compatible: true,
                        schema_message: String::new(),
                    })
                    .collect();
                serde_json::to_value(metas).map_err(|e| e.to_string())
            }
        }
        "connect_project" => {
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let project_path = parsed.project_path.unwrap_or_default();
            match resolve_source(ctx, &project_path).await {
                Ok(_) => {
                    let meta = crate::commands::project::ProjectMeta {
                        project_path: project_path.clone(),
                        project_id: crate::commands::project::project_id_from_path(&project_path),
                        name: observer::project_display_name(&project_path),
                        prefix: String::new(),
                        compatible: true,
                        schema_message: String::new(),
                    };
                    serde_json::to_value(meta).map_err(|e| e.to_string())
                }
                Err(err) => Err(err),
            }
        }
        "detect_project_capabilities" => {
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let project_path = parsed.project_path.unwrap_or_default();
            if project_path.trim().is_empty() {
                Err("Missing project_path".into())
            } else {
                crate::commands::project::detect_project_capabilities(project_path)
                    .await
                    .and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string()))
            }
        }
        "list_running_work" => Ok(serde_json::json!([])),
        "list_agent_runs" => Ok(serde_json::json!([])),
        "get_task" => {
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let project_path = parsed.project_path.unwrap_or_default();
            let issue_id = parsed.issue_id.unwrap_or_default();
            if issue_id.trim().is_empty() {
                Err("Missing issue_id".into())
            } else {
                match resolve_source(ctx, &project_path).await? {
                    Some(source) => crate::commands::read::load_task_detail(&source, &issue_id)
                        .await
                        .and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string())),
                    None => Err("Project has no Beads database".into()),
                }
            }
        }
        "get_task_history" => {
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let project_path = parsed.project_path.unwrap_or_default();
            let issue_id = parsed.issue_id.unwrap_or_default();
            if issue_id.trim().is_empty() {
                Err("Missing issue_id".into())
            } else {
                match resolve_source(ctx, &project_path).await? {
                    Some(source) => crate::commands::read::task_history(&source, &issue_id)
                        .await
                        .and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string())),
                    None => Ok(serde_json::json!([])),
                }
            }
        }
        "get_issue_revision" => {
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let project_path = parsed.project_path.unwrap_or_default();
            match resolve_source(ctx, &project_path).await? {
                Some(source) => source
                    .check_for_changes()
                    .await
                    .map(|c| serde_json::json!(c.revision)),
                None => Ok(serde_json::json!(0)),
            }
        }
        "get_progress_overview" => {
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let project_path = parsed.project_path.unwrap_or_default();
            if project_path.trim().is_empty() {
                Err("Missing project_path".into())
            } else {
                let _ = resolve_source(ctx, &project_path).await;
                crate::commands::progress::load_progress(
                    project_path,
                    parsed.slot_starts.unwrap_or_default(),
                    parsed.include_plans.unwrap_or(true),
                    &ctx.registry,
                )
                .await
                .and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string()))
            }
        }
        "list_changes" => {
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let project_path = parsed.project_path.unwrap_or_default();
            if project_path.trim().is_empty() {
                Err("Missing project_path".into())
            } else {
                crate::commands::openspec::list_changes(project_path)
                    .await
                    .and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string()))
            }
        }
        "list_ready_issues" | "get_needs_you" | "list_replies" | "get_workspace_context" => {
            use crate::commands::{external, needs_you, read};
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let path = parsed.project_path.unwrap_or_default();
            resolve_source(ctx, &path).await?;
            match command {
                "list_ready_issues" => read::load_ready_issues(path, &ctx.registry)
                    .await
                    .map(serde_json::to_value),
                "get_needs_you" => {
                    // What was put off is stored in the app, so everything is shown here.
                    let none = crate::needs_you::reminders::Reminders::new(None);
                    needs_you::load_needs_you(path, &ctx.registry, &none)
                        .await
                        .map(serde_json::to_value)
                }
                "list_replies" => needs_you::replies_of(path, &ctx.registry, &ctx.replies)
                    .await
                    .map(serde_json::to_value),
                _ => external::get_workspace_context(path)
                    .await
                    .map(serde_json::to_value),
            }?
            .map_err(|error| error.to_string())
        }
        "list_change_summaries" => {
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let project_path = parsed.project_path.unwrap_or_default();
            let source = resolve_source(ctx, &project_path).await?;
            crate::commands::openspec::load_change_summaries(&project_path, source.as_ref())
                .await
                .and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string()))
        }
        "read_main_specs" => {
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let project_path = parsed.project_path.unwrap_or_default();
            if project_path.trim().is_empty() {
                Err("Missing project_path".into())
            } else {
                crate::commands::spec_review::files::read_main_specs(project_path)
                    .await
                    .and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string()))
            }
        }
        "check_spec_coverage" => {
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let project_path = parsed.project_path.unwrap_or_default();
            if project_path.trim().is_empty() {
                Err("Missing project_path".into())
            } else {
                crate::commands::openspec::check_spec_coverage(project_path, parsed.change_slug)
                    .await
                    .and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string()))
            }
        }
        "build_task_context_pack" => {
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let project_path = parsed.project_path.unwrap_or_default();
            let change_slug = parsed.change_slug.unwrap_or_default();
            let task_num = parsed.task_num.unwrap_or_default();
            if project_path.trim().is_empty()
                || change_slug.trim().is_empty()
                || task_num.trim().is_empty()
            {
                Err("Missing project_path, change_slug, or task_num".into())
            } else {
                crate::commands::openspec::build_task_context_pack(
                    project_path,
                    change_slug,
                    task_num,
                    parsed.budget_chars,
                )
                .await
                .and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string()))
            }
        }
        "list_environments" => {
            let saved_hosts: Vec<String> = args
                .get("savedHosts")
                .or_else(|| args.get("saved_hosts"))
                .and_then(|v| serde_json::from_value(v.clone()).ok())
                .unwrap_or_default();
            let envs = crate::environments::list_environments(if saved_hosts.is_empty() {
                None
            } else {
                Some(saved_hosts)
            })
            .await?;
            serde_json::to_value(envs).map_err(|e| e.to_string())
        }
        "check_environment_health" => {
            let id = args
                .get("environmentId")
                .or_else(|| args.get("environment_id"))
                .and_then(serde_json::Value::as_str)
                .unwrap_or("local");
            let health = crate::environments::check_environment_health(id).await?;
            serde_json::to_value(health).map_err(|e| e.to_string())
        }
        "list_ssh_hosts" => {
            let hosts = crate::commands::locations::list_ssh_hosts().await;
            serde_json::to_value(hosts).map_err(|e| e.to_string())
        }
        "list_wsl_distributions" => crate::commands::locations::list_wsl_distributions()
            .await
            .and_then(|distros| serde_json::to_value(distros).map_err(|e| e.to_string())),
        "list_cli_commands" => args
            .get("program")
            .cloned()
            .ok_or_else(|| "Missing 'program'".to_string())
            .and_then(|v| {
                serde_json::from_value::<crate::cli::catalogue::CliProgram>(v)
                    .map_err(|e| e.to_string())
            })
            .and_then(|program| {
                serde_json::to_value(crate::cli::catalogue::catalogue(program))
                    .map_err(|e| e.to_string())
            }),
        other => Err(format!(
            "Command '{other}' is not exposed over the Web View companion."
        )),
    }
}

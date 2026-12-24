//! Asks the running window to show something, if the person allows it.
use super::projects::{Module, Modules, Project};
use super::reply::{Problem, Reply};
use super::{beads, changes, Server};
use crate::follow::{self, FocusRequest, FocusTarget, FocusView, Outcome};
use rmcp::schemars::JsonSchema;
use serde::Deserialize;

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct IssueArgs {
    /// Id of the issue.
    id: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct ChangeArgs {
    /// Name of the change from change_list.
    change: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(crate = "rmcp::schemars")]
pub struct ViewArgs {
    view: FocusView,
}

fn off() -> Problem {
    Problem::new("follow_off", "The window does not follow you.")
        .hint("The person can switch on \"Follow MCP context\" in the settings of BeadSpec+. Go on without it.")
}

fn check_on(server: &Server) -> Result<(), Problem> {
    match server.settings().settings.follow_mcp {
        true => Ok(()),
        false => Err(off()),
    }
}

async fn show(server: &Server, project: &Project, target: FocusTarget) -> Result<Reply, Problem> {
    let not_running = || {
        Problem::new(
            "app_not_running",
            "BeadSpec+ is not running. Nothing was shown.",
        )
        .hint("Go on without it.")
    };
    let data_dir = server.data_dir.as_deref().ok_or_else(not_running)?;
    let request = FocusRequest {
        project_path: project.path.clone(),
        target,
    };
    let outcome = follow::send(data_dir, &request).await.map_err(|error| {
        Problem::new("failed", "BeadSpec+ did not answer.").detail(error.to_string())
    })?;
    match outcome {
        None => Err(not_running()),
        Some(Outcome::Sent) => Ok(Reply::default().fact("sent", true)),
        Some(Outcome::Off) => Err(off()),
        Some(Outcome::NoWindow) => Err(Problem::new("no_window", "BeadSpec+ has no open window.")),
        Some(Outcome::UnknownProject) => Err(Problem::new(
            "unknown_project",
            "The BeadSpec+ app does not know this project.",
        )
        .hint("The person can open it in BeadSpec+ once.")),
    }
}

pub async fn issue(server: &Server, project: &Project, args: IssueArgs) -> Result<Reply, Problem> {
    check_on(server)?;
    let issue = beads::read(&beads::source(server, project).await?, &args.id).await?;
    let id = issue["id"].as_str().unwrap_or(&args.id).to_owned();
    show(server, project, FocusTarget::Issue { id }).await
}

pub async fn change(
    server: &Server,
    project: &Project,
    args: ChangeArgs,
) -> Result<Reply, Problem> {
    check_on(server)?;
    let name = changes::find(server, project, &args.change).await?.name;
    show(server, project, FocusTarget::Change { name }).await
}

pub async fn view(server: &Server, project: &Project, args: ViewArgs) -> Result<Reply, Problem> {
    check_on(server)?;
    let needed = match args.view {
        FocusView::Openspec => Some(Module::OpenSpec),
        FocusView::GasCity => Some(Module::GasCity),
        FocusView::CodeFlows => Some(Module::Code),
        FocusView::Issues | FocusView::Focus | FocusView::Ready | FocusView::Health => {
            Some(Module::Beads)
        }
        FocusView::Progress | FocusView::Activity => None,
    };
    if let Some(module) = needed {
        Modules::of(server, project).await?.require(module)?;
    }
    show(server, project, FocusTarget::View { view: args.view }).await
}

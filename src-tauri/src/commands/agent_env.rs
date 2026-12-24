//! Commands for the "Agent environments" pages. The work happens in `crate::agent_env`.

use tauri_plugin_opener::OpenerExt;

use crate::agent_env::find::{find_agent_apps as find, AgentAppsReport, LocalPlaces};
use crate::agent_env::open::{make_worktree, open_folder, plan, AgentAppRequest, Step};
use crate::agent_env::AgentApp;
use crate::traceability::Workspace;

/// Which of `apps` are on this computer and where the project lives. Starts none of them.
#[tauri::command]
#[specta::specta]
pub async fn find_agent_apps(
    target_path: Option<String>,
    apps: Vec<AgentApp>,
) -> Result<AgentAppsReport, String> {
    find(target_path.as_deref(), &apps).await
}

/// `owner/name` of the project on GitHub, or null.
#[tauri::command]
#[specta::specta]
pub async fn get_github_repository(project_path: String) -> Option<String> {
    let workspace = Workspace::open(&project_path).ok()?;
    crate::traceability::github_repository(&workspace).await
}

/// Opens a draft, a folder, a session or a new worktree in an agent environment. Only on a click.
#[tauri::command]
#[specta::specta]
pub async fn open_in_agent_app(
    app_handle: tauri::AppHandle,
    agent_app: AgentApp,
    request: AgentAppRequest,
) -> Result<(), String> {
    match plan(agent_app, &request)? {
        Step::Link(link) => app_handle
            .opener()
            .open_url(link, None::<&str>)
            .map_err(|error| format!("This computer did not open the link: {error}")),
        Step::Folder(folder) => {
            open_folder(agent_app, &folder, &LocalPlaces::of_this_computer()).await
        }
        Step::Worktree { folder, name } => {
            make_worktree(&folder, &name, &LocalPlaces::of_this_computer()).await
        }
    }
}

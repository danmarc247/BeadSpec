//! Tauri IPC commands for setting up coding agents.

use tauri::Manager as _;

use crate::agents::{AgentActionKind, AgentActionResult, AgentId, AgentPlan, CodingAgentsReport};

fn data_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    app.path().app_data_dir().map_err(|error| error.to_string())
}

/// Which coding agents there are where the project lives, and what they have from BeadSpec.
#[tauri::command]
#[specta::specta]
pub async fn inspect_coding_agents(
    app: tauri::AppHandle,
    target_path: Option<String>,
) -> Result<CodingAgentsReport, String> {
    crate::agents::inspect(target_path.as_deref(), &data_dir(&app)?).await
}

/// The exact change an action would make. Changes nothing.
#[tauri::command]
#[specta::specta]
pub async fn preview_coding_agent_change(
    app: tauri::AppHandle,
    target_path: Option<String>,
    agent_id: AgentId,
    action: AgentActionKind,
    replace_own: bool,
) -> Result<AgentPlan, String> {
    let data_dir = data_dir(&app)?;
    crate::agents::preview(
        target_path.as_deref(),
        &data_dir,
        agent_id,
        action,
        replace_own,
    )
    .await
}

/// Makes a change the user agreed to. `token` is that of the plan they saw; if the change
/// would be another one by now, nothing is written.
#[tauri::command]
#[specta::specta]
pub async fn apply_coding_agent_change(
    app: tauri::AppHandle,
    target_path: Option<String>,
    agent_id: AgentId,
    action: AgentActionKind,
    replace_own: bool,
    token: String,
) -> Result<AgentActionResult, String> {
    let data_dir = data_dir(&app)?;
    let path = target_path.as_deref();
    crate::agents::apply(path, &data_dir, agent_id, action, replace_own, &token).await
}

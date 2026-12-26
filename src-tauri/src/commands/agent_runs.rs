//! Tauri commands for BeadSpec+ agent runs.

use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

use crate::agent_runs::protocol::{
    AgentRunAnswer, AgentRunLog, AgentRunSummary, StartAgentRunRequest, AGENT_RUN_EVENT,
};
use crate::agent_runs::{AgentRunManager, EventSink};
use crate::db::pool::ProjectRegistry;
use crate::permissions::require_write_in_project;
use crate::settings::AppSettings;

/// Lists active and persisted agent runs for a project (optionally filtered by change name).
#[tauri::command]
pub async fn list_agent_runs(
    project_path: String,
    change_name: Option<String>,
    manager: State<'_, Arc<AgentRunManager>>,
) -> Result<Vec<AgentRunSummary>, String> {
    let manager = manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        manager.list_runs(&project_path, change_name.as_deref())
    })
    .await
    .map_err(|error| format!("Task failed: {error}"))?
}

/// Starts a new agent run under the configured driver, permission mode, and hard limits.
#[tauri::command]
pub async fn start_agent_run(
    request: StartAgentRunRequest,
    app: AppHandle,
    manager: State<'_, Arc<AgentRunManager>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<AgentRunSummary, String> {
    require_write_in_project(&settings, &registry, &request.project_path).await?;
    let sink: EventSink = Arc::new(move |envelope| {
        let _ = app.emit(AGENT_RUN_EVENT, envelope);
    });
    manager.start_run(request, sink)
}

/// Sends a question answer, tool approval/denial, or user follow-up message to an active run.
#[tauri::command]
pub async fn answer_agent_run(
    run_id: String,
    answer: AgentRunAnswer,
    manager: State<'_, Arc<AgentRunManager>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<AgentRunSummary, String> {
    let project = manager.project_of(&run_id)?;
    require_write_in_project(&settings, &registry, &project).await?;
    manager.answer_run(&run_id, answer)
}

/// Stops an active agent run and kills its process tree cleanly.
#[tauri::command]
pub async fn stop_agent_run(
    run_id: String,
    manager: State<'_, Arc<AgentRunManager>>,
) -> Result<AgentRunSummary, String> {
    manager.stop_run(&run_id).await
}

/// Returns the persisted run summary and bounded sanitized event log for `run_id`.
#[tauri::command]
pub async fn get_agent_run_log(
    run_id: String,
    manager: State<'_, Arc<AgentRunManager>>,
) -> Result<AgentRunLog, String> {
    let manager = manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || manager.get_run_log(&run_id))
        .await
        .map_err(|error| format!("Task failed: {error}"))?
}

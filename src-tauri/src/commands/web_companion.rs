//! Tauri IPC commands for the opt-in loopback Web View companion server and multi-project observation.

use tauri::State;

use crate::web_companion::{MultiProjectOverview, WebCompanion, WebCompanionStatus};

#[tauri::command]
pub async fn start_web_companion(
    port: Option<u16>,
    bind_host: Option<String>,
    companion: State<'_, WebCompanion>,
) -> Result<WebCompanionStatus, String> {
    companion.start(bind_host.as_deref(), port, None).await
}

#[tauri::command]
pub async fn stop_web_companion(
    companion: State<'_, WebCompanion>,
) -> Result<WebCompanionStatus, String> {
    Ok(companion.stop().await)
}

#[tauri::command]
pub async fn web_companion_status(
    companion: State<'_, WebCompanion>,
) -> Result<WebCompanionStatus, String> {
    Ok(companion.status().await)
}

#[tauri::command]
pub async fn list_observed_projects(
    companion: State<'_, WebCompanion>,
) -> Result<Vec<String>, String> {
    Ok(companion.list_observed_projects().await)
}

#[tauri::command]
pub async fn add_observed_project(
    project_path: String,
    companion: State<'_, WebCompanion>,
) -> Result<Vec<String>, String> {
    companion.add_observed_project(&project_path).await
}

#[tauri::command]
pub async fn remove_observed_project(
    project_path: String,
    companion: State<'_, WebCompanion>,
) -> Result<Vec<String>, String> {
    companion.remove_observed_project(&project_path).await
}

#[tauri::command]
pub async fn get_multi_project_overview(
    companion: State<'_, WebCompanion>,
) -> Result<MultiProjectOverview, String> {
    Ok(companion.get_multi_project_overview().await)
}

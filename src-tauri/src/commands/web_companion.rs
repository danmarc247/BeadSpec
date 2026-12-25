//! Tauri IPC commands for the opt-in loopback Web View companion server.

use tauri::State;

use crate::web_companion::{WebCompanion, WebCompanionStatus};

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

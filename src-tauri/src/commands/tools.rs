//! Tauri IPC commands for inspecting and managing companion CLI tools.

use std::sync::{Arc, Mutex};

use crate::settings::AppSettings;
use crate::tools::{ToolActionKind, ToolActionResult, ToolsEnvironmentReport};

/// Which tools are installed where the project lives, and the command for each change.
/// Only `check_latest` contacts the internet.
#[tauri::command]
#[specta::specta]
pub async fn inspect_tools(
    target_path: Option<String>,
    check_latest: bool,
    settings: tauri::State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<ToolsEnvironmentReport, String> {
    let binary_paths = settings
        .lock()
        .unwrap_or_else(|err| err.into_inner())
        .binary_paths
        .clone();
    crate::tools::inspect(target_path, check_latest, &binary_paths).await
}

/// Install, update or remove one tool. `confirmed_command` is the text the user
/// agreed to; any other command is refused.
#[tauri::command]
#[specta::specta]
pub async fn run_tool_action(
    target_path: Option<String>,
    tool_id: String,
    action: ToolActionKind,
    confirmed_command: String,
    settings: tauri::State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<ToolActionResult, String> {
    let binary_paths = settings
        .lock()
        .unwrap_or_else(|err| err.into_inner())
        .binary_paths
        .clone();
    crate::tools::run_action(
        target_path,
        &tool_id,
        action,
        &confirmed_command,
        &binary_paths,
    )
    .await
}

/// Stop the running install, update or removal. Returns false when none is running.
#[tauri::command]
#[specta::specta]
pub fn cancel_tool_action() -> bool {
    crate::tools::exec::cancel_running()
}

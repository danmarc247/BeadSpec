//! Tauri IPC commands for inspecting and managing companion CLI tools.

use std::sync::{Arc, Mutex};

use crate::settings::AppSettings;
use crate::tools::{ToolActionKind, ToolActionResult, ToolsEnvironmentReport};

/// Inspect installed status, versions, package managers, and action plans for
/// `bd`, `openspec`, `gc`, and `gitnexus` in the active environment (Local, WSL, or SSH).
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

/// Run a server-generated install, update, or uninstall plan for an allowlisted
/// tool (`bd`, `openspec`, `gc`, `gitnexus`) and re-probe its verified version.
#[tauri::command]
#[specta::specta]
pub async fn run_tool_action(
    target_path: Option<String>,
    tool_id: String,
    action: ToolActionKind,
    settings: tauri::State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<ToolActionResult, String> {
    let binary_paths = settings
        .lock()
        .unwrap_or_else(|err| err.into_inner())
        .binary_paths
        .clone();
    crate::tools::run_action(target_path, tool_id, action, &binary_paths).await
}

//! Tauri command for opt-in local coding-agent cost & token log scanning.

use crate::local_agent_costs::{scan_local_agent_costs, LocalAgentCost};

/// Reads token and estimated cost counters from local coding-agent session logs
/// (`~/.claude`, `~/.codex`, OpenCode) matching `project_path`.
///
/// Strictly read-only, local-only, and invoked only when the user opts in via
/// `settings.localAgentCosts`.
#[tauri::command]
pub async fn list_local_agent_costs(project_path: String) -> Result<Vec<LocalAgentCost>, String> {
    tauri::async_runtime::spawn_blocking(move || scan_local_agent_costs(&project_path))
        .await
        .map_err(|error| format!("Task failed: {error}"))
}

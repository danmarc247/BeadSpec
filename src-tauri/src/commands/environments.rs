//! Tauri IPC commands for unified environments discovery and health checks.

use crate::environments::{self, EnvironmentEntry, EnvironmentHealth};

#[tauri::command]
pub async fn list_environments(
    saved_hosts: Option<Vec<String>>,
) -> Result<Vec<EnvironmentEntry>, String> {
    environments::list_environments(saved_hosts).await
}

#[tauri::command]
pub async fn check_environment_health(environment_id: String) -> Result<EnvironmentHealth, String> {
    environments::check_environment_health(&environment_id).await
}

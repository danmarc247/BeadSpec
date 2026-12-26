//! Tauri IPC commands for adding a project: choose a place, check it, and set up Beads there.

use std::sync::{Arc, Mutex};

use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

use crate::db::pool::ProjectRegistry;
use crate::locations::{self, EnvironmentLook, LocationProblem, ProjectLocation, WslDistributions};
use crate::permissions::{is_remote_project, require_write_state};
use crate::settings::{AppSettings, BinaryPaths};
use crate::tools::beads_setup::{self, BeadsSetupPlan, BeadsSetupResult};

/// Opens the folder picker of the system. Returns null when it was closed without a choice.
#[tauri::command]
pub async fn pick_folder(
    start: Option<String>,
    app: AppHandle,
    window: tauri::WebviewWindow,
) -> Result<Option<String>, String> {
    let mut picker = app
        .dialog()
        .file()
        .set_title("Choose a project folder")
        .set_parent(&window);
    if let Some(folder) = locations::picker_start(start.as_deref()) {
        picker = picker.set_directory(folder);
    }
    let (answer, chosen) = tokio::sync::oneshot::channel();
    picker.pick_folder(move |folder| {
        let _ = answer.send(folder);
    });
    let Some(folder) = chosen.await.ok().flatten() else {
        return Ok(None);
    };
    let path = folder
        .into_path()
        .map_err(|error| format!("This folder cannot be used: {error}"))?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// Whether a folder can be added, and what it already has. Only reads.
#[tauri::command]
pub async fn check_project_location(address: String) -> Result<ProjectLocation, LocationProblem> {
    locations::check(&address).await
}

/// Test the connection to a computer and list the projects in its usual folders. Only reads.
/// An empty address is this computer.
#[tauri::command]
pub async fn look_at_environment(address: String) -> Result<EnvironmentLook, LocationProblem> {
    locations::look(&address).await
}

/// Host names from the user's own SSH configuration, as suggestions.
#[tauri::command]
pub async fn list_ssh_hosts() -> Vec<String> {
    locations::ssh_hosts()
}

#[tauri::command]
pub async fn list_wsl_distributions() -> Result<WslDistributions, String> {
    locations::wsl_distributions().await
}

fn binary_paths(settings: &Mutex<AppSettings>) -> BinaryPaths {
    settings
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .binary_paths
        .clone()
}

/// The command that would start a Beads work list in this folder. Runs nothing.
#[tauri::command]
pub async fn preview_beads_setup(
    address: String,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<BeadsSetupPlan, String> {
    let paths = binary_paths(&settings);
    beads_setup::preview(&address, &paths).await
}

/// Start a Beads work list. `confirmed_command` is the text the user agreed to; any other
/// command is refused. `cancel_tool_action` stops it.
#[tauri::command]
pub async fn run_beads_setup(
    address: String,
    confirmed_command: String,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<BeadsSetupResult, String> {
    // A remote folder that is being added is no project yet, so nobody could choose its permission.
    if !is_remote_project(&address) || registry.is_open_without_beads(&address).await {
        require_write_state(&settings, &address)?;
    }
    let paths = binary_paths(&settings);
    beads_setup::run(&address, &confirmed_command, &paths).await
}

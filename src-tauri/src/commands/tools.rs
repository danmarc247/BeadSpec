//! Tauri IPC commands for inspecting and managing companion CLI tools.

use std::sync::{Arc, Mutex};

use crate::settings::AppSettings;
use crate::tools::latest::{LatestCheck, VersionBook};
use crate::tools::pinned::ProjectToolPins;
use crate::tools::probe::ThisComputer;
use crate::tools::release::AppRelease;
use crate::tools::setup::ToolSetup;
use crate::tools::{ConfirmedAction, ToolActionResult, ToolsEnvironmentReport};

fn this_computer(settings: &Mutex<AppSettings>) -> ThisComputer {
    let settings = settings.lock().unwrap_or_else(|err| err.into_inner());
    ThisComputer::new(settings.binary_paths.clone())
}

/// Which tools are installed where the project lives, and the command for each change.
/// Contacts the internet only for the newest versions, and with `Known` not at all.
#[tauri::command]
pub async fn inspect_tools(
    target_path: Option<String>,
    check: LatestCheck,
    settings: tauri::State<'_, Arc<Mutex<AppSettings>>>,
    book: tauri::State<'_, VersionBook>,
) -> Result<ToolsEnvironmentReport, String> {
    let here = this_computer(&settings);
    crate::tools::inspect(target_path, check, &here, &book).await
}

/// Whether there is a newer version of BeadSpec+, and what it changes.
#[tauri::command]
pub async fn check_app_release(
    check: LatestCheck,
    app: tauri::AppHandle,
    book: tauri::State<'_, VersionBook>,
) -> Result<AppRelease, String> {
    let has_key = crate::self_update::has_key(&app);
    Ok(crate::tools::release::check_app(&book, check, has_key).await)
}

/// The commands that install the named tools and what they need, in the right order.
#[tauri::command]
pub async fn plan_tool_setup(
    target_path: Option<String>,
    tool_ids: Vec<String>,
    settings: tauri::State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<ToolSetup, String> {
    let here = this_computer(&settings);
    crate::tools::setup::plan_setup(target_path, &tool_ids, &here).await
}

/// Install, update, restore or remove one tool. Only the command that the user
/// agreed to is run; any other command is refused.
#[tauri::command]
pub async fn run_tool_action(
    target_path: Option<String>,
    confirmed: ConfirmedAction,
    settings: tauri::State<'_, Arc<Mutex<AppSettings>>>,
    book: tauri::State<'_, VersionBook>,
) -> Result<ToolActionResult, String> {
    if let Some(path) = target_path.as_deref() {
        crate::permissions::require_write_state(&settings, path)?;
    }
    let here = this_computer(&settings);
    crate::tools::run_action(target_path, &confirmed, &here, &book).await
}

/// Stop the running install, update or removal. Returns false when none is running.
#[tauri::command]
pub fn cancel_tool_action() -> bool {
    crate::tools::exec::cancel_running()
}

/// Read optional project-level version pins from `.beadspec-tools.json`, `mise.toml`,
/// or `.tool-versions` in the project root.
#[tauri::command]
pub async fn read_project_tool_pins(project_path: String) -> Result<ProjectToolPins, String> {
    Ok(crate::tools::pinned::read_project_tool_pins(&project_path).await)
}

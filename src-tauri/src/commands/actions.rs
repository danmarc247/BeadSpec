//! The actions of the tools. See [`crate::actions`].
use crate::actions::undo_store::{UndoInfo, UndoStore};
use crate::actions::{ActionOutcome, ActionRequest, ActionUndoOutcome, Actions};
use crate::db::pool::ProjectRegistry;
use crate::permissions::{require_write_for_source, require_write_state};
use crate::settings::AppSettings;
use std::sync::{Arc, Mutex};
use tauri::State;

#[tauri::command]
pub async fn run_action(
    project_path: String,
    request: ActionRequest,
    token: Option<String>,
    registry: State<'_, Arc<ProjectRegistry>>,
    actions: State<'_, Actions>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<ActionOutcome, String> {
    require_write_state(&settings, &project_path)?;
    let source = registry.get(&project_path).await?;
    require_write_for_source(&settings, &source)?;
    let store = UndoStore::in_app_data()?;
    actions
        .run_with_settings(&source, &store, Some(&settings), &request, token.as_deref())
        .await
}

#[tauri::command]
pub async fn undo_action(
    project_path: String,
    entry: String,
    token: Option<String>,
    registry: State<'_, Arc<ProjectRegistry>>,
    actions: State<'_, Actions>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<ActionUndoOutcome, String> {
    require_write_state(&settings, &project_path)?;
    let source = registry.get(&project_path).await?;
    require_write_for_source(&settings, &source)?;
    let store = UndoStore::in_app_data()?;
    actions
        .undo(&source, &store, &entry, token.as_deref())
        .await
}

/// What can be undone in this project, newest first. Also after a restart.
#[tauri::command]
pub async fn list_undo(
    project_path: String,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<Vec<UndoInfo>, String> {
    let source = registry.get(&project_path).await?;
    let store = UndoStore::in_app_data()?;
    let project = source.project_path.clone();
    tokio::task::spawn_blocking(move || store.list(&project))
        .await
        .map_err(|error| error.to_string())
}

//! The actions of the tools. See [`crate::actions`].
use crate::actions::undo_store::{UndoInfo, UndoStore};
use crate::actions::{ActionOutcome, ActionRequest, ActionUndoOutcome, Actions};
use crate::db::pool::ProjectRegistry;
use crate::settings::AppSettings;
use std::sync::{Arc, Mutex};
use tauri::State;

#[tauri::command]
pub async fn run_action(
    project_path: String,
    request: ActionRequest,
    token: Option<String>,
    registry: State<'_, Arc<ProjectRegistry>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
    actions: State<'_, Actions>,
) -> Result<ActionOutcome, String> {
    let source = registry.get(&project_path).await?;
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
) -> Result<ActionUndoOutcome, String> {
    let source = registry.get(&project_path).await?;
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

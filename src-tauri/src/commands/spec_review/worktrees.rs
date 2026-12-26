//! Tauri commands for OpenSpec change worktrees.

use super::blocking;
use crate::db::pool::ProjectRegistry;
use crate::openspec_worktrees::{self, ChangeWorktree, WorktreeRemoveOutcome};
use crate::permissions::require_write_in_project;
use crate::settings::AppSettings;
use std::sync::{Arc, Mutex};
use tauri::State;

/// Lists Git/Beads worktrees linked to an OpenSpec change.
#[tauri::command]
pub async fn list_change_worktrees(
    project_path: String,
    change_name: String,
) -> Result<Vec<ChangeWorktree>, String> {
    blocking(move || openspec_worktrees::list_change_worktrees(&project_path, &change_name)).await
}

/// Creates (or returns an existing) worktree for an OpenSpec change.
#[tauri::command]
pub async fn create_change_worktree(
    project_path: String,
    change_name: String,
    base_ref: Option<String>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<ChangeWorktree, String> {
    require_write_in_project(&settings, &registry, &project_path).await?;
    blocking(move || {
        openspec_worktrees::create_change_worktree(&project_path, &change_name, base_ref.as_deref())
    })
    .await
}

/// Removes a worktree linked to an OpenSpec change.
///
/// Refuses dirty or unmerged worktrees unless `confirmed` is explicitly true.
#[tauri::command]
pub async fn remove_change_worktree(
    project_path: String,
    change_name: String,
    worktree_path: String,
    confirmed: Option<bool>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<WorktreeRemoveOutcome, String> {
    require_write_in_project(&settings, &registry, &project_path).await?;
    blocking(move || {
        openspec_worktrees::remove_change_worktree(
            &project_path,
            &change_name,
            &worktree_path,
            confirmed.unwrap_or(false),
        )
    })
    .await
}

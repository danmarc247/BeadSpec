//! Commands for "Open in editor". The work happens in `crate::editors`.

use crate::agent_env::find::LocalPlaces;
use crate::editors::find::{find_all, FoundEditor};
use crate::editors::open::{open, EditorChoice, EditorError, EditorFile};

/// The editors on this computer. Starts none of them.
#[tauri::command]
pub async fn find_editors() -> Vec<FoundEditor> {
    tokio::task::spawn_blocking(|| find_all(&LocalPlaces::of_this_computer()))
        .await
        .unwrap_or_default()
}

/// Opens one file of a project in the editor that the user chose. Only on a click.
#[tauri::command]
pub async fn open_in_editor(editor: EditorChoice, file: EditorFile) -> Result<(), EditorError> {
    open(&editor, &file, &LocalPlaces::of_this_computer()).await
}

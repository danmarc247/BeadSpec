//! Routes messages from registered adapters. No tokens or message bodies cross IPC.
use crate::gascity::external_chat::{ExternalChatBinding, ExternalChatChange};
use crate::gascity::GasCity;
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub async fn list_city_bindings(
    city_path: String,
    session_id: String,
    gas: State<'_, Arc<GasCity>>,
) -> Result<Vec<ExternalChatBinding>, String> {
    gas.bindings(&city_path, &session_id).await
}

#[tauri::command]
pub async fn change_city_binding(
    city_path: String,
    change: ExternalChatChange,
    gas: State<'_, Arc<GasCity>>,
) -> Result<(), String> {
    gas.change_binding(&city_path, &change).await
}

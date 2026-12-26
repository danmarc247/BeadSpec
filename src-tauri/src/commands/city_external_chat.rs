//! Conversations and routes of registered adapters. Only read after the user opens the list.
use crate::gascity::external_chat::{
    ExternalChat, ExternalChatChange, ExternalConversation, ExternalGroupChange, ExternalMessage,
};
use crate::gascity::GasCity;
use crate::permissions::require_write_state;
use crate::settings::AppSettings;
use std::sync::{Arc, Mutex};
use tauri::State;

#[tauri::command]
pub async fn list_external_chat(
    city_path: String,
    gas: State<'_, Arc<GasCity>>,
) -> Result<ExternalChat, String> {
    gas.external_chat(&city_path).await
}

/// The newest messages of one conversation, oldest first.
#[tauri::command]
pub async fn read_external_messages(
    city_path: String,
    conversation: ExternalConversation,
    limit: u32,
    gas: State<'_, Arc<GasCity>>,
) -> Result<Vec<ExternalMessage>, String> {
    gas.external_messages(&city_path, &conversation, limit)
        .await
}

#[tauri::command]
pub async fn change_city_binding(
    city_path: String,
    change: ExternalChatChange,
    gas: State<'_, Arc<GasCity>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<(), String> {
    require_write_state(&settings, &city_path)?;
    gas.change_binding(&city_path, &change).await
}

#[tauri::command]
pub async fn change_external_group(
    city_path: String,
    change: ExternalGroupChange,
    gas: State<'_, Arc<GasCity>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<(), String> {
    require_write_state(&settings, &city_path)?;
    gas.change_external_group(&city_path, &change).await
}

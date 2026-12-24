//! Registry settings belong to the local gc user, not to an individual city.
use crate::gascity::{registry::PackRegistryEntry, GasCity};
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub async fn list_pack_registries(
    gas: State<'_, Arc<GasCity>>,
) -> Result<Vec<PackRegistryEntry>, String> {
    gas.pack_registries().await
}

/// A missing source removes the named registry.
#[tauri::command]
pub async fn change_pack_registry(
    name: String,
    source: Option<String>,
    gas: State<'_, Arc<GasCity>>,
) -> Result<(), String> {
    gas.change_registry(&name, source.as_deref()).await
}

/// Only constructs the request. This command has no submit mode.
#[tauri::command]
pub async fn preview_pack_publish(
    path: String,
    gas: State<'_, Arc<GasCity>>,
) -> Result<String, String> {
    gas.publish_preview(&path).await
}

#[tauri::command]
pub async fn submit_pack_publish(
    path: String,
    reviewed: String,
    gas: State<'_, Arc<GasCity>>,
) -> Result<String, String> {
    gas.submit_publish(&path, &reviewed).await
}

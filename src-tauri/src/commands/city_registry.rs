//! Registry settings belong to the local gc user, not to an individual city.
use crate::gascity::publish::{PublishOptions, PublishRequest, RegistryAccount};
use crate::gascity::{packs::model::PackAccess, GasCity};
use std::sync::Arc;
use tauri::State;

/// Adds a registry, or removes it when there is no source. With `check`, only a list that Gas City
/// can use is saved.
#[tauri::command]
pub async fn change_pack_registry(
    name: String,
    source: Option<String>,
    check: bool,
    gas: State<'_, Arc<GasCity>>,
) -> Result<(), String> {
    gas.change_registry(&name, source.as_deref(), check).await
}

/// Only constructs the request. This command has no submit mode.
#[tauri::command]
pub async fn preview_pack_publish(
    options: PublishOptions,
    gas: State<'_, Arc<GasCity>>,
) -> Result<String, String> {
    gas.publish_preview(&options).await
}

#[tauri::command]
pub async fn submit_pack_publish(
    options: PublishOptions,
    reviewed: String,
    gas: State<'_, Arc<GasCity>>,
) -> Result<String, String> {
    gas.submit_publish(&options, &reviewed).await
}

/// Who is signed in at the registry, and the publish requests of this account.
#[tauri::command]
pub async fn get_registry_account(
    registry: Option<String>,
    gas: State<'_, Arc<GasCity>>,
) -> Result<RegistryAccount, String> {
    gas.registry_account(registry.as_deref()).await
}

/// One publish request with the answers of the registry.
#[tauri::command]
pub async fn get_publish_request(
    id: String,
    registry: Option<String>,
    gas: State<'_, Arc<GasCity>>,
) -> Result<PublishRequest, String> {
    gas.publish_request(&id, registry.as_deref()).await
}

/// How Gas City gets into private repositories of packs. Secrets are not part of the answer.
#[tauri::command]
pub async fn list_pack_access(
    city_path: String,
    gas: State<'_, Arc<GasCity>>,
) -> Result<Vec<PackAccess>, String> {
    gas.pack_access(&city_path).await
}

/// Writes a token into a file for the user alone and returns its path.
#[tauri::command]
pub async fn save_pack_token(
    token: String,
    gas: State<'_, Arc<GasCity>>,
) -> Result<String, String> {
    gas.save_pack_token(&token)
}

/// Deletes a file of `save_pack_token`.
#[tauri::command]
pub async fn discard_pack_token(file: String, gas: State<'_, Arc<GasCity>>) -> Result<(), String> {
    gas.discard_pack_token(&file)
}

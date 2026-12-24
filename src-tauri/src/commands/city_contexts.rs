//! Saved Gas City contexts. The frontend cannot supply a URL or command.
use crate::gascity::contexts::{RemoteCityContext, RemoteCityStatus};
use crate::gascity::GasCity;
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub async fn list_remote_cities(
    gas: State<'_, Arc<GasCity>>,
) -> Result<Vec<RemoteCityContext>, String> {
    gas.remote_cities().await
}

#[tauri::command]
pub async fn read_remote_city(
    key: String,
    gas: State<'_, Arc<GasCity>>,
) -> Result<RemoteCityStatus, String> {
    gas.read_remote(&key).await
}

#[tauri::command]
pub async fn pause_remote_city(
    key: String,
    paused: bool,
    gas: State<'_, Arc<GasCity>>,
) -> Result<(), String> {
    gas.pause_remote(&key, paused).await
}

/// Only used after explicit approval of the named context's saved helper.
#[tauri::command]
pub async fn access_remote_city(
    key: String,
    paused: Option<bool>,
    gas: State<'_, Arc<GasCity>>,
) -> Result<Option<RemoteCityStatus>, String> {
    gas.access_remote(&key, paused).await
}

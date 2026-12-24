//! Tauri commands for the sessions, agents and providers of a city.
use crate::gascity::model::*;
use crate::gascity::GasCity;
use std::sync::Arc;
use tauri::State;

type Gas<'a> = State<'a, Arc<GasCity>>;

/// Starts an agent, which works on the account of the user and can cost money.
/// `None` when it is accepted, but does not run yet.
#[tauri::command]
pub async fn start_city_session(
    city_path: String,
    session: NewSession,
    gas: Gas<'_>,
) -> Result<Option<SessionRow>, String> {
    gas.start_session(&city_path, &session).await
}

/// The coding agents that a running city can start, and what they start with.
#[tauri::command]
pub async fn list_city_providers(city_path: String, gas: Gas<'_>) -> Result<CityProviders, String> {
    gas.providers(&city_path).await
}

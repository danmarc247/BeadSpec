//! Tauri commands for the sessions, agents and providers of a city.
use crate::gascity::model::*;
use crate::gascity::GasCity;
use crate::permissions::require_write_state;
use crate::settings::AppSettings;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use tauri::State;

type Gas<'a> = State<'a, Arc<GasCity>>;
type Settings<'a> = State<'a, Arc<Mutex<AppSettings>>>;

/// Starts an agent, which works on the account of the user and can cost money.
/// `None` when it is accepted, but does not run yet.
#[tauri::command]
pub async fn start_city_session(
    city_path: String,
    session: NewSession,
    gas: Gas<'_>,
    settings: Settings<'_>,
) -> Result<Option<SessionRow>, String> {
    require_write_state(&settings, &city_path)?;
    gas.start_session(&city_path, &session).await
}

/// The coding agents that a running city can start, and what they start with.
#[tauri::command]
pub async fn list_city_providers(city_path: String, gas: Gas<'_>) -> Result<CityProviders, String> {
    gas.providers(&city_path).await
}

/// Whether the providers are installed and signed in. `fresh` looks again instead of using the
/// last answer.
#[tauri::command]
pub async fn check_city_providers(
    city_path: String,
    fresh: bool,
    gas: Gas<'_>,
) -> Result<Vec<ProviderCheck>, String> {
    gas.check_providers(&city_path, fresh).await
}

/// Opens the sign-in of a provider in the user's terminal.
#[tauri::command]
pub async fn open_provider_sign_in(
    city_path: String,
    provider: String,
    gas: Gas<'_>,
) -> Result<(), String> {
    let (folder, _) = gas.command_place(&city_path).await?;
    crate::cli::open_sign_in(&city_path, &folder, &provider).await
}

/// Saves what the sessions of a provider start with.
#[tauri::command]
pub async fn set_provider_defaults(
    city_path: String,
    provider: String,
    values: BTreeMap<String, String>,
    gas: Gas<'_>,
    settings: Settings<'_>,
) -> Result<(), String> {
    require_write_state(&settings, &city_path)?;
    gas.set_provider_defaults(&city_path, &provider, &values)
        .await
}

/// Adds an agent to the city. Unless it starts paused, it takes waiting work at once.
#[tauri::command]
pub async fn create_city_agent(
    city_path: String,
    agent: NewAgent,
    gas: Gas<'_>,
    settings: Settings<'_>,
) -> Result<(), String> {
    require_write_state(&settings, &city_path)?;
    gas.create_agent(&city_path, &agent).await
}

/// The messages that wait for sessions of the city, and those that never arrived.
#[tauri::command]
pub async fn list_city_reminders(city_path: String, gas: Gas<'_>) -> Result<CityReminders, String> {
    gas.reminders(&city_path).await
}

/// The helpers that the agent of a session has started itself.
#[tauri::command]
pub async fn list_session_helpers(
    city_path: String,
    session_id: String,
    gas: Gas<'_>,
) -> Result<Vec<String>, String> {
    gas.session_helpers(&city_path, &session_id).await
}

#[tauri::command]
pub async fn read_session_helper(
    city_path: String,
    session_id: String,
    helper: String,
    gas: Gas<'_>,
) -> Result<Vec<SessionTurn>, String> {
    gas.session_helper(&city_path, &session_id, &helper).await
}

/// Copies a project from its git address into the folder of the city and adds it as a rig.
/// Returns false when Gas City still works on it.
#[tauri::command]
pub async fn clone_city_rig(
    city_path: String,
    rig: RigClone,
    gas: Gas<'_>,
    settings: Settings<'_>,
) -> Result<bool, String> {
    require_write_state(&settings, &city_path)?;
    gas.clone_rig(&city_path, &rig).await
}

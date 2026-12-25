//! Commands for "Past sessions". The work happens in `crate::cass`. The window calls them only
//! after the user has switched the search on.
use crate::cass::{
    Cass, CassError, CassStatus, SessionHits, SessionMessage, SessionPlace, SessionQuery,
};
use crate::settings::AppSettings;
use std::sync::{Arc, Mutex};
use tauri::State;

type Settings<'a> = State<'a, Arc<Mutex<AppSettings>>>;

fn cass(project_path: &str, settings: &Settings<'_>) -> Result<Cass, CassError> {
    let configured = settings.lock().unwrap().binary_paths.cass.clone();
    Cass::for_project(project_path, &configured)
}

#[tauri::command]
pub async fn get_cass_status(
    project_path: String,
    settings: Settings<'_>,
) -> Result<CassStatus, CassError> {
    cass(&project_path, &settings)?.status().await
}

#[tauri::command]
pub async fn search_sessions(
    project_path: String,
    query: SessionQuery,
    settings: Settings<'_>,
) -> Result<SessionHits, CassError> {
    cass(&project_path, &settings)?.search(&query).await
}

/// The messages around a hit of `search_sessions`.
#[tauri::command]
pub async fn read_session_messages(
    project_path: String,
    place: SessionPlace,
    settings: Settings<'_>,
) -> Result<Vec<SessionMessage>, CassError> {
    cass(&project_path, &settings)?.read(&place).await
}

/// Returns when CASS has read all sessions, which can take long.
#[tauri::command]
pub async fn build_session_index(
    project_path: String,
    settings: Settings<'_>,
) -> Result<(), CassError> {
    cass(&project_path, &settings)?.build_index().await
}

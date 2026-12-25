//! The app's side of follow mode: passes requests on to the main window.
use super::{FocusRequest, Listener, Outcome, FOCUS_EVENT};
use crate::settings::AppSettings;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager};

/// The open channel, if the person switched it on.
#[derive(Default)]
pub struct Follow(tokio::sync::Mutex<Option<Listener>>);

fn is_on(app: &AppHandle) -> bool {
    app.state::<Arc<Mutex<AppSettings>>>()
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .follow_mcp
}

/// Open or close the channel to match the settings. Call it after they changed.
pub fn apply_settings(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let follow = app.state::<Follow>();
        // Read the switch under the lock, so that the last change wins.
        let mut listener = follow.0.lock().await;
        if !is_on(&app) {
            listener.take();
        } else if listener.is_none() {
            let Ok(data_dir) = app.path().app_data_dir() else {
                return;
            };
            let window = app.clone();
            let started =
                Listener::start(&data_dir, move |request| show(window.clone(), request)).await;
            match started {
                Ok(started) => *listener = Some(started),
                Err(error) => {
                    crate::app_log::warn(&format!("Follow MCP context cannot start: {error}"))
                }
            }
        }
    });
}

/// Close the channel when the app ends.
pub async fn stop(app: &AppHandle) {
    app.state::<Follow>().0.lock().await.take();
}

async fn show(app: AppHandle, mut request: FocusRequest) -> Outcome {
    if !is_on(&app) {
        return Outcome::Off;
    }
    let Ok(data_dir) = app.path().app_data_dir() else {
        return Outcome::UnknownProject;
    };
    match crate::mcp::known_project_path(&request.project_path, &data_dir).await {
        Some(path) => request.project_path = path,
        None => return Outcome::UnknownProject,
    }
    // Looking for the project can take seconds.
    if !is_on(&app) {
        return Outcome::Off;
    }
    // The window stays where it is: an agent must not take the keyboard away from the person.
    let open = app.get_webview_window("main").is_some();
    match open && app.emit_to("main", FOCUS_EVENT, request).is_ok() {
        true => Outcome::Sent,
        false => Outcome::NoWindow,
    }
}

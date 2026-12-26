pub mod actions;
pub mod agent_env;
pub mod agent_runs;
pub mod agents;
pub mod app_log;
pub mod bd;
pub mod cass;
pub mod cli;
pub mod code_scan;
pub mod commands;
#[cfg(test)]
mod contracts;
pub mod db;
mod desktop_stores;
pub mod editors;
pub mod env_fix;
pub mod environments;
pub mod events;
pub mod follow;
pub mod gascity;
pub mod gitnexus;
mod instance;
mod launch;
pub mod local_agent_costs;
pub mod locations;
mod main_window;
pub mod mcp;
pub mod needs_you;
pub mod openspec_home;
pub mod openspec_tasks;
pub mod openspec_worktrees;
pub mod openspec_yaml;
pub mod paths;
pub mod permissions;
mod process;
pub mod product;
pub mod progress;
mod quick_capture;
pub mod ruflo;
pub mod seen;
pub mod self_update;
pub mod server_cli;
pub mod settings;
mod similar;
pub mod spec_guard;
mod ssh;
#[cfg(all(test, unix))]
mod test_programs;
mod tool_privacy;
pub mod tool_runtime;
pub mod tools;
pub mod traceability;
pub mod trackers;
pub mod tray;
pub mod web_companion;
pub(crate) mod wsl;

use std::sync::{Arc, Mutex};
use tauri::{Listener, Manager};

use crate::settings::AppSettings;

// ── Desktop hooks ─────────────────────────────────────────────────────────────

/// Set for automated runs of the real app (scripts/visual-windows). Such a run must not
/// add a tray icon or take a global shortcut away from the person using the desktop.
const NO_DESKTOP_HOOKS: &str = "BEADSPEC_NO_DESKTOP_HOOKS";

/// Whether to register what reaches outside the app's own windows.
fn desktop_hooks_enabled(no_desktop_hooks: Option<&std::ffi::OsStr>) -> bool {
    no_desktop_hooks.is_none_or(|value| value != "1")
}

// ── App-wide state ─────────────────────────────────────────────────────────────

/// Mutable application state managed via `tauri::State`.
pub struct AppState {
    /// The shortcut string used for global quick-capture (default: CmdOrCtrl+Shift+N).
    pub quick_capture_shortcut: String,
    /// Whether the shortcut was successfully registered (false = conflict).
    pub quick_capture_shortcut_available: bool,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            quick_capture_shortcut: "CmdOrCtrl+Shift+N".to_string(),
            quick_capture_shortcut_available: false,
        }
    }
}

/// Status of the quick-capture shortcut — exposed to the frontend.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ShortcutStatus {
    pub shortcut: String,
    pub available: bool,
}

pub use commands::registry::make_specta_builder;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let registry = Arc::new(db::pool::ProjectRegistry::new());
    let watcher_registry = Arc::new(db::watchers::WatcherRegistry::new());
    let app_state = Arc::new(Mutex::new(AppState::default()));
    // Section 2.2: AppSettings managed state — populated during setup once AppHandle is available.
    let settings_state: Arc<Mutex<AppSettings>> = Arc::new(Mutex::new(AppSettings::default()));

    let builder = make_specta_builder();

    tauri::Builder::default()
        .plugin(instance::plugin())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        // The window gets no permission for its commands. It uses `commands::self_update`.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(desktop_stores::DesktopStores::default())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_denylist(&["quick-capture"])
                .build(),
        )
        .manage(registry.clone())
        .manage(watcher_registry)
        .manage(app_state.clone())
        .manage(settings_state.clone())
        .manage(Arc::new(gascity::GasCity::default()))
        .manage(actions::Actions::default())
        .manage(cli::Cli::default())
        .manage(gascity::chat::Chat::default())
        .manage(trackers::TrackerCredentials::default())
        .manage(follow::window::Follow::default())
        .manage(commands::needs_you::ReplyCache::default())
        .manage(Arc::new(seen::plans::TextCache::default()))
        .manage(self_update::SelfUpdate::default())
        .manage(web_companion::WebCompanion::with_registry(registry.clone()))
        .setup(move |app| {
            builder.mount_events(app)?;
            let data_dir = app.path().app_data_dir().ok();
            app_log::init(data_dir.as_deref());
            app.manage(needs_you::reminders::Reminders::new(data_dir.as_deref()));
            app.manage(seen::Seen::new(data_dir.as_deref()));
            app.manage(gascity::packs::Packs::new(
                app.path().app_cache_dir().ok(),
                gascity::LocalTools::default().home(),
            ));
            app.manage(gascity::packs::PackChanges::new(data_dir.clone()));
            app.manage(Arc::new(agent_runs::AgentRunManager::new(data_dir.clone())));
            app.manage(tools::latest::VersionBook::new(
                data_dir,
                tools::latest::Endpoints::default(),
            ));

            // Repair PATH before any child-process spawn so bd / dolt / ruflo /
            // openspec all resolve from the user's interactive shell PATH plus
            // a curated fallback list, even when launched from Finder / Dock /
            // Spotlight with a sparse GUI PATH.
            crate::env_fix::repair_path();

            let desktop_hooks =
                desktop_hooks_enabled(std::env::var_os(NO_DESKTOP_HOOKS).as_deref());

            // Set up system tray / menu-bar icon.
            if desktop_hooks {
                tray::setup_tray(app.handle()).ok();
            }

            // Flush window state to disk on main window close so it persists even
            // when the process is killed without a clean RunEvent::Exit (e.g. dev mode).
            if let Some(window) = app.get_webview_window(main_window::LABEL) {
                let handle = app.handle().clone();
                window.on_window_event(move |e| {
                    if let tauri::WindowEvent::CloseRequested { .. } = e {
                        use tauri_plugin_window_state::{AppHandleExt, StateFlags};
                        handle.save_window_state(StateFlags::all()).ok();
                    }
                });
            }

            // Section 2.2: Load settings from disk and populate managed state + AppState shortcut.
            {
                let loaded = crate::settings::load_settings(app.handle());
                openspec_home::configure(
                    app.path().app_data_dir().ok(),
                    &loaded.binary_paths.openspec,
                );
                let shortcut_from_settings = loaded.quick_capture_shortcut.clone();
                {
                    let mut s = settings_state.lock().unwrap_or_else(|e| e.into_inner());
                    *s = loaded;
                }
                // Section 6.2: Use shortcut from settings rather than hardcoded default.
                if !shortcut_from_settings.is_empty() {
                    let mut s = app_state.lock().unwrap_or_else(|e| e.into_inner());
                    s.quick_capture_shortcut = shortcut_from_settings;
                }
            }

            // Section 2.3: Hot-reload AppSettings when frontend emits "settings-changed".
            {
                let state_clone = settings_state.clone();
                let handle = app.handle().clone();
                app.listen("settings-changed", move |_event| {
                    let reloaded = crate::settings::load_settings(&handle);
                    openspec_home::use_program(&reloaded.binary_paths.openspec);
                    *state_clone.lock().unwrap_or_else(|e| e.into_inner()) = reloaded;
                    follow::window::apply_settings(&handle);
                });
                follow::window::apply_settings(app.handle());
            }

            // Register global shortcut for quick capture.
            // If registration fails (e.g. conflict with another app), log a warning
            // and set available=false — the app continues to work without the shortcut.
            if desktop_hooks {
                let shortcut = app_state
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .quick_capture_shortcut
                    .clone();
                let registered = quick_capture::GlobalKeys::register(app.handle(), &shortcut);
                if let Err(error) = &registered {
                    app_log::warn(&format!("quick-capture global shortcut conflict: {error}"));
                }
                app_state
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .quick_capture_shortcut_available = registered.is_ok();
            }

            Ok(())
        })
        .invoke_handler(make_specta_builder().invoke_handler())
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(move |app, event| {
            main_window::on_event(app, &event);
            if let tauri::RunEvent::Exit = event {
                tauri::async_runtime::block_on(stop_programs(app));
            }
        });
}

/// Ends what BeadSpec+ started.
async fn stop_programs(app: &tauri::AppHandle) {
    app.state::<web_companion::WebCompanion>().stop().await;
    follow::window::stop(app).await;
    if let Some(runs) = app.try_state::<Arc<agent_runs::AgentRunManager>>() {
        runs.stop_all().await;
    }
    crate::tools::exec::stop_running().await;
    app.state::<cli::Cli>().stop_all().await;
    let registry = app.state::<Arc<db::pool::ProjectRegistry>>();
    registry.stop_all().await;
}

/// For the installer on Windows, which ends the app without `RunEvent::Exit`.
pub(crate) async fn prepare_exit(app: &tauri::AppHandle) {
    use tauri_plugin_window_state::{AppHandleExt, StateFlags};
    app.save_window_state(StateFlags::all()).ok();
    stop_programs(app).await;
    app.cleanup_before_exit();
}

#[cfg(test)]
mod tests {
    use super::desktop_hooks_enabled;
    use std::ffi::OsStr;

    #[test]
    fn desktop_hooks_are_on_unless_switched_off() {
        assert!(desktop_hooks_enabled(None));
        assert!(desktop_hooks_enabled(Some(OsStr::new("0"))));
        assert!(desktop_hooks_enabled(Some(OsStr::new(""))));
        assert!(!desktop_hooks_enabled(Some(OsStr::new("1"))));
    }
}

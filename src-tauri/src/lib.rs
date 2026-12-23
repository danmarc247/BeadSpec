pub mod agent_env;
pub mod agents;
pub mod bd;
pub mod commands;
pub mod db;
pub mod env_fix;
pub mod events;
pub mod follow;
pub mod gascity;
pub mod gitnexus;
pub mod locations;
pub mod mcp;
pub mod needs_you;
pub mod notifications;
pub mod openspec_tasks;
pub mod paths;
mod process;
pub mod progress;
pub mod recovery_log;
pub mod ruflo;
pub mod settings;
mod ssh;
pub mod tools;
pub mod traceability;
pub mod trackers;
pub mod tray;
pub(crate) mod wsl;

use std::sync::{Arc, Mutex};
use tauri::{Emitter, Listener, Manager};
use tauri_specta::Builder;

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

pub fn make_specta_builder() -> Builder<tauri::Wry> {
    let builder = Builder::<tauri::Wry>::new()
        .typ::<follow::FocusRequest>()
        .constant("QUIET_MINUTES", progress::QUIET_MINUTES)
        .constant("ADDED_LATER_MINUTES", progress::ADDED_LATER_MINUTES);
    builder.commands(tauri_specta::collect_commands![
        commands::write::create_task,
        commands::write::update_task_field,
        commands::write::change_task_status,
        commands::write::add_label,
        commands::write::remove_label,
        commands::write::add_comment,
        commands::write::delete_task,
        commands::write::link_dependency,
        commands::write::unlink_dependency,
        commands::issue_changes::change_issues,
        commands::issue_changes::undo_issue_change,
        commands::issue_changes::create_issue,
        commands::project::connect_project,
        commands::project::detect_project_capabilities,
        commands::project::get_project_backend_status,
        commands::project::enable_project_journal,
        commands::project::retry_connect_project,
        commands::project::disconnect_project,
        commands::project::list_projects,
        commands::locations::pick_folder,
        commands::locations::check_project_location,
        commands::locations::look_at_environment,
        commands::locations::list_ssh_hosts,
        commands::locations::list_wsl_distributions,
        commands::locations::preview_beads_setup,
        commands::locations::run_beads_setup,
        commands::project::list_ssh_city_rigs,
        commands::project::list_wsl_city_rigs,
        commands::read::list_tasks,
        commands::read::list_ready_issues,
        commands::read::list_tasks_page,
        commands::read::get_task,
        commands::read::get_task_summaries,
        commands::read::get_task_counts,
        commands::read::get_issue_revision,
        commands::read::get_task_history,
        commands::read::search_tasks,
        commands::workers::list_worker_findings,
        commands::app::focus_main_window,
        commands::app::update_tray_badge,
        commands::app::set_start_at_login,
        commands::app::launch_to_tray,
        commands::recovery::probe_dolt_health,
        commands::recovery::attempt_dolt_recovery,
        commands::recovery::get_store_health,
        commands::external::bd_preflight,
        commands::external::bd_doctor,
        commands::external::bd_lint,
        commands::external::bd_stale,
        commands::external::bd_orphans,
        commands::external::bd_formula_list,
        commands::external::bd_formula_pour,
        commands::external::bd_human_list,
        commands::external::bd_human_respond,
        commands::external::bd_human_dismiss,
        commands::ruflo_memory::ruflo_memory_search,
        commands::ruflo_memory::ruflo_memory_list,
        commands::ruflo_memory::ruflo_memory_text,
        commands::ruflo_memory::ruflo_memory_store,
        commands::ruflo_memory::ruflo_memory_delete,
        commands::ruflo_memory::ruflo_version_probe,
        commands::ruflo_sessions::list_session_snapshots,
        commands::external::get_workspace_context,
        commands::external::get_git_refs_for_issue,
        commands::external::get_dolt_history_for_issue,
        commands::traceability::list_linked_commits,
        commands::traceability::list_linked_pull_requests,
        commands::traceability::get_commit_files,
        commands::traceability::get_commit_file_patch,
        commands::traceability::get_pull_request_diff,
        commands::trackers::inspect_tracker_connection,
        commands::trackers::save_tracker_token,
        commands::trackers::forget_tracker_token,
        commands::trackers::list_tracker_beads,
        commands::trackers::read_tracker_issues,
        commands::trackers::stop_tracker_reading,
        commands::gitnexus::get_gitnexus_status,
        commands::gitnexus::run_gitnexus_analyze,
        commands::gitnexus::list_gitnexus_processes,
        commands::gitnexus::get_gitnexus_process,
        commands::gitnexus::find_issues_touching_process,
        commands::gitnexus::get_gitnexus_symbol,
        commands::gitnexus::run_gitnexus_impact,
        commands::gitnexus::lookup_symbols,
        events::activity::list_recent_events,
        events::activity::read_ruflo_events,
        commands::gascity::get_gas_city_context,
        commands::gascity::list_gas_cities,
        commands::gascity::get_city_overview,
        commands::gascity::list_city_agents,
        commands::gascity::list_city_rigs,
        commands::gascity::list_city_convoys,
        commands::gascity::get_city_convoy,
        commands::gascity::list_city_orders,
        commands::gascity::list_city_mail,
        commands::gascity::list_city_activity,
        commands::gascity::get_city_usage,
        commands::gascity::list_city_runs,
        commands::gascity::get_city_needs,
        commands::gascity::get_session_question,
        commands::gascity::answer_city_session,
        commands::gascity::reply_to_city_mail,
        commands::gascity::mark_city_mail,
        commands::needs_you::get_needs_you,
        commands::needs_you::list_waiting_work,
        commands::needs_you::list_replies,
        commands::needs_you::answer_question,
        commands::needs_you::close_question,
        commands::needs_you::send_comment,
        commands::openspec::list_changes,
        commands::openspec::list_change_summaries,
        commands::openspec::read_change_artifact,
        commands::openspec::get_change_progress,
        commands::openspec::get_change_beads_progress,
        commands::openspec::get_change_dependencies,
        commands::openspec::run_openspec_validate,
        commands::openspec::import_change_to_beads,
        commands::openspec::reconcile_openspec_checkboxes,
        commands::openspec::list_plan_differences,
        commands::openspec_validate_history::record_openspec_validation,
        commands::openspec_validate_history::list_openspec_validations,
        commands::progress::get_progress_overview,
        commands::spec_review::files::read_change_source,
        commands::spec_review::files::read_main_specs,
        commands::spec_review::files::save_requirement,
        commands::spec_review::store::get_spec_review,
        commands::spec_review::store::update_spec_review,
        commands::spec_review::workflow::get_change_plan,
        commands::spec_review::workflow::validate_specs,
        commands::spec_review::workflow::list_workflow_schemas,
        commands::spec_review::workflow::create_change,
        commands::spec_review::workflow::preview_archive,
        commands::spec_review::workflow::archive_change,
        commands::reviews::list_reviews,
        commands::reviews::get_review,
        commands::bd_mol::get_epic_ready_snapshot,
        commands::bd_mol::claim_task,
        commands::app::get_shortcut_status,
        commands::app::register_quick_capture_shortcut,
        commands::app::validate_binary_path,
        commands::agents::inspect_coding_agents,
        commands::agents::preview_coding_agent_change,
        commands::agents::apply_coding_agent_change,
        commands::tools::inspect_tools,
        commands::tools::run_tool_action,
        commands::tools::cancel_tool_action,
        commands::agent_env::find_agent_apps,
        commands::agent_env::get_github_repository,
        commands::agent_env::open_in_agent_app,
    ])
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let registry = Arc::new(db::pool::ProjectRegistry::new());
    let server_registry = Arc::new(db::dolt_server::DoltServerRegistry::new());
    let watcher_registry = Arc::new(db::watchers::WatcherRegistry::new());
    let app_state = Arc::new(Mutex::new(AppState::default()));
    // Section 2.2: AppSettings managed state — populated during setup once AppHandle is available.
    let settings_state: Arc<Mutex<AppSettings>> = Arc::new(Mutex::new(AppSettings::default()));

    let builder = make_specta_builder();

    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_denylist(&["quick-capture"])
                .build(),
        )
        .manage(registry.clone())
        .manage(server_registry.clone())
        .manage(watcher_registry)
        .manage(app_state.clone())
        .manage(settings_state.clone())
        .manage(Arc::new(gascity::GasCity::default()))
        .manage(trackers::TrackerCredentials::default())
        .manage(follow::window::Follow::default())
        .manage(commands::needs_you::ReplyCache::default())
        .setup(move |app| {
            builder.mount_events(app);

            // Repair PATH before any child-process spawn so bd / dolt / ruflo /
            // openspec all resolve from the user's interactive shell PATH plus
            // a curated fallback list, even when launched from Finder / Dock /
            // Spotlight with a sparse GUI PATH.
            crate::env_fix::repair_path();

            if !crate::bd::runner::bd_available() {
                app.emit("bd_not_found", ()).ok();
            }

            let desktop_hooks =
                desktop_hooks_enabled(std::env::var_os(NO_DESKTOP_HOOKS).as_deref());

            // Set up system tray / menu-bar icon.
            if desktop_hooks {
                tray::setup_tray(app.handle()).ok();
            }

            // Flush window state to disk on main window close so it persists even
            // when the process is killed without a clean RunEvent::Exit (e.g. dev mode).
            if let Some(window) = app.get_webview_window("main") {
                let handle = app.handle().clone();
                window.on_window_event(move |e| {
                    if let tauri::WindowEvent::CloseRequested { .. } = e {
                        use tauri_plugin_window_state::{AppHandleExt, StateFlags};
                        handle.save_window_state(StateFlags::all()).ok();
                    }
                });
            }

            // BEADSPEC-ghp (18.5): If launched in tray-only mode (e.g. at-login),
            // hide the main window immediately so only the tray icon is visible.
            if std::env::var("BEADS_TRAY_ONLY").is_ok() {
                if let Some(window) = app.get_webview_window("main") {
                    window.hide().ok();
                }
            }

            // Section 2.2: Load settings from disk and populate managed state + AppState shortcut.
            {
                let loaded = crate::settings::load_settings(app.handle());
                let shortcut_from_settings = loaded.quick_capture_shortcut.clone();
                {
                    let mut s = settings_state.lock().unwrap();
                    *s = loaded;
                }
                // Section 6.2: Use shortcut from settings rather than hardcoded default.
                if !shortcut_from_settings.is_empty() {
                    let mut s = app_state.lock().unwrap();
                    s.quick_capture_shortcut = shortcut_from_settings;
                }
            }

            // Section 2.3: Hot-reload AppSettings when frontend emits "settings-changed".
            {
                let state_clone = settings_state.clone();
                let handle = app.handle().clone();
                app.listen("settings-changed", move |_event| {
                    let reloaded = crate::settings::load_settings(&handle);
                    *state_clone.lock().unwrap() = reloaded;
                    follow::window::apply_settings(&handle);
                });
                follow::window::apply_settings(app.handle());
            }

            // Register global shortcut for quick capture.
            // If registration fails (e.g. conflict with another app), log a warning
            // and set available=false — the app continues to work without the shortcut.
            if desktop_hooks {
                use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

                let shortcut_str = {
                    let s = app_state.lock().unwrap();
                    s.quick_capture_shortcut.clone()
                };

                let state_clone = app_state.clone();
                match app.handle().global_shortcut().on_shortcut(
                    shortcut_str.as_str(),
                    move |app_handle, _shortcut, event| {
                        if event.state() == ShortcutState::Pressed {
                            if let Some(window) = app_handle.get_webview_window("quick-capture") {
                                let visible = window.is_visible().unwrap_or(false);
                                if visible {
                                    window.hide().ok();
                                } else {
                                    window.show().ok();
                                    window.set_focus().ok();
                                }
                            }
                        }
                    },
                ) {
                    Ok(_) => {
                        let mut s = state_clone.lock().unwrap();
                        s.quick_capture_shortcut_available = true;
                    }
                    Err(e) => {
                        let mut s = state_clone.lock().unwrap();
                        s.quick_capture_shortcut_available = false;
                        eprintln!("[warn] quick-capture global shortcut conflict: {e}");
                    }
                }
            }

            Ok(())
        })
        .invoke_handler(make_specta_builder().invoke_handler())
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(move |app, event| {
            if let tauri::RunEvent::Exit = event {
                let sr = server_registry.clone();
                let registry = registry.clone();
                tauri::async_runtime::block_on(async move {
                    follow::window::stop(app).await;
                    crate::tools::exec::stop_running().await;
                    registry.stop_all().await;
                    sr.stop_all().await;
                });
            }
        });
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

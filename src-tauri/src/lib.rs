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
pub mod tools;
pub mod traceability;
pub mod trackers;
pub mod tray;
pub mod web_companion;
pub(crate) mod wsl;

use std::sync::{Arc, Mutex};
use tauri::{Listener, Manager};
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
        .error_handling(tauri_specta::ErrorHandlingMode::Result)
        .typ::<follow::FocusRequest>()
        .typ::<permissions::ProjectPermission>()
        .typ::<actions::catalogue::ActionInfo>()
        .typ::<commands::self_update::AppUpdateProgress>()
        .typ::<agent_runs::protocol::AgentRunEnvelope>()
        .constant("QUIET_MINUTES", progress::QUIET_MINUTES)
        .constant("ADDED_LATER_MINUTES", progress::ADDED_LATER_MINUTES)
        .constant("DUE_SOON_DAYS", progress::DUE_SOON_DAYS)
        .constant("TOOL_ACTIONS", actions::catalogue::ALL);
    builder.commands(tauri_specta::collect_commands![
        commands::write::update_task_field,
        commands::write::add_label,
        commands::write::remove_label,
        commands::write::add_comment,
        commands::write::link_dependency,
        commands::write::unlink_dependency,
        commands::issue_changes::change_issues,
        commands::issue_changes::undo_issue_change,
        commands::issue_changes::create_issue,
        commands::actions::run_action,
        commands::actions::undo_action,
        commands::actions::list_undo,
        commands::project::connect_project,
        commands::project::detect_project_capabilities,
        commands::project::get_project_backend_status,
        commands::project::enable_project_journal,
        commands::project::disconnect_project,
        commands::project::list_projects,
        commands::locations::pick_folder,
        commands::locations::check_project_location,
        commands::locations::look_at_environment,
        commands::locations::list_ssh_hosts,
        commands::locations::list_wsl_distributions,
        commands::environments::list_environments,
        commands::environments::check_environment_health,
        commands::web_companion::start_web_companion,
        commands::web_companion::stop_web_companion,
        commands::web_companion::web_companion_status,
        commands::web_companion::list_observed_projects,
        commands::web_companion::add_observed_project,
        commands::web_companion::remove_observed_project,
        commands::web_companion::get_multi_project_overview,
        commands::locations::preview_beads_setup,
        commands::locations::run_beads_setup,
        commands::project::list_ssh_city_rigs,
        commands::project::list_wsl_city_rigs,
        commands::read::list_tasks,
        commands::read::list_ready_issues,
        commands::read::get_task,
        commands::read::get_task_summaries,
        commands::read::get_issue_revision,
        commands::read::get_task_history,
        commands::read::search_tasks,
        commands::read::find_similar_issues,
        commands::code_scan::pick_scan_file,
        commands::code_scan::read_code_scan,
        commands::code_scan::import_code_findings,
        commands::workers::list_worker_findings,
        commands::store_health::get_store_health,
        commands::external::bd_preflight,
        commands::external::bd_doctor,
        commands::external::bd_lint,
        commands::external::bd_stale,
        commands::external::bd_orphans,
        commands::dolt_orphans::get_dolt_sync_status,
        commands::dolt_orphans::run_dolt_sync,
        commands::dolt_orphans::list_merged_orphans,
        commands::external::bd_formula_list,
        commands::formulas::read_formula,
        commands::formulas::preview_formula,
        commands::formulas::start_formula,
        commands::ruflo_memory::ruflo_memory_search,
        commands::ruflo_memory::ruflo_memory_list,
        commands::ruflo_memory::ruflo_memory_first_lines,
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
        commands::traceability::find_commits,
        commands::traceability::get_commit_files,
        commands::traceability::get_commit_file_patch,
        commands::traceability::get_pull_request_diff,
        commands::trackers::inspect_tracker_connection,
        commands::trackers::save_tracker_token,
        commands::trackers::forget_tracker_token,
        commands::trackers::list_tracker_beads,
        commands::trackers::read_tracker_issues,
        commands::trackers::stop_tracker_reading,
        commands::trackers::preview_tracker_sync,
        commands::trackers::run_tracker_sync,
        commands::cass::get_cass_status,
        commands::cass::search_sessions,
        commands::cass::read_session_messages,
        commands::cass::build_session_index,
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
        commands::chat::inspect_city_chat,
        commands::chat::inspect_city_github,
        commands::chat::save_slack_values,
        commands::chat::delete_slack_values,
        commands::chat::preview_chat_action,
        commands::chat::run_chat_action,
        commands::cli::list_cli_commands,
        commands::cli::list_pack_commands,
        commands::cli::preview_cli_command,
        commands::cli::run_cli_command,
        commands::cli::open_cli_in_terminal,
        commands::cli::cancel_cli_command,
        commands::cli::read_cli_help,
        commands::gascity::get_gas_city_context,
        commands::gascity::list_gas_cities,
        commands::gascity::inspect_gas_city_machine,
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
        commands::city_stream::watch_city_stream,
        commands::city_contexts::list_remote_cities,
        commands::city_contexts::read_remote_city,
        commands::city_contexts::pause_remote_city,
        commands::city_contexts::access_remote_city,
        commands::city_registry::list_pack_access,
        commands::city_registry::save_pack_token,
        commands::city_registry::discard_pack_token,
        commands::city_registry::change_pack_registry,
        commands::city_registry::preview_pack_publish,
        commands::city_registry::submit_pack_publish,
        commands::city_registry::get_registry_account,
        commands::city_registry::get_publish_request,
        commands::city_formulas::configure_city_provider,
        commands::city_external_chat::list_external_chat,
        commands::city_external_chat::read_external_messages,
        commands::city_external_chat::change_external_group,
        commands::city_external_chat::change_city_binding,
        commands::city_formulas::list_city_formulas,
        commands::city_formulas::start_city_loop,
        commands::city_formulas::read_city_formula_source,
        commands::city_formulas::save_city_formula,
        commands::city_formulas::validate_city_formula,
        commands::city_formulas::delete_city_formula,
        commands::city_formulas::preview_city_formula,
        commands::city_formulas::list_city_formula_runs,
        commands::city_formulas::send_city_formula,
        commands::gascity::read_city_report,
        commands::gascity::check_city,
        commands::gascity::read_city_trace,
        commands::gascity::run_city_operation,
        commands::city_people::start_city_session,
        commands::city_people::list_city_providers,
        commands::city_people::check_city_providers,
        commands::city_people::open_provider_sign_in,
        commands::city_people::set_provider_defaults,
        commands::city_people::create_city_agent,
        commands::city_people::list_city_reminders,
        commands::city_people::list_session_helpers,
        commands::city_people::read_session_helper,
        commands::city_people::clone_city_rig,
        commands::gascity::list_city_packs,
        commands::gascity::get_city_settings,
        commands::gascity::get_pack_catalogue,
        commands::gascity::read_pack_contents,
        commands::gascity::preview_pack_change,
        commands::gascity::apply_pack_change,
        commands::gascity::undo_pack_change,
        commands::gascity::get_city_needs,
        commands::gascity::get_session_question,
        commands::gascity::answer_city_session,
        commands::gascity::reply_to_city_mail,
        commands::gascity::mark_city_mail,
        commands::gascity::plan_city_dispatch,
        commands::gascity::get_dispatch_targets,
        commands::gascity::create_city_convoy,
        commands::gascity::send_issue_to_city,
        commands::gascity::look_at_session,
        commands::gascity::change_city,
        commands::gascity::write_to_session,
        commands::gascity::send_city_mail,
        commands::gascity::power_city,
        commands::gascity::run_city_order,
        commands::gascity::list_order_arguments,
        commands::gascity::list_city_loops,
        commands::gascity::list_city_waits,
        commands::gascity::list_city_stranded,
        commands::gascity::list_run_costs,
        commands::gascity::look_at_run,
        commands::needs_you::get_needs_you,
        commands::needs_you::list_waiting_work,
        commands::needs_you::list_replies,
        commands::needs_you::answer_question,
        commands::needs_you::close_question,
        commands::needs_you::send_comment,
        commands::seen::get_unseen_issues,
        commands::seen::get_unseen_plans,
        commands::seen::mark_seen,
        commands::seen::mark_all_seen,
        commands::seen::undo_mark_all_seen,
        commands::seen::note_visit,
        openspec_home::get_planning_home,
        openspec_home::choose_planning_store,
        commands::openspec::list_changes,
        commands::openspec::list_change_summaries,
        commands::openspec::read_change_artifact,
        commands::openspec::get_change_progress,
        commands::openspec::get_change_beads_progress,
        commands::openspec::get_change_task_mapping,
        commands::openspec::sync_missing_beads_tasks,
        commands::openspec::check_spec_coverage,
        commands::openspec::build_task_context_pack,
        commands::openspec::get_session_start_hook_configs,
        commands::openspec::run_openspec_validate,
        commands::openspec::import::preview_import,
        commands::openspec::import::run_import,
        commands::openspec::import::undo_import,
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
        commands::spec_review::workflow::read_open_spec_places,
        commands::spec_review::workflow::list_workflow_schemas,
        commands::spec_review::workflow::inspect_open_spec,
        commands::spec_review::workflow::manage_open_spec,
        commands::spec_review::workflow::setup::read_open_spec_setup,
        commands::spec_review::workflow::planning::read_planning_file,
        commands::spec_review::workflow::planning::save_planning_file,
        commands::spec_review::workflow::planning::get_project_settings,
        commands::spec_review::workflow::planning::save_project_settings,
        commands::spec_review::workflow::planning::get_change_details,
        commands::spec_review::workflow::planning::save_change_details,
        commands::spec_review::workflow::planning::list_workflow_definitions,
        commands::spec_review::workflow::create_change,
        commands::spec_review::workflow::import_workflow,
        commands::spec_review::archive_folder::delete_archived_changes,
        commands::spec_review::workflow::list_presets,
        commands::spec_review::workflow::planning::read_lifecycle,
        commands::spec_review::workflow::planning::save_lifecycle,
        commands::spec_review::workflow::list_lifecycle_actions,
        commands::spec_review::workflow::preview_archive,
        commands::spec_review::workflow::archive_change,
        commands::spec_review::worktrees::list_change_worktrees,
        commands::spec_review::worktrees::create_change_worktree,
        commands::spec_review::worktrees::remove_change_worktree,
        commands::agent_runs::list_agent_runs,
        commands::agent_runs::start_agent_run,
        commands::agent_runs::answer_agent_run,
        commands::agent_runs::stop_agent_run,
        commands::agent_runs::get_agent_run_log,
        commands::local_costs::list_local_agent_costs,
        commands::reviews::list_reviews,
        commands::bd_mol::get_epic_ready_snapshot,
        commands::bd_mol::claim_task,
        commands::app::show_main_window,
        commands::app::get_shortcut_status,
        commands::app::register_quick_capture_shortcut,
        commands::app::validate_binary_path,
        app_log::get_diagnostics_report,
        app_log::open_log_folder,
        commands::agents::inspect_coding_agents,
        commands::agents::preview_coding_agent_change,
        commands::agents::apply_coding_agent_change,
        commands::tools::inspect_tools,
        commands::tools::check_app_release,
        commands::tools::plan_tool_setup,
        commands::tools::run_tool_action,
        commands::tools::cancel_tool_action,
        commands::tools::read_project_tool_pins,
        commands::extensions::run_extension_action,
        commands::self_update::download_app_update,
        commands::self_update::cancel_app_update,
        commands::self_update::list_running_work,
        commands::self_update::install_app_update,
        commands::agent_env::find_agent_apps,
        commands::agent_env::get_github_repository,
        commands::agent_env::open_in_agent_app,
        commands::editors::find_editors,
        commands::editors::open_in_editor,
    ])
}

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

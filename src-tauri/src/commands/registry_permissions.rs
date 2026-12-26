//! "View only" holds only when every command that writes asks for the permission. Each registered
//! command has to check it, or has to be in one of the reviewed lists below.
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

/// Commands that change nothing in a project, a city or a store.
const READS: &[&str] = &[
    "bd_doctor",
    "bd_formula_list",
    "bd_lint",
    "bd_orphans",
    "bd_preflight",
    "bd_stale",
    "build_task_context_pack",
    "check_app_release",
    "check_city",
    "check_city_providers",
    "check_environment_health",
    "check_project_location",
    "check_spec_coverage",
    "detect_project_capabilities",
    "find_agent_apps",
    "find_commits",
    "find_editors",
    "find_issues_touching_process",
    "find_similar_issues",
    "get_agent_run_log",
    "get_cass_status",
    "get_change_beads_progress",
    "get_change_details",
    "get_change_plan",
    "get_change_progress",
    "get_change_task_mapping",
    "get_city_convoy",
    "get_city_needs",
    "get_city_overview",
    "get_city_settings",
    "get_city_usage",
    "get_commit_file_patch",
    "get_commit_files",
    "get_diagnostics_report",
    "get_dispatch_targets",
    "get_dolt_history_for_issue",
    "get_dolt_sync_status",
    "get_epic_ready_snapshot",
    "get_gas_city_context",
    "get_git_refs_for_issue",
    "get_github_repository",
    "get_gitnexus_process",
    "get_gitnexus_status",
    "get_gitnexus_symbol",
    "get_issue_revision",
    "get_multi_project_overview",
    "get_needs_you",
    "get_pack_catalogue",
    "get_planning_home",
    "get_progress_overview",
    "get_project_backend_status",
    "get_project_settings",
    "get_publish_request",
    "get_pull_request_diff",
    "get_registry_account",
    "get_session_question",
    "get_session_start_hook_configs",
    "get_shortcut_status",
    "get_spec_review",
    "get_store_health",
    "get_task",
    "get_task_history",
    "get_task_summaries",
    "get_unseen_issues",
    "get_unseen_plans",
    "get_workspace_context",
    "inspect_city_chat",
    "inspect_city_github",
    "inspect_coding_agents",
    "inspect_gas_city_machine",
    "inspect_open_spec",
    "inspect_tools",
    "inspect_tracker_connection",
    "list_agent_runs",
    "list_change_summaries",
    "list_change_worktrees",
    "list_changes",
    "list_city_activity",
    "list_city_agents",
    "list_city_convoys",
    "list_city_formula_runs",
    "list_city_formulas",
    "list_city_loops",
    "list_city_mail",
    "list_city_orders",
    "list_city_packs",
    "list_city_providers",
    "list_city_reminders",
    "list_city_rigs",
    "list_city_runs",
    "list_city_stranded",
    "list_city_waits",
    "list_cli_commands",
    "list_environments",
    "list_external_chat",
    "list_gas_cities",
    "list_gitnexus_processes",
    "list_lifecycle_actions",
    "list_linked_commits",
    "list_linked_pull_requests",
    "list_local_agent_costs",
    "list_merged_orphans",
    "list_observed_projects",
    "list_openspec_validations",
    "list_order_arguments",
    "list_pack_access",
    "list_pack_commands",
    "list_plan_differences",
    "list_presets",
    "list_projects",
    "list_ready_issues",
    "list_recent_events",
    "list_remote_cities",
    "list_replies",
    "list_reviews",
    "list_run_costs",
    "list_running_work",
    "list_session_helpers",
    "list_session_snapshots",
    "list_ssh_city_rigs",
    "list_ssh_hosts",
    "list_tasks",
    "list_tracker_beads",
    "list_undo",
    "list_waiting_work",
    "list_worker_findings",
    "list_workflow_definitions",
    "list_workflow_schemas",
    "list_wsl_city_rigs",
    "list_wsl_distributions",
    "look_at_environment",
    "look_at_run",
    "look_at_session",
    "lookup_symbols",
    "pick_folder",
    "pick_scan_file",
    "plan_city_dispatch",
    "plan_tool_setup",
    "preview_archive",
    "preview_beads_setup",
    "preview_chat_action",
    "preview_city_formula",
    "preview_cli_command",
    "preview_coding_agent_change",
    "preview_formula",
    "preview_import",
    "preview_pack_change",
    "preview_pack_publish",
    "preview_tracker_sync",
    "read_change_artifact",
    "read_change_source",
    "read_city_formula_source",
    "read_city_report",
    "read_city_trace",
    "read_cli_help",
    "read_code_scan",
    "read_external_messages",
    "read_formula",
    "read_lifecycle",
    "read_main_specs",
    "read_open_spec_places",
    "read_open_spec_setup",
    "read_pack_contents",
    "read_planning_file",
    "read_project_tool_pins",
    "read_remote_city",
    "read_ruflo_events",
    "read_session_helper",
    "read_session_messages",
    "read_tracker_issues",
    "ruflo_memory_first_lines",
    "ruflo_memory_list",
    "ruflo_memory_search",
    "ruflo_memory_text",
    "ruflo_version_probe",
    "run_gitnexus_impact",
    "run_openspec_validate",
    "search_sessions",
    "search_tasks",
    "validate_binary_path",
    "validate_city_formula",
    "validate_specs",
    "watch_city_stream",
    "web_companion_status",
];

/// Commands that write something else, or may write in a View only project, and why.
const EXEMPT: &[(&str, &str)] = &[
    ("connect_project", "Opens or closes the project in the app."),
    (
        "disconnect_project",
        "Opens or closes the project in the app.",
    ),
    (
        "add_observed_project",
        "Opens or closes the project in the app.",
    ),
    (
        "remove_observed_project",
        "Opens or closes the project in the app.",
    ),
    (
        "start_web_companion",
        "Is about the app or this computer, not about a project.",
    ),
    (
        "stop_web_companion",
        "Is about the app or this computer, not about a project.",
    ),
    (
        "save_tracker_token",
        "Keeps a sign-in on this computer. The sync itself is checked.",
    ),
    (
        "forget_tracker_token",
        "Keeps a sign-in on this computer. The sync itself is checked.",
    ),
    (
        "stop_tracker_reading",
        "Only stops work, which stays possible in View only.",
    ),
    (
        "cancel_cli_command",
        "Only stops work, which stays possible in View only.",
    ),
    (
        "stop_agent_run",
        "Only stops work, which stays possible in View only.",
    ),
    (
        "cancel_tool_action",
        "Only stops work, which stays possible in View only.",
    ),
    (
        "cancel_app_update",
        "Only stops work, which stays possible in View only.",
    ),
    (
        "build_session_index",
        "Builds the index of cass, which belongs to the whole computer.",
    ),
    (
        "pause_remote_city",
        "A saved context of gc is no project and has no permission. The user confirms it.",
    ),
    (
        "access_remote_city",
        "A saved context of gc is no project and has no permission. The user confirms it.",
    ),
    (
        "save_pack_token",
        "Belongs to the gc user of this computer, not to one city.",
    ),
    (
        "discard_pack_token",
        "Belongs to the gc user of this computer, not to one city.",
    ),
    (
        "change_pack_registry",
        "Belongs to the gc user of this computer, not to one city.",
    ),
    (
        "submit_pack_publish",
        "Sends a request to the registry. The city stays as it is.",
    ),
    (
        "open_provider_sign_in",
        "Signs the user in to a provider. The city stays as it is.",
    ),
    (
        "choose_planning_store",
        "Only changes what the app itself remembers.",
    ),
    (
        "update_spec_review",
        "Only changes what the app itself remembers.",
    ),
    ("mark_seen", "Only changes what the app itself remembers."),
    (
        "mark_all_seen",
        "Only changes what the app itself remembers.",
    ),
    (
        "undo_mark_all_seen",
        "Only changes what the app itself remembers.",
    ),
    ("note_visit", "Only changes what the app itself remembers."),
    (
        "apply_coding_agent_change",
        "Changes the settings of the user's coding agents, not the project.",
    ),
    (
        "show_main_window",
        "Is about the app or this computer, not about a project.",
    ),
    (
        "register_quick_capture_shortcut",
        "Is about the app or this computer, not about a project.",
    ),
    (
        "open_log_folder",
        "Is about the app or this computer, not about a project.",
    ),
    (
        "download_app_update",
        "Is about the app or this computer, not about a project.",
    ),
    (
        "install_app_update",
        "Is about the app or this computer, not about a project.",
    ),
    (
        "open_in_editor",
        "Opens a file in the editor of the user. The app writes nothing.",
    ),
];

fn sources(folder: &Path, found: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            sources(&path, found);
        } else if path.extension().is_some_and(|end| end == "rs") {
            found.push(path);
        }
    }
}

/// The functions of a file at the top level, with their text.
fn functions(text: &str) -> Vec<(&str, &str)> {
    let mut found = Vec::new();
    let mut at = 0;
    for line in text.split_inclusive('\n') {
        let start = at;
        at += line.len();
        if line.starts_with(char::is_whitespace) {
            continue;
        }
        let Some((before, after)) = line.split_once("fn ") else {
            continue;
        };
        if !before
            .split_whitespace()
            .all(|word| word.starts_with("pub") || word == "async")
        {
            continue;
        }
        let name = after.split(|c: char| !(c.is_alphanumeric() || c == '_'));
        let rest = &text[start..];
        let end = rest.find("\n}").map_or(rest.len(), |end| end + 2);
        found.push((name.into_iter().next().unwrap(), &rest[..end]));
    }
    found
}

/// Whether the function asks for the permission, itself or through a function of its file.
fn is_checked(body: &str, file: &[(&str, &str)]) -> bool {
    let asks = |text: &str| text.contains("require_write");
    asks(body)
        || file
            .iter()
            .any(|(name, text)| asks(text) && body.contains(&format!("{name}(")))
}

/// Each registered command, and whether it asks for the permission.
fn commands() -> BTreeMap<String, bool> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let registry = include_str!("registry.rs");
    let (_, list) = registry.split_once("collect_commands![").unwrap();
    let (list, _) = list.split_once("])").unwrap();
    let mut wanted: BTreeSet<String> = list
        .split(',')
        .filter_map(|path| path.trim().rsplit("::").next())
        .filter(|name| !name.is_empty())
        .map(str::to_owned)
        .collect();
    let mut files = Vec::new();
    sources(&root, &mut files);
    let mut found = BTreeMap::new();
    for file in files {
        let text = std::fs::read_to_string(&file).unwrap();
        let functions = functions(&text);
        for (at, _) in text.match_indices("#[tauri::command") {
            let Some((name, body)) = functions
                .iter()
                .find(|(_, body)| body.as_ptr() as usize > text[at..].as_ptr() as usize)
            else {
                continue;
            };
            if wanted.remove(*name) {
                found.insert((*name).to_owned(), is_checked(body, &functions));
            }
        }
    }
    assert!(wanted.is_empty(), "no source found for {wanted:?}");
    found
}

#[test]
fn every_command_that_writes_asks_for_the_permission() {
    let commands = commands();
    let reviewed: BTreeSet<&str> = READS
        .iter()
        .copied()
        .chain(EXEMPT.iter().map(|(name, _)| *name))
        .collect();
    assert_eq!(
        reviewed.len(),
        READS.len() + EXEMPT.len(),
        "a command is in the lists twice"
    );
    let open: Vec<_> = commands
        .iter()
        .filter(|(name, checked)| !**checked && !reviewed.contains(name.as_str()))
        .map(|(name, _)| name)
        .collect();
    assert!(
        open.is_empty(),
        "These commands do not ask for the permission of the project. Call require_write_state \
         when they write to a project, a city or a store. Otherwise add them to a list: {open:#?}"
    );
    let outdated: Vec<_> = reviewed
        .iter()
        .filter(|name| commands.get(**name) != Some(&false))
        .collect();
    assert!(
        outdated.is_empty(),
        "These are checked or gone, so take them out of the lists: {outdated:#?}"
    );
    assert!(EXEMPT.iter().all(|(_, why)| !why.is_empty()));
}

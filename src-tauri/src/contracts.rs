//! What is tested of every product outside BeadSpec+ that it talks to or looks for.
//!
//! `contracts` lists the products and names the tests. The checks below fail when a product has
//! no entry, when a question about it has neither a test nor a reason, when a named test is
//! gone, and when the code starts a program that belongs to no entry.
use crate::agent_env::AgentApp;
use crate::agents::AgentId;
use crate::tools::ToolId;
use crate::trackers::TrackerKind;
use std::collections::BTreeSet;
use std::path::Path;

/// The questions that each product has to answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Case {
    Missing,
    TooOld,
    /// It is there, but does not start or has damaged data.
    Broken,
    /// Real answers, recorded with their version or read from the real program.
    Works,
    /// Switched off: no call, and nothing of it in the interface.
    Off,
    /// It answers with an error. The person reads the reason.
    Failure,
    Timeout,
    Install,
    Update,
    Remove,
    Interface,
    Windows,
    Wsl,
}
use Case::*;

const CASES: [Case; 13] = [
    Missing, TooOld, Broken, Works, Off, Failure, Timeout, Install, Update, Remove, Interface,
    Windows, Wsl,
];

#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
enum Product {
    Tool(&'static str),
    Agent(&'static str),
    Environment(&'static str),
    Tracker(&'static str),
    /// Programs and connections that BeadSpec+ does not install.
    Other(&'static str),
}
use Product::{Agent, Environment, Other, Tool, Tracker};

/// Tests as `file::name`. For TypeScript, the name is the start of the title.
enum Proof {
    Tests(&'static [&'static str]),
    /// Why the question does not arise.
    None(&'static str),
}

struct Contract {
    products: Vec<Product>,
    proofs: Vec<(&'static [Case], Proof)>,
}

/// Names of commands that the code may start and that no product stands for.
const SYSTEM: [&str; 10] = [
    "sh",
    "/bin/sh",
    "env",
    "test",
    "taskkill",
    "powershell",
    "ping",
    "sleep",
    "id",
    "wslpath",
];

const EVERY_TOOL: &str =
    "src/tools/probe.rs::every_tool_is_found_missing_too_old_and_broken_in_the_same_way_everywhere";
const NO_ANSWER: &str =
    "src/tools/probe.rs::a_tool_that_gives_no_answer_is_told_from_one_that_fails";
const NEEDED_FIRST: &str = "src/tools/plan.rs::what_other_tools_need_is_installed_or_explained";
const SET_UP_ALL: &str =
    "tests/ui/tools.ui.ts::Set up all shows every command first, then runs them in order";
const TIMEOUT: [&str; 2] = [
    "src/bd/runner.rs::a_timeout_names_the_program_and_how_long_it_had",
    "src/bd/runner.rs::spawn_managed_times_out_and_kills_child",
];
const PARTS_OFF: &str = "tests/ui/off.ui.ts::with ${parts.join(', ')} off, the whole app shows none of it and asks for none of it";
const SHIM: &str = "src/tools/probe.rs::the_program_behind_a_windows_start_file_is_found";
const WSL_PROBE: &str =
    "src/tools/probe.rs::the_probe_script_reads_real_folders_and_ignores_windows_programs_in_wsl";
const WSL_ARGUMENTS: &str =
    "src/wsl.rs::wsl_shell_script_preserves_nasty_arguments_and_detects_missing_dir";
const MODULES_MCP: &str = "tests/mcp/projects.rs::switched_off_modules_offer_no_tools";

/// How any tool is installed, updated and removed.
fn managed() -> Vec<(&'static [Case], Proof)> {
    vec![
        (
            &[Install],
            Proof::Tests(&[
                "src/tools/plan.rs::installs_use_the_documented_package_names",
                "src/tools/plan.rs::a_missing_package_manager_is_explained",
                "src/tools/mod.rs::runs_only_the_confirmed_command",
                "src/tools/mod.rs::success_needs_proof_on_the_target",
            ]),
        ),
        (
            &[Update],
            Proof::Tests(&[
                "src/tools/plan.rs::update_and_uninstall_use_the_way_a_copy_was_installed",
                "src/tools/mod.rs::an_update_is_proven_and_can_be_taken_back",
                "src/tools/mod.rs::an_update_that_can_interrupt_or_surprise_has_a_warning",
            ]),
        ),
        (
            &[Remove],
            Proof::Tests(&[
                "src/tools/plan.rs::update_and_uninstall_use_the_way_a_copy_was_installed",
                "src/tools/plan.rs::never_deletes_or_replaces_a_copy_it_does_not_understand",
            ]),
        ),
    ]
}

fn contract(products: Vec<Product>, proofs: Vec<(&'static [Case], Proof)>) -> Contract {
    Contract { products, proofs }
}

fn managed_contract(products: Vec<Product>, mut proofs: Vec<(&'static [Case], Proof)>) -> Contract {
    proofs.extend(managed());
    Contract { products, proofs }
}

fn contracts() -> Vec<Contract> {
    vec![
        managed_contract(
            vec![Tool("bd")],
            vec![
                (
                    &[Missing],
                    Proof::Tests(&[
                        EVERY_TOOL,
                        "src/commands/project.rs::opens_partial_projects_without_beads_or_bd_binary",
                        "src/components/health/health.test.tsx::stop at once when bd is missing, and say what to do",
                    ]),
                ),
                (
                    &[TooOld],
                    Proof::Tests(&[
                        "src/bd/api/policy.rs::minimum_version",
                        "src/bd/api/tests.rs::a_beads_that_cannot_be_used_says_why",
                        "src/commands/issue_changes_tests.rs::an_old_bd_gets_no_guard_it_does_not_know",
                    ]),
                ),
                (
                    &[Broken, Timeout],
                    Proof::Tests(&[
                        EVERY_TOOL,
                        "src/bd/api/tests.rs::a_beads_that_cannot_be_used_says_why",
                    ]),
                ),
                (
                    &[Works],
                    Proof::Tests(&[
                        "src/tools/catalog.rs::beads_is_tested_with_the_version_that_the_tests_install",
                        "tests/integration.rs::lists_every_sample_issue_with_its_fields",
                        "tests/issue_changes.rs::joined_undo",
                        "tests/shared_server.rs::a_joined_project_is_read_and_written",
                        "tests/shared_server.rs::a_change_by_someone_else_reaches_a_joined_project",
                        "src/commands/dolt_orphans.rs::parses_orphans_json_shapes",
                        "src/commands/dolt_orphans.rs::parses_orphans_text_fallback",
                    ]),
                ),
                (
                    &[Off],
                    Proof::None("Beads is what BeadSpec+ is made for, so it has no switch. A project without it is asked for no issues."),
                ),
                (
                    &[Failure],
                    Proof::Tests(&[
                        "src/bd/api/store_tests.rs::failed_list_returns_error_instead_of_empty_snapshot",
                        "src/bd/api/tests.rs::refused_write_never_falls_back_or_retries",
                        "tests/shared_server.rs::a_joined_project_says_why_it_does_not_open",
                        "src/lib/connectionProblem.test.ts::",
                    ]),
                ),
                (
                    &[Interface],
                    Proof::Tests(&[
                        "tests/ui/setup-pages.ui.ts::sets up Beads from the page, and the list opens",
                        "tests/ui/modular.ui.ts::a project without Beads opens plan documents and never asks for issues",
                    ]),
                ),
                (&[Windows], Proof::Tests(&[SHIM, "src/paths.rs::file_identity_matches_case_variant_on_windows"])),
                (
                    &[Wsl],
                    Proof::Tests(&[
                        WSL_PROBE,
                        "src/bd/api.rs::verifies_wsl_linux_beads_dir_without_local_canonicalize",
                        "src/wsl.rs::tethered_serve_script_stops_child_cleanly_on_stdin_eof",
                    ]),
                ),
            ],
        ),
        managed_contract(
            vec![Tool("openspec")],
            vec![
                (
                    &[Missing],
                    Proof::Tests(&[
                        EVERY_TOOL,
                        "src/components/openspec/__tests__/OpenSpecReview.test.tsx::shows an unsupported CLI error cleanly when openspec is missing",
                    ]),
                ),
                (
                    &[TooOld],
                    Proof::Tests(&["tests/ui/openspec-review.ui.ts::handles unsupported OpenSpec CLI gracefully while keeping review readable"]),
                ),
                (&[Broken], Proof::Tests(&[EVERY_TOOL, "src/commands/spec_review/workflow.rs::a_program_that_does_not_work_says_why"])),
                (
                    &[Works],
                    Proof::Tests(&[
                        "src/commands/spec_review/workflow.rs::reads_validation_of_one_change_and_of_everything",
                        "src/commands/spec_review/workflow.rs::real_cli_round_trip",
                        "tests/integration.rs::validates_openspec_changes",
                    ]),
                ),
                (
                    &[Off],
                    Proof::Tests(&[
                        PARTS_OFF,
                        MODULES_MCP,
                        "src/db/poller.rs::plans_are_ticked_only_while_openspec_is_on_and_catch_up_afterwards",
                        "src/commands/progress.rs::leaves_plans_out_when_openspec_is_off",
                    ]),
                ),
                (
                    &[Failure],
                    Proof::Tests(&["src/commands/spec_review/workflow.rs::a_refusal_is_part_of_the_preview"]),
                ),
                (&[Timeout], Proof::Tests(&TIMEOUT)),
                (
                    &[Interface],
                    Proof::Tests(&[
                        "tests/ui/openspec-review.ui.ts::validates all changes and creates a new change",
                        "tests/ui/setup-pages.ui.ts::installs after a second look at the command",
                    ]),
                ),
                (
                    &[Windows],
                    Proof::Tests(&[SHIM, "src/openspec_tasks/tests.rs::replace_if_unchanged_replaces_atomically_and_leaves_no_temp_files"]),
                ),
                (&[Wsl], Proof::Tests(&[WSL_PROBE, WSL_ARGUMENTS, "src/wsl.rs::atomic_write_script_rejects_traversal_and_preserves_content"])),
            ],
        ),
        managed_contract(
            vec![Tool("gc")],
            vec![
                (
                    &[Missing],
                    Proof::Tests(&[EVERY_TOOL, "src/components/gas-city/GasCityView.test.tsx::explains Gas City and how to install it when gc is missing"]),
                ),
                (&[TooOld], Proof::None("BeadSpec+ asks for no oldest version. What an old gc leaves out is shown as not known.")),
                (
                    &[Broken],
                    Proof::Tests(&[
                        EVERY_TOOL,
                        "src/gascity/service_tests.rs::another_program_named_gc_is_not_gas_city",
                        "src/gascity/detect_tests.rs::broken_files_are_reported_and_do_not_hide_the_city",
                    ]),
                ),
                (
                    &[Works],
                    Proof::Tests(&[
                        "src/gascity/service_tests.rs::real_gc_reads_a_stopped_city_and_leaves_it_alone",
"src/gascity/detect_tests.rs::recorded_city_files_give_rigs_with_folders_and_prefixes",
                        "src/gascity/read_tests.rs::runs_and_usage_are_read_from_recorded_answers",
                        "src/gascity/service_tests.rs::ui_fixtures_are_what_the_service_returns",
                    ]),
                ),
                (&[Off], Proof::Tests(&[PARTS_OFF, MODULES_MCP])),
                (
                    &[Failure],
                    Proof::Tests(&[
                        "src/gascity/host.rs::failures_keep_the_readable_reason",
                        "src/gascity/service_tests.rs::a_failed_part_leaves_the_rest_usable",
                    ]),
                ),
                (&[Timeout], Proof::Tests(&TIMEOUT)),
                (
                    &[Interface],
                    Proof::Tests(&[
                        "tests/ui/gascity.ui.ts::the overview says what runs, what needs you and what is stuck",
                        "tests/ui/gascity.ui.ts::explains itself when the city is ${gascity}",
                    ]),
                ),
                (&[Windows], Proof::Tests(&["src/gascity/host.rs::windows_folders_have_no_verbatim_prefix"])),
                (
                    &[Wsl],
                    Proof::Tests(&[
                        "src/commands/project.rs::wsl_rig_list_maps_linux_paths_to_canonical_unc_and_filters_uninitialized",
                        "src/components/gas-city/GasCityView.test.tsx::shows distribution-specific guidance for an empty WSL registry",
                        "src/gascity/host.rs::wsl_city_and_rigs_remain_in_the_selected_distribution",
                    ]),
                ),
            ],
        ),
        managed_contract(
            vec![Tool("gitnexus")],
            vec![
                (
                    &[Missing],
                    Proof::Tests(&[
                        EVERY_TOOL,
                        "tests/ui/gitnexus.ui.ts::shows the install command in the setup and hides the badge without GitNexus",
                    ]),
                ),
                (&[TooOld], Proof::Tests(&[EVERY_TOOL, "tests/ui/gitnexus.ui.ts::asks for an update of an old GitNexus before indexing"])),
                (&[Broken], Proof::Tests(&[EVERY_TOOL, "src/gitnexus/fake.rs::a_broken_index_is_found_by_reading_it_once"])),
                (
                    &[Works],
                    Proof::Tests(&[
                        "src/gitnexus/real_cli_test.rs::real_gitnexus_matches_the_recorded_shapes",
                        "src/gitnexus/fake.rs::ui_fixtures_are_what_the_commands_return",
                    ]),
                ),
                (&[Off], Proof::Tests(&[PARTS_OFF, MODULES_MCP, "tests/mcp/insight.rs::code_that_is_switched_off_is_not_read"])),
                (&[Failure], Proof::Tests(&["src/gitnexus/error.rs::recorded_failures_get_the_right_kind"])),
                (&[Timeout], Proof::Tests(&["src/gitnexus/runner.rs::a_timeout_ends_the_workers_too"])),
                (
                    &[Interface],
                    Proof::Tests(&[
                        "tests/ui/gitnexus.ui.ts::indexes a project, says that the map is ready and leads to a first flow",
                        "tests/ui/gitnexus.ui.ts::says how far a stale index is behind",
                    ]),
                ),
                (
                    &[Windows],
                    Proof::Tests(&[SHIM, "src/gitnexus/symbols.rs::many_long_names_stay_below_the_windows_command_line_limit"]),
                ),
                (&[Wsl], Proof::Tests(&[WSL_PROBE, WSL_ARGUMENTS])),
            ],
        ),
        managed_contract(
            vec![Tool("ruflo")],
            vec![
                (&[Missing], Proof::Tests(&[EVERY_TOOL, "src/ruflo.rs::a_missing_ruflo_is_told_from_a_failing_one"])),
                (&[TooOld], Proof::Tests(&["src/ruflo.rs::texts_come_one_by_one_from_a_ruflo_that_cannot_list_them"])),
                (&[Broken], Proof::Tests(&[EVERY_TOOL, "src/ruflo.rs::an_answer_that_is_no_list_is_an_error"])),
                (
                    &[Works],
                    Proof::Tests(&[
                        "src/ruflo.rs::real_ruflo_keeps_notes_in_the_project",
                        "src/ruflo.rs::lists_the_notes_of_the_project_folder",
                    ]),
                ),
                (
                    &[Off],
                    Proof::Tests(&[
                        PARTS_OFF,
                        "src/components/layout/modules.test.tsx::asks Ruflo for nothing while that part is off, also when a link opens one of its tabs",
                    ]),
                ),
                (
                    &[Failure],
                    Proof::Tests(&[
                        "src/ruflo.rs::a_failure_shows_the_reason_and_not_the_debug_lines",
                        "src/commands/reviews.rs::a_failing_ruflo_is_not_an_empty_list",
                    ]),
                ),
                (&[Timeout], Proof::Tests(&TIMEOUT)),
                (&[Interface], Proof::Tests(&["src/components/setup/setupPages.test.tsx::", "src/components/memory-browser/MemoryBrowser.test.tsx::"])),
                (&[Windows], Proof::Tests(&[SHIM])),
                (
                    &[Wsl],
                    Proof::Tests(&[
                        WSL_PROBE,
                        "src/ruflo.rs::projects_run_where_they_are_and_ssh_projects_say_no",
                        "src/components/memory-browser/MemoryBrowser.test.tsx::looks for the Ruflo inside WSL for a WSL project",
                    ]),
                ),
            ],
        ),
        managed_contract(
            vec![Tool("gh")],
            vec![
                (&[Missing], Proof::Tests(&[EVERY_TOOL, "src/traceability/tests.rs::every_failure_has_its_own_message"])),
                (&[TooOld], Proof::None("BeadSpec+ asks for no oldest version. A missing option is reported like any other failure.")),
                (&[Broken, Failure], Proof::Tests(&[EVERY_TOOL, "src/traceability/tests.rs::every_failure_has_its_own_message"])),
                (
                    &[Works],
                    Proof::Tests(&[
                        "src/traceability/tests.rs::only_pull_requests_with_a_fact_are_listed",
                        "src/traceability/tests.rs::a_diff_comes_from_the_own_repository",
                    ]),
                ),
                (
                    &[Off],
                    Proof::Tests(&[
                        PARTS_OFF,
                        "src/components/code-changes/__tests__/entryPoints.test.tsx::reads nothing from git or GitHub while Git views are off, even for a saved address of the tab",
                    ]),
                ),
                (&[Timeout], Proof::Tests(&TIMEOUT)),
                (
                    &[Interface],
                    Proof::Tests(&[
                        "tests/ui/codeChanges.ui.ts::still shows commits when gh is ${gh}",
                        "tests/ui/codeChanges.ui.ts::reads a pull request",
                    ]),
                ),
                (&[Windows], Proof::Tests(&[SHIM])),
                (&[Wsl], Proof::Tests(&[WSL_PROBE, WSL_ARGUMENTS])),
            ],
        ),
        managed_contract(
            vec![Tool("dolt")],
            vec![
                (
                    &[Missing, Broken, Works],
                    Proof::Tests(&[
                        EVERY_TOOL,
                        "src/commands/dolt_orphans.rs::parses_dolt_remote_list_formats_and_empty_states",
                        "src/commands/dolt_orphans.rs::parses_dolt_status_summary",
                    ]),
                ),
                (&[TooOld], Proof::None("Only Beads and Gas City start Dolt, and they check its version.")),
                (&[Off], Proof::None("BeadSpec+ shows only its version. Beads decides whether it is used.")),
                (
                    &[Failure],
                    Proof::Tests(&[
                        "src/bd/api/proxy_tests.rs::ends_the_proxy_that_came_with_the_server",
                        "src/bd/api/proxy_tests.rs::keeps_a_proxy_that_ran_before_the_server",
                    ]),
                ),
                (&[Timeout], Proof::Tests(&[NO_ANSWER])),
                (
                    &[Interface],
                    Proof::Tests(&["tests/ui/tools.ui.ts::Settings → Tools & Updates shows the tools by group, update badge, and read-only install preview"]),
                ),
                (&[Windows], Proof::Tests(&[SHIM])),
                (&[Wsl], Proof::Tests(&[WSL_PROBE])),
            ],
        ),
        managed_contract(
            vec![Tool("git")],
            vec![
                (
                    &[Missing],
                    Proof::Tests(&[
                        EVERY_TOOL,
                        NEEDED_FIRST,
                        "src/traceability/tests.rs::places_without_history_are_explained",
                        "src/agent_env/open.rs::a_worktree_needs_git_and_an_issue_id_as_its_name",
                    ]),
                ),
                (&[TooOld], Proof::None("Only options that git has had for years are used.")),
                (
                    &[Broken, Failure],
                    Proof::Tests(&[
                        "src/traceability/tests.rs::places_without_history_are_explained",
                        "src/traceability/tests.rs::a_part_that_failed_is_not_shown_as_nothing_found",
                    ]),
                ),
                (
                    &[Works],
                    Proof::Tests(&[
                        "src/traceability/tests.rs::lists_and_shows_every_kind_of_file_change",
                        "src/traceability/tests.rs::git_settings_do_not_change_what_is_shown",
                        "src/traceability/tests.rs::no_program_from_the_project_runs",
                    ]),
                ),
                (
                    &[Off],
                    Proof::Tests(&[PARTS_OFF, "tests/ui/modular.ui.ts::manager mode shows no Git details in any view and never asks Git or GitNexus"]),
                ),
                (&[Timeout], Proof::Tests(&TIMEOUT)),
                (
                    &[Interface],
                    Proof::Tests(&[
                        "tests/ui/codeChanges.ui.ts::shows commits and pull requests with the reason they are linked",
                        "tests/ui/codeChanges.ui.ts::says that a project has no git history",
                    ]),
                ),
                (&[Windows], Proof::Tests(&["src/traceability/tests.rs::paths_work_when_the_project_is_a_subfolder"])),
                (&[Wsl], Proof::Tests(&["src/traceability/tests.rs::an_ssh_project_gets_the_same_arguments_and_protection", WSL_ARGUMENTS])),
            ],
        ),
        managed_contract(
            vec![Tool("node")],
            vec![
                (&[Missing], Proof::Tests(&[EVERY_TOOL, NEEDED_FIRST, "src/tools/setup.rs::a_new_ubuntu_gets_nodejs_before_npm_tools_and_needs_no_password"])),
                (
                    &[TooOld],
                    Proof::Tests(&[
                        "src/tools/setup.rs::a_nodejs_that_is_too_old_is_dealt_with_first",
                        "src/tools/catalog.rs::a_tool_fits_the_versions_of_nodejs_that_its_maker_names",
                    ]),
                ),
                (&[Broken], Proof::Tests(&[EVERY_TOOL])),
                (&[Works], Proof::Tests(&[EVERY_TOOL, "src/tools/plan.rs::npm_changes_only_folders_that_it_may_write_to"])),
                (&[Off], Proof::None("BeadSpec+ never starts it by itself. It is only looked for with the other tools.")),
                (&[Failure], Proof::Tests(&["src/tools/plan.rs::nodejs_is_unpacked_only_when_the_checksum_is_right"])),
                (&[Timeout], Proof::Tests(&[NO_ANSWER])),
                (&[Interface], Proof::Tests(&[SET_UP_ALL])),
                (&[Windows], Proof::Tests(&[SHIM, NEEDED_FIRST])),
                (&[Wsl], Proof::Tests(&[WSL_PROBE])),
            ],
        ),
        managed_contract(
            vec![Tool("brew")],
            vec![
                (&[Missing], Proof::Tests(&[EVERY_TOOL, NEEDED_FIRST, "src/tools/setup.rs::everything_waits_for_homebrew_when_gas_city_needs_it"])),
                (&[TooOld], Proof::None("Homebrew updates itself whenever it installs or updates a tool.")),
                (&[Broken, Works], Proof::Tests(&[EVERY_TOOL])),
                (&[Off], Proof::None("It is only started for a command that the person agreed to.")),
                (&[Failure], Proof::Tests(&["src/tools/setup.rs::the_administrator_needs_no_terminal_but_cannot_use_homebrew"])),
                (&[Timeout], Proof::Tests(&[NO_ANSWER])),
                (&[Interface], Proof::Tests(&[SET_UP_ALL])),
                (&[Windows], Proof::None("Homebrew has no Windows version, so it is not listed there.")),
                (&[Wsl], Proof::Tests(&[WSL_PROBE])),
            ],
        ),
        managed_contract(
            vec![
                Tool("claude_code"), Tool("codex"), Tool("opencode"), Tool("antigravity"), Tool("pi"),
                Agent("claude"), Agent("codex"), Agent("opencode"), Agent("agy"), Agent("pi"),
            ],
            vec![
                (&[Missing], Proof::Tests(&[EVERY_TOOL, "src/agents/tests.rs::the_demo_shows_real_reports_and_plans"])),
                (&[TooOld], Proof::Tests(&["src/agents/tests.rs::an_old_or_other_pi_is_not_set_up", "src/agents/tests.rs::opencode_gets_the_form_of_its_version"])),
                (
                    &[Broken],
                    Proof::Tests(&[
                        EVERY_TOOL,
                        "src/agents/tests.rs::a_file_that_is_not_understood_is_left_alone",
                        "src/agents/tests.rs::a_broken_claude_file_is_left_alone",
                    ]),
                ),
                (&[Works], Proof::Tests(&[EVERY_TOOL, "src/agents/tests.rs::a_fresh_install_can_be_repeated_and_leaves_nothing_behind"])),
                (&[Off], Proof::None("Their setup is changed only when the person agrees to it. Nothing of an agent is read elsewhere.")),
                (
                    &[Failure],
                    Proof::Tests(&[
                        "src/agents/tests.rs::an_entry_that_claude_code_refuses_to_replace_comes_back",
                        "src/agents/tests.rs::nothing_is_written_that_cannot_be_noted",
                    ]),
                ),
                (&[Timeout], Proof::Tests(&[NO_ANSWER, TIMEOUT[0], TIMEOUT[1]])),
                (
                    &[Install],
                    Proof::Tests(&[
                        "src/agents/tests.rs::the_rest_of_a_file_comes_back_exactly",
                        "src/agents/tests.rs::an_entry_of_someone_else_is_replaced_only_by_choice",
                        "src/agents/tests.rs::a_plan_is_carried_out_only_as_agreed",
                    ]),
                ),
                (&[Update], Proof::Tests(&["src/agents/tests.rs::an_older_setup_is_updated", "src/agents/config.rs::an_update_keeps_what_the_person_set"])),
                (
                    &[Remove],
                    Proof::Tests(&[
                        "src/agents/config.rs::adding_and_removing_leaves_a_file_as_it_was",
                        "src/agents/tests.rs::what_the_person_added_themselves_is_never_removed",
                    ]),
                ),
                (&[Interface], Proof::Tests(&["tests/ui/agents.ui.ts::Settings → Coding agents shows each agent and the exact change"])),
                (&[Windows], Proof::Tests(&[SHIM, "src/agents/config.rs::windows_paths_are_written_correctly"])),
                (&[Wsl], Proof::Tests(&[WSL_PROBE, "src/agents/ledger.rs::computers_are_kept_apart_and_a_damaged_list_is_not_replaced"])),
            ],
        ),
        managed_contract(
            vec![
                Tool("herdr"), Tool("openchamber"), Tool("t3code"), Tool("paseo"), Tool("rex"), Tool("paradev"), Tool("orca"),
                Environment("t3"), Environment("paseo"), Environment("herdr"), Environment("herdr-app"), Environment("herdr-core"),
                Environment("rex"), Environment("paradev"), Environment("openchamber"), Environment("orca-ide"),
            ],
            vec![
                (&[Missing], Proof::Tests(&[EVERY_TOOL, "src/agent_env/find.rs::finds_nothing_on_an_empty_computer"])),
                (&[TooOld], Proof::None("BeadSpec+ only opens them, through links and commands that every documented version has.")),
                (
                    &[Broken],
                    Proof::Tests(&[
                        EVERY_TOOL,
                        "src/agent_env/find.rs::the_screen_reader_called_orca_is_never_started",
                        "src/agent_env/find.rs::a_rex_that_is_a_script_is_another_program_and_is_not_run",
                        "src/agent_env/find.rs::an_old_settings_folder_is_not_an_installation",
                    ]),
                ),
                (&[Works], Proof::Tests(&[EVERY_TOOL, "src/agent_env/find.rs::asks_only_harmless_programs_for_their_version"])),
                (&[Off], Proof::Tests(&[PARTS_OFF])),
                (
                    &[Failure],
                    Proof::Tests(&["src/agent_env/open.rs::says_why_a_folder_did_not_open", "src/agent_env/open.rs::orca_stops_at_the_first_step_that_fails"]),
                ),
                (&[Timeout], Proof::Tests(&[NO_ANSWER, TIMEOUT[1]])),
                (
                    &[Interface],
                    Proof::Tests(&[
                        "tests/ui/environments.ui.ts::each guide answers every question, with the keyboard alone",
                        "src/lib/agentEnvironments/open.test.ts::uses only the ways that the docs or source of a tool have",
                    ]),
                ),
                (&[Windows], Proof::Tests(&["src/agent_env/find.rs::finds_windows_apps_and_the_vs_code_extension"])),
                (&[Wsl], Proof::Tests(&["src/agent_env/find.rs::windows_folders_inside_wsl_are_recognised"])),
            ],
        ),
        contract(
            vec![Tracker("Linear"), Tracker("Jira"), Tracker("Github"), Tracker("Gitlab")],
            vec![
                (&[Missing], Proof::Tests(&["src/trackers/tests.rs::says_that_a_tracker_cannot_be_reached"])),
                (&[TooOld], Proof::None("They are services. An own server that answers in another form is a failure.")),
                (&[Broken], Proof::Tests(&["src/trackers/tests.rs::does_not_take_a_part_of_an_answer_for_the_whole"])),
                (&[Works], Proof::Tests(&[
                    "tests/trackers.rs::reads_every_issue_of_each_tracker_and_changes_nothing",
                    "src/trackers/tests.rs::sends_the_credential_in_the_header_only",
                    "src/trackers/sync.rs::builds_cli_args_for_every_kind_and_direction",
                    "src/trackers/sync.rs::parses_prefixed_creates_updates_and_conflicts",
                ])),
                (&[Off], Proof::Tests(&[PARTS_OFF, "tests/ui/tracker.ui.ts::nothing of a tracker is shown or asked while it is off"])),
                (&[Failure], Proof::Tests(&["tests/trackers.rs::names_each_failure", "src/trackers/tests.rs::names_what_went_wrong_without_repeating_the_answer"])),
                (&[Timeout], Proof::Tests(&["src/trackers/tests.rs::stops_at_its_limits"])),
                (&[Install, Update, Remove], Proof::None("Nothing is installed. A token is kept in the system’s key store.")),
                (&[Interface], Proof::Tests(&["tests/ui/tracker.ui.ts::${name} issues are paired with beads after one click"])),
                (&[Windows, Wsl], Proof::Tests(&["tests/tracker_network.rs::works_in_the_network_of_a_company"])),
            ],
        ),
        contract(
            vec![Other("BeadSpec+ MCP server")],
            vec![
                (&[Missing], Proof::Tests(&["src/agents/tests.rs::without_a_server_program_nothing_is_installed_but_all_can_be_removed"])),
                (&[TooOld], Proof::Tests(&["src/agents/tests.rs::an_older_setup_is_updated"])),
                (&[Broken], Proof::Tests(&["tests/mcp/protocol.rs::malformed_input_is_answered_and_does_not_end_the_connection"])),
                (
                    &[Works],
                    Proof::Tests(&[
                        "tests/mcp/protocol.rs::it_answers_the_handshake_and_stops_with_its_client",
                        "tests/mcp/real.rs::an_issue_goes_through_its_whole_life",
                    ]),
                ),
                (&[Off], Proof::Tests(&[MODULES_MCP, "tests/mcp/follow.rs::the_window_is_asked_only_when_the_person_switched_it_on"])),
                (&[Failure], Proof::Tests(&["tests/mcp/insight.rs::a_missing_program_is_explained"])),
                (&[Timeout], Proof::Tests(&["tests/mcp/beads.rs::it_ends_soon_after_its_client_even_when_a_tool_hangs"])),
                (&[Install, Update, Remove], Proof::Tests(&["src/agents/tests.rs::a_fresh_install_can_be_repeated_and_leaves_nothing_behind"])),
                (&[Interface], Proof::Tests(&["tests/ui/agents.ui.ts::Settings → Coding agents shows each agent and the exact change"])),
                (&[Windows], Proof::Tests(&["src/agents/config.rs::windows_paths_are_written_correctly"])),
                (&[Wsl], Proof::Tests(&["tests/mcp/beads.rs::a_remote_project_uses_its_own_beads_and_those_of_its_main_checkout"])),
            ],
        ),
        contract(
            vec![Other("ssh"), Other("wsl.exe")],
            vec![
                (&[Missing, Broken, Failure, Timeout], Proof::Tests(&["src/locations_tests.rs::each_recorded_ssh_message_has_its_own_problem"])),
                (&[TooOld], Proof::None("Only options that every OpenSSH and WSL 2 have are used.")),
                (&[Works], Proof::Tests(&["src/ssh.rs::remote_shell_preserves_literal_arguments", "src/wsl.rs::parses_wsl_list_verbose_and_filters_docker_distros"])),
                (&[Off], Proof::None("They are used only for projects that were added from there.")),
                (&[Install, Update, Remove], Proof::None("They belong to the system.")),
                (&[Interface], Proof::Tests(&["src/components/projects/addProject.test.tsx::tests the connection and offers what it finds"])),
                (&[Windows, Wsl], Proof::Tests(&["src/wsl.rs::decodes_utf16le_and_utf8_wsl_output", "src/wsl.rs::builds_safe_wsl_exec_argv_and_shell_script"])),
            ],
        ),
        contract(
            vec![Other("cass")],
            vec![
                (
                    &[Missing],
                    Proof::Tests(&[
                        "src/cass/tests.rs::a_program_that_is_gone_counts_as_not_installed",
                        "src/components/past-sessions/pastSessions.test.tsx::finds CASS after it was installed",
                    ]),
                ),
                (
                    &[TooOld],
                    Proof::Tests(&[
                        "src/cass/tests.rs::an_older_cass_without_capabilities_still_has_a_status",
                        "src/cass/tests.rs::failures_are_told_apart",
                    ]),
                ),
                (
                    &[Broken],
                    Proof::Tests(&[
                        "src/cass/tests.rs::an_answer_in_another_form_is_an_error",
                        "src/cass/tests.rs::an_index_can_be_old_missing_or_unknown",
                    ]),
                ),
                (
                    // Tested with fake-cass.sh written from public docs; the real program is never executed.
                    &[Works],
                    Proof::Tests(&[
                        "src/cass/tests.rs::the_status_reads_only_what_cass_noted_about_itself",
                        "src/cass/tests.rs::a_search_returns_hits_and_how_exact_the_count_is",
                        "src/cass/tests.rs::the_messages_around_a_hit_are_read_in_every_likely_form",
                    ]),
                ),
                (
                    &[Off],
                    Proof::Tests(&[
                        PARTS_OFF,
                        "tests/ui/pastSessions.ui.ts::nothing is shown or asked while it is off",
                        "src/components/past-sessions/pastSessions.test.tsx::has no tab, no section and no call",
                    ]),
                ),
                (
                    &[Failure],
                    Proof::Tests(&[
                        "src/cass/tests.rs::failures_are_told_apart",
                        "src/cass/tests.rs::long_messages_are_cut_and_huge_answers_refused",
                    ]),
                ),
                (
                    &[Timeout],
                    Proof::Tests(&[
                        "src/cass/tests.rs::a_call_that_takes_too_long_is_ended_and_its_output_is_not_repeated",
                        "src/cass/tests.rs::an_empty_answer_after_a_timeout_is_marked",
                        "src/cass/runner.rs::a_timeout_elsewhere_does_not_repeat_what_cass_printed",
                    ]),
                ),
                (
                    &[Install, Update, Remove],
                    Proof::None("BeadSpec+ does not download, install, update or remove CASS because of its restricted licence."),
                ),
                (
                    &[Interface],
                    Proof::Tests(&[
                        "tests/ui/pastSessions.ui.ts::the guide leads from the switch to the first result",
                        "tests/ui/pastSessions.ui.ts::a session leads to its commit and its issue",
                        "tests/ui/pastSessions.ui.ts::an issue leads to the sessions that name it",
                    ]),
                ),
                (
                    &[Windows],
                    Proof::Tests(&[
                        "src/cass/runner.rs::the_program_comes_from_settings_then_path_then_the_home_folder",
                        "src/lib/sessions/cass.test.ts::names the system on which CASS has to be installed",
                    ]),
                ),
                (
                    &[Wsl],
                    Proof::Tests(&[
                        "src/cass/runner.rs::projects_run_where_they_are",
                        "src/cass/runner.rs::a_remote_call_finds_the_usual_folders_and_keeps_the_words_apart",
                        WSL_ARGUMENTS,
                    ]),
                ),
            ],
        ),
        contract(
            vec![Other("package registries and GitHub releases")],
            vec![
                (&[Missing, Failure, Timeout], Proof::Tests(&["src/tools/latest.rs::without_a_connection_the_last_answer_stays_and_only_a_request_reports_it", "src/tools/release.rs::only_a_check_on_request_reports_a_failure"])),
                (&[TooOld], Proof::None("They are services with a stable form.")),
                (&[Broken, Works], Proof::Tests(&["src/tools/latest.rs::each_list_is_read_in_its_own_form"])),
                (&[Off], Proof::Tests(&["src/tools/release.rs::github_is_asked_once_a_day_and_never_without_a_reason", "tests/ui/tools.ui.ts::the automatic check is off at first, then counts and lists new versions without a pop-up"])),
                (&[Install, Update, Remove], Proof::None("Nothing of them is installed.")),
                (&[Interface], Proof::Tests(&["tests/ui/tools.ui.ts::a new version of BeadSpec+ is downloaded and installed only after two clicks"])),
                (&[Windows, Wsl], Proof::Tests(&["src/tools/release.rs::each_system_gets_its_own_file_and_only_a_newer_version_is_an_update"])),
            ],
        ),
        contract(
            vec![Other("local coding-agent logs")],
            vec![
                (&[Missing], Proof::Tests(&["src/local_agent_costs/tests.rs::missing_folders_broken_lines_and_huge_lines_do_not_stop_the_scan"])),
                (&[TooOld], Proof::None("Reads standard JSON/JSONL token counters and skips unknown shapes cleanly.")),
                (&[Broken, Failure], Proof::Tests(&["src/local_agent_costs/tests.rs::missing_folders_broken_lines_and_huge_lines_do_not_stop_the_scan", "src/local_agent_costs/tests.rs::unknown_models_return_zero_cost_with_unpriced_count"])),
                (&[Works], Proof::Tests(&["src/local_agent_costs/tests.rs::reads_claude_codex_and_opencode_logs_of_the_project", "src/local_agent_costs/pricing.rs::each_model_has_its_own_price"])),
                (&[Off], Proof::None("Strictly opt-in via settings.localAgentCosts (off by default); never scanned unless enabled.")),
                (&[Timeout], Proof::Tests(&["src/local_agent_costs/tests.rs::newer_logs_of_other_projects_do_not_use_up_the_limit"])),
                (&[Install, Update, Remove], Proof::None("Strictly read-only scanner over existing local agent log files; installs or modifies nothing.")),
                (&[Interface], Proof::Tests(&["src/lib/workCosts.test.ts::"])),
                (&[Windows, Wsl], Proof::Tests(&["src/paths.rs::home_dir_falls_back_to_userprofile_when_home_unset_or_empty"])),
            ],
        ),
    ]
}

/// The repository, with this crate in `src-tauri`.
fn root() -> &'static Path {
    Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap()
}

/// Whether the test is in its file, and is a test.
fn exists(test: &str) -> bool {
    let (file, name) = test.split_once("::").unwrap();
    if !file.ends_with(".rs") {
        let Ok(text) = std::fs::read_to_string(root().join(file)) else {
            return false;
        };
        return name.is_empty()
            || ["'", "`", "\""]
                .iter()
                .any(|quote| text.contains(&format!("({quote}{name}")));
    }
    let Ok(text) = std::fs::read_to_string(root().join("src-tauri").join(file)) else {
        return false;
    };
    // Written by a macro: the line has the name and what it runs.
    if text.lines().any(|line| {
        line.trim_start()
            .strip_prefix(name)
            .is_some_and(|rest| rest.starts_with(':') || rest.starts_with(" =>"))
    }) {
        return true;
    }
    let Some(at) = text.find(&format!("fn {name}(")) else {
        return false;
    };
    // The attributes in front of it, down to the end of the item before.
    let before = &text[..at];
    let before = &before[before.rfind("\n\n").unwrap_or(0)..];
    before.contains("::test") || before.contains("#[test]")
}

#[test]
fn every_product_answers_every_question() {
    let mut gaps = Vec::new();
    for Contract { products, proofs } in contracts() {
        for case in CASES {
            if !proofs.iter().any(|(cases, _)| cases.contains(&case)) {
                gaps.push(format!("{products:?}: nothing about {case:?}"));
            }
        }
        for (cases, proof) in proofs {
            match proof {
                Proof::None(reason) => assert!(reason.len() > 20, "{products:?} {cases:?}"),
                Proof::Tests(tests) => {
                    assert!(!tests.is_empty(), "{products:?} {cases:?}");
                    for test in tests.iter().filter(|test| !exists(test)) {
                        gaps.push(format!("{products:?} {cases:?}: there is no test {test}"));
                    }
                }
            }
        }
    }
    assert!(gaps.is_empty(), "\n{}", gaps.join("\n"));
}

#[test]
fn every_product_that_the_code_knows_has_a_contract() {
    let listed: BTreeSet<Product> = contracts()
        .into_iter()
        .flat_map(|contract| contract.products)
        .collect();
    let trackers = [
        TrackerKind::Linear,
        TrackerKind::Jira,
        TrackerKind::Github,
        TrackerKind::Gitlab,
    ]
    .map(|kind| match kind {
        // A new kind does not compile until it is listed here.
        TrackerKind::Linear => Tracker("Linear"),
        TrackerKind::Jira => Tracker("Jira"),
        TrackerKind::Github => Tracker("Github"),
        TrackerKind::Gitlab => Tracker("Gitlab"),
    });
    let known = ToolId::ALL
        .iter()
        .map(|id| Tool(id.as_str()))
        .chain(AgentId::ALL.iter().map(|id| Agent(id.agent().command)))
        .chain(AgentApp::ALL.iter().map(|app| Environment(app.command())))
        .chain(trackers);
    let known: BTreeSet<Product> = known.collect();
    let missing: Vec<_> = known.difference(&listed).collect();
    assert!(missing.is_empty(), "without a contract: {missing:?}");
    let gone: Vec<_> = listed
        .difference(&known)
        .filter(|product| !matches!(product, Other(_)))
        .collect();
    assert!(gone.is_empty(), "BeadSpec+ does not know these: {gone:?}");
}

/// The code of the app without its tests.
fn sources(folder: &Path, found: &mut Vec<(String, String)>) {
    for entry in std::fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        if path.is_dir() {
            sources(&path, found);
        } else if name.ends_with(".rs")
            && !["test", "fake", "contracts"]
                .iter()
                .any(|part| name.contains(part))
        {
            let text = std::fs::read_to_string(&path)
                .unwrap()
                .replace("\r\n", "\n");
            let end = text.find("#[cfg(test)]\nmod tests").unwrap_or(text.len());
            found.push((name, text[..end].to_owned()));
        }
    }
}

#[test]
fn every_program_that_the_code_starts_has_a_contract() {
    let mut allowed: BTreeSet<&str> = SYSTEM.into();
    allowed.extend(ToolId::ALL.iter().map(|id| id.tool().binary));
    allowed.extend(AgentApp::ALL.iter().map(|app| app.command()));
    for contract in contracts() {
        for product in contract.products {
            if let Other(name) = product {
                allowed.insert(name);
            }
        }
    }
    let call = regex::Regex::new(
        r#"(?:Command::new\(|spawn_managed\w*\(|\.(?:text\w*|run_with\w*|run_limited)\(\s*&\[)\s*"([^"]+)""#,
    )
    .unwrap();
    let mut files = Vec::new();
    sources(&root().join("src-tauri/src"), &mut files);
    let mut started = BTreeSet::new();
    for (file, text) in &files {
        for found in call.captures_iter(text) {
            let program = found.get(1).unwrap().as_str();
            assert!(
                allowed.contains(program),
                "{file} starts {program}, which has no contract"
            );
            started.insert(program.to_owned());
        }
    }
    // The pattern still finds the calls.
    for program in ["git", "ssh", "wsl.exe"] {
        assert!(started.contains(program), "{program}: {started:?}");
    }
}

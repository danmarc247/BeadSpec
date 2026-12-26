//! Every command of all supported CLI platforms (`gc`, `openspec`, `bd`, `gitnexus`, `ruflo`, `cass`). See [`crate::cli`].
use crate::cli::catalogue::{catalogue, CliCatalogue, CliCommand, CliProgram, CliRequest};
use crate::cli::{Cli, CliHelp, CliOutcome, CliPreview, Programs};
use crate::db::pool::ProjectRegistry;
use crate::gascity::GasCity;
use crate::permissions::require_write_in_project;
use crate::settings::AppSettings;
use std::sync::{Arc, Mutex};
use tauri::State;

type Gas<'a> = State<'a, Arc<GasCity>>;
type Settings<'a> = State<'a, Arc<Mutex<AppSettings>>>;
type Registry<'a> = State<'a, Arc<ProjectRegistry>>;

fn programs<'a>(gas: &'a GasCity, settings: &Mutex<AppSettings>) -> Programs<'a> {
    let paths = settings
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .binary_paths
        .clone();
    Programs::from_binary_paths(gas, paths)
}

/// The programs for a request that runs, and whether it may write where it runs.
async fn programs_for<'a>(
    request: &CliRequest,
    gas: &'a GasCity,
    settings: &Mutex<AppSettings>,
    registry: &ProjectRegistry,
) -> Programs<'a> {
    let mut programs = programs(gas, settings);
    if let Some(place) = request.city_path.as_ref().or(request.project_path.as_ref()) {
        programs.may_write = require_write_in_project(settings, registry, place)
            .await
            .map(drop);
    }
    programs
}

/// Commands of a project work in the store that was chosen for it, like the rest of the app.
fn in_chosen_store(request: CliRequest) -> CliRequest {
    let chosen = match (request.program, &request.project_path) {
        (CliProgram::Openspec, Some(project)) => crate::openspec_home::chosen(project),
        _ => None,
    };
    match chosen {
        Some(store) => request.in_store(store),
        None => request,
    }
}

/// Every command with its arguments, flags and risk. Starts no program.
/// Runs off the Tauri UI thread so initial catalogue deserialization never stalls input.
#[tauri::command]
pub async fn list_cli_commands(program: CliProgram) -> CliCatalogue {
    tokio::task::spawn_blocking(move || catalogue(program).clone())
        .await
        .unwrap_or_else(|_| catalogue(program).clone())
}

/// Commands that the packs of a city add to `gc`. Asks the `gc` of the city for its help.
#[tauri::command]
pub async fn list_pack_commands(
    city_path: String,
    gas: Gas<'_>,
    settings: Settings<'_>,
) -> Result<Vec<CliCommand>, String> {
    crate::cli::packs::list(&programs(&gas, &settings), &city_path).await
}

/// The exact command and where it would run. Nothing runs yet.
#[tauri::command]
pub async fn preview_cli_command(
    request: CliRequest,
    cli: State<'_, Cli>,
    gas: Gas<'_>,
    settings: Settings<'_>,
) -> Result<CliPreview, String> {
    let request = in_chosen_store(request);
    cli.preview(&programs(&gas, &settings), &request).await
}

/// Runs a command that was previewed with the same values.
#[tauri::command]
pub async fn run_cli_command(
    request: CliRequest,
    token: String,
    cli: State<'_, Cli>,
    gas: Gas<'_>,
    settings: Settings<'_>,
    registry: Registry<'_>,
) -> Result<CliOutcome, String> {
    let request = in_chosen_store(request);
    let programs = programs_for(&request, &gas, &settings, &registry).await;
    let outcome = cli.run(&programs, &request, &token).await;
    if matches!(request.program, CliProgram::Openspec) {
        crate::openspec_home::forget();
    }
    outcome
}

/// Opens a command that was previewed in the user's terminal.
#[tauri::command]
pub async fn open_cli_in_terminal(
    request: CliRequest,
    token: String,
    cli: State<'_, Cli>,
    gas: Gas<'_>,
    settings: Settings<'_>,
    registry: Registry<'_>,
) -> Result<(), String> {
    let request = in_chosen_store(request);
    let programs = programs_for(&request, &gas, &settings, &registry).await;
    cli.open_terminal(&programs, &request, &token).await
}

/// Stops a running command. Returns false when it has already ended.
#[tauri::command]
pub fn cancel_cli_command(token: String, cli: State<'_, Cli>) -> bool {
    cli.stop(&token)
}

/// Version and help of the installed program.
#[tauri::command]
pub async fn read_cli_help(
    program: CliProgram,
    command: Vec<String>,
    address: Option<String>,
    gas: Gas<'_>,
    settings: Settings<'_>,
) -> Result<CliHelp, String> {
    crate::cli::help(
        &programs(&gas, &settings),
        program,
        &command,
        address.as_deref(),
    )
    .await
}

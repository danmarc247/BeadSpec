//! Tauri commands for Gas City. Those that change a city are at the end.
use crate::db::pool::ProjectRegistry;
use crate::gascity::diagnostics::{CityDoctor, CityTrace, TraceFilter};
use crate::gascity::dispatch;
use crate::gascity::machine::GasCityMachine;
use crate::gascity::model::*;
use crate::gascity::packs::{model::*, PackChanges, Packs};
use crate::gascity::settings::model::CitySettings;
use crate::gascity::GasCity;
use crate::permissions::{require_write_for_source, require_write_state};
use crate::settings::AppSettings;
use chrono::Utc;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use tauri::State;

type Gas<'a> = State<'a, Arc<GasCity>>;
type Settings<'a> = State<'a, Arc<Mutex<AppSettings>>>;

/// Which city a project belongs to. Reads files and starts nothing.
#[tauri::command]
pub async fn get_gas_city_context(
    project_path: String,
    gas: Gas<'_>,
) -> Result<GasCityContext, String> {
    gas.context(&project_path).await
}

/// Cities on the project's machine, or on this one without a project.
#[tauri::command]
pub async fn list_gas_cities(
    project_path: Option<String>,
    gas: Gas<'_>,
) -> Result<GasCityList, String> {
    gas.cities(project_path.as_deref()).await
}

/// The background service, hosted accounts and usage reports of the project's computer, or of
/// this one without a project.
#[tauri::command]
pub async fn inspect_gas_city_machine(
    project_path: Option<String>,
    gas: Gas<'_>,
) -> Result<GasCityMachine, String> {
    gas.machine(project_path.as_deref()).await
}

/// `load_details` allows reading a city that is not running, which starts
/// database servers that keep running. Pass it only after the user agreed.
#[tauri::command]
pub async fn get_city_overview(
    city_path: String,
    load_details: bool,
    gas: Gas<'_>,
) -> Result<CityOverview, String> {
    gas.overview(&city_path, load_details).await
}

/// See `get_city_overview` for `load_details`.
#[tauri::command]
pub async fn list_city_agents(
    city_path: String,
    load_details: bool,
    gas: Gas<'_>,
) -> Result<CityAgents, String> {
    gas.agents(&city_path, load_details).await
}

/// See `get_city_overview` for `load_details`.
#[tauri::command]
pub async fn list_city_rigs(
    city_path: String,
    load_details: bool,
    gas: Gas<'_>,
) -> Result<CityRigs, String> {
    gas.rigs(&city_path, load_details).await
}

/// See `get_city_overview` for `load_details`.
#[tauri::command]
pub async fn list_city_convoys(
    city_path: String,
    load_details: bool,
    gas: Gas<'_>,
) -> Result<CityConvoys, String> {
    gas.convoys(&city_path, load_details).await
}

/// See `get_city_overview` for `load_details`.
#[tauri::command]
pub async fn get_city_convoy(
    city_path: String,
    convoy_id: String,
    load_details: bool,
    gas: Gas<'_>,
) -> Result<ConvoyDetail, String> {
    gas.convoy(&city_path, &convoy_id, load_details).await
}

/// `results` adds last runs, which can take the supervisor several seconds.
#[tauri::command]
pub async fn list_city_orders(
    city_path: String,
    results: bool,
    gas: Gas<'_>,
) -> Result<CityOrders, String> {
    gas.orders(&city_path, results).await
}

/// See `get_city_overview` for `load_details`.
#[tauri::command]
pub async fn list_city_mail(
    city_path: String,
    load_details: bool,
    gas: Gas<'_>,
) -> Result<CityMail, String> {
    gas.mail(&city_path, load_details).await
}

/// `routine` also returns housekeeping events, which make up most of the log. `all_cities` adds
/// the events of the other cities on this computer.
#[tauri::command]
pub async fn list_city_activity(
    city_path: String,
    routine: bool,
    all_cities: bool,
    gas: Gas<'_>,
) -> Result<CityActivity, String> {
    gas.activity(&city_path, routine, all_cities).await
}

#[tauri::command]
pub async fn get_city_usage(city_path: String, gas: Gas<'_>) -> Result<CityUsage, String> {
    gas.usage(&city_path).await
}

#[tauri::command]
pub async fn list_city_runs(city_path: String, gas: Gas<'_>) -> Result<CityRuns, String> {
    gas.runs(&city_path).await
}

/// The packs a city uses and what is wrong with them. Starts nothing.
#[tauri::command]
pub async fn list_city_packs(
    city_path: String,
    gas: Gas<'_>,
    changes: State<'_, PackChanges>,
) -> Result<CityPacks, String> {
    gas.packs_and_undo(&city_path, &changes).await
}

/// Tries a change in a copy of the configuration. The city is only read.
#[tauri::command]
pub async fn preview_pack_change(
    city_path: String,
    change: PackChange,
    gas: Gas<'_>,
    changes: State<'_, PackChanges>,
) -> Result<PackPreview, String> {
    gas.preview_pack_change(&city_path, change, &changes).await
}

/// Makes the change of a preview. It is taken back when the city could not start with it.
#[tauri::command]
pub async fn apply_pack_change(
    city_path: String,
    preview: String,
    gas: Gas<'_>,
    changes: State<'_, PackChanges>,
    settings: Settings<'_>,
) -> Result<PackOutcome, String> {
    require_write_state(&settings, &city_path)?;
    gas.apply_pack_change(&city_path, &preview, &changes).await
}

/// Puts the settings of the city back as they were before the last change of its packs.
#[tauri::command]
pub async fn undo_pack_change(
    city_path: String,
    gas: Gas<'_>,
    changes: State<'_, PackChanges>,
    settings: Settings<'_>,
) -> Result<PackOutcome, String> {
    require_write_state(&settings, &city_path)?;
    gas.undo_pack_change(&city_path, &changes).await
}

/// The settings of a city with the files they come from, and its patches. Starts nothing.
#[tauri::command]
pub async fn get_city_settings(
    city_path: String,
    gas: Gas<'_>,
    changes: State<'_, PackChanges>,
) -> Result<CitySettings, String> {
    gas.city_settings(&city_path, &changes).await
}

/// The public registry of packs, and the ones added on this computer. They are asked at most once
/// an hour, or now with `refresh`.
#[tauri::command]
pub async fn get_pack_catalogue(
    refresh: bool,
    packs: State<'_, Packs>,
) -> Result<PackCatalogue, String> {
    Ok(packs.catalogue(refresh).await)
}

/// What each pack adds, read from its public repository without running anything of it.
#[tauri::command]
pub async fn read_pack_contents(
    wanted: Vec<PackRef>,
    packs: State<'_, Packs>,
) -> Result<Vec<PackLookup>, String> {
    Ok(packs.contents(wanted).await)
}

/// What waits for a person. Empty for a city that is not running.
#[tauri::command]
pub async fn get_city_needs(city_path: String, gas: Gas<'_>) -> Result<CityNeeds, String> {
    gas.needs_you(&city_path).await
}

#[tauri::command]
pub async fn get_session_question(
    city_path: String,
    session_id: String,
    gas: Gas<'_>,
) -> Result<Option<SessionQuestion>, String> {
    gas.session_question(&city_path, &session_id).await
}

/// Allows or refuses the request that was shown, once.
#[tauri::command]
pub async fn answer_city_session(
    city_path: String,
    session_id: String,
    shown: SessionQuestion,
    allow: bool,
    gas: Gas<'_>,
    settings: Settings<'_>,
) -> Result<SessionAnswer, String> {
    require_write_state(&settings, &city_path)?;
    gas.answer_session(&city_path, &session_id, &shown, allow)
        .await
}

/// `false` when the reply was sent, but the message is still marked as unread.
#[tauri::command]
pub async fn reply_to_city_mail(
    city_path: String,
    mail_id: String,
    rig: Option<String>,
    subject: String,
    body: String,
    gas: Gas<'_>,
    settings: Settings<'_>,
) -> Result<bool, String> {
    require_write_state(&settings, &city_path)?;
    gas.reply_to_mail(&city_path, &mail_id, rig.as_deref(), &subject, &body)
        .await
}

#[tauri::command]
pub async fn mark_city_mail(
    city_path: String,
    mail_id: String,
    rig: Option<String>,
    read: bool,
    gas: Gas<'_>,
    settings: Settings<'_>,
) -> Result<(), String> {
    require_write_state(&settings, &city_path)?;
    gas.mark_mail(&city_path, &mail_id, rig.as_deref(), read)
        .await
}

fn now_ms() -> f64 {
    Utc::now().timestamp_millis() as f64
}

/// What handing over a change, or the given issues, would do. Reads only the project.
#[tauri::command]
pub async fn plan_city_dispatch(
    project_path: String,
    change: Option<String>,
    mut issues: Vec<String>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<DispatchPlan, String> {
    let snapshot = registry
        .get(&project_path)
        .await?
        .check_for_changes()
        .await?;
    if let Some(change) = change {
        issues.extend(
            snapshot
                .change_issues(&change)
                .map(|row| row.task.id.clone()),
        );
    }
    Ok(dispatch::plan(&snapshot, &issues, now_ms()))
}

/// The agents of a city that work on this project.
#[tauri::command]
pub async fn get_dispatch_targets(
    project_path: String,
    city_path: String,
    gas: Gas<'_>,
) -> Result<DispatchTargets, String> {
    gas.dispatch_targets(&project_path, &city_path).await
}

/// Groups issues in a convoy and returns its ID. Starts no agent.
#[tauri::command]
pub async fn create_city_convoy(
    project_path: String,
    city_path: String,
    title: String,
    issues: Vec<String>,
    gas: Gas<'_>,
    settings: Settings<'_>,
) -> Result<String, String> {
    require_write_state(&settings, &project_path)?;
    gas.create_convoy(&project_path, &city_path, &title, &issues)
        .await
}

/// Hands one issue to an agent, which works on the account of the user and can cost money.
#[tauri::command]
pub async fn send_issue_to_city(
    project_path: String,
    city_path: String,
    target: String,
    issue_id: String,
    gas: Gas<'_>,
    registry: State<'_, Arc<ProjectRegistry>>,
    settings: Settings<'_>,
) -> Result<SendResult, String> {
    require_write_state(&settings, &project_path)?;
    let source = registry.get(&project_path).await?;
    require_write_for_source(&settings, &source)?;
    let snapshot = source.check_for_changes().await?;
    gas.send_issue(
        &project_path,
        &city_path,
        &target,
        &issue_id,
        &snapshot,
        now_ms(),
    )
    .await
}

/// The screen and the conversation of one session. Reading does not disturb the agent.
/// Each page adds older messages.
#[tauri::command]
pub async fn look_at_session(
    city_path: String,
    session_id: String,
    pages: u32,
    gas: Gas<'_>,
) -> Result<SessionLook, String> {
    gas.look_at_session(&city_path, &session_id, pages).await
}

/// Pauses, resumes, wakes or ends a part of a running city.
#[tauri::command]
pub async fn change_city(
    city_path: String,
    change: CityChange,
    gas: Gas<'_>,
    settings: Settings<'_>,
) -> Result<(), String> {
    require_write_state(&settings, &city_path)?;
    gas.change_city(&city_path, &change).await
}

/// Wakes a session that sleeps. The agent answers on the account of the user.
#[tauri::command]
pub async fn write_to_session(
    city_path: String,
    session_id: String,
    message: String,
    interrupt: bool,
    gas: Gas<'_>,
    settings: Settings<'_>,
) -> Result<WriteOutcome, String> {
    require_write_state(&settings, &city_path)?;
    gas.write_to_session(&city_path, &session_id, &message, interrupt)
        .await
}

#[tauri::command]
pub async fn send_city_mail(
    city_path: String,
    to: String,
    subject: String,
    body: String,
    gas: Gas<'_>,
    settings: Settings<'_>,
) -> Result<(), String> {
    require_write_state(&settings, &city_path)?;
    gas.send_mail(&city_path, &to, &subject, &body).await
}

/// Starts or stops a whole city. A start can take several minutes.
#[tauri::command]
pub async fn power_city(
    city_path: String,
    on: bool,
    gas: Gas<'_>,
    settings: Settings<'_>,
) -> Result<(), String> {
    require_write_state(&settings, &city_path)?;
    gas.power_city(&city_path, on).await
}

/// Runs an order now. A script runs on this computer, a formula gives work to an agent.
#[tauri::command]
pub async fn run_city_order(
    city_path: String,
    name: String,
    rig: Option<String>,
    is_formula: bool,
    vars: BTreeMap<String, String>,
    gas: Gas<'_>,
    settings: Settings<'_>,
) -> Result<OrderRun, String> {
    require_write_state(&settings, &city_path)?;
    gas.run_order(&city_path, &name, rig.as_deref(), is_formula, &vars)
        .await
}

#[tauri::command]
pub async fn list_order_arguments(
    city_path: String,
    name: String,
    rig: Option<String>,
    gas: Gas<'_>,
) -> Result<Vec<OrderArgument>, String> {
    gas.order_arguments(&city_path, &name, rig.as_deref()).await
}

#[tauri::command]
pub async fn list_city_loops(city_path: String, gas: Gas<'_>) -> Result<CityLoops, String> {
    gas.loops(&city_path).await
}

#[tauri::command]
pub async fn list_city_waits(city_path: String, gas: Gas<'_>) -> Result<CityWaits, String> {
    gas.waits(&city_path).await
}

#[tauri::command]
pub async fn list_city_stranded(city_path: String, gas: Gas<'_>) -> Result<CityStranded, String> {
    gas.stranded(&city_path).await
}

#[tauri::command]
pub async fn list_run_costs(city_path: String, gas: Gas<'_>) -> Result<CityRunCosts, String> {
    gas.run_costs(&city_path).await
}

#[tauri::command]
pub async fn look_at_run(
    city_path: String,
    run_id: String,
    gas: Gas<'_>,
) -> Result<RunLook, String> {
    gas.look_at_run(&city_path, &run_id).await
}

#[tauri::command]
pub async fn read_city_report(
    city_path: String,
    report: CityReport,
    subject: String,
    gas: Gas<'_>,
) -> Result<CityReportData, String> {
    gas.report(&city_path, report, &subject).await
}

/// Runs the checks of a city, also of one that is off. Packs can bring scripts for it, and it can
/// start databases, so the user asks for it each time.
#[tauri::command]
pub async fn check_city(
    city_path: String,
    checks: Vec<String>,
    gas: Gas<'_>,
) -> Result<CityDoctor, String> {
    gas.check_city(&city_path, &checks).await
}

/// What the controller of a city decided. Only reads files.
#[tauri::command]
pub async fn read_city_trace(
    city_path: String,
    filter: TraceFilter,
    gas: Gas<'_>,
) -> Result<CityTrace, String> {
    gas.trace(&city_path, &filter).await
}

#[tauri::command]
pub async fn run_city_operation(
    city_path: String,
    action: CityOperation,
    id: String,
    value: String,
    gas: Gas<'_>,
    settings: Settings<'_>,
) -> Result<(), String> {
    require_write_state(&settings, &city_path)?;
    gas.operate(&city_path, action, &id, &value).await
}

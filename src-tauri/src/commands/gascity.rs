//! Tauri commands for Gas City. All of them only read, except for the answers at the end and
//! `apply_pack_change` and `undo_pack_change`.
use crate::gascity::model::*;
use crate::gascity::packs::{model::*, PackChanges, Packs};
use crate::gascity::GasCity;
use std::sync::Arc;
use tauri::State;

type Gas<'a> = State<'a, Arc<GasCity>>;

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

/// `routine` also returns housekeeping events, which make up most of the log.
#[tauri::command]
pub async fn list_city_activity(
    city_path: String,
    routine: bool,
    gas: Gas<'_>,
) -> Result<CityActivity, String> {
    gas.activity(&city_path, routine).await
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
) -> Result<PackOutcome, String> {
    gas.apply_pack_change(&city_path, &preview, &changes).await
}

/// Puts the settings of the city back as they were before the last change of its packs.
#[tauri::command]
pub async fn undo_pack_change(
    city_path: String,
    gas: Gas<'_>,
    changes: State<'_, PackChanges>,
) -> Result<PackOutcome, String> {
    gas.undo_pack_change(&city_path, &changes).await
}

/// The public registry of packs. It is asked at most once an hour, or now with `refresh`.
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
) -> Result<SessionAnswer, String> {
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
) -> Result<bool, String> {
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
) -> Result<(), String> {
    gas.mark_mail(&city_path, &mail_id, rig.as_deref(), read)
        .await
}

use crate::db::pool::ProjectRegistry;
use crate::gascity::dispatch::IssueRoute;
use crate::gascity::formulas::{CityFormulaSelection, CityFormulas};
use crate::gascity::model::SendResult;
use crate::gascity::GasCity;
use chrono::Utc;
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub async fn list_city_formulas(
    city_path: String,
    rig: Option<String>,
    gas: State<'_, Arc<GasCity>>,
) -> Result<CityFormulas, String> {
    gas.formulas(&city_path, rig.as_deref()).await
}

/// Attach a workflow to an existing issue, with the same checks as direct dispatch.
#[tauri::command]
pub async fn send_city_formula(
    project_path: String,
    city_path: String,
    target: String,
    issue_id: String,
    formula: CityFormulaSelection,
    gas: State<'_, Arc<GasCity>>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<SendResult, String> {
    let source = registry.get(&project_path).await?;
    let snapshot = source.check_for_changes().await?;
    gas.route_issue(
        IssueRoute {
            project_path: &project_path,
            city_path: &city_path,
            target: &target,
            issue_id: &issue_id,
            formula: Some(&formula),
        },
        &snapshot,
        Utc::now().timestamp_millis() as f64,
    )
    .await
}

#[tauri::command]
pub async fn read_city_formula_source(
    city_path: String,
    name: String,
    gas: State<'_, Arc<GasCity>>,
) -> Result<String, String> {
    gas.read_formula_source(&city_path, &name).await
}

#[tauri::command]
pub async fn save_city_formula(
    city_path: String,
    name: String,
    original: String,
    source: String,
    gas: State<'_, Arc<GasCity>>,
) -> Result<(), String> {
    gas.save_formula(&city_path, &name, &original, source).await
}

#[tauri::command]
pub async fn start_city_loop(
    city_path: String,
    agent: String,
    rig: Option<String>,
    formula: CityFormulaSelection,
    options: Option<crate::gascity::operations::LoopOptions>,
    gas: State<'_, Arc<GasCity>>,
) -> Result<(), String> {
    gas.start_loop(&city_path, &agent, rig.as_deref(), formula, options)
        .await
}

#[tauri::command]
pub async fn configure_city_provider(
    city_path: String,
    name: String,
    create: bool,
    settings: crate::gascity::operations::ProviderSettings,
    gas: State<'_, Arc<GasCity>>,
) -> Result<(), String> {
    gas.configure_provider(&city_path, &name, create, settings)
        .await
}

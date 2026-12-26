use crate::db::pool::ProjectRegistry;
use crate::gascity::dispatch::IssueRoute;
use crate::gascity::formulas::{CityFormulaPreview, CityFormulaSelection, CityFormulas};
use crate::gascity::model::{CityRuns, SendResult};
use crate::gascity::GasCity;
use crate::permissions::{require_write_in_project, require_write_state};
use crate::settings::AppSettings;
use chrono::Utc;
use std::sync::{Arc, Mutex};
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
#[allow(clippy::too_many_arguments)]
pub async fn send_city_formula(
    project_path: String,
    city_path: String,
    target: String,
    issue_id: String,
    formula: CityFormulaSelection,
    gas: State<'_, Arc<GasCity>>,
    registry: State<'_, Arc<ProjectRegistry>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<SendResult, String> {
    require_write_in_project(&settings, &registry, &project_path).await?;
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
    original: Option<String>,
    source: String,
    gas: State<'_, Arc<GasCity>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<(), String> {
    require_write_state(&settings, &city_path)?;
    gas.save_formula(&city_path, &name, original.as_deref(), source)
        .await
}

#[tauri::command]
pub async fn validate_city_formula(
    city_path: String,
    name: String,
    source: String,
    gas: State<'_, Arc<GasCity>>,
) -> Result<Vec<String>, String> {
    gas.validate_formula(&city_path, &name, source).await
}

#[tauri::command]
pub async fn delete_city_formula(
    city_path: String,
    name: String,
    gas: State<'_, Arc<GasCity>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<(), String> {
    require_write_state(&settings, &city_path)?;
    gas.delete_formula(&city_path, &name).await
}

#[tauri::command]
pub async fn preview_city_formula(
    city_path: String,
    rig: Option<String>,
    target: String,
    formula: CityFormulaSelection,
    gas: State<'_, Arc<GasCity>>,
) -> Result<CityFormulaPreview, String> {
    gas.preview_formula(&city_path, rig.as_deref(), &target, &formula)
        .await
}

#[tauri::command]
pub async fn list_city_formula_runs(
    city_path: String,
    rig: Option<String>,
    name: String,
    gas: State<'_, Arc<GasCity>>,
) -> Result<CityRuns, String> {
    gas.formula_runs(&city_path, rig.as_deref(), &name).await
}

#[tauri::command]
pub async fn start_city_loop(
    city_path: String,
    agent: String,
    rig: Option<String>,
    formula: CityFormulaSelection,
    options: Option<crate::gascity::operations::LoopOptions>,
    gas: State<'_, Arc<GasCity>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<(), String> {
    require_write_state(&settings, &city_path)?;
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
    app_settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<(), String> {
    require_write_state(&app_settings, &city_path)?;
    gas.configure_provider(&city_path, &name, create, settings)
        .await
}

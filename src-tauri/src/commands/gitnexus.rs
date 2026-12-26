//! Commands for the GitNexus views. The work happens in `crate::gitnexus`.
use crate::db::pool::ProjectRegistry;
use crate::events::activity::{emit_event, ActivityEvent};
use crate::gitnexus::analyze::{
    AnalyzeRun, GitnexusAnalyzeProgress, GitnexusAnalyzeStage, PROGRESS_EVENT,
};
use crate::gitnexus::flows::{IssueMatch, ProcessDetail, ProcessSummary};
use crate::gitnexus::impact::GitnexusImpact;
use crate::gitnexus::index::GitnexusStatus;
use crate::gitnexus::session::Gitnexus;
use crate::gitnexus::symbols::{SymbolDetail, SymbolHit};
use crate::gitnexus::GitnexusError;
use crate::permissions::require_write_in_project;
use crate::settings::AppSettings;
use chrono::Utc;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

type Settings<'a> = State<'a, Arc<Mutex<AppSettings>>>;

fn configured_path(settings: &Settings<'_>) -> String {
    settings
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .binary_paths
        .gitnexus
        .clone()
}

#[tauri::command]
pub async fn get_gitnexus_status(
    project_path: String,
    settings: Settings<'_>,
) -> Result<GitnexusStatus, GitnexusError> {
    crate::gitnexus::index::status(&project_path, &configured_path(&settings)).await
}

/// Start indexing in the background. `gitnexus_analyze_progress` events report
/// the start and the end; the returned payload is the one for the start.
#[tauri::command]
pub async fn run_gitnexus_analyze(
    project_path: String,
    rebuild: bool,
    settings: Settings<'_>,
    app: AppHandle,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<GitnexusAnalyzeProgress, GitnexusError> {
    require_write_in_project(&settings, &registry, &project_path)
        .await
        .map_err(GitnexusError::other)?;
    let run = AnalyzeRun::claim(&project_path, &configured_path(&settings), rebuild).await?;
    let started = report(&app, &project_path, GitnexusAnalyzeStage::Started, None);
    tauri::async_runtime::spawn(async move {
        match run.execute().await {
            Ok(()) => report(&app, &project_path, GitnexusAnalyzeStage::Finished, None),
            Err(error) => report(
                &app,
                &project_path,
                GitnexusAnalyzeStage::Failed,
                Some(error),
            ),
        }
    });
    Ok(started)
}

fn report(
    app: &AppHandle,
    project_path: &str,
    stage: GitnexusAnalyzeStage,
    error: Option<GitnexusError>,
) -> GitnexusAnalyzeProgress {
    let now = Utc::now();
    let activity = match (stage, &error) {
        (GitnexusAnalyzeStage::Started, _) => {
            Some(("analyze_started", "GitNexus indexing started".to_string()))
        }
        (GitnexusAnalyzeStage::Failed, Some(error)) => Some((
            "analyze_error",
            format!("GitNexus indexing failed: {}", error.message),
        )),
        // The activity feed watches the index itself for finished runs.
        _ => None,
    };
    if let Some((kind, summary)) = activity {
        emit_event(
            app,
            ActivityEvent {
                id: format!("gitnexus:{kind}:{}", now.timestamp_millis()),
                ts: now.to_rfc3339(),
                kind: format!("gitnexus.{kind}"),
                source: "gitnexus".into(),
                summary,
                detail: serde_json::json!({ "project_dir": project_path }).to_string(),
                correlation_id: None,
            },
        );
    }
    let progress = GitnexusAnalyzeProgress {
        project_path: project_path.to_string(),
        stage,
        error,
    };
    app.emit(PROGRESS_EVENT, &progress).ok();
    progress
}

#[tauri::command]
pub async fn list_gitnexus_processes(
    project_path: String,
    settings: Settings<'_>,
) -> Result<Vec<ProcessSummary>, GitnexusError> {
    Gitnexus::open(&project_path, &configured_path(&settings))
        .await?
        .processes()
        .await
}

#[tauri::command]
pub async fn get_gitnexus_process(
    project_path: String,
    process_id: String,
    settings: Settings<'_>,
) -> Result<ProcessDetail, GitnexusError> {
    Gitnexus::open(&project_path, &configured_path(&settings))
        .await?
        .process(&process_id)
        .await
}

#[tauri::command]
pub async fn find_issues_touching_process(
    project_path: String,
    process_id: String,
    settings: Settings<'_>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<Vec<IssueMatch>, GitnexusError> {
    let source = match registry.get(&project_path).await {
        Ok(source) => source,
        Err(_) if registry.is_open_without_beads(&project_path).await => {
            return Ok(Vec::new());
        }
        Err(error) => return Err(GitnexusError::other(error)),
    };
    let gitnexus = Gitnexus::open(&project_path, &configured_path(&settings)).await?;
    let snapshot = source.snapshot().await.map_err(GitnexusError::other)?;
    let issues: Vec<(String, String)> = snapshot
        .rows()
        .filter(|row| !row.is_deleted())
        .map(|row| (row.task.id.clone(), row.task.title.clone()))
        .collect();
    gitnexus.issues_touching(&process_id, &issues).await
}

#[tauri::command]
pub async fn get_gitnexus_symbol(
    project_path: String,
    symbol_id: String,
    settings: Settings<'_>,
) -> Result<SymbolDetail, GitnexusError> {
    Gitnexus::open(&project_path, &configured_path(&settings))
        .await?
        .symbol(&symbol_id)
        .await
}

/// `symbol_id` picks one symbol when several share the name.
#[tauri::command]
pub async fn run_gitnexus_impact(
    project_path: String,
    symbol: String,
    symbol_id: Option<String>,
    settings: Settings<'_>,
) -> Result<GitnexusImpact, GitnexusError> {
    Gitnexus::open(&project_path, &configured_path(&settings))
        .await?
        .impact(&symbol, symbol_id.as_deref())
        .await
}

#[tauri::command]
pub async fn lookup_symbols(
    project_path: String,
    names: Vec<String>,
    settings: Settings<'_>,
) -> Result<Vec<Option<SymbolHit>>, GitnexusError> {
    if names.is_empty() {
        return Ok(Vec::new());
    }
    Gitnexus::open(&project_path, &configured_path(&settings))
        .await?
        .lookup(&names)
        .await
}

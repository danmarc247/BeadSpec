//! Commands for "Import from a code scan". The work happens in `crate::code_scan`.
use crate::code_scan::import::{import, with_issues, ImportedFinding};
use crate::code_scan::{comments, sarif, CodeFinding, CodeScan, WebPlace};
use crate::db::pool::ProjectRegistry;
use crate::traceability::Workspace;
use serde::Deserialize;
use specta::Type;
use std::sync::Arc;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

#[derive(Debug, Clone, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum CodeScanSource {
    /// A SARIF file on this computer.
    File { path: String },
    /// The TODO and FIXME comments of the project.
    Comments,
}

/// Opens the file picker of the system. Returns null when it was closed without a choice.
#[tauri::command]
pub async fn pick_scan_file(
    app: AppHandle,
    window: tauri::WebviewWindow,
) -> Result<Option<String>, String> {
    let (answer, chosen) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Choose a SARIF file")
        .add_filter("SARIF", &["sarif", "json"])
        .set_parent(&window)
        .pick_file(move |file| {
            let _ = answer.send(file);
        });
    let Some(file) = chosen.await.ok().flatten() else {
        return Ok(None);
    };
    let path = file
        .into_path()
        .map_err(|error| format!("This file cannot be used: {error}"))?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// The findings, each with its issue if it has one. Only reads.
#[tauri::command]
pub async fn read_code_scan(
    project_path: String,
    source: CodeScanSource,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<CodeScan, String> {
    let beads = registry.get(&project_path).await?;
    let workspace = Workspace::open(&project_path).map_err(|error| error.message)?;
    let read = match source {
        CodeScanSource::File { path } => {
            let place = sarif::ProjectPlace {
                root: workspace.folder(),
                in_repository: crate::traceability::folder_in_repository(&workspace)
                    .await
                    .unwrap_or_default(),
            };
            tokio::task::spawn_blocking(move || read_file(&path, &place))
                .await
                .map_err(|error| error.to_string())??
        }
        CodeScanSource::Comments => comments::read(&workspace)
            .await
            .map_err(|error| error.message)?,
    };
    let (tools, settled) = (read.tools.clone(), read.settled as u32);
    let (findings, total) = read.with_keys();
    let snapshot = beads.snapshot().await?;
    Ok(CodeScan {
        tools,
        findings: with_issues(findings, &snapshot),
        total,
        settled,
    })
}

fn read_file(
    path: &str,
    place: &sarif::ProjectPlace,
) -> Result<crate::code_scan::Findings, String> {
    let unreadable = |error: std::io::Error| format!("This file could not be read: {error}");
    let size = std::fs::metadata(path).map_err(unreadable)?.len();
    if size > sarif::MAX_FILE {
        return Err(format!(
            "This file has {} MB. Files up to {} MB can be read.",
            size / 1024 / 1024,
            sarif::MAX_FILE / 1024 / 1024
        ));
    }
    sarif::read(&std::fs::read(path).map_err(unreadable)?, place)
}

/// Creates an issue for each finding that has none. Doing it twice creates nothing twice.
#[tauri::command]
pub async fn import_code_findings(
    project_path: String,
    findings: Vec<CodeFinding>,
    labels: Vec<String>,
    registry: State<'_, Arc<ProjectRegistry>>,
    settings: State<'_, Arc<std::sync::Mutex<crate::settings::AppSettings>>>,
) -> Result<Vec<ImportedFinding>, String> {
    crate::permissions::require_write_state(&settings, &project_path)?;
    let beads = registry.get(&project_path).await?;
    crate::permissions::require_write_for_source(&settings, &beads)?;
    let web = match Workspace::open(&project_path) {
        Ok(workspace) => WebPlace::of(&workspace).await,
        Err(_) => None,
    };
    import(&beads, &findings, &labels, web.as_ref()).await
}

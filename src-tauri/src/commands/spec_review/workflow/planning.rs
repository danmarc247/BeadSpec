//! Reads and writes the files that plan the work: documents of a change, its details, the
//! project configuration, and the workflows of the project with their templates.
//!
//! A path is only accepted when it belongs to one of these kinds and leads through no link.
//! OpenSpec checks a changed settings file in a copy before the project gets it. All of this
//! happens on the computer of the project.
use std::collections::BTreeSet;
use std::path::Path;
use std::sync::Arc;

use serde_json::Value;
use tauri::AppHandle;

use super::{cli_problem, openspec_at_home, scratch, string, strings, OpenSpec, Settings};
use crate::commands::spec_review::check_change_name;
use crate::commands::spec_review::files::SpecFile;
use crate::db::pool::ProjectRegistry;
use crate::openspec_home;
use crate::openspec_yaml::{self as yaml, Node};

mod copy;
mod definitions;
mod forms;
pub mod lifecycle;
mod place;
use copy::{Copy, Draft};
pub(super) use definitions::project_schema;
pub use definitions::WorkflowDefinition;
use forms::{read_form, save_form, Form, FormSave};
pub use forms::{ChangeDetails, ProjectSettings, SettingsFile};
use lifecycle::{ActionSettings, LifecycleSettings};
pub(super) use place::Place;

/// What happened to a file that was to be saved.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(tag = "outcome", rename_all = "snake_case")]
pub enum PlanningSave {
    Saved {
        file: SpecFile,
    },
    /// The file is no longer the one that was read. Nothing was written.
    Conflict {
        file: Option<SpecFile>,
    },
    /// Nothing was written. Without errors, the file can be saved in spite of the warnings.
    Problems {
        errors: Vec<String>,
        warnings: Vec<String>,
    },
}

const LARGEST_FILE: usize = 1024 * 1024;

// ── Paths ─────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq)]
enum Kind {
    /// A document of a change, or a template. Any text is fine.
    Text,
    Configuration,
    /// `schema.yaml` of this workflow.
    Workflow(String),
    /// `.openspec.yaml` of this change.
    Details(String),
}

pub(super) fn schema_name(name: &str) -> bool {
    name.len() <= 64
        && name.starts_with(|c: char| c.is_ascii_alphanumeric())
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

fn kind_of(path: &str) -> Result<Kind, String> {
    let refused = || Err(format!("“{path}” is not a planning file of this project"));
    let parts: Vec<&str> = path.split('/').collect();
    if path.len() > 512 || parts[0] != "openspec" {
        return refused();
    }
    let details = parts.len() == 4 && parts[1] == "changes" && parts[3] == ".openspec.yaml";
    let plain = &parts[1..parts.len() - usize::from(details)];
    if plain.iter().any(|part| {
        part.is_empty()
            || part.starts_with('.')
            || part.ends_with(['.', ' '])
            || part.contains(['\\', ':', '<', '>', '"', '|', '?', '*'])
            || part.chars().any(char::is_control)
    }) {
        return refused();
    }
    match parts[1..] {
        ["config.yaml" | "config.yml"] => Ok(Kind::Configuration),
        ["changes", change, _, ..] => {
            check_change_name(change)?;
            Ok(if details {
                Kind::Details(change.into())
            } else {
                Kind::Text
            })
        }
        ["schemas", name, "schema.yaml"] if schema_name(name) => Ok(Kind::Workflow(name.into())),
        ["schemas", name, "templates", _, ..] if schema_name(name) => Ok(Kind::Text),
        _ => refused(),
    }
}

// ── Checking ──────────────────────────────────────────────────────────────────

#[derive(Debug, Default, PartialEq)]
struct Findings {
    errors: Vec<String>,
    warnings: Vec<String>,
}

/// Reads the list that OpenSpec prints for wrong details, and leaves other messages alone.
fn details_errors(message: &str) -> Vec<String> {
    let list = message
        .strip_prefix("Invalid metadata: ")
        .and_then(|list| serde_json::from_str::<Vec<Value>>(list).ok());
    let Some(list) = list else {
        return vec![message.trim().into()];
    };
    list.iter()
        .map(|issue| {
            let place: Vec<String> = issue["path"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|part| part.as_str().map_or(part.to_string(), str::to_owned))
                .collect();
            let message = string(&issue["message"]);
            if place.is_empty() {
                message
            } else {
                format!("{}: {message}", place.join("."))
            }
        })
        .collect()
}

/// The workflows that OpenSpec finds, with the documents of each.
async fn known_workflows(cli: &OpenSpec) -> Result<Vec<(String, Vec<String>)>, String> {
    Ok(cli
        .json(&["schemas", "--json"])
        .await?
        .as_array()
        .ok_or("OpenSpec did not list its workflows")?
        .iter()
        .map(|schema| (string(&schema["name"]), strings(&schema["artifacts"])))
        .collect())
}

async fn check_configuration(cli: &OpenSpec, text: &str) -> Result<Findings, String> {
    let args = ["instructions", "create", "--json"];
    let (answer, complaints) = cli.json_and_messages(&args).await?;
    let mut errors = strings(&answer["lifecycleError"]["issues"]);
    errors.extend(cli_problem(&answer).map(|problem| problem.message));
    if !errors.is_empty() {
        return Ok(Findings {
            errors,
            ..Findings::default()
        });
    }
    // OpenSpec ignores a setting of the wrong type and says so. The file is wrong all the same.
    errors = complaints
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with("Note:"))
        .map(str::to_owned)
        .collect();
    let mut warnings = Vec::new();
    if let Ok(root) = yaml::parse(text) {
        let known = known_workflows(cli).await?;
        let names: Vec<&str> = known.iter().map(|(name, _)| name.as_str()).collect();
        if let Some(schema) = root.get("schema").and_then(Node::text) {
            if !names.contains(&schema) {
                errors.push(format!(
                    "There is no workflow “{schema}”. Available: {}.",
                    names.join(", ")
                ));
            }
        }
        let documents: BTreeSet<&String> = known.iter().flat_map(|(_, ids)| ids).collect();
        if let Some(Node::Map(rules)) = root.get("rules") {
            for (id, _) in rules.iter().filter(|(id, _)| !documents.contains(id)) {
                warnings.push(format!(
                    "The rules for “{id}” have no effect, because no workflow has such a document."
                ));
            }
        }
    }
    Ok(Findings { errors, warnings })
}

async fn check_details(cli: &OpenSpec, change: &str) -> Result<Findings, String> {
    let status = cli.json(&["status", "--change", change, "--json"]).await?;
    if let Some(problem) = cli_problem(&status) {
        return Ok(Findings {
            errors: details_errors(&problem.message),
            ..Findings::default()
        });
    }
    let args = [
        "validate",
        change,
        "--type",
        "change",
        "--json",
        "--no-interactive",
    ];
    let mut findings = Findings::default();
    let report = cli.json(&args).await?;
    for issue in report["items"][0]["issues"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|issue| issue["path"] == ".openspec.yaml")
    {
        let list = if issue["level"] == "ERROR" {
            &mut findings.errors
        } else {
            &mut findings.warnings
        };
        list.push(string(&issue["message"]));
    }
    Ok(findings)
}

async fn check_workflow(cli: &OpenSpec, name: &str) -> Result<Findings, String> {
    let report = cli.json(&["schema", "validate", name, "--json"]).await?;
    let mut findings = Findings::default();
    for issue in report["issues"].as_array().into_iter().flatten() {
        let list = if issue["level"] == "error" {
            &mut findings.errors
        } else {
            &mut findings.warnings
        };
        list.push(string(&issue["message"]));
    }
    if report["valid"] != true && findings.errors.is_empty() {
        let reason = string(&report["error"]);
        findings.errors.push(if reason.is_empty() {
            "OpenSpec does not accept this workflow".into()
        } else {
            reason
        });
    }
    Ok(findings)
}

/// Lets OpenSpec judge the new text in a copy. When it cannot run, that is a warning.
async fn check(
    cli: Result<OpenSpec, String>,
    draft: &Draft<'_>,
    scratch: &Path,
) -> Result<Findings, String> {
    if draft.kind == Kind::Text {
        return Ok(Findings::default());
    }
    let unchecked = |reason: String| Findings {
        warnings: vec![format!("OpenSpec did not check this file. {reason}")],
        ..Findings::default()
    };
    let copy = match cli {
        Ok(cli) => Copy::new(&cli, draft, scratch).await,
        Err(reason) => Err(reason),
    };
    let copy = match copy {
        Ok(copy) => copy,
        Err(reason) => return Ok(unchecked(reason)),
    };
    let findings = match &draft.kind {
        Kind::Text => Ok(Findings::default()),
        Kind::Configuration => check_configuration(&copy.cli, draft.text).await,
        Kind::Workflow(name) => check_workflow(&copy.cli, name).await,
        Kind::Details(change) => check_details(&copy.cli, change).await,
    };
    let mut findings = findings.unwrap_or_else(unchecked);
    for message in findings.errors.iter_mut().chain(&mut findings.warnings) {
        *message = copy.in_project(message);
    }
    copy.remove().await;
    Ok(findings)
}

// ── Saving ────────────────────────────────────────────────────────────────────

struct Save<'a> {
    path: &'a str,
    text: &'a str,
    /// `None` creates the file.
    expected_hash: Option<&'a str>,
    accept_warnings: bool,
    /// What the form lost while it changed the text.
    notes: Vec<String>,
}

async fn save(
    cli: Result<OpenSpec, String>,
    place: &Place,
    save: Save<'_>,
    scratch: &Path,
) -> Result<PlanningSave, String> {
    if save.text.trim().is_empty() {
        return Err("The file cannot be empty".into());
    }
    if save.text.len() > LARGEST_FILE {
        return Err("The text is larger than 1 MiB".into());
    }
    let kind = kind_of(save.path)?;
    let file = place.read(save.path).await?;
    if file.as_ref().map(|file| file.hash.as_str()) != save.expected_hash {
        return Ok(PlanningSave::Conflict { file });
    }
    // A text field turns every line end into one character.
    let mut text = save.text.replace("\r\n", "\n");
    if file.as_ref().is_some_and(|file| file.text.contains("\r\n")) {
        text = text.replace('\n', "\r\n");
    }
    let config = match kind {
        Kind::Workflow(_) | Kind::Details(_) => place.configuration().await?.1,
        Kind::Text | Kind::Configuration => None,
    };
    let draft = Draft {
        kind,
        path: save.path,
        text: &text,
        config,
    };
    let mut findings = check(cli, &draft, scratch).await?;
    findings.warnings.splice(0..0, save.notes);
    if !findings.errors.is_empty() || !(findings.warnings.is_empty() || save.accept_warnings) {
        return Ok(PlanningSave::Problems {
            errors: findings.errors,
            warnings: findings.warnings,
        });
    }
    // The check takes a moment, and another window or an agent may have written meanwhile.
    Ok(if place.write(save.path, file.as_ref(), &text).await? {
        PlanningSave::Saved {
            file: SpecFile::new(save.path.into(), text.into_bytes()),
        }
    } else {
        PlanningSave::Conflict {
            file: place.read(save.path).await?,
        }
    })
}

/// Saves the form that shows a part of the project configuration.
async fn save_configuration<T: Form>(
    cli: Result<OpenSpec, String>,
    place: &Place,
    form: T,
    expected_hash: Option<String>,
    accept_warnings: bool,
    scratch: &Path,
) -> Result<PlanningSave, String> {
    let (path, file) = place.configuration().await?;
    let changes = FormSave {
        path,
        file,
        form,
        expected_hash,
        accept_warnings,
    };
    save_form(cli, place, changes, scratch).await
}

// ── Commands ──────────────────────────────────────────────────────────────────

/// The folder with the changes of a project, which may be a store.
async fn home(project_path: &str) -> Result<Place, String> {
    Place::of(&openspec_home::folder(project_path).await?)
}

/// The same for writing. A window can only write into a project that is open.
async fn writable(
    project_path: &str,
    registry: &ProjectRegistry,
    settings: &Settings<'_>,
) -> Result<(Place, Result<OpenSpec, String>), String> {
    crate::permissions::require_write_state(settings, project_path)?;
    if !registry.is_open_without_beads(project_path).await {
        let source = registry.get(project_path).await?;
        crate::permissions::require_write_for_source(settings, &source)?;
    }
    let folder = openspec_home::folder(project_path).await?;
    Ok((Place::of(&folder)?, OpenSpec::new(&folder, settings)))
}

/// Read a document, a template or a settings file. `None` when it does not exist yet.
#[tauri::command]
pub async fn read_planning_file(
    project_path: String,
    path: String,
) -> Result<Option<SpecFile>, String> {
    home(&project_path).await?.read(&path).await
}

/// Write one of these files, unless it changed since it was read. Without `expected_hash` the
/// file is created.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn save_planning_file(
    app: AppHandle,
    project_path: String,
    path: String,
    text: String,
    expected_hash: Option<String>,
    accept_warnings: bool,
    registry: tauri::State<'_, Arc<ProjectRegistry>>,
    settings: Settings<'_>,
) -> Result<PlanningSave, String> {
    let (place, cli) = writable(&project_path, &registry, &settings).await?;
    let request = Save {
        path: &path,
        text: &text,
        expected_hash: expected_hash.as_deref(),
        accept_warnings,
        notes: Vec::new(),
    };
    let result = save(cli, &place, request, &scratch(&app)?).await;
    // The configuration can name a store.
    openspec_home::forget();
    result
}

/// The project configuration for a form.
#[tauri::command]
pub async fn get_project_settings(
    project_path: String,
) -> Result<SettingsFile<ProjectSettings>, String> {
    let (path, file) = home(&project_path).await?.configuration().await?;
    Ok(read_form(path, file))
}

/// Save the form. Settings that it does not show stay as they are.
#[tauri::command]
pub async fn save_project_settings(
    app: AppHandle,
    project_path: String,
    form: ProjectSettings,
    expected_hash: Option<String>,
    accept_warnings: bool,
    registry: tauri::State<'_, Arc<ProjectRegistry>>,
    settings: Settings<'_>,
) -> Result<PlanningSave, String> {
    let (place, cli) = writable(&project_path, &registry, &settings).await?;
    save_configuration(
        cli,
        &place,
        form,
        expected_hash,
        accept_warnings,
        &scratch(&app)?,
    )
    .await
}

/// The lifecycle actions of the project and of its presets.
#[tauri::command]
pub async fn read_lifecycle(
    project_path: String,
    settings: Settings<'_>,
) -> Result<LifecycleSettings, String> {
    let folder = openspec_home::folder(&project_path).await?;
    let cli = OpenSpec::new(&folder, &settings)?;
    lifecycle::read(&cli, &Place::of(&folder)?).await
}

/// Save the actions and triggers of the project. The other settings stay as they are.
#[tauri::command]
pub async fn save_lifecycle(
    app: AppHandle,
    project_path: String,
    form: ActionSettings,
    expected_hash: Option<String>,
    accept_warnings: bool,
    registry: tauri::State<'_, Arc<ProjectRegistry>>,
    settings: Settings<'_>,
) -> Result<PlanningSave, String> {
    let (place, cli) = writable(&project_path, &registry, &settings).await?;
    lifecycle::save(
        cli,
        &place,
        form,
        expected_hash,
        accept_warnings,
        &scratch(&app)?,
    )
    .await
}

fn details_path(change: &str) -> String {
    format!("openspec/changes/{change}/.openspec.yaml")
}

/// The details of a change for a form.
#[tauri::command]
pub async fn get_change_details(
    project_path: String,
    change: String,
) -> Result<SettingsFile<ChangeDetails>, String> {
    let path = details_path(&change);
    let file = home(&project_path).await?.read(&path).await?;
    Ok(read_form(&path, file))
}

/// Save the form. Settings that it does not show stay as they are.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn save_change_details(
    app: AppHandle,
    project_path: String,
    change: String,
    form: ChangeDetails,
    expected_hash: Option<String>,
    accept_warnings: bool,
    registry: tauri::State<'_, Arc<ProjectRegistry>>,
    settings: Settings<'_>,
) -> Result<PlanningSave, String> {
    let (place, cli) = writable(&project_path, &registry, &settings).await?;
    let path = details_path(&change);
    let changes = FormSave {
        path: &path,
        file: place.read(&path).await?,
        form,
        expected_hash,
        accept_warnings,
    };
    save_form(cli, &place, changes, &scratch(&app)?).await
}

/// Every workflow that the project can use, with its documents, templates and texts.
#[tauri::command]
pub async fn list_workflow_definitions(
    project_path: String,
    settings: Settings<'_>,
) -> Result<Vec<WorkflowDefinition>, String> {
    definitions::workflows(&openspec_at_home(&project_path, &settings).await?).await
}

#[cfg(test)]
mod tests;

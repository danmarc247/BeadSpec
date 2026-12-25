//! Runs the OpenSpec CLI: planning state, validation, new changes and archiving.
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};

use super::{blocking, check_change_name, store};
use crate::openspec_home;
use crate::openspec_yaml::{self as yaml, Node};
use crate::settings::AppSettings;

mod program;
mod remote_archive;
pub(crate) use program::{find_openspec, OpenSpec};

/// One document of the change's workflow, as its schema defines it.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct PlanArtifact {
    pub id: String,
    /// Path or pattern inside the change folder, such as `specs/**/*.md`.
    pub output: String,
    /// `done`, `skipped`, `ready` or `blocked`. A newer CLI may add others.
    pub status: String,
    pub requires: Vec<String>,
    /// Existing files, from the change folder.
    pub files: Vec<String>,
}

/// Where a change stands.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ChangePlan {
    pub schema: String,
    pub artifacts: Vec<PlanArtifact>,
    /// All documents that building needs exist.
    pub planned: bool,
    pub tasks_done: u32,
    pub tasks_total: u32,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ValidationIssue {
    /// `ERROR`, `WARNING` or `INFO`.
    pub level: String,
    /// File below the change's or project's `specs/`, or a part of a spec.
    pub path: String,
    /// One-based.
    pub line: Option<u32>,
    pub message: String,
}

/// What to validate.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ValidationScope {
    /// One active change.
    Change { name: String },
    /// The active changes, the main specs and the project configuration.
    All {
        /// A warning counts as an error.
        strict: bool,
    },
    /// Whether the tasks of the archived changes are done.
    Archived,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ValidationItem {
    pub id: String,
    /// `change`, `spec` or `config`. A newer CLI may add others.
    pub kind: String,
    pub valid: bool,
    pub issues: Vec<ValidationIssue>,
}

/// Validation of one change, or of everything. Lists only items with something to say.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ValidationReport {
    pub total: u32,
    pub passed: u32,
    pub items: Vec<ValidationItem>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct WorkflowSchema {
    pub name: String,
    pub description: String,
    pub artifacts: Vec<String>,
}

/// A main spec before and after archiving. `None` means there is no such file.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct SpecMerge {
    pub id: String,
    pub before: Option<String>,
    pub after: Option<String>,
}

/// What archiving would do, found out by archiving a copy.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ArchivePreview {
    /// New folder below `openspec/changes/archive/`. `None` when OpenSpec refuses.
    pub archived_as: Option<String>,
    /// Why OpenSpec refuses.
    pub refusal: Option<CliProblem>,
    pub unfinished_tasks: bool,
    pub merges: Vec<SpecMerge>,
    pub warnings: Vec<String>,
    /// What an agent would do before and after archiving. BeadSpec+ leaves it out.
    pub agent_actions: OperationActions,
    /// Identifies the files this preview is about.
    pub fingerprint: String,
}

/// The CLI reports problems as `status: [{ code, message, fix }]`.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct CliProblem {
    /// Such as `archive_validation_failed`.
    pub code: String,
    pub message: String,
    /// What OpenSpec advises to do.
    pub fix: Option<String>,
}

fn cli_problem(output: &Value) -> Option<CliProblem> {
    let status = output["status"].as_array()?;
    let errors: Vec<&Value> = status
        .iter()
        .filter(|entry| entry["severity"] == "error")
        .collect();
    let first = errors.first()?;
    let messages: Vec<String> = errors.iter().map(|e| string(&e["message"])).collect();
    Some(CliProblem {
        code: string(&first["code"]),
        message: messages.join("\n"),
        fix: first["fix"].as_str().map(str::to_owned),
    })
}

impl CliProblem {
    fn with_fix(self) -> String {
        match self.fix {
            Some(fix) => format!("{}\n{fix}", self.message),
            None => self.message,
        }
    }
}

fn string(value: &Value) -> String {
    value.as_str().unwrap_or_default().into()
}

fn strings(value: &Value) -> Vec<String> {
    value.as_array().into_iter().flatten().map(string).collect()
}

fn count(value: &Value) -> u32 {
    value
        .as_u64()
        .and_then(|n| n.try_into().ok())
        .unwrap_or_default()
}

// ── Reading its answers ───────────────────────────────────────────────────────

fn read_plan(status: &Value, apply: &Value) -> Result<ChangePlan, String> {
    if let Some(problem) = cli_problem(status) {
        return Err(problem.message);
    }
    let artifacts = status["artifacts"]
        .as_array()
        .ok_or("This OpenSpec version does not report the state of a change. Update OpenSpec.")?;
    let root = string(&status["changeRoot"]).replace('\\', "/");
    Ok(ChangePlan {
        schema: string(&status["schemaName"]),
        artifacts: artifacts
            .iter()
            .map(|artifact| {
                let id = string(&artifact["id"]);
                let files = strings(&status["artifactPaths"][&id]["existingOutputPaths"])
                    .iter()
                    .map(|path| {
                        let path = path.replace('\\', "/");
                        path.strip_prefix(&root)
                            .map_or(path.as_str(), |rest| rest.trim_start_matches('/'))
                            .to_owned()
                    })
                    .collect();
                PlanArtifact {
                    output: string(&artifact["outputPath"]),
                    status: string(&artifact["status"]),
                    requires: strings(&artifact["requires"]),
                    files,
                    id,
                }
            })
            .collect(),
        planned: status["isPlanningComplete"] == true,
        tasks_done: count(&apply["progress"]["complete"]),
        tasks_total: count(&apply["progress"]["total"]),
    })
}

fn read_validation(output: &Value) -> Result<ValidationReport, String> {
    let items = output["items"]
        .as_array()
        .or_else(|| output["itemFindings"].as_array());
    let Some(items) = items else {
        return Err(cli_problem(output).map_or_else(
            || "OpenSpec did not return a validation report".into(),
            CliProblem::with_fix,
        ));
    };
    let totals = &output["summary"]["totals"];
    Ok(ValidationReport {
        total: count(&totals["items"]),
        passed: count(&totals["passed"]),
        items: items
            .iter()
            .map(|item| ValidationItem {
                id: string(&item["id"]),
                kind: string(&item["type"]),
                valid: item["valid"] == true,
                issues: item["issues"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|issue| ValidationIssue {
                        level: string(&issue["level"]),
                        path: string(&issue["path"]),
                        line: issue["line"].as_u64().and_then(|n| n.try_into().ok()),
                        message: string(&issue["message"]),
                    })
                    .collect(),
            })
            .filter(|item| !item.valid || !item.issues.is_empty())
            .collect(),
    })
}

// ── Archiving ─────────────────────────────────────────────────────────────────
//
// `openspec archive` merges the deltas into the main specs and moves the change folder.
// Its own help calls that merge "maintenance mode": supported, but not developed further.
// It is atomic and refuses unclear merges, so the app uses it, but shows its exact result
// first by archiving a copy. The app never passes --no-validate or --skip-specs.

/// Copy what archiving reads, and hash it. Other changes stay behind.
fn copy_for_archive(project: &Path, change: &str, target: &Path) -> Result<String, String> {
    let openspec = Path::new("openspec");
    if std::fs::symlink_metadata(project.join(openspec))
        .map_err(|error| format!("Cannot prepare the preview of openspec: {error}"))?
        .file_type()
        .is_symlink()
    {
        return Err(
            "openspec is a link. Archive this change with “openspec archive” instead.".into(),
        );
    }
    let mut hash = Sha256::new();
    let mut pending = vec![openspec.to_path_buf()];
    let changes = Path::new("openspec").join("changes");
    let failed = |path: &Path, error: std::io::Error| {
        format!("Cannot prepare the preview of {}: {error}", path.display())
    };
    while let Some(dir) = pending.pop() {
        let source = project.join(&dir);
        std::fs::create_dir_all(target.join(&dir)).map_err(|error| failed(&dir, error))?;
        let mut entries = std::fs::read_dir(&source)
            .and_then(|entries| entries.collect::<Result<Vec<_>, _>>())
            .map_err(|error| failed(&dir, error))?;
        entries.sort_by_key(std::fs::DirEntry::file_name);
        for entry in entries {
            let path = dir.join(entry.file_name());
            let kind = entry.file_type().map_err(|error| failed(&path, error))?;
            if dir == changes && entry.file_name() != change {
                if entry.file_name() == "archive" && kind.is_dir() {
                    copy_archive_names(&entry.path(), &target.join(&path))
                        .map_err(|error| failed(&path, error))?;
                }
                continue;
            }
            if kind.is_dir() {
                pending.push(path);
            } else if kind.is_symlink() {
                return Err(format!(
                    "{} is a link. Archive this change with “openspec archive” instead.",
                    path.display()
                ));
            } else {
                let bytes = std::fs::read(entry.path()).map_err(|error| failed(&path, error))?;
                hash.update(path.to_string_lossy().as_bytes());
                hash.update([0]);
                hash.update(bytes.len().to_le_bytes());
                hash.update(&bytes);
                let is_config = dir == openspec
                    && matches!(
                        entry.file_name().to_str(),
                        Some("config.yaml" | "config.yml")
                    );
                let bytes = if is_config {
                    with_absolute_presets(bytes, &source)?
                } else {
                    bytes
                };
                std::fs::write(target.join(&path), bytes).map_err(|error| failed(&path, error))?;
            }
        }
    }
    Ok(hash.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// Linked preset folders are outside `openspec`, so a copy finds them only by their full path.
fn with_absolute_presets(config: Vec<u8>, folder: &Path) -> Result<Vec<u8>, String> {
    let Ok(text) = String::from_utf8(config.clone()) else {
        return Ok(config);
    };
    let unreadable = |error: String| {
        format!("Cannot read the presets in openspec/config.yaml, which the preview needs: {error} Archive this change with “openspec archive” instead.")
    };
    let Some(Node::List(links)) = yaml::setting(&text, "presets").map_err(unreadable)? else {
        return Ok(config);
    };
    let links = links.into_iter().map(|link| {
        let path = link.get("path").and_then(Node::text);
        match path.map(|path| presets::absolute(folder, path)) {
            Some(path) => link.with(&["path"], Some(Node::Text(path))),
            None => link,
        }
    });
    let links = Node::List(links.collect());
    let changed = yaml::set(&text, "presets", Some(&links)).map_err(unreadable)?;
    Ok(changed.text.into_bytes())
}

/// Empty folders are enough for OpenSpec to notice that a name is taken.
fn copy_archive_names(source: &Path, target: &Path) -> std::io::Result<()> {
    for entry in std::fs::read_dir(source)? {
        std::fs::create_dir_all(target.join(entry?.file_name()))?;
    }
    Ok(())
}

/// A folder that disappears with the value.
struct TemporaryFolder(PathBuf);

impl TemporaryFolder {
    fn new(parent: &Path) -> Result<Self, String> {
        use std::sync::atomic::{AtomicU32, Ordering};
        static COUNTER: AtomicU32 = AtomicU32::new(0);
        let path = parent.join(format!(
            "archive-preview-{}-{}",
            std::process::id(),
            COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = std::fs::remove_dir_all(&path);
        std::fs::create_dir_all(&path)
            .map_err(|error| format!("Cannot create a folder for the preview: {error}"))?;
        Ok(Self(path))
    }
}

impl Drop for TemporaryFolder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

struct Archived {
    name: String,
    warnings: Vec<String>,
}

/// Archive without the confirmation flag first: the CLI then reports unfinished tasks
/// instead of ignoring them. Returns whether there were any.
async fn run_archive(
    openspec: &OpenSpec,
    change: &str,
    allow_unfinished: bool,
) -> Result<(bool, Result<Archived, CliProblem>), String> {
    let mut output = openspec.json(&["archive", change, "--json"]).await?;
    let code = |output: &Value| cli_problem(output).map(|problem| problem.code);
    let unfinished = code(&output).as_deref() == Some("archive_tasks_incomplete");
    if unfinished && !allow_unfinished {
        return Err("This change has unfinished tasks".into());
    }
    if unfinished || code(&output).as_deref() == Some("archive_confirmation_required") {
        output = openspec
            .json(&["archive", change, "--json", "--yes"])
            .await?;
    }
    if let Some(problem) = cli_problem(&output) {
        return Ok((unfinished, Err(problem)));
    }
    let name = string(&output["archive"]["archivedAs"]);
    if name.is_empty() {
        return Err("OpenSpec did not confirm that the change was archived".into());
    }
    let warnings = strings(&output["archive"]["warnings"]);
    Ok((unfinished, Ok(Archived { name, warnings })))
}

fn active_change(project: &Path, change: &str) -> Result<(), String> {
    check_change_name(change)?;
    if project.join("openspec/changes").join(change).is_dir() {
        Ok(())
    } else {
        Err(format!("“{change}” is not an active change"))
    }
}

/// Main specs that differ between two project folders.
fn compare_specs(before: &Path, after: &Path) -> Result<Vec<SpecMerge>, String> {
    fn specs(
        root: &Path,
        dir: &Path,
        found: &mut std::collections::BTreeMap<String, String>,
    ) -> std::io::Result<()> {
        let entries = match std::fs::read_dir(dir) {
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            entries => entries?,
        };
        for entry in entries {
            let entry = entry?;
            let path = entry.path();
            let kind = entry.file_type()?;
            if kind.is_dir() {
                specs(root, &path, found)?;
            } else if kind.is_file() && path.file_name().is_some_and(|name| name == "spec.md") {
                let id = dir.strip_prefix(root).unwrap_or(dir).to_string_lossy();
                let text = String::from_utf8_lossy(&std::fs::read(&path)?).into_owned();
                found.insert(id.replace('\\', "/"), text);
            }
        }
        Ok(())
    }
    let read = |project: &Path| {
        let root = project.join("openspec/specs");
        let mut found = std::collections::BTreeMap::new();
        specs(&root, &root, &mut found)
            .map(|()| found)
            .map_err(|error| format!("Cannot compare the main specs: {error}"))
    };
    Ok(SpecMerge::between(read(before)?, read(after)?))
}

impl SpecMerge {
    /// The main specs that differ, from their texts by id.
    fn between(
        mut before: std::collections::BTreeMap<String, String>,
        mut after: std::collections::BTreeMap<String, String>,
    ) -> Vec<Self> {
        let ids: std::collections::BTreeSet<_> =
            before.keys().chain(after.keys()).cloned().collect();
        ids.into_iter()
            .map(|id| Self {
                before: before.remove(&id),
                after: after.remove(&id),
                id,
            })
            .filter(|merge| merge.before != merge.after)
            .collect()
    }
}

/// The CLI names files in the copy. The warnings point at the project instead.
fn archived_preview(
    result: Result<Archived, CliProblem>,
    unfinished_tasks: bool,
    merges: Vec<SpecMerge>,
    fingerprint: String,
    (copied, project): (&str, &str),
) -> ArchivePreview {
    let (archived_as, refusal, warnings) = match result {
        Err(refusal) => (None, Some(refusal), vec![]),
        Ok(Archived { name, warnings }) => (
            Some(name),
            None,
            warnings
                .iter()
                .map(|warning| warning.replace(copied, project))
                .collect(),
        ),
    };
    ArchivePreview {
        archived_as,
        refusal,
        unfinished_tasks,
        merges,
        warnings,
        agent_actions: OperationActions::default(),
        fingerprint,
    }
}

async fn preview(
    openspec: &OpenSpec,
    change: &str,
    scratch: &Path,
) -> Result<ArchivePreview, String> {
    let (program, dir) = match openspec {
        OpenSpec::Local { program, dir } => (program, dir),
        OpenSpec::Remote(remote) => return remote_archive::preview(remote, change).await,
    };
    active_change(dir, change)?;
    let copy = TemporaryFolder::new(scratch)?;
    let (project, name, target) = (dir.clone(), change.to_owned(), copy.0.clone());
    let fingerprint = blocking(move || copy_for_archive(&project, &name, &target)).await?;

    let in_copy = OpenSpec::Local {
        program: program.clone(),
        dir: copy.0.clone(),
    };
    let (unfinished_tasks, result) = run_archive(&in_copy, change, true).await?;
    let copied = copy.0.to_string_lossy().into_owned();
    let merges = match &result {
        Err(_) => vec![],
        Ok(_) => {
            let project = dir.clone();
            blocking(move || compare_specs(&project, &copy.0)).await?
        }
    };
    Ok(archived_preview(
        result,
        unfinished_tasks,
        merges,
        fingerprint,
        (&copied, &dir.to_string_lossy()),
    ))
}

async fn archive(
    openspec: &OpenSpec,
    change: &str,
    fingerprint: &str,
    allow_unfinished: bool,
    scratch: &Path,
) -> Result<String, String> {
    let is_current = match openspec {
        OpenSpec::Remote(remote) => remote_archive::is_current(remote, change, fingerprint).await?,
        OpenSpec::Local { dir, .. } => {
            active_change(dir, change)?;
            let (project, name, parent) = (dir.clone(), change.to_owned(), scratch.to_owned());
            let current = blocking(move || {
                let copy = TemporaryFolder::new(&parent)?;
                copy_for_archive(&project, &name, &copy.0)
            })
            .await?;
            current == fingerprint
        }
    };
    if !is_current {
        return Err("The files changed after this preview. Nothing was archived. Look at the new preview first.".into());
    }
    let (_, result) = run_archive(openspec, change, allow_unfinished).await?;
    result
        .map(|archived| archived.name)
        .map_err(CliProblem::with_fix)
}

// ── Commands ──────────────────────────────────────────────────────────────────

type Settings<'a> = tauri::State<'a, Arc<Mutex<AppSettings>>>;

/// OpenSpec in the folder that contains the changes of a project: its own, or that of its store.
/// There the command finds the same files as with `--store` in the project.
async fn openspec_at_home(project_path: &str, settings: &Settings<'_>) -> Result<OpenSpec, String> {
    OpenSpec::new(&openspec_home::folder(project_path).await?, settings)
}

/// Ask OpenSpec which documents of a change exist and how many tasks are done.
#[tauri::command]
pub async fn get_change_plan(
    project_path: String,
    change: String,
    settings: Settings<'_>,
) -> Result<ChangePlan, String> {
    check_change_name(&change)?;
    let openspec = openspec_at_home(&project_path, &settings).await?;
    let status_args = ["status", "--change", &change, "--json"];
    let apply_args = ["instructions", "apply", "--change", &change, "--json"];
    let (status, apply) = tokio::join!(openspec.json(&status_args), openspec.json(&apply_args));
    // Task counts are extra. Without them the documents are still worth showing.
    read_plan(&status?, &apply.unwrap_or_default())
}

fn validation_args(scope: &ValidationScope) -> Result<Vec<&str>, String> {
    Ok(match scope {
        ValidationScope::Change { name } => {
            check_change_name(name)?;
            vec![
                "validate",
                name,
                "--type",
                "change",
                "--json",
                "--no-interactive",
            ]
        }
        ValidationScope::All { strict } => {
            let mut args = vec!["validate", "--all", "--json", "--report", "findings"];
            args.extend(strict.then_some("--strict"));
            args
        }
        ValidationScope::Archived => {
            vec!["validate", "--archived", "--json", "--report", "findings"]
        }
    })
}

/// Validate one change, everything that is in use, or the archived changes.
#[tauri::command]
pub async fn validate_specs(
    project_path: String,
    scope: ValidationScope,
    settings: Settings<'_>,
) -> Result<ValidationReport, String> {
    let args = validation_args(&scope)?;
    let openspec = openspec_at_home(&project_path, &settings).await?;
    read_validation(&openspec.json(&args).await?)
}

// Accept only complete, read-only operations. In particular, "context" must
// never receive --code-workspace or --force from the renderer.
fn report_args(report: &str) -> Result<&'static [&'static str], String> {
    Ok(match report {
        "doctor" => &["doctor", "--json"],
        "context" => &["context", "--json"],
        "store list" => &["store", "list", "--json"],
        "store doctor" => &["store", "doctor", "--json"],
        "workset list" => &["workset", "list", "--json"],
        "config list" => &["config", "list", "--json"],
        "version" => &["version", "--json"],
        "status --all" => &["status", "--all", "--json"],
        "instructions create" => &["instructions", "create", "--json"],
        _ => return Err("Unknown OpenSpec report".into()),
    })
}

fn inspection_args(report: &str) -> Result<Vec<&str>, String> {
    if let Some(schema) = report.strip_prefix("templates:") {
        if !planning::schema_name(schema) {
            return Err("Invalid workflow name".into());
        }
        return Ok(vec!["templates", "--schema", schema, "--json"]);
    }
    if let Some(request) = report.strip_prefix("artifact:") {
        let (artifact, change) = request.split_once(':').ok_or("Missing change name")?;
        check_change_name(change)?;
        if artifact.len() > 128
            || !artifact.starts_with(|c: char| c.is_ascii_alphanumeric())
            || !artifact
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
        {
            return Err("Invalid artifact ID".into());
        }
        return Ok(vec!["instructions", artifact, "--change", change, "--json"]);
    }
    Ok(report_args(report)?.to_vec())
}

/// The settings that a person can change. OpenSpec keeps its own notes in the same file, such as
/// an identifier of this computer, which stay out of the interface.
fn shown_settings(config: &Value) -> Value {
    let mut shown = serde_json::Map::new();
    for key in [
        "profile",
        "workflows",
        "delivery",
        "skillsScope",
        "defaultStore",
        "featureFlags",
    ] {
        if let Some(value) = config.get(key) {
            shown.insert(key.into(), value.clone());
        }
    }
    if let Some(enabled) = config["telemetry"].get("enabled") {
        shown.insert("telemetry".into(), serde_json::json!({"enabled": enabled}));
    }
    // Programs that open a workset. Their arguments can be private.
    if let Some(openers) = config["openers"].as_object() {
        let names: Vec<_> = openers.keys().collect();
        shown.insert("openers".into(), serde_json::json!(names));
    }
    Value::Object(shown)
}

/// Inspect the selected project's workflow without changing it.
#[tauri::command]
pub async fn inspect_open_spec(
    project_path: String,
    mut report: String,
    settings: Settings<'_>,
) -> Result<String, String> {
    // The project itself names no store that was only chosen in BeadSpec+. OpenSpec looks for
    // workflows in the current folder only.
    let is_about_workflows = report.starts_with("templates");
    let folder = match openspec_home::home(&project_path).await {
        Ok(home) if home.is_chosen || is_about_workflows => home.folder,
        _ => project_path,
    };
    let cli = OpenSpec::new(&folder, &settings)?;
    if report == "templates" {
        // Without a name OpenSpec lists the templates of its own workflow.
        report = format!("templates:{}", planning::project_schema(&cli).await);
    }
    let mut output = cli.json(&inspection_args(&report)?).await?;
    if report == "config list" {
        output = shown_settings(&output);
    }
    Ok(output.to_string())
}

mod management;
pub mod planning;
use planning::Place;

/// Preview a fixed local operation, or apply the matching confirmation.
#[tauri::command]
pub async fn manage_open_spec(
    project_path: String,
    operation: String,
    value: String,
    registry: tauri::State<'_, Arc<crate::db::pool::ProjectRegistry>>,
    settings: Settings<'_>,
) -> Result<String, String> {
    if !operation.starts_with("preview-") {
        crate::permissions::require_write_state(&settings, &project_path)?;
    }
    let cli = OpenSpec::new(&project_path, &settings)?;
    if !registry.is_open_without_beads(&project_path).await {
        registry.get(&project_path).await?;
    }
    let result = management::manage(&cli, &operation, &value).await;
    openspec_home::forget();
    result
}

mod import_schema;
mod presets;
pub mod setup;
pub use planning::lifecycle::{
    ActionSettings, LifecycleAction, LifecycleOperation, LifecycleSettings, OperationActions,
};
pub use presets::LinkedPresets;

pub mod stores;

/// The stores, worksets and programs OpenSpec knows on the computer of the project.
#[tauri::command]
pub async fn read_open_spec_places(
    project_path: String,
    settings: Settings<'_>,
) -> Result<stores::OpenSpecPlaces, String> {
    stores::places(&OpenSpec::new(&project_path, &settings)?).await
}

/// The workflows a new change can follow.
#[tauri::command]
pub async fn list_workflow_schemas(
    project_path: String,
    settings: Settings<'_>,
) -> Result<Vec<WorkflowSchema>, String> {
    let output = openspec_at_home(&project_path, &settings)
        .await?
        .json(&["schemas", "--json"])
        .await?;
    let schemas = output
        .as_array()
        .ok_or("OpenSpec did not list its workflows")?;
    Ok(schemas
        .iter()
        .map(|schema| WorkflowSchema {
            name: string(&schema["name"]),
            description: string(&schema["description"]),
            artifacts: strings(&schema["artifacts"]),
        })
        .collect())
}

/// A change without documents. Without a preset or a workflow, the project decides.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct NewChange {
    pub name: String,
    /// Goes into the README of the change.
    pub description: String,
    /// What the change is to achieve, kept in its metadata.
    pub goal: String,
    /// A linked preset. OpenSpec takes the first one when nothing is chosen.
    pub preset: Option<String>,
    /// A workflow. The change then has no preset.
    pub schema: Option<String>,
}

fn new_change_args(change: &NewChange) -> Result<Vec<String>, String> {
    check_change_name(&change.name)?;
    let mut args: Vec<String> = ["new", "change", &change.name, "--json"]
        .map(str::to_owned)
        .into();
    for (flag, value) in [
        ("description", change.description.trim()),
        ("goal", change.goal.trim()),
        ("preset", change.preset.as_deref().unwrap_or_default()),
        ("schema", change.schema.as_deref().unwrap_or_default()),
    ] {
        if !value.is_empty() {
            args.push(format!("--{flag}={value}"));
        }
    }
    Ok(args)
}

/// Create an empty change.
#[tauri::command]
pub async fn create_change(
    project_path: String,
    change: NewChange,
    settings: Settings<'_>,
) -> Result<(), String> {
    crate::permissions::require_write_state(&settings, &project_path)?;
    let args = new_change_args(&change)?;
    let openspec = openspec_at_home(&project_path, &settings).await?;
    // Without this folder the CLI would use one from a parent folder.
    let has_folder = match &openspec {
        OpenSpec::Local { dir, .. } => dir.join("openspec").is_dir(),
        OpenSpec::Remote(remote) => remote
            .script("[ -d openspec ] || echo no", &[])
            .await?
            .is_empty(),
    };
    if !has_folder {
        return Err(
            "This project does not use OpenSpec yet. Run “openspec init” in it first.".into(),
        );
    }
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    match cli_problem(&openspec.json(&args).await?) {
        Some(problem) => Err(problem.with_fix()),
        None => Ok(()),
    }
}

/// The presets that the project links, and what is wrong with them.
#[tauri::command]
pub async fn list_presets(
    project_path: String,
    settings: Settings<'_>,
) -> Result<LinkedPresets, String> {
    let folder = openspec_home::folder(&project_path).await?;
    presets::list(&OpenSpec::new(&folder, &settings)?, &Place::of(&folder)?).await
}

/// Copy the workflow in this folder into the project or for all projects. Returns its name.
#[tauri::command]
pub async fn import_workflow(
    project_path: String,
    folder: String,
    for_all_projects: bool,
    registry: tauri::State<'_, Arc<crate::db::pool::ProjectRegistry>>,
    settings: Settings<'_>,
) -> Result<String, String> {
    crate::permissions::require_write_state(&settings, &project_path)?;
    if !registry.is_open_without_beads(&project_path).await {
        registry.get(&project_path).await?;
    }
    let openspec = openspec_at_home(&project_path, &settings).await?;
    import_schema::import(&openspec, Path::new(&folder), for_all_projects).await
}

/// What an agent does before and after one step of a change.
#[tauri::command]
pub async fn list_lifecycle_actions(
    project_path: String,
    operation: LifecycleOperation,
    settings: Settings<'_>,
) -> Result<OperationActions, String> {
    planning::lifecycle::actions(
        &openspec_at_home(&project_path, &settings).await?,
        &operation,
    )
    .await
}

fn scratch(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_cache_dir()
        .map_err(|error| format!("Cannot find the app's cache folder: {error}"))
}

/// Archive a copy of the change and report the result. The project stays as it is.
#[tauri::command]
pub async fn preview_archive(
    app: AppHandle,
    project_path: String,
    change: String,
    settings: Settings<'_>,
) -> Result<ArchivePreview, String> {
    let openspec = openspec_at_home(&project_path, &settings).await?;
    let scratch = scratch(&app)?;
    let archive = LifecycleOperation::Archive {
        change: change.clone(),
    };
    let (preview, actions) = tokio::join!(
        preview(&openspec, &change, &scratch),
        planning::lifecycle::actions(&openspec, &archive)
    );
    let mut preview = preview?;
    // They are extra. Without them the preview is still worth showing.
    preview.agent_actions = actions.unwrap_or_default();
    Ok(preview)
}

/// Archive a change as previewed. Returns its new folder name.
#[tauri::command]
pub async fn archive_change(
    app: AppHandle,
    project_path: String,
    change: String,
    fingerprint: String,
    allow_unfinished: bool,
    settings: Settings<'_>,
) -> Result<String, String> {
    crate::permissions::require_write_state(&settings, &project_path)?;
    let folder = openspec_home::folder(&project_path).await?;
    let openspec = OpenSpec::new(&folder, &settings)?;
    let name = archive(
        &openspec,
        &change,
        &fingerprint,
        allow_unfinished,
        &scratch(&app)?,
    )
    .await?;
    // The change is archived either way. A lost review must not look like a failure.
    if let Err(error) = store::follow_archived_change(&app, &folder, &change, &name) {
        crate::app_log::warn(&format!(
            "the review of {change} stays under its old name: {error}"
        ));
    }
    Ok(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn report_arguments_are_fixed_and_read_only() {
        assert_eq!(
            inspection_args("templates:team").unwrap(),
            ["templates", "--schema", "team", "--json"]
        );
        assert_eq!(
            inspection_args("artifact:test-plan:my-change").unwrap(),
            [
                "instructions",
                "test-plan",
                "--change",
                "my-change",
                "--json"
            ]
        );
        for request in [
            "templates:--help",
            "templates:",
            "artifact:--help:x",
            "artifact:specs:../x",
            "artifact:apply:--store",
            "artifact:foo bar:x",
        ] {
            assert!(inspection_args(request).is_err());
        }
        assert_eq!(report_args("doctor").unwrap(), &["doctor", "--json"]);
        for request in [
            "",
            "context --code-workspace out",
            "store remove keys",
            "doctor; echo",
            "--help",
        ] {
            assert!(report_args(request).is_err());
        }
    }

    /// Output recorded from OpenSpec 2.4.2.
    fn recorded(name: &str) -> Value {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/openspec")
            .join(name);
        serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap()
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_program_that_does_not_work_says_why() {
        let folder = tempfile::tempdir().unwrap();
        let program = folder.path().join("openspec");
        for (body, reason) in [
            (
                "echo \"env: 'node': No such file or directory\" >&2; exit 127",
                "OpenSpec needs Node.js, which was not found on your PATH",
            ),
            (
                "echo 'SyntaxError: Unexpected token' >&2; exit 1",
                "OpenSpec did not return a result. SyntaxError: Unexpected token",
            ),
            (
                "echo 'Update available: 3.0.0'",
                "OpenSpec did not return a result.",
            ),
        ] {
            crate::test_programs::write_program(&program, format!("#!/bin/sh\n{body}\n"));
            let openspec = OpenSpec::Local {
                program: program.clone(),
                dir: folder.path().into(),
            };
            let error = openspec.json(&["list", "--json"]).await.unwrap_err();
            assert!(error.contains(reason), "{error}");
        }
    }

    #[test]
    fn shows_every_setting_of_the_person_and_no_notes_of_openspec() {
        let config = serde_json::json!({
            "profile": "custom", "workflows": ["verify"], "delivery": "skills", "skillsScope": "global",
            "defaultStore": "plans", "featureFlags": {"fast": true}, "completionTipSeen": true,
            "telemetry": {"enabled": false, "anonymousId": "a-b-c", "noticeSeen": true},
            "openers": {"zed": {"style": "workspace-file", "args": ["--token", "x"]}},
        });
        assert_eq!(
            shown_settings(&config),
            serde_json::json!({
                "profile": "custom", "workflows": ["verify"], "delivery": "skills", "skillsScope": "global",
                "defaultStore": "plans", "featureFlags": {"fast": true},
                "telemetry": {"enabled": false}, "openers": ["zed"],
            })
        );
        assert_eq!(
            shown_settings(
                &serde_json::json!({"profile": "core", "telemetry": {"noticeSeen": true}})
            ),
            serde_json::json!({"profile": "core"})
        );
    }

    /// OpenSpec sends nothing when its opt-out variables are set.
    #[cfg(unix)]
    #[tokio::test]
    async fn every_run_asks_openspec_to_send_no_statistics() {
        let folder = tempfile::tempdir().unwrap();
        std::fs::create_dir(folder.path().join("openspec")).unwrap();
        let presets = folder.path().join("openspec-presets/presets");
        std::fs::create_dir_all(&presets).unwrap();
        std::fs::write(presets.join("mine.yaml"), "schema: spec-driven").unwrap();
        let program = folder.path().join("fake");
        let seen = folder.path().join("seen");
        crate::test_programs::write_program(
            &program,
            format!(
                "#!/bin/sh\necho \"$1 $DO_NOT_TRACK $OPENSPEC_TELEMETRY $OPENSPEC_NO_UPDATE_CHECK\" >>'{}'\necho '{{\"items\":[],\"asks\":false,\"failures\":[],\"changes\":[]}}'\n",
                seen.display()
            ),
        );
        let project = folder.path().to_string_lossy().into_owned();
        let cli = OpenSpec::Local {
            program: program.clone(),
            dir: folder.path().into(),
        };
        cli.json(&["list"]).await.unwrap();
        let preview = management::manage(&cli, "preview-update", "unanswered")
            .await
            .unwrap();
        let preview: Value = serde_json::from_str(&preview).unwrap();
        let confirmed = format!("unanswered#{}", preview["token"].as_str().unwrap());
        management::manage(&cli, "update", &confirmed)
            .await
            .unwrap();
        let _ = crate::commands::openspec::validate_open_spec_with_path(
            &project,
            "a-change",
            &program.to_string_lossy(),
        )
        .await;
        assert_eq!(
            std::fs::read_to_string(seen).unwrap(),
            "list 1 0 1\nupdate 1 0 1\nupdate 1 0 1\nupdate 1 0 1\nvalidate 1 0 1\n"
        );
        assert_eq!(
            program::remote_openspec(&["list"]).join(" "),
            "env NO_COLOR=1 GIT_TERMINAL_PROMPT=0 openspec list"
        );
        let remote = crate::ssh::remote_command("/", &program::remote_openspec(&["list"])).unwrap();
        for switch in [
            "DO_NOT_TRACK=1",
            "OPENSPEC_TELEMETRY=0",
            "OPENSPEC_NO_UPDATE_CHECK=1",
        ] {
            assert!(remote.contains(switch), "{switch} missing from {remote}");
        }
    }

    #[test]
    fn reads_the_state_of_a_planned_change() {
        let plan = read_plan(&recorded("status.json"), &recorded("apply.json")).unwrap();
        assert_eq!(plan.schema, "spec-driven");
        assert!(plan.planned);
        assert_eq!((plan.tasks_done, plan.tasks_total), (34, 37));
        let ids: Vec<_> = plan.artifacts.iter().map(|a| a.id.as_str()).collect();
        assert_eq!(ids, ["proposal", "specs", "design", "tasks"]);
        assert_eq!(plan.artifacts[1].output, "specs/**/*.md");
        assert_eq!(plan.artifacts[1].files[0], "specs/bd-health-panel/spec.md");
        assert_eq!(plan.artifacts[3].requires, ["specs", "design"]);
    }

    #[test]
    fn reads_a_new_change_without_task_counts_and_a_missing_one() {
        let plan = read_plan(&recorded("status-new.json"), &Value::Null).unwrap();
        assert!(!plan.planned && plan.tasks_total == 0);
        let states: Vec<_> = plan.artifacts.iter().map(|a| a.status.as_str()).collect();
        assert_eq!(states, ["ready", "blocked", "blocked", "blocked"]);
        assert!(plan.artifacts.iter().all(|a| a.files.is_empty()));

        let error = read_plan(&recorded("status-missing.json"), &Value::Null).unwrap_err();
        assert_eq!(error, "Change 'nope' not found.");
        assert!(read_plan(&serde_json::json!({}), &Value::Null).is_err());
    }

    #[test]
    fn reads_validation_of_one_change_and_of_everything() {
        let one = read_validation(&recorded("validate-change.json")).unwrap();
        assert_eq!((one.total, one.passed), (1, 0));
        assert!(one.items[0].issues[0]
            .message
            .starts_with("Change must have at least one delta"));

        let all = read_validation(&recorded("validate-all.json")).unwrap();
        assert_eq!((all.total, all.passed), (55, 43));
        let spec = all.items.iter().find(|i| i.id == "beads-http-api").unwrap();
        assert_eq!((spec.kind.as_str(), spec.valid), ("spec", true));
        assert_eq!(spec.issues[0].line, Some(4));
        assert!(read_validation(&Value::Null).is_err());

        // An unreadable configuration comes without a list of items.
        let broken = serde_json::json!({"status": [
            {"severity": "error", "code": "unparseable_config", "message": "Bad indentation", "fix": "Fix openspec/config.yaml."},
        ]});
        assert_eq!(
            read_validation(&broken).unwrap_err(),
            "Bad indentation\nFix openspec/config.yaml."
        );
    }

    #[test]
    fn each_scope_has_its_own_check() {
        let args = |scope| validation_args(&scope).map(|args| args.join(" "));
        let name = "add-keys".to_owned();
        assert_eq!(
            args(ValidationScope::Change { name }).unwrap(),
            "validate add-keys --type change --json --no-interactive"
        );
        assert_eq!(
            args(ValidationScope::All { strict: true }).unwrap(),
            "validate --all --json --report findings --strict"
        );
        assert_eq!(
            args(ValidationScope::Archived).unwrap(),
            "validate --archived --json --report findings"
        );
        let name = "--all".to_owned();
        assert!(args(ValidationScope::Change { name }).is_err());
    }

    #[test]
    fn a_new_change_carries_only_what_was_chosen() {
        let mut change = NewChange {
            name: "add-keys".into(),
            description: " Sign in with a key ".into(),
            goal: String::new(),
            preset: None,
            schema: None,
        };
        assert_eq!(
            new_change_args(&change).unwrap()[3..],
            ["--json", "--description=Sign in with a key"]
        );
        change.description.clear();
        change.goal = "Fewer shared passwords".into();
        change.preset = Some("quality".into());
        assert_eq!(
            new_change_args(&change).unwrap()[4..],
            ["--goal=Fewer shared passwords", "--preset=quality"]
        );
        change.name = "--help".into();
        assert!(new_change_args(&change).is_err());
    }

    fn write(root: &Path, path: &str, text: &str) {
        let path = root.join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn harbor() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        write(root, "openspec/config.yaml", "schema: spec-driven\n");
        write(
            root,
            "openspec/specs/auth/spec.md",
            "# auth\n\n## Purpose\n\nSigning in to the harbor office, for clerks and skippers alike.\n\n## Requirements\n\n### Requirement: Login\nThe system SHALL ask for a password.\n\n#### Scenario: Wrong\n- **WHEN** it is wrong\n- **THEN** access is denied\n",
        );
        for change in ["add-keys", "other"] {
            let folder = format!("openspec/changes/{change}");
            write(
                root,
                &format!("{folder}/.openspec.yaml"),
                "schema: spec-driven\n",
            );
            write(
                root,
                &format!("{folder}/proposal.md"),
                "## Why\n\nPasswords get shared between clerks, and nobody knows who changed a booking.\n\n## What Changes\n\n- Keys\n",
            );
            write(
                root,
                &format!("{folder}/tasks.md"),
                "- [x] 1.1 One\n- [ ] 1.2 Two\n",
            );
            write(
                root,
                &format!("{folder}/specs/auth/spec.md"),
                &format!("## ADDED Requirements\n\n### Requirement: Keys for {change}\nThe system SHALL accept a key.\n\n#### Scenario: Known key\n- **WHEN** a key is known\n- **THEN** access is granted\n"),
            );
        }
        write(
            root,
            "openspec/changes/archive/2026-01-02-old/proposal.md",
            "old",
        );
        dir
    }

    fn snapshot(root: &Path) -> String {
        let copy = tempfile::tempdir().unwrap();
        ["add-keys", "other"]
            .iter()
            .filter(|change| root.join("openspec/changes").join(change).is_dir())
            .map(|change| copy_for_archive(root, change, copy.path()).unwrap())
            .collect()
    }

    #[test]
    fn the_preview_copy_leaves_other_changes_out_and_notices_edits() {
        let project = harbor();
        let copy = tempfile::tempdir().unwrap();
        let before = copy_for_archive(project.path(), "add-keys", copy.path()).unwrap();
        let changes = copy.path().join("openspec/changes");
        assert!(changes.join("add-keys/specs/auth/spec.md").is_file());
        assert!(!changes.join("other").exists());
        assert!(changes.join("archive/2026-01-02-old").is_dir());
        assert!(!changes.join("archive/2026-01-02-old/proposal.md").exists());

        let hash = || {
            let copy = tempfile::tempdir().unwrap();
            copy_for_archive(project.path(), "add-keys", copy.path()).unwrap()
        };
        assert_eq!(hash(), before);
        write(project.path(), "openspec/changes/other/tasks.md", "edited");
        assert_eq!(hash(), before);
        write(project.path(), "openspec/specs/auth/spec.md", "edited");
        assert_ne!(hash(), before);
    }

    #[test]
    fn the_copy_finds_linked_preset_folders() {
        let project = harbor();
        let config = "schema: spec-driven\npresets:\n  - path: ../shared/rules\n    use: [quality]\n  - path: /opt/presets\n    use: [security]\n";
        write(project.path(), "openspec/config.yaml", config);
        let copy = tempfile::tempdir().unwrap();
        copy_for_archive(project.path(), "add-keys", copy.path()).unwrap();
        let copied = std::fs::read_to_string(copy.path().join("openspec/config.yaml")).unwrap();
        let links = yaml::setting(&copied, "presets").unwrap().unwrap();
        let path = |at: usize| links.list()[at].get("path").and_then(Node::text).unwrap();
        let folder = project.path().join("openspec").join("../shared/rules");
        assert_eq!(path(0), folder.to_string_lossy());
        assert_eq!(path(1), "/opt/presets");
        assert!(copied.contains("quality"));
        assert_eq!(
            std::fs::read_to_string(project.path().join("openspec/config.yaml")).unwrap(),
            config
        );

        write(project.path(), "openspec/config.yaml", "presets: *shared\n");
        let error = copy_for_archive(project.path(), "add-keys", copy.path()).unwrap_err();
        assert!(error.contains("Cannot read the presets"), "{error}");
    }

    #[test]
    fn finds_new_changed_and_retired_specs() {
        let (before, after) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        for (root, id, text) in [
            (&before, "same", "x"),
            (&after, "same", "x"),
            (&before, "area/changed", "a"),
            (&after, "area/changed", "b"),
            (&before, "gone", "g"),
            (&after, "new", "n"),
        ] {
            write(root.path(), &format!("openspec/specs/{id}/spec.md"), text);
        }
        let merges = compare_specs(before.path(), after.path()).unwrap();
        let found: Vec<_> = merges
            .iter()
            .map(|m| (m.id.as_str(), m.before.as_deref(), m.after.as_deref()))
            .collect();
        assert_eq!(
            found,
            [
                ("area/changed", Some("a"), Some("b")),
                ("gone", Some("g"), None),
                ("new", None, Some("n")),
            ]
        );
    }

    /// Stands in for the CLI: answers with recorded output and logs its arguments.
    #[cfg(unix)]
    fn fake_openspec(project: &Path, first: &str, confirmed: &str) -> (OpenSpec, PathBuf) {
        let fixtures = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/openspec");
        let log = project.join("calls.log");
        let program = project.join("openspec-fake");
        let script = format!(
            "#!/bin/sh\necho \"$PWD $*\" >> '{}'\ncase \"$*\" in *--yes*) f={confirmed} ;; *) f={first} ;; esac\ncat '{}'/$f\n",
            log.display(),
            fixtures.display(),
        );
        crate::test_programs::write_program(&program, script);
        let dir = project.to_owned();
        (OpenSpec::Local { program, dir }, log)
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_preview_never_runs_in_the_project() {
        let project = harbor();
        let scratch = tempfile::tempdir().unwrap();
        let before = snapshot(project.path());
        let (openspec, log) = fake_openspec(
            project.path(),
            "archive-unfinished.json",
            "archive-done.json",
        );
        let result = preview(&openspec, "add-keys", scratch.path())
            .await
            .unwrap();
        assert_eq!(
            result.archived_as.as_deref(),
            Some("2026-12-23-ui-motion-polish")
        );
        assert!(result.unfinished_tasks);
        let calls = std::fs::read_to_string(log).unwrap();
        assert_eq!(calls.lines().count(), 2);
        let project_folder = project.path().canonicalize().unwrap();
        assert!(calls
            .lines()
            .all(|call| !call.starts_with(&*project_folder.to_string_lossy())));
        assert!(!calls.contains("--no-validate") && !calls.contains("--skip-specs"));
        assert_eq!(snapshot(project.path()), before);
        assert_eq!(std::fs::read_dir(scratch.path()).unwrap().count(), 0);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_refusal_is_part_of_the_preview() {
        let project = harbor();
        let scratch = tempfile::tempdir().unwrap();
        let (openspec, _) = fake_openspec(
            project.path(),
            "archive-confirm.json",
            "archive-refused.json",
        );
        let result = preview(&openspec, "add-keys", scratch.path())
            .await
            .unwrap();
        assert_eq!(result.archived_as, None);
        assert!(!result.unfinished_tasks);
        let refusal = result.refusal.unwrap();
        assert_eq!(refusal.code, "archive_spec_update_failed");
        assert!(refusal.message.contains("not found"));
        assert!(refusal.fix.unwrap().starts_with("Fix the change"));
        assert!(preview(&openspec, "2026-01-02-old", scratch.path())
            .await
            .is_err());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn archiving_needs_an_up_to_date_preview_and_consent_to_unfinished_tasks() {
        let project = harbor();
        let scratch = tempfile::tempdir().unwrap();
        let (openspec, log) = fake_openspec(
            project.path(),
            "archive-unfinished.json",
            "archive-done.json",
        );
        let seen = preview(&openspec, "add-keys", scratch.path())
            .await
            .unwrap()
            .fingerprint;
        let calls = || std::fs::read_to_string(&log).unwrap();
        std::fs::write(&log, "").unwrap();

        let refused = archive(&openspec, "add-keys", &seen, false, scratch.path()).await;
        assert!(refused.unwrap_err().contains("unfinished tasks"));
        assert!(!calls().contains("--yes"));

        let archived = archive(&openspec, "add-keys", &seen, true, scratch.path()).await;
        assert_eq!(archived.unwrap(), "2026-12-23-ui-motion-polish");
        assert!(calls().contains("--yes"));

        std::fs::write(&log, "").unwrap();
        write(
            project.path(),
            "openspec/specs/auth/spec.md",
            "edited meanwhile",
        );
        let outdated = archive(&openspec, "add-keys", &seen, true, scratch.path()).await;
        assert!(outdated.unwrap_err().contains("Nothing was archived"));
        assert_eq!(calls(), "");
    }

    #[tokio::test]
    #[ignore = "requires the OpenSpec CLI on PATH"]
    async fn real_cli_round_trip() {
        let project = harbor();
        let scratch = tempfile::tempdir().unwrap();
        let openspec = OpenSpec::Local {
            program: find_openspec("").unwrap(),
            dir: project.path().to_owned(),
        };
        let before = snapshot(project.path());
        let seen = preview(&openspec, "add-keys", scratch.path())
            .await
            .unwrap();
        assert_eq!(snapshot(project.path()), before);
        assert!(seen.unfinished_tasks);
        assert_eq!(seen.merges.len(), 1);
        let after = seen.merges[0].after.clone().unwrap();
        assert!(after.contains("Keys for add-keys") && after.contains("Requirement: Login"));

        let name = archive(
            &openspec,
            "add-keys",
            &seen.fingerprint,
            true,
            scratch.path(),
        )
        .await
        .unwrap();
        assert_eq!(Some(name.clone()), seen.archived_as);
        let root = project.path();
        assert!(root
            .join("openspec/changes/archive")
            .join(name)
            .join("proposal.md")
            .is_file());
        assert_eq!(
            std::fs::read_to_string(root.join("openspec/specs/auth/spec.md")).unwrap(),
            after
        );
    }

    #[tokio::test]
    #[ignore = "requires the OpenSpec CLI on PATH"]
    async fn real_cli_previews_a_change_with_a_linked_local_preset() {
        let project = harbor();
        let root = project.path();
        write(
            root,
            "rules/presets/quality.yaml",
            "schema: spec-driven\ncontext: Be careful\n",
        );
        write(
            root,
            "openspec/config.yaml",
            "presets:\n  - path: ../rules\n    use: [quality]\n",
        );
        write(
            root,
            "openspec/changes/add-keys/.openspec.yaml",
            "schema: spec-driven\npreset: quality\n",
        );
        let scratch = tempfile::tempdir().unwrap();
        let openspec = OpenSpec::Local {
            program: find_openspec("").unwrap(),
            dir: root.to_owned(),
        };
        let seen = preview(&openspec, "add-keys", scratch.path())
            .await
            .unwrap();
        assert_eq!(seen.refusal, None);
        archive(
            &openspec,
            "add-keys",
            &seen.fingerprint,
            true,
            scratch.path(),
        )
        .await
        .unwrap();
    }

    /// Presets, lifecycle actions, a new change with a goal and an imported workflow.
    #[tokio::test]
    #[ignore = "requires the OpenSpec CLI on PATH"]
    async fn real_cli_uses_what_the_forms_save() {
        use planning::{lifecycle, PlanningSave};
        let project = harbor();
        let root = project.path();
        let _ = std::fs::remove_file(root.join("openspec/config.yaml"));
        let scratch = tempfile::tempdir().unwrap();
        let cli = OpenSpec::Local {
            program: find_openspec("").unwrap(),
            dir: root.to_owned(),
        };

        // The first setting of a project without a configuration.
        let place = Place::of(&root.to_string_lossy()).unwrap();
        let save = |settings: &LifecycleSettings| {
            let (cli, place, scratch) = (Ok(cli.clone()), &place, scratch.path());
            let (own, hash) = (settings.own.clone(), settings.hash.clone());
            async move {
                lifecycle::save(cli, place, own, hash, false, scratch)
                    .await
                    .unwrap()
            }
        };
        let mut settings = lifecycle::read(&cli, &place).await.unwrap();
        settings.own.actions.push(lifecycle::ActionDefinition {
            id: "run-the-tests".into(),
            title: "Run: the \"tests\"".into(),
            description: String::new(),
            instructions: "Run them.\n\nStop when one fails.".into(),
        });
        settings.own.triggers.push(lifecycle::ActionTrigger {
            hook: "change.archive.before".into(),
            action: "run-the-tests".into(),
            mode: "auto".into(),
        });
        let outcome = save(&settings).await;
        assert!(matches!(outcome, PlanningSave::Saved { .. }), "{outcome:?}");
        let mut saved = lifecycle::read(&cli, &place).await.unwrap();
        assert_eq!(saved.own, settings.own);
        let change = "add-keys".to_owned();
        let due = lifecycle::actions(&cli, &LifecycleOperation::Archive { change })
            .await
            .unwrap();
        assert_eq!(due.before[0].title, "Run: the \"tests\"");
        assert_eq!(
            due.before[0].instructions,
            settings.own.actions[0].instructions
        );
        saved.own.triggers[0].mode = "always".into();
        let refused = save(&saved).await;
        assert!(
            matches!(&refused, PlanningSave::Problems { errors, .. } if !errors.is_empty()),
            "OpenSpec has no such mode: {refused:?}"
        );

        write(
            root,
            "rules/presets/quality.yaml",
            "schema: spec-driven\ncontext: Be careful\n",
        );
        let config = std::fs::read_to_string(root.join("openspec/config.yaml")).unwrap();
        let linked = format!("{config}presets:\n  - path: ../rules\n    use: [quality]\n");
        write(root, "openspec/config.yaml", &linked);
        let presets = presets::list(&cli, &place).await.unwrap();
        assert_eq!(presets.problem, None);
        assert_eq!(presets.links[0].presets, ["quality"]);
        let new = NewChange {
            name: "show-tides".into(),
            description: "Tide times".into(),
            goal: "- fewer refusals".into(),
            preset: Some("quality".into()),
            schema: None,
        };
        let args = new_change_args(&new).unwrap();
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        assert!(cli_problem(&cli.json(&args).await.unwrap()).is_none());
        let made = root.join("openspec/changes/show-tides/.openspec.yaml");
        let made = std::fs::read_to_string(made).unwrap();
        assert!(
            made.contains("quality") && made.contains("fewer refusals"),
            "{made}"
        );

        let source = root.join("downloaded");
        write(root, "downloaded/schema.yaml", "name: small\nversion: 1\nartifacts:\n  - id: tasks\n    generates: tasks.md\n    description: Tasks\n    template: tasks.md\n    requires: []\n");
        import_schema::import(&cli, &source, false)
            .await
            .expect_err("the template is missing");
        assert!(!root.join("openspec/schemas/small").exists());
        write(root, "downloaded/templates/tasks.md", "- [ ] 1.1\n");
        let name = import_schema::import(&cli, &source, false).await.unwrap();
        assert_eq!(name, "small");
    }

    /// Two changes add to the same spec. The second preview has to be made after the first
    /// change is archived, because its merge depends on the result.
    #[tokio::test]
    #[ignore = "requires the OpenSpec CLI on PATH"]
    async fn real_cli_archives_two_changes_of_one_spec_after_each_other() {
        let project = harbor();
        let scratch = tempfile::tempdir().unwrap();
        let openspec = OpenSpec::Local {
            program: find_openspec("").unwrap(),
            dir: project.path().to_owned(),
        };
        let early = preview(&openspec, "other", scratch.path()).await.unwrap();
        let first = preview(&openspec, "add-keys", scratch.path())
            .await
            .unwrap();
        archive(
            &openspec,
            "add-keys",
            &first.fingerprint,
            true,
            scratch.path(),
        )
        .await
        .unwrap();

        archive(&openspec, "other", &early.fingerprint, true, scratch.path())
            .await
            .expect_err("the spec changed since this preview");
        assert!(project.path().join("openspec/changes/other").is_dir());

        let second = preview(&openspec, "other", scratch.path()).await.unwrap();
        archive(
            &openspec,
            "other",
            &second.fingerprint,
            true,
            scratch.path(),
        )
        .await
        .unwrap();
        let spec =
            std::fs::read_to_string(project.path().join("openspec/specs/auth/spec.md")).unwrap();
        for requirement in ["Login", "Keys for add-keys", "Keys for other"] {
            assert!(
                spec.contains(&format!("Requirement: {requirement}")),
                "{spec}"
            );
        }
    }

    #[test]
    fn find_openspec_trims_configured_path_and_treats_whitespace_as_unset() {
        let dir = tempfile::tempdir().unwrap();
        let custom = dir.path().join("openspec-custom");
        std::fs::write(&custom, "").unwrap();

        assert_eq!(
            find_openspec(&format!("  {}  ", custom.display())),
            Some(custom)
        );
        assert_eq!(find_openspec("   "), find_openspec(""));
    }
}

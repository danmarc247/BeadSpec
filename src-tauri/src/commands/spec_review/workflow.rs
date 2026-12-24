//! Runs the OpenSpec CLI: planning state, validation, new changes and archiving.
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};

use super::{blocking, check_change_name, store, yaml};
use crate::bd::runner::{lacks_node, spawn_managed_with_limit, SpawnError};
use crate::settings::AppSettings;
use crate::ssh::SshWorkspace;
use crate::wsl::WslWorkspace;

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

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ValidationItem {
    pub id: String,
    /// `change` or `spec`.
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
    pub refusal: Option<String>,
    pub unfinished_tasks: bool,
    pub merges: Vec<SpecMerge>,
    pub warnings: Vec<String>,
    /// Identifies the files this preview is about.
    pub fingerprint: String,
}

const NOT_FOUND: &str = "The OpenSpec command was not found. Install it in Settings, under Tools & Updates, or set its path there, under Binary Paths.";
const LOCAL_ONLY: &str =
    "This is not available for SSH projects. Run it on the project's own computer.";
const OUTPUT_LIMIT: usize = 64 * 1024 * 1024;

// ── Running the CLI ───────────────────────────────────────────────────────────

/// The path from Settings, or the first `openspec` on PATH. npm installs a `.cmd` file on
/// Windows, which the operating system does not find by its bare name.
pub(crate) fn find_openspec(configured: &str) -> Option<PathBuf> {
    let configured = configured.trim();
    if !configured.is_empty() {
        return Some(configured.into()).filter(|path: &PathBuf| path.is_file());
    }
    let names: &[&str] = if cfg!(windows) {
        &["openspec.exe", "openspec.cmd", "openspec.bat"]
    } else {
        &["openspec"]
    };
    std::env::split_paths(&std::env::var_os("PATH")?)
        .flat_map(|dir| names.iter().map(move |name| dir.join(name)))
        .find(|path| path.is_file())
}

/// OpenSpec can report its use to its makers. When BeadSpec+ runs it, it reports nothing.
pub(crate) const OPENSPEC_ENVIRONMENT: [(&str, &str); 3] = [
    ("NO_COLOR", "1"),
    ("DO_NOT_TRACK", "1"),
    ("GIT_TERMINAL_PROMPT", "0"),
];

/// The same command for another computer or for WSL.
pub(crate) fn remote_openspec<'a>(args: &[&'a str]) -> Vec<&'a str> {
    [
        &[
            "env",
            "NO_COLOR=1",
            "DO_NOT_TRACK=1",
            "GIT_TERMINAL_PROMPT=0",
            "openspec",
        ],
        args,
    ]
    .concat()
}

/// Where to run OpenSpec for a project.
enum OpenSpec {
    Local { program: PathBuf, dir: PathBuf },
    Remote(SshWorkspace),
    Wsl(WslWorkspace),
}

impl OpenSpec {
    fn new(project_path: &str, settings: &Mutex<AppSettings>) -> Result<Self, String> {
        if let Some(remote) = SshWorkspace::parse(project_path)? {
            return Ok(Self::Remote(remote));
        }
        let configured = settings
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .binary_paths
            .openspec
            .clone();
        Ok(Self::Local {
            program: find_openspec(&configured).ok_or(NOT_FOUND)?,
            dir: project_path.into(),
        })
    }

    fn local(project_path: &str, settings: &Mutex<AppSettings>) -> Result<Self, String> {
        match Self::new(project_path, settings)? {
            Self::Remote(_) | Self::Wsl(_) => Err(LOCAL_ONLY.into()),
            local => Ok(local),
        }
    }

    /// The JSON a command prints. A command may print JSON and still fail, for example
    /// when validation finds errors, so callers look at the content.
    async fn json(&self, args: &[&str]) -> Result<Value, String> {
        let output = match self {
            Self::Local { program, dir } => spawn_managed_with_limit(
                &program.to_string_lossy(),
                args,
                dir,
                Duration::from_secs(120),
                &OPENSPEC_ENVIRONMENT,
                OUTPUT_LIMIT,
            )
            .await
            .map_err(|error| match error {
                SpawnError::Timeout { .. } => "OpenSpec did not answer within two minutes".into(),
                SpawnError::Io(error) => format!("OpenSpec could not start: {error}"),
            })?,
            Self::Wsl(wsl) => wsl.run(&remote_openspec(args)).await?,
            Self::Remote(remote) => remote.run(&remote_openspec(args)).await?,
        };
        if output.truncated {
            return Err("OpenSpec returned more than 64 MB".into());
        }
        serde_json::from_slice(&output.stdout).map_err(|_| {
            let error = String::from_utf8_lossy(&output.stderr);
            match output.exit_code {
                _ if lacks_node(&error) => {
                    "OpenSpec needs Node.js, which was not found on your PATH".into()
                }
                Some(127) => format!("{NOT_FOUND} {}", error.trim()),
                _ => format!("OpenSpec did not return a result. {}", error.trim()),
            }
        })
    }
}

/// The CLI reports problems as `status: [{ code, message, fix }]`.
struct CliProblem {
    code: String,
    message: String,
}

fn cli_problem(output: &Value) -> Option<CliProblem> {
    let status = output["status"].as_array()?.first()?;
    if status["severity"] != "error" {
        return None;
    }
    Some(CliProblem {
        code: string(&status["code"]),
        message: string(&status["message"]),
    })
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
            |problem| problem.message,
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
        format!("Cannot read the presets in openspec/config.yaml, which the preview needs: {error}. Archive this change with “openspec archive” instead.")
    };
    let Some(mut links) = yaml::read_setting(&text, "presets").map_err(unreadable)? else {
        return Ok(config);
    };
    for link in links.as_array_mut().into_iter().flatten() {
        if let Some(path) = link.get_mut("path").filter(|path| path.is_string()) {
            *path = presets::absolute(folder, path.as_str().unwrap_or_default()).into();
        }
    }
    let changed = yaml::replace_setting(&text, "presets", Some(&links)).map_err(unreadable)?;
    Ok(changed.into_bytes())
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
) -> Result<(bool, Result<Archived, String>), String> {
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
        return Ok((unfinished, Err(problem.message)));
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
    let (mut before, mut after) = (read(before)?, read(after)?);
    let ids: std::collections::BTreeSet<_> = before.keys().chain(after.keys()).cloned().collect();
    Ok(ids
        .into_iter()
        .map(|id| SpecMerge {
            before: before.remove(&id),
            after: after.remove(&id),
            id,
        })
        .filter(|merge| merge.before != merge.after)
        .collect())
}

async fn preview(
    openspec: &OpenSpec,
    change: &str,
    scratch: &Path,
) -> Result<ArchivePreview, String> {
    let OpenSpec::Local { program, dir } = openspec else {
        return Err(LOCAL_ONLY.into());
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
    let mut preview = ArchivePreview {
        archived_as: None,
        refusal: None,
        unfinished_tasks,
        merges: vec![],
        warnings: vec![],
        fingerprint,
    };
    match result {
        Err(refusal) => preview.refusal = Some(refusal),
        Ok(archived) => {
            preview.archived_as = Some(archived.name);
            // The CLI names files in the copy. Point at the project instead.
            let copied = copy.0.to_string_lossy().into_owned();
            preview.warnings = archived
                .warnings
                .iter()
                .map(|warning| warning.replace(&copied, &dir.to_string_lossy()))
                .collect();
            let project = dir.clone();
            preview.merges = blocking(move || compare_specs(&project, &copy.0)).await?;
        }
    }
    Ok(preview)
}

async fn archive(
    openspec: &OpenSpec,
    change: &str,
    fingerprint: &str,
    allow_unfinished: bool,
    scratch: &Path,
) -> Result<String, String> {
    let OpenSpec::Local { dir, .. } = openspec else {
        return Err(LOCAL_ONLY.into());
    };
    active_change(dir, change)?;
    let (project, name, parent) = (dir.clone(), change.to_owned(), scratch.to_owned());
    let current = blocking(move || {
        let copy = TemporaryFolder::new(&parent)?;
        copy_for_archive(&project, &name, &copy.0)
    })
    .await?;
    if current != fingerprint {
        return Err("The files changed after this preview. Nothing was archived. Look at the new preview first.".into());
    }
    let (_, result) = run_archive(openspec, change, allow_unfinished).await?;
    result.map(|archived| archived.name)
}

// ── Commands ──────────────────────────────────────────────────────────────────

type Settings<'a> = tauri::State<'a, Arc<Mutex<AppSettings>>>;

/// Ask OpenSpec which documents of a change exist and how many tasks are done.
#[tauri::command]
pub async fn get_change_plan(
    project_path: String,
    change: String,
    settings: Settings<'_>,
) -> Result<ChangePlan, String> {
    check_change_name(&change)?;
    let openspec = OpenSpec::new(&project_path, &settings)?;
    let status_args = ["status", "--change", &change, "--json"];
    let apply_args = ["instructions", "apply", "--change", &change, "--json"];
    let (status, apply) = tokio::join!(openspec.json(&status_args), openspec.json(&apply_args));
    // Task counts are extra. Without them the documents are still worth showing.
    read_plan(&status?, &apply.unwrap_or_default())
}

/// Validate one change, or all changes and specs.
#[tauri::command]
pub async fn validate_specs(
    project_path: String,
    change: Option<String>,
    settings: Settings<'_>,
) -> Result<ValidationReport, String> {
    let openspec = OpenSpec::new(&project_path, &settings)?;
    let output = if let Some(change) = &change {
        check_change_name(change)?;
        let args = [
            "validate",
            change,
            "--type",
            "change",
            "--json",
            "--no-interactive",
        ];
        openspec.json(&args).await?
    } else {
        openspec
            .json(&["validate", "--all", "--json", "--report", "findings"])
            .await?
    };
    read_validation(&output)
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
        "lifecycle actions" => &["lifecycle", "actions", "--json"],
        "schema which --all" => &["schema", "which", "--all", "--json"],
        "schema validate" => &["schema", "validate", "--json"],
        "templates" => &["templates", "--json"],
        "config list" => &["config", "list", "--json"],
        "version" => &["version", "--json"],
        "status --all" => &["status", "--all", "--json"],
        "instructions create" => &["instructions", "create", "--json"],
        _ => return Err("Unknown OpenSpec report".into()),
    })
}

fn inspection_args(report: &str) -> Result<Vec<&str>, String> {
    if let Some(request) = report.strip_prefix("store:") {
        return management::stores::report(request);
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

/// Inspect the selected project's workflow without changing it.
#[tauri::command]
pub async fn inspect_open_spec(
    project_path: String,
    report: String,
    settings: Settings<'_>,
) -> Result<String, String> {
    let args = inspection_args(&report)?;
    // Workspace reports need the distro's own global settings and stores.
    let cli = match WslWorkspace::parse(&project_path)? {
        Some(wsl) => OpenSpec::Wsl(wsl),
        None => OpenSpec::new(&project_path, &settings)?,
    };
    let mut output = cli.json(&args).await?;
    if report == "config list" {
        // Keep machine identifiers and unrelated global settings out of IPC.
        if let Some(config) = output.as_object_mut() {
            config.retain(|key, _| matches!(key.as_str(), "profile" | "workflows" | "delivery"));
        }
    }
    Ok(output.to_string())
}

mod management;

/// Preview a fixed local operation, or apply the matching confirmation.
#[tauri::command]
pub async fn manage_open_spec(
    project_path: String,
    operation: String,
    value: String,
    registry: tauri::State<'_, Arc<crate::db::pool::ProjectRegistry>>,
    settings: Settings<'_>,
) -> Result<String, String> {
    if WslWorkspace::parse(&project_path)?.is_some() {
        return Err("Manage OpenSpec inside your WSL distribution.".into());
    }
    let cli = OpenSpec::local(&project_path, &settings)?;
    if !registry.is_open_without_beads(&project_path).await {
        registry.get(&project_path).await?;
    }
    management::manage(&cli, &operation, &value).await
}

mod custom;
mod presets;

/// Preview a fixed local operation, or apply the matching confirmation.
#[tauri::command]
pub async fn customize_open_spec(
    project_path: String,
    operation: String,
    value: String,
    registry: tauri::State<'_, Arc<crate::db::pool::ProjectRegistry>>,
    settings: Settings<'_>,
) -> Result<String, String> {
    if WslWorkspace::parse(&project_path)?.is_some() {
        return Err("Manage OpenSpec inside your WSL distribution.".into());
    }
    let cli = OpenSpec::local(&project_path, &settings)?;
    if !registry.is_open_without_beads(&project_path).await {
        registry.get(&project_path).await?;
    }
    custom::customize(&cli, &operation, &value).await
}

/// The workflows a new change can follow.
#[tauri::command]
pub async fn list_workflow_schemas(
    project_path: String,
    settings: Settings<'_>,
) -> Result<Vec<WorkflowSchema>, String> {
    let output = OpenSpec::new(&project_path, &settings)?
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

/// Create an empty change.
#[tauri::command]
pub async fn create_change(
    project_path: String,
    name: String,
    description: String,
    schema: Option<String>,
    settings: Settings<'_>,
) -> Result<(), String> {
    check_change_name(&name)?;
    let openspec = OpenSpec::local(&project_path, &settings)?;
    // Without this folder the CLI would use one from a parent folder.
    if !Path::new(&project_path).join("openspec").is_dir() {
        return Err(
            "This project does not use OpenSpec yet. Run “openspec init” in it first.".into(),
        );
    }
    let description = format!("--description={}", description.trim());
    let schema = schema.map(|schema| format!("--schema={schema}"));
    let mut args = vec!["new", "change", name.as_str(), "--json"];
    if description != "--description=" {
        args.push(&description);
    }
    args.extend(schema.as_deref());
    let output = openspec.json(&args).await?;
    match cli_problem(&output) {
        Some(problem) => Err(problem.message),
        None => Ok(()),
    }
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
    let openspec = OpenSpec::local(&project_path, &settings)?;
    preview(&openspec, &change, &scratch(&app)?).await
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
    let openspec = OpenSpec::local(&project_path, &settings)?;
    let name = archive(
        &openspec,
        &change,
        &fingerprint,
        allow_unfinished,
        &scratch(&app)?,
    )
    .await?;
    // The change is archived either way. A lost review must not look like a failure.
    if let Err(error) = store::follow_archived_change(&app, &project_path, &change, &name) {
        eprintln!("[warn] the review of {change} stays under its old name: {error}");
    }
    Ok(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn report_arguments_are_fixed_and_read_only() {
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
            "artifact:--help:x",
            "artifact:specs:../x",
            "artifact:apply:--store",
            "artifact:foo bar:x",
        ] {
            assert!(inspection_args(request).is_err());
        }
        assert_eq!(report_args("doctor").unwrap(), &["doctor", "--json"]);
        assert_eq!(
            report_args("schema which --all").unwrap(),
            &["schema", "which", "--all", "--json"]
        );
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

    /// OpenSpec sends nothing when one of these is set to 1.
    #[cfg(unix)]
    #[tokio::test]
    async fn every_run_asks_openspec_to_send_no_statistics() {
        let folder = tempfile::tempdir().unwrap();
        std::fs::create_dir(folder.path().join("openspec")).unwrap();
        let program = folder.path().join("fake");
        let seen = folder.path().join("seen");
        crate::test_programs::write_program(
            &program,
            format!(
                "#!/bin/sh\necho \"$1 $DO_NOT_TRACK\" >>'{}'\necho '{{\"items\":[]}}'\n",
                seen.display()
            ),
        );
        let project = folder.path().to_string_lossy().into_owned();
        let cli = OpenSpec::Local {
            program: program.clone(),
            dir: folder.path().into(),
        };
        cli.json(&["list"]).await.unwrap();
        let preview = management::manage(&cli, "preview-schema", "team")
            .await
            .unwrap();
        let preview: Value = serde_json::from_str(&preview).unwrap();
        let confirmed = format!("team#{}", preview["token"].as_str().unwrap());
        management::manage(&cli, "schema", &confirmed)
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
            "list 1\nschema 1\nvalidate 1\n"
        );
        assert_eq!(
            remote_openspec(&["list"]).join(" "),
            "env NO_COLOR=1 DO_NOT_TRACK=1 GIT_TERMINAL_PROMPT=0 openspec list"
        );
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
        let links = yaml::read_setting(&copied, "presets").unwrap().unwrap();
        let folder = project.path().join("openspec").join("../shared/rules");
        assert_eq!(links[0]["path"], *folder.to_string_lossy());
        assert_eq!(links[1]["path"], "/opt/presets");
        assert_eq!(links[0]["use"][0], "quality");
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
        assert!(result.refusal.unwrap().contains("not found"));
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

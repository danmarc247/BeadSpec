//! Importing the tasks of a change into Beads: a preview, the import itself and its undo.
//!
//! The import runs only what was chosen from a preview, and only while the tasks and issues are
//! still the ones of that preview. That also keeps a second import from creating issues twice.
use super::*;
use crate::openspec_tasks::import::{
    graph_plan, plan_import, renames, task_key, ImportChoices, ImportPreview, EPIC_KEY,
};
use crate::openspec_tasks::parse_tasks;
use std::collections::{HashMap, HashSet};

/// Issues in one `bd show`.
const READ_AT_ONCE: usize = 50;

/// An issue as an import left it. An undo only goes ahead while it is still like that.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct IssueMark {
    pub id: String,
    /// `None` before bd 1.4.
    pub revision: Option<String>,
    // None of these moves the revision.
    pub labels: Vec<String>,
    pub comments: u32,
    pub links: u32,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct RenamedIssue {
    pub title_before: String,
    pub spec_id_before: String,
    pub after: IssueMark,
}

/// What it takes to undo an import.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ImportRecord {
    pub created: Vec<IssueMark>,
    pub renamed: Vec<RenamedIssue>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ImportResult {
    pub epic_id: Option<String>,
    pub epic_created: bool,
    /// The new issues of tasks, in the order of `tasks.md`.
    pub created: Vec<String>,
    pub renamed: Vec<String>,
    /// What did not work, although the rest was imported.
    pub problems: Vec<String>,
    /// `None` when the result could not be read back.
    pub undo: Option<ImportRecord>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ImportUndoOutcome {
    Undone,
    /// These issues were changed after the import. Nothing was undone.
    ChangedSince {
        ids: Vec<String>,
    },
    /// The new issues are gone, but these did not get their old title back.
    Incomplete {
        ids: Vec<String>,
        error: String,
    },
}

impl IssueMark {
    fn of(issue: &Value) -> Self {
        let number = |key: &str| {
            let count = issue[key].as_u64().unwrap_or(0);
            u32::try_from(count).unwrap_or(u32::MAX)
        };
        let mut labels = crate::commands::read::issue_labels(issue);
        labels.sort_unstable();
        Self {
            id: string_field(issue, "id"),
            revision: match &issue["revision"] {
                Value::String(revision) => Some(revision.clone()),
                Value::Number(revision) => Some(revision.to_string()),
                _ => issue["updated_at"].as_str().map(str::to_owned),
            },
            labels,
            comments: number("comment_count"),
            links: number("dependency_count").saturating_add(number("dependent_count")),
        }
    }
}

/// The task files of an active change.
async fn read_tasks(project_path: &str, change: &str) -> Result<TaskText, String> {
    let project_path = &crate::openspec_home::folder(project_path).await?;
    let info = list_changes_in(project_path)
        .await?
        .into_iter()
        .find(|info| info.name == change && !info.is_archived && info.has_tasks)
        .ok_or("Cannot read the tasks of this change: file not found")?;
    let (ssh, wsl) = (
        SshWorkspace::parse(project_path)?,
        WslWorkspace::parse(project_path)?,
    );
    let mut files = Vec::with_capacity(info.task_files.len());
    for file in info.task_files {
        let remote = [
            "sh",
            "-c",
            SSH_READ_ARTIFACT,
            "openspec-artifact",
            change,
            &file,
            "active-only",
        ];
        let text = if let Some(ssh) = &ssh {
            ssh.text(&remote).await
        } else if let Some(wsl) = &wsl {
            wsl.text(&remote).await
        } else {
            let path = changes_dir(project_path).join(change).join(&file);
            read_inside(Path::new(project_path), &path)
                .and_then(|text| text.ok_or_else(|| "file not found".into()))
        };
        let text = text.map_err(|error| format!("Cannot read {file} of this change: {error}"))?;
        files.push((file, text));
    }
    Ok(TaskText::new(files))
}

/// Compare the tasks of an active change with its issues. Reads only.
pub async fn preview(source: &BeadsDataSource, change: &str) -> Result<ImportPreview, String> {
    validate_change_id(change)?;
    let files = read_tasks(&source.project_path, change).await?;
    let tasks = parse_tasks(&files.text);
    if tasks.is_empty() {
        let names: Vec<&str> = files.names().collect();
        return Err(format!(
            "There is no numbered task in {}, such as “- [ ] 1.1 Add a button”",
            names.join(", ")
        ));
    }
    let mut numbers = HashSet::new();
    if let Some(task) = tasks
        .iter()
        .find(|task| !task.checked && !numbers.insert(task.number))
    {
        return Err(format!(
            "Two open tasks have the number {}. Give each task of this change its own number.",
            task.number
        ));
    }

    let label = format!("openspec:{change}");
    let mut query = format!("label={label}");
    for file in files.names() {
        // A name with other characters cannot be part of a query. The label finds the issues too.
        if file
            .chars()
            .all(|c| c.is_alphanumeric() || "/._- ".contains(c))
        {
            query.push_str(&format!(" OR spec=\"openspec/changes/{change}/{file}#*\""));
        }
    }
    let raw = source
        .run_cli(&["query", &query, "--all", "--limit", "0", "--json"])
        .await?;
    let issues = serde_json::from_str::<Option<Vec<Value>>>(&raw)
        .map_err(|error| format!("Cannot read the issues of this change: {error}"))?
        .unwrap_or_default();

    let mut preview = plan_import(change, &files, &issues);
    let context = crate::commands::external::derive_workspace_context(&source.project_path).await?;
    preview.labels.extend([
        context.label_branch,
        context.label_worktree,
        context.label_repo,
    ]);
    Ok(preview)
}

/// Read issues with their revision. Leaves out the ones that do not exist.
async fn read_issues(
    source: &BeadsDataSource,
    ids: &[&str],
) -> Result<HashMap<String, Value>, String> {
    let mut found = HashMap::new();
    for ids in ids.chunks(READ_AT_ONCE) {
        let args = [&["show"], ids, &["--json"]].concat();
        let rows: Vec<Value> = match source.run_cli(&args).await {
            Ok(text) => serde_json::from_str(&text)
                .map_err(|error| format!("Invalid Beads JSON: {error}"))?,
            // bd fails only when it knows none of them.
            Err(error) if error.to_lowercase().contains("no issue") => continue,
            Err(error) => return Err(error),
        };
        found.extend(rows.into_iter().map(|row| (string_field(&row, "id"), row)));
    }
    Ok(found)
}

/// Import what was chosen. New issues are created all together or not at all.
pub async fn run(
    source: &BeadsDataSource,
    change: &str,
    choices: &ImportChoices,
) -> Result<ImportResult, String> {
    // Overlapping imports would both find that an issue is missing.
    static IMPORT_GATE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _import = IMPORT_GATE.lock().await;

    let preview = preview(source, change).await?;
    if preview.fingerprint != choices.fingerprint {
        return Err(
            "The tasks or their issues changed after this preview. Nothing was imported.".into(),
        );
    }
    let renames = renames(change, &preview, choices)?;
    let plan = graph_plan(change, &preview, choices)?;
    let rename_ids: Vec<&str> = renames.iter().map(|rename| rename.id.as_str()).collect();
    let before = read_issues(source, &rename_ids).await?;

    let mut result = ImportResult {
        epic_id: preview.epic.as_ref().map(|epic| epic.id.clone()),
        epic_created: false,
        created: Vec::new(),
        renamed: Vec::new(),
        problems: Vec::new(),
        undo: None,
    };
    if let Some(plan) = &plan {
        let ids = source.create_graph(plan).await?;
        if let Some(epic) = ids.get(EPIC_KEY) {
            result.epic_id = Some(epic.clone());
            result.epic_created = true;
        }
        let mut lines: Vec<u32> = choices.create.iter().map(|new| new.line).collect();
        lines.sort_unstable();
        let id = |line: &u32| ids.get(&task_key(*line)).cloned();
        result.created = lines.iter().filter_map(id).collect();
    }
    for rename in &renames {
        let revision = before
            .get(&rename.id)
            .and_then(|issue| issue["revision"].as_str());
        match set_task(source, &rename.id, &rename.title, &rename.spec_id, revision).await {
            Ok(()) => result.renamed.push(rename.id.clone()),
            Err(error) => result
                .problems
                .push(format!("{} was not renamed. {error}", rename.id)),
        }
    }

    match read_back(source, &result, &before).await {
        Ok((record, rows)) => {
            result
                .problems
                .extend(plan.and_then(|plan| what_is_missing(&plan, &result, &rows)));
            result.undo = Some(record);
        }
        Err(error) => result.problems.push(format!(
            "The import cannot be undone here, because its result could not be read. {error}"
        )),
    }
    Ok(result)
}

async fn set_task(
    source: &BeadsDataSource,
    id: &str,
    title: &str,
    spec_id: &str,
    revision: Option<&str>,
) -> Result<(), String> {
    let mut args = vec![
        "update".to_owned(),
        id.to_owned(),
        format!("--title={title}"),
        format!("--spec-id={spec_id}"),
    ];
    args.extend(revision.map(|revision| format!("--if-revision={revision}")));
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    source.run_cli(&args).await.map(drop)
}

type Rows = HashMap<String, Value>;

async fn read_back(
    source: &BeadsDataSource,
    result: &ImportResult,
    before: &Rows,
) -> Result<(ImportRecord, Rows), String> {
    let epic = result.epic_id.iter().filter(|_| result.epic_created);
    let created: Vec<&str> = epic.chain(&result.created).map(String::as_str).collect();
    let renamed = result.renamed.iter().map(String::as_str);
    let all: Vec<&str> = created.iter().copied().chain(renamed).collect();
    let rows = read_issues(source, &all).await?;
    let mark = |id: &str| {
        rows.get(id)
            .map(IssueMark::of)
            .ok_or_else(|| format!("{id} is missing."))
    };
    let record = ImportRecord {
        created: created
            .iter()
            .map(|id| mark(id))
            .collect::<Result<_, _>>()?,
        renamed: result
            .renamed
            .iter()
            .map(|id| {
                Ok::<_, String>(RenamedIssue {
                    title_before: string_field(&before[id], "title"),
                    spec_id_before: string_field(&before[id], "spec_id"),
                    after: mark(id)?,
                })
            })
            .collect::<Result<_, _>>()?,
    };
    Ok((record, rows))
}

/// Older versions of bd ignore the parts of a plan that they do not know.
fn what_is_missing(plan: &Value, result: &ImportResult, rows: &Rows) -> Option<String> {
    let created = || result.created.iter().filter_map(|id| rows.get(id));
    let has_link = |row: &Value| !string_field(row, "spec_id").is_empty();
    let edges = |row: &Value| {
        let edges = row["dependencies"].as_array();
        edges.into_iter().flatten().count()
    };
    let wanted = plan["edges"].as_array().map_or(0, Vec::len) + result.created.len();
    let complete = created().all(has_link) && created().map(edges).sum::<usize>() >= wanted;
    (!complete).then(|| {
        "Beads did not save all dependencies or links to the tasks. Update Beads, undo this import and run it again."
            .into()
    })
}

/// Delete the issues of an import and give renamed ones their old title, unless one of them was
/// changed since.
pub async fn undo(
    source: &BeadsDataSource,
    record: &ImportRecord,
) -> Result<ImportUndoOutcome, String> {
    let renamed = record.renamed.iter().map(|renamed| &renamed.after);
    let marks: Vec<&IssueMark> = record.created.iter().chain(renamed).collect();
    let ids: Vec<&str> = marks.iter().map(|mark| mark.id.as_str()).collect();
    if !ids
        .iter()
        .all(|id| crate::commands::external::is_valid_issue_id(id))
    {
        return Err("This import cannot be undone: an issue ID is not valid".into());
    }
    let now = read_issues(source, &ids).await?;
    let changed: Vec<String> = marks
        .iter()
        .filter(|mark| now.get(&mark.id).map(IssueMark::of).as_ref() != Some(**mark))
        .map(|mark| mark.id.clone())
        .collect();
    if !changed.is_empty() {
        return Ok(ImportUndoOutcome::ChangedSince { ids: changed });
    }

    let created: Vec<&str> = record.created.iter().map(|mark| mark.id.as_str()).collect();
    if !created.is_empty() {
        source.delete_issues(&created).await?;
        let left = read_issues(source, &created).await?;
        if !left.is_empty() {
            return Err("Beads did not delete all issues of this import".into());
        }
    }
    let (mut ids, mut problem) = (Vec::new(), String::new());
    for RenamedIssue {
        title_before,
        spec_id_before,
        after,
    } in &record.renamed
    {
        let revision = now[&after.id]["revision"].as_str();
        if let Err(error) =
            set_task(source, &after.id, title_before, spec_id_before, revision).await
        {
            ids.push(after.id.clone());
            problem = error;
        }
    }
    Ok(if ids.is_empty() {
        ImportUndoOutcome::Undone
    } else {
        ImportUndoOutcome::Incomplete {
            ids,
            error: problem,
        }
    })
}

type Registry<'a> = tauri::State<'a, Arc<ProjectRegistry>>;

async fn source_of(project_path: &str, registry: &Registry<'_>) -> Result<BeadsDataSource, String> {
    if registry.is_open_without_beads(project_path).await {
        return Err("Beads is not initialized in this workspace.".into());
    }
    registry.get(project_path).await
}

/// Show what an import of a change into Beads would create and what is there already.
#[tauri::command]
pub async fn preview_import(
    project_path: String,
    change: String,
    registry: Registry<'_>,
) -> Result<ImportPreview, String> {
    preview(&source_of(&project_path, &registry).await?, &change).await
}

/// Import the chosen tasks of a change into Beads.
#[tauri::command]
pub async fn run_import(
    project_path: String,
    change: String,
    choices: ImportChoices,
    registry: Registry<'_>,
    settings: tauri::State<'_, Arc<std::sync::Mutex<crate::settings::AppSettings>>>,
) -> Result<ImportResult, String> {
    crate::permissions::require_write_state(&settings, &project_path)?;
    let source = source_of(&project_path, &registry).await?;
    crate::permissions::require_write_for_source(&settings, &source)?;
    run(&source, &change, &choices).await
}

/// Take an import back while its issues are as it left them.
#[tauri::command]
pub async fn undo_import(
    project_path: String,
    record: ImportRecord,
    registry: Registry<'_>,
    settings: tauri::State<'_, Arc<std::sync::Mutex<crate::settings::AppSettings>>>,
) -> Result<ImportUndoOutcome, String> {
    crate::permissions::require_write_state(&settings, &project_path)?;
    let source = source_of(&project_path, &registry).await?;
    crate::permissions::require_write_for_source(&settings, &source)?;
    undo(&source, &record).await
}

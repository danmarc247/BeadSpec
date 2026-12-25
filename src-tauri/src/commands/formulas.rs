//! Workflow templates of bd ("formulas"): the values one asks for, a preview, and the start.
use crate::bd::api::BeadsDataSource;
use crate::db::pool::ProjectRegistry;
use regex::Regex;
use serde_json::Value;
use std::collections::BTreeSet;
use std::sync::{Arc, LazyLock};
use tauri::State;

// The stand-in for bd is a shell script.
#[cfg(all(test, unix))]
#[path = "formulas_tests.rs"]
mod tests;

/// One bd call labels this many issues. Windows limits the length of a command line.
const LABEL_BATCH: usize = 200;

/// How bd finds a variable in the text of a step.
static PLACEHOLDER: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\{\{([A-Za-z_][A-Za-z0-9_]*)\}\}").unwrap());

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum FormulaVariableKind {
    Text,
    Number,
    YesNo,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct FormulaVariable {
    pub name: String,
    pub description: String,
    pub default: Option<String>,
    /// The only values allowed. Empty when any value is.
    pub choices: Vec<String>,
    /// Regular expression in the syntax of Go. It may match any part of the value.
    pub pattern: Option<String>,
    pub kind: FormulaVariableKind,
    /// bd does not start the formula without a value.
    pub required: bool,
    /// False for a name that a step uses and the formula does not explain.
    pub declared: bool,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct FormulaForm {
    pub description: String,
    /// The author recommends temporary issues ("vapor"), and starting creates permanent ones.
    pub temporary: bool,
    pub variables: Vec<FormulaVariable>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct FormulaValue {
    pub name: String,
    pub value: String,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct PlannedIssue {
    pub title: String,
    /// 0 for the issue that holds the run, 1 for its steps.
    pub depth: u32,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct FormulaPreview {
    pub issues: Vec<PlannedIssue>,
    /// What bd printed, when the issues cannot be read from it.
    pub output: Option<String>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct StartedFormula {
    /// The issue that holds the run.
    pub id: String,
    pub issues: u32,
    /// Why the new issues have no labels of the workspace.
    pub label_problem: Option<String>,
}

fn check_name(name: &str) -> Result<(), String> {
    // bd would read `--dry-run` as an option and `..` as a folder.
    let valid = name.starts_with(|c: char| c.is_alphanumeric() || c == '_')
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | '.'));
    if valid {
        return Ok(());
    }
    Err(format!("The formula name \"{name}\" cannot be used. Letters, digits, hyphens, underscores and dots are allowed, and the first character cannot be a hyphen or a dot."))
}

/// The arguments that pass the values. An empty value is left out, so that the default applies.
fn value_args(values: &[FormulaValue]) -> Result<Vec<String>, String> {
    let mut args = Vec::with_capacity(values.len() * 2);
    for FormulaValue { name, value } in values {
        if name.is_empty() || name.starts_with('-') || name.contains('=') {
            return Err(format!("The variable name \"{name}\" cannot be used."));
        }
        if !value.trim().is_empty() {
            args.extend(["--var".to_owned(), format!("{name}={value}")]);
        }
    }
    Ok(args)
}

/// The part of a failed command that explains the failure.
fn bd_message(error: &str) -> String {
    let json = error
        .find('{')
        .and_then(|start| serde_json::from_str::<Value>(error[start..].trim()).ok());
    if let Some(message) = json.as_ref().and_then(|json| json["error"].as_str()) {
        return message.to_owned();
    }
    let text = error
        .split_once("Error: ")
        .map_or(error, |(_, message)| message);
    // The hint names options of the command line.
    let text = text.split_once("\nHint: ").map_or(text, |(text, _)| text);
    text.trim().to_owned()
}

async fn run(source: &BeadsDataSource, args: &[&str]) -> Result<String, String> {
    source
        .run_cli(args)
        .await
        .map_err(|error| bd_message(&error))
}

fn text(value: &Value) -> Option<String> {
    match value {
        Value::Null | Value::Array(_) | Value::Object(_) => None,
        Value::String(text) => Some(text.clone()),
        other => Some(other.to_string()),
    }
}

/// Collects the names of the variables in all texts of the steps.
fn collect_used(value: &Value, used: &mut BTreeSet<String>) {
    match value {
        Value::String(text) => used.extend(
            PLACEHOLDER
                .captures_iter(text)
                .map(|found| found[1].to_owned()),
        ),
        Value::Array(items) => items.iter().for_each(|item| collect_used(item, used)),
        Value::Object(fields) => fields.values().for_each(|item| collect_used(item, used)),
        _ => {}
    }
}

fn form(formula: &Value) -> FormulaForm {
    // bd puts these two into the issue that holds the run.
    let mut used = BTreeSet::from(["title".to_owned(), "desc".to_owned()]);
    let mut in_steps = BTreeSet::new();
    collect_used(&formula["steps"], &mut in_steps);
    used.extend(in_steps.iter().cloned());

    let empty = serde_json::Map::new();
    let declared = formula["vars"].as_object().unwrap_or(&empty);
    let mut variables: Vec<_> = declared
        .iter()
        .map(|(name, facts)| {
            let default = text(&facts["default"]);
            FormulaVariable {
                name: name.clone(),
                description: text(&facts["description"]).unwrap_or_default(),
                required: default.is_none()
                    && (facts["required"] == Value::Bool(true) || used.contains(name)),
                default,
                choices: facts["enum"]
                    .as_array()
                    .map(|choices| choices.iter().filter_map(text).collect())
                    .unwrap_or_default(),
                pattern: text(&facts["pattern"]).filter(|pattern| !pattern.is_empty()),
                kind: match facts["type"].as_str() {
                    Some("int") => FormulaVariableKind::Number,
                    Some("bool") => FormulaVariableKind::YesNo,
                    _ => FormulaVariableKind::Text,
                },
                declared: true,
            }
        })
        .chain(
            in_steps
                .iter()
                .filter(|name| !declared.contains_key(*name))
                .map(|name| FormulaVariable {
                    name: name.clone(),
                    description: String::new(),
                    default: None,
                    choices: Vec::new(),
                    pattern: None,
                    kind: FormulaVariableKind::Text,
                    required: false,
                    declared: false,
                }),
        )
        .collect();
    variables.sort_by(|a, b| {
        (!a.required, !a.declared, &a.name).cmp(&(!b.required, !b.declared, &b.name))
    });
    FormulaForm {
        description: text(&formula["description"]).unwrap_or_default(),
        temporary: formula["phase"] == "vapor",
        variables,
    }
}

/// The variables a formula asks for. `bd formula show` leaves out those that come from
/// another formula through `extends`. `bd cook` includes them, and without `--persist` it
/// only prints.
pub async fn read(source: &BeadsDataSource, name: &str) -> Result<FormulaForm, String> {
    check_name(name)?;
    let output = run(source, &["cook", name, "--json"]).await?;
    let formula: Value = serde_json::from_str(output.trim())
        .map_err(|error| format!("bd described the formula in an unknown format: {error}"))?;
    Ok(form(&formula))
}

/// Reads "  - <title> (from <step>)" lines. A title may go on over several lines.
fn planned_issues(name: &str, output: &str) -> Option<Vec<PlannedIssue>> {
    let (_, list) = output.split_once("Dry run: would pour ")?;
    let (total, list) = list.split_once(" issues from proto ")?;
    let total: usize = total.parse().ok()?;
    let belongs = |step: &str| {
        step.strip_prefix(name)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('.'))
    };
    let mut steps: Vec<(String, String)> = Vec::new();
    let mut open: Option<String> = None;
    for line in list.lines() {
        let entry = match (open.take(), line.strip_prefix("  - ")) {
            (Some(start), _) => format!("{start}\n{line}"),
            (None, Some(entry)) => entry.to_owned(),
            (None, None) => continue,
        };
        // "Publish (from the shelf)" can be a title that goes on in the next line.
        match entry
            .strip_suffix(')')
            .and_then(|entry| entry.rsplit_once(" (from "))
            .filter(|(_, step)| belongs(step))
        {
            Some((title, step)) => steps.push((title.to_owned(), step.to_owned())),
            None => open = Some(entry),
        }
    }
    if open.is_some() || steps.len() != total {
        return None;
    }
    let ids: BTreeSet<&str> = steps.iter().map(|(_, step)| step.as_str()).collect();
    // The ID of a step starts with the ID of the step it belongs to.
    let depth = |step: &str| {
        step.match_indices('.')
            .filter(|(end, _)| ids.contains(&step[..*end]))
            .count() as u32
    };
    Some(
        steps
            .iter()
            .map(|(title, step)| PlannedIssue {
                title: title.clone(),
                depth: depth(step),
            })
            .collect(),
    )
}

fn parse_preview(name: &str, output: &str) -> FormulaPreview {
    match planned_issues(name, output) {
        Some(issues) => FormulaPreview {
            issues,
            output: None,
        },
        None => FormulaPreview {
            issues: Vec::new(),
            output: Some(output.trim().to_owned()),
        },
    }
}

/// The issues that starting the formula would create. bd checks the values and writes nothing.
pub async fn preview(
    source: &BeadsDataSource,
    name: &str,
    values: &[FormulaValue],
) -> Result<FormulaPreview, String> {
    check_name(name)?;
    let values = value_args(values)?;
    let mut args = vec!["mol", "pour", name, "--dry-run"];
    args.extend(values.iter().map(String::as_str));
    Ok(parse_preview(name, &run(source, &args).await?))
}

/// Creates the issues of a run and gives them the labels of the workspace. bd itself adds
/// none, so the list of this workspace would not show the run.
pub async fn start(
    source: &BeadsDataSource,
    name: &str,
    values: &[FormulaValue],
    labels: &[String],
) -> Result<StartedFormula, String> {
    check_name(name)?;
    let values = value_args(values)?;
    if let Some(label) = labels
        .iter()
        .find(|label| label.is_empty() || label.starts_with('-') || label.contains(','))
    {
        return Err(format!("The label \"{label}\" cannot be used."));
    }
    let mut args = vec!["mol", "pour", name, "--json"];
    args.extend(values.iter().map(String::as_str));
    let output = run(source, &args).await?;
    let result: Value = serde_json::from_str(output.trim()).unwrap_or_default();
    let mut ids: Vec<&str> = result["id_mapping"]
        .as_object()
        .into_iter()
        .flat_map(|ids| ids.values().filter_map(Value::as_str))
        .collect();
    ids.sort_unstable();
    let Some(id) = result["new_epic_id"].as_str() else {
        return Err("The answer of bd could not be read, so the outcome is uncertain.".into());
    };

    let mut label_problem = None;
    if !labels.is_empty() {
        let labels = labels.join(",");
        for ids in ids.chunks(LABEL_BATCH) {
            let mut args = vec!["label", "add"];
            args.extend(ids);
            args.extend([labels.as_str(), "--json"]);
            if let Err(error) = run(source, &args).await {
                label_problem = Some(error);
                break;
            }
        }
    }
    Ok(StartedFormula {
        id: id.to_owned(),
        issues: ids.len() as u32,
        label_problem,
    })
}

#[tauri::command]
pub async fn read_formula(
    project_path: String,
    name: String,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<FormulaForm, String> {
    read(&registry.get(&project_path).await?, &name).await
}

#[tauri::command]
pub async fn preview_formula(
    project_path: String,
    name: String,
    values: Vec<FormulaValue>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<FormulaPreview, String> {
    preview(&registry.get(&project_path).await?, &name, &values).await
}

#[tauri::command]
pub async fn start_formula(
    project_path: String,
    name: String,
    values: Vec<FormulaValue>,
    labels: Vec<String>,
    registry: State<'_, Arc<ProjectRegistry>>,
    settings: State<'_, Arc<std::sync::Mutex<crate::settings::AppSettings>>>,
) -> Result<StartedFormula, String> {
    crate::permissions::require_write_state(&settings, &project_path)?;
    let source = registry.get(&project_path).await?;
    crate::permissions::require_write_for_source(&settings, &source)?;
    start(&source, &name, &values, &labels).await
}

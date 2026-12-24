//! Creates issues from findings, one for each, unless a finding has one already.
use super::{one_line, CodeFinding, FindingIssue, FindingLevel, ScannedFinding, WebPlace};
use crate::bd::api::BeadsDataSource;
use crate::bd::snapshot::IssueSnapshot;
use crate::commands::issue_changes::{create_with_metadata, NewIssue};
use serde::Serialize;
use serde_json::json;
use specta::Type;
use std::collections::HashMap;
use tokio::sync::Mutex;

/// Findings per call, so that the progress can be shown and the import can be stopped.
pub(crate) const MAX_PER_CALL: usize = 25;
const MAX_TITLE: usize = 140;

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum FindingOutcome {
    Created {
        id: String,
    },
    /// It was imported before, perhaps in another window.
    Exists {
        id: String,
    },
    Failed {
        error: String,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
pub struct ImportedFinding {
    pub key: String,
    pub outcome: FindingOutcome,
}

/// Put the issue with each finding that has one. Deleted issues do not count.
pub(crate) fn with_issues(
    findings: Vec<CodeFinding>,
    snapshot: &IssueSnapshot,
) -> Vec<ScannedFinding> {
    let known = known(snapshot);
    findings
        .into_iter()
        .map(|finding| ScannedFinding {
            issue: known.get(finding.key.as_str()).cloned(),
            finding,
        })
        .collect()
}

fn known(snapshot: &IssueSnapshot) -> HashMap<&str, FindingIssue> {
    let rows = snapshot.rows().filter(|row| !row.is_deleted());
    rows.filter_map(|row| {
        let issue = FindingIssue {
            id: row.task.id.clone(),
            title: row.task.title.clone(),
            status: row.task.status.clone(),
        };
        Some((row.code_finding.as_deref()?, issue))
    })
    .collect()
}

/// Two windows that import at the same moment would both find no issue.
static IMPORTING: Mutex<()> = Mutex::const_new(());

pub(crate) async fn import(
    source: &BeadsDataSource,
    findings: &[CodeFinding],
    labels: &[String],
    web: Option<&WebPlace>,
) -> Result<Vec<ImportedFinding>, String> {
    if findings.len() > MAX_PER_CALL {
        return Err(format!("More than {MAX_PER_CALL} findings at once"));
    }
    let _alone = IMPORTING.lock().await;
    let snapshot = source.snapshot().await?;
    let mut known: HashMap<String, String> = known(&snapshot)
        .into_iter()
        .map(|(key, issue)| (key.to_owned(), issue.id))
        .collect();
    let mut results = Vec::new();
    for finding in findings {
        let outcome = match known.get(&finding.key) {
            Some(id) => FindingOutcome::Exists { id: id.clone() },
            None => {
                let metadata = json!({"code_finding": finding.key});
                let issue = new_issue(finding, labels, web);
                match create_with_metadata(source, &issue, &metadata).await {
                    Ok(id) => {
                        known.insert(finding.key.clone(), id.clone());
                        FindingOutcome::Created { id }
                    }
                    Err(error) => FindingOutcome::Failed { error },
                }
            }
        };
        results.push(ImportedFinding {
            key: finding.key.clone(),
            outcome,
        });
    }
    Ok(results)
}

pub(super) fn new_issue(
    finding: &CodeFinding,
    labels: &[String],
    web: Option<&WebPlace>,
) -> NewIssue {
    let is_bug = finding.level != FindingLevel::Note;
    NewIssue {
        title: title(finding),
        description: Some(description(finding, web)),
        issue_type: if is_bug { "bug" } else { "task" }.into(),
        priority: finding.priority.min(4),
        assignee: None,
        labels: labels.to_vec(),
        parent: None,
    }
}

/// The message and the file: many findings of one rule have the same message.
fn title(finding: &CodeFinding) -> String {
    let message = finding.message.lines().next().unwrap_or_default();
    let message = one_line(message, MAX_TITLE);
    let message = message.trim_end_matches('.');
    match finding
        .file
        .as_deref()
        .and_then(|file| file.rsplit('/').next())
    {
        Some(name) => format!("{message} ({name})"),
        None => message.to_owned(),
    }
}

fn description(finding: &CodeFinding, web: Option<&WebPlace>) -> String {
    let mut parts = vec![finding.message.clone()];
    if let Some(file) = &finding.file {
        let place = match finding.line {
            Some(line) => format!("{file}:{line}"),
            None => file.clone(),
        };
        let place = code(&place);
        parts.push(match web {
            Some(web) => format!("[{place}]({})", web.link(file, finding.line)),
            None => place,
        });
    }
    if let Some(line) = &finding.code {
        // A fence must be longer than any row of backticks in the code.
        let fence = "`".repeat(longest_row(line).max(2) + 1);
        parts.push(format!("{fence}\n{line}\n{fence}"));
    }
    let mut rule = format!("{}: {}", finding.tool, code(&finding.rule));
    if let Some(text) = &finding.rule_text {
        rule.push_str(&format!(", {}", text.trim_end_matches('.')));
    }
    if let Some(url) = &finding.help_url {
        rule.push_str(&format!(". [About this rule](<{url}>)"));
    }
    parts.push(rule);
    parts.join("\n\n")
}

fn longest_row(text: &str) -> usize {
    let rows = text.split(|c| c != '`').map(str::len);
    rows.max().unwrap_or(0)
}

/// As code in Markdown, whatever is in it.
fn code(text: &str) -> String {
    let marks = "`".repeat(longest_row(text) + 1);
    if marks.len() == 1 {
        format!("`{text}`")
    } else {
        format!("{marks} {text} {marks}")
    }
}

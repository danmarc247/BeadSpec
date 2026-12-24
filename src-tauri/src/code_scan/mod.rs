//! Issues from the findings of a code scan: a SARIF file that a scanner wrote earlier, or the
//! TODO and FIXME comments of the project. BeadSpec starts no scanner.
//!
//! Each finding has a key that stays the same when lines above it are added or removed. The
//! key is stored in the metadata of the issue, so a finding that has an issue is recognised
//! in the next scan and is never imported twice.
pub(crate) mod comments;
pub(crate) mod import;
pub(crate) mod sarif;
#[cfg(test)]
mod tests;

use crate::traceability::Workspace;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use specta::Type;
use std::collections::HashMap;

/// More would not be read by anybody. The number of all findings is shown.
const MAX_FINDINGS: usize = 5_000;
/// A line of code that is shown with a finding.
const MAX_LINE: usize = 300;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum FindingLevel {
    Error,
    Warning,
    Note,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
pub struct CodeFinding {
    pub key: String,
    /// The scanner, or "Comments".
    pub tool: String,
    pub rule: String,
    /// What the rule is about, in a sentence.
    pub rule_text: Option<String>,
    pub help_url: Option<String>,
    pub level: FindingLevel,
    /// 0 to 4, from the severity that the scanner gives.
    pub priority: u8,
    pub message: String,
    /// Relative to the project, with forward slashes.
    pub file: Option<String>,
    pub line: Option<u32>,
    /// The line of code.
    pub code: Option<String>,
}

/// The issue that was created from a finding.
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
pub struct FindingIssue {
    pub id: String,
    pub title: String,
    pub status: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
pub struct ScannedFinding {
    pub finding: CodeFinding,
    pub issue: Option<FindingIssue>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
pub struct CodeScan {
    /// Names of the scanners in the file.
    pub tools: Vec<String>,
    pub findings: Vec<ScannedFinding>,
    /// All findings. More than `findings` when there were too many.
    pub total: u32,
    /// Results that need no work: passed, fixed or suppressed in the code.
    pub settled: u32,
}

/// What a reader found, before keys are given.
#[derive(Debug, Default, PartialEq)]
pub(crate) struct Findings {
    pub tools: Vec<String>,
    pub found: Vec<Found>,
    /// Set when the reader stopped at a limit.
    pub total: usize,
    pub settled: usize,
}

/// A finding and what identifies it apart from its rule and file.
#[derive(Debug, PartialEq)]
pub(crate) struct Found {
    pub finding: CodeFinding,
    pub identity: String,
}

impl Findings {
    /// Give each finding its key. Equal findings in one file are numbered from top to bottom.
    pub fn with_keys(self) -> (Vec<CodeFinding>, u32) {
        let total = self.total.max(self.found.len()) as u32;
        let mut found = self.found;
        found.sort_by(|a, b| {
            let place = |found: &Found| (found.finding.file.clone(), found.finding.line);
            place(a).cmp(&place(b))
        });
        let mut seen: HashMap<String, u32> = HashMap::new();
        let findings = found
            .into_iter()
            .map(|Found { finding, identity }| {
                let file = finding.file.as_deref().unwrap_or("");
                let text = [&finding.tool, &finding.rule, file, &identity].join("\0");
                let number = seen.entry(text.clone()).or_default();
                *number += 1;
                CodeFinding {
                    key: key(&format!("{text}\0{number}")),
                    ..finding
                }
            })
            .collect();
        (findings, total)
    }
}

fn key(text: &str) -> String {
    let hash = Sha256::digest(text.as_bytes());
    hash.iter()
        .take(12)
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// One line without extra spaces, cut at `most` characters.
fn one_line(text: &str, most: usize) -> String {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.chars().count() <= most {
        return text;
    }
    let cut: String = text.chars().take(most - 1).collect();
    format!("{}…", cut.trim_end())
}

/// The address of a file on GitHub at the commit that is checked out.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct WebPlace {
    /// `https://github.com/owner/name/blob/<commit>/<folder of the project>`
    base: String,
}

impl WebPlace {
    /// `None` when the project is not on github.com or GitHub does not have the commit yet.
    pub async fn of(workspace: &Workspace) -> Option<Self> {
        let repository = crate::traceability::github_repository(workspace).await?;
        let commit = crate::traceability::pushed_commit(workspace).await?;
        let folder = crate::traceability::folder_in_repository(workspace).await?;
        Some(Self::new(&repository, &commit, &folder))
    }

    fn new(repository: &str, commit: &str, folder: &str) -> Self {
        Self {
            base: format!(
                "https://github.com/{repository}/blob/{commit}/{}",
                encode_path(folder)
            ),
        }
    }

    fn link(&self, file: &str, line: Option<u32>) -> String {
        let line = line.map(|line| format!("#L{line}")).unwrap_or_default();
        format!("{}{}{line}", self.base, encode_path(file))
    }
}

/// Parentheses would end a link in Markdown.
fn encode_path(path: &str) -> String {
    path.split('/')
        .map(|part| {
            let part = if part.is_empty() {
                String::new()
            } else {
                crate::bd::api::encode_segment(part)
            };
            part.replace('(', "%28").replace(')', "%29")
        })
        .collect::<Vec<_>>()
        .join("/")
}

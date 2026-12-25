//! Dolt remote sync status/actions and merged-orphan issue listing.
//!
//! All subprocess execution goes through the existing `BeadsDataSource::run_cli` /
//! `run_cli_with` runner in `bd::api` — zero new `Command::new` sites.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::Value;
use tauri::State;

use crate::db::pool::ProjectRegistry;
use crate::settings::AppSettings;

/// Timeout for Dolt remote sync (`bd dolt pull` / `bd dolt push`).
const DOLT_SYNC_TIMEOUT: Duration = Duration::from_secs(60);

/// Supported Dolt remote sync directions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum DoltSyncAction {
    Pull,
    Push,
}

impl DoltSyncAction {
    const fn subcommand(self) -> &'static str {
        match self {
            Self::Pull => "pull",
            Self::Push => "push",
        }
    }

    const fn label(self) -> &'static str {
        match self {
            Self::Pull => "Dolt pull",
            Self::Push => "Dolt push",
        }
    }
}

/// Current Dolt remote configuration and sync status for a connected Beads project.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct DoltSyncStatus {
    pub has_remote: bool,
    pub remote_name: Option<String>,
    pub summary: String,
    pub raw_output: String,
}

/// Outcome of running `bd dolt pull` or `bd dolt push`.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct DoltSyncResult {
    pub action: DoltSyncAction,
    pub succeeded: bool,
    pub summary: String,
    pub raw_output: String,
}

/// An open Beads issue referenced by a git commit (candidate merged orphan).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct MergedOrphan {
    pub id: String,
    pub title: String,
    pub commit_ref: Option<String>,
    pub detail: String,
}

fn no_remote_status(raw_output: String) -> DoltSyncStatus {
    DoltSyncStatus {
        has_remote: false,
        remote_name: None,
        summary: "No Dolt remote configured.".to_string(),
        raw_output,
    }
}

/// Parse the first configured remote name from `bd dolt remote list` output.
pub(crate) fn parse_dolt_remote_list(output: &str) -> Option<String> {
    let trimmed = output.trim();
    if trimmed.is_empty() {
        return None;
    }

    // Handle JSON output if a future `bd` version emits JSON by default.
    if trimmed.starts_with('[') || trimmed.starts_with('{') {
        if let Ok(value) = serde_json::from_str::<Value>(trimmed) {
            let items = value
                .as_array()
                .or_else(|| value.get("remotes").and_then(Value::as_array));
            if let Some(items) = items {
                for item in items {
                    if let Some(name) = item.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                        return Some(name.to_string());
                    }
                    if let Some(name) = item
                        .get("name")
                        .and_then(Value::as_str)
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                    {
                        return Some(name.to_string());
                    }
                }
                return None;
            }
        }
    }

    for raw_line in trimmed.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        let lower = line.to_ascii_lowercase();
        if lower.contains("no remote")
            || lower == "(none)"
            || lower == "none"
            || lower.starts_with("remotes:")
            || lower.starts_with("configured remotes")
            || lower.starts_with("name ")
            || lower.starts_with("name\t")
            || line
                .chars()
                .all(|c| c == '-' || c == '=' || c.is_whitespace())
        {
            continue;
        }
        let cleaned = line.trim_start_matches(['*', '-', '•']).trim_start();
        let token = cleaned
            .split(|c: char| c.is_whitespace() || c == ':' || c == '(')
            .find(|part| !part.is_empty())?;
        if is_valid_remote_name(token) {
            return Some(token.to_string());
        }
    }

    None
}

fn is_valid_remote_name(token: &str) -> bool {
    !token.is_empty()
        && !token.eq_ignore_ascii_case("error")
        && !token.eq_ignore_ascii_case("warning")
        && !token.eq_ignore_ascii_case("usage")
        && token
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
}

/// Build a concise human-readable summary from `bd dolt status` output.
pub(crate) fn parse_dolt_status_summary(status_output: &str, remote_name: &str) -> String {
    let lines: Vec<&str> = status_output
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect();
    if lines.is_empty() {
        return format!("Remote {remote_name} configured.");
    }

    let joined_lower = lines.join(" ").to_ascii_lowercase();
    if joined_lower.contains("nothing to commit") || joined_lower.contains("working tree clean") {
        if let Some(branch_line) = lines
            .iter()
            .find(|l| l.to_ascii_lowercase().starts_with("on branch "))
        {
            return format!("{branch_line} — clean (remote: {remote_name}).");
        }
        return format!("Working tree clean (remote: {remote_name}).");
    }

    // Surface ahead/behind or the first informative status line.
    if let Some(sync_line) = lines.iter().find(|l| {
        let lower = l.to_ascii_lowercase();
        lower.contains("ahead")
            || lower.contains("behind")
            || lower.contains("diverged")
            || lower.contains("up to date")
    }) {
        return (*sync_line).to_string();
    }

    lines[0].to_string()
}

fn summarize_sync_result(action: DoltSyncAction, succeeded: bool, output: &str) -> String {
    let first_line = output
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or("");
    if succeeded {
        if first_line.is_empty() {
            format!("{} completed.", action.label())
        } else {
            first_line.to_string()
        }
    } else if first_line.is_empty() {
        format!("{} failed.", action.label())
    } else {
        first_line.to_string()
    }
}

fn is_unsupported_error(err: &str) -> bool {
    let lower = err.to_ascii_lowercase();
    lower.contains("not supported by the http backend")
        || lower.contains(".unsupported")
        || lower.contains("\"reason\":\"unimplemented\"")
        || lower.contains("\"reason\": \"unimplemented\"")
}

/// Parse `bd orphans --json` output into structured `MergedOrphan` items.
/// Returns `None` if the text is not valid JSON in a recognized shape.
pub(crate) fn parse_orphans_json(output: &str) -> Option<Vec<MergedOrphan>> {
    let trimmed = output.trim();
    if trimmed.is_empty() {
        return Some(Vec::new());
    }
    let value: Value = serde_json::from_str(trimmed).ok()?;
    if value.is_null() {
        return Some(Vec::new());
    }
    let rows = value
        .as_array()
        .or_else(|| value.get("orphans").and_then(Value::as_array))
        .or_else(|| value.get("results").and_then(Value::as_array))?;

    let mut orphans = Vec::new();
    for row in rows {
        let obj = row.as_object()?;
        let id = first_non_empty_str(obj, &["issue_id", "id"])?.to_string();
        let title = first_non_empty_str(obj, &["title"])
            .unwrap_or(&id)
            .to_string();
        let commit_ref = first_non_empty_str(
            obj,
            &["latest_commit", "commit_ref", "commit_hash", "commit"],
        )
        .map(str::to_string);
        let detail = first_non_empty_str(
            obj,
            &[
                "latest_commit_message",
                "commit_message",
                "detail",
                "reason",
            ],
        )
        .unwrap_or("")
        .to_string();
        orphans.push(MergedOrphan {
            id,
            title,
            commit_ref,
            detail,
        });
    }
    Some(orphans)
}

fn first_non_empty_str<'a>(
    obj: &'a serde_json::Map<String, Value>,
    keys: &[&str],
) -> Option<&'a str> {
    keys.iter()
        .find_map(|key| obj.get(*key).and_then(Value::as_str))
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

/// Fallback line parser for plain-text `bd orphans` output.
pub(crate) fn parse_orphans_text(output: &str) -> Vec<MergedOrphan> {
    let mut orphans = Vec::new();
    for raw_line in output.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        let lower = line.to_ascii_lowercase();
        if lower.starts_with("no orphan")
            || lower.starts_with("orphan")
            || lower.starts_with("found ")
            || lower.starts_with("tip:")
            || lower.starts_with("run ")
            || line
                .chars()
                .all(|c| c == '-' || c == '=' || c.is_whitespace())
        {
            continue;
        }

        // Strip optional list bullet or numbering (`- `, `* `, `1. `).
        let stripped = strip_list_prefix(line);
        let Some((id_token, rest)) = split_leading_issue_id(stripped) else {
            continue;
        };

        let rest = rest.trim_start_matches([':', '-', '—', '–', ' ', '\t']);
        let (title, commit_ref, detail) = split_title_and_commit(rest, id_token);
        orphans.push(MergedOrphan {
            id: id_token.to_string(),
            title,
            commit_ref,
            detail,
        });
    }
    orphans
}

fn strip_list_prefix(line: &str) -> &str {
    let trimmed = line.trim_start_matches(['-', '*', '•']).trim_start();
    if let Some((digits, after)) = trimmed.split_once('.') {
        if !digits.is_empty() && digits.chars().all(|c| c.is_ascii_digit()) {
            return after.trim_start();
        }
    }
    trimmed
}

fn split_leading_issue_id(line: &str) -> Option<(&str, &str)> {
    let end = line
        .find(|c: char| c.is_whitespace() || c == ':')
        .unwrap_or(line.len());
    let token = &line[..end];
    if looks_like_issue_id(token) {
        Some((token, &line[end..]))
    } else {
        None
    }
}

fn looks_like_issue_id(token: &str) -> bool {
    let Some((prefix, suffix)) = token.rsplit_once('-') else {
        return false;
    };
    !prefix.is_empty()
        && !suffix.is_empty()
        && prefix
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
        && suffix
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.')
        && suffix.chars().any(|c| c.is_ascii_alphanumeric())
}

fn split_title_and_commit(rest: &str, fallback_title: &str) -> (String, Option<String>, String) {
    let trimmed = rest.trim();
    if trimmed.is_empty() {
        return (fallback_title.to_string(), None, String::new());
    }

    // Check trailing `(commit: message)` or `(commit)` or `[commit]`.
    if let Some(open) = trimmed.rfind('(') {
        if trimmed.ends_with(')') && open > 0 {
            let inside = trimmed[open + 1..trimmed.len() - 1].trim();
            let title = trimmed[..open].trim();
            if let Some((commit, detail)) = parse_commit_paren(inside) {
                return (
                    if title.is_empty() {
                        fallback_title.to_string()
                    } else {
                        title.to_string()
                    },
                    Some(commit),
                    detail,
                );
            }
        }
    }
    if let Some(open) = trimmed.rfind('[') {
        if trimmed.ends_with(']') && open > 0 {
            let inside = trimmed[open + 1..trimmed.len() - 1].trim();
            let title = trimmed[..open].trim();
            if is_commit_hash(inside) {
                return (
                    if title.is_empty() {
                        fallback_title.to_string()
                    } else {
                        title.to_string()
                    },
                    Some(inside.to_string()),
                    String::new(),
                );
            }
        }
    }

    (trimmed.to_string(), None, String::new())
}

fn parse_commit_paren(inside: &str) -> Option<(String, String)> {
    let cleaned = inside
        .strip_prefix("commit ")
        .or_else(|| inside.strip_prefix("commit:"))
        .unwrap_or(inside)
        .trim();
    let end = cleaned
        .find(|c: char| c.is_whitespace() || c == ':' || c == '-')
        .unwrap_or(cleaned.len());
    let candidate = &cleaned[..end];
    if !is_commit_hash(candidate) {
        return None;
    }
    let detail = cleaned[end..]
        .trim_start_matches([':', '-', ' '])
        .trim()
        .to_string();
    Some((candidate.to_string(), detail))
}

fn is_commit_hash(token: &str) -> bool {
    (7..=40).contains(&token.len()) && token.chars().all(|c| c.is_ascii_hexdigit())
}

// ── Tauri commands ────────────────────────────────────────────────────────────

/// Inspect Dolt remote configuration and status for a connected project.
/// Gracefully returns `has_remote: false` when no Dolt remote is configured or `bd` does not support Dolt.
#[tauri::command]
pub async fn get_dolt_sync_status(
    project_path: String,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<DoltSyncStatus, String> {
    let Ok(source) = registry.get(&project_path).await else {
        return Ok(no_remote_status(String::new()));
    };

    let remote_output = match source.run_cli(&["dolt", "remote", "list"]).await {
        Ok(output) => output,
        Err(err) => return Ok(no_remote_status(err)),
    };

    let Some(remote_name) = parse_dolt_remote_list(&remote_output) else {
        return Ok(no_remote_status(remote_output.trim().to_string()));
    };

    match source.run_cli(&["dolt", "status"]).await {
        Ok(status_output) => {
            let summary = parse_dolt_status_summary(&status_output, &remote_name);
            Ok(DoltSyncStatus {
                has_remote: true,
                remote_name: Some(remote_name),
                summary,
                raw_output: status_output.trim().to_string(),
            })
        }
        Err(err) => Ok(DoltSyncStatus {
            has_remote: true,
            remote_name: Some(remote_name.clone()),
            summary: format!("Remote {remote_name} configured (status unavailable)."),
            raw_output: err,
        }),
    }
}

/// Run `bd dolt pull` or `bd dolt push` for a connected project.
/// Enforces project write permission (`require_write_state` and joined-server check).
#[tauri::command]
pub async fn run_dolt_sync(
    project_path: String,
    action: DoltSyncAction,
    registry: State<'_, Arc<ProjectRegistry>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<DoltSyncResult, String> {
    crate::permissions::require_write_state(&settings, &project_path)?;
    let source = registry.get(&project_path).await.map_err(|_| {
        format!("project_not_connected: '{project_path}' — call connect_project first")
    })?;
    crate::permissions::require_write_for_source(&settings, &source)?;

    match source
        .run_cli_with(&["dolt", action.subcommand()], None, DOLT_SYNC_TIMEOUT)
        .await
    {
        Ok(output) => Ok(DoltSyncResult {
            action,
            succeeded: true,
            summary: summarize_sync_result(action, true, &output),
            raw_output: output.trim().to_string(),
        }),
        Err(err) => Ok(DoltSyncResult {
            action,
            succeeded: false,
            summary: summarize_sync_result(action, false, &err),
            raw_output: err,
        }),
    }
}

/// List open Beads issues mentioned in git commits (`bd orphans --json`, falling back to text `bd orphans`).
#[tauri::command]
pub async fn list_merged_orphans(
    project_path: String,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<Vec<MergedOrphan>, String> {
    let source = registry.get(&project_path).await.map_err(|_| {
        format!("project_not_connected: '{project_path}' — call connect_project first")
    })?;

    match source.run_cli(&["orphans", "--json"]).await {
        Ok(output) => {
            if let Some(orphans) = parse_orphans_json(&output) {
                return Ok(orphans);
            }
            Ok(parse_orphans_text(&output))
        }
        Err(err) => {
            if is_unsupported_error(&err) {
                return Ok(Vec::new());
            }
            match source.run_cli(&["orphans"]).await {
                Ok(text) => Ok(parse_orphans_text(&text)),
                Err(_) => Err(err),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_dolt_remote_list_formats_and_empty_states() {
        assert_eq!(parse_dolt_remote_list(""), None);
        assert_eq!(parse_dolt_remote_list("No remotes configured\n"), None);
        assert_eq!(parse_dolt_remote_list("(none)\n"), None);
        assert_eq!(
            parse_dolt_remote_list("origin https://doltremoteapi.dolthub.com/org/repo\n"),
            Some("origin".to_string())
        );
        assert_eq!(
            parse_dolt_remote_list("Remotes:\n  * upstream\tdolthub://org/db\n"),
            Some("upstream".to_string())
        );
        assert_eq!(
            parse_dolt_remote_list(r#"[{"name":"origin","url":"https://example.com/db"}]"#),
            Some("origin".to_string())
        );
        assert_eq!(parse_dolt_remote_list("[]"), None);
    }

    #[test]
    fn parses_dolt_status_summary() {
        assert_eq!(
            parse_dolt_status_summary(
                "On branch main\nnothing to commit, working tree clean\n",
                "origin"
            ),
            "On branch main — clean (remote: origin)."
        );
        assert_eq!(
            parse_dolt_status_summary(
                "On branch main\nYour branch is ahead of 'origin/main' by 2 commits.\n",
                "origin"
            ),
            "Your branch is ahead of 'origin/main' by 2 commits."
        );
        assert_eq!(
            parse_dolt_status_summary("", "origin"),
            "Remote origin configured."
        );
    }

    #[test]
    fn parses_orphans_json_shapes() {
        assert_eq!(parse_orphans_json("null"), Some(vec![]));
        assert_eq!(parse_orphans_json("[]"), Some(vec![]));
        let sample = r#"[
            {
                "issue_id": "harbor-k4p",
                "title": "Read wind data",
                "status": "open",
                "latest_commit": "4c1f0aa",
                "latest_commit_message": "Read wind data from harbor office (harbor-k4p)"
            },
            {
                "id": "BEADSPEC-12",
                "title": "Fix sync indicator",
                "commit": "abcdef1234",
                "detail": "Merged PR #99"
            }
        ]"#;
        assert_eq!(
            parse_orphans_json(sample),
            Some(vec![
                MergedOrphan {
                    id: "harbor-k4p".to_string(),
                    title: "Read wind data".to_string(),
                    commit_ref: Some("4c1f0aa".to_string()),
                    detail: "Read wind data from harbor office (harbor-k4p)".to_string(),
                },
                MergedOrphan {
                    id: "BEADSPEC-12".to_string(),
                    title: "Fix sync indicator".to_string(),
                    commit_ref: Some("abcdef1234".to_string()),
                    detail: "Merged PR #99".to_string(),
                },
            ])
        );
        assert_eq!(parse_orphans_json("not json"), None);
    }

    #[test]
    fn parses_orphans_text_fallback() {
        let output = "\
Orphaned issues (mentioned in git commits, still open):
-------------------------------------------------------
- harbor-k4p: Read wind data (4c1f0aa: merge wind parser)
2. BEADSPEC-42  Add Dolt sync indicator [deadbeef]
harbor-9x1 - Cleanup old cache (commit 1234567)
No orphan issues found
";
        assert_eq!(
            parse_orphans_text(output),
            vec![
                MergedOrphan {
                    id: "harbor-k4p".to_string(),
                    title: "Read wind data".to_string(),
                    commit_ref: Some("4c1f0aa".to_string()),
                    detail: "merge wind parser".to_string(),
                },
                MergedOrphan {
                    id: "BEADSPEC-42".to_string(),
                    title: "Add Dolt sync indicator".to_string(),
                    commit_ref: Some("deadbeef".to_string()),
                    detail: String::new(),
                },
                MergedOrphan {
                    id: "harbor-9x1".to_string(),
                    title: "Cleanup old cache".to_string(),
                    commit_ref: Some("1234567".to_string()),
                    detail: String::new(),
                },
            ]
        );
        assert_eq!(parse_orphans_text("No orphan issues found.\n"), vec![]);
    }
}

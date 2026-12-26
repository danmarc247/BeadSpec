//! Confirmed two-way issue tracker sync via `bd <tracker> sync`.
//!
//! Runs `bd <kind> sync --dry-run` for preview and `bd <kind> sync` after explicit user
//! confirmation, always through the managed `bd::runner` subprocess helper.

use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use specta::Type;

use super::TrackerKind;
use crate::bd::runner::{find_bd, spawn_managed};

const PREVIEW_TIMEOUT: Duration = Duration::from_secs(30);
const SYNC_TIMEOUT: Duration = Duration::from_secs(60);

/// Direction for a `bd <tracker> sync` operation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum TrackerSyncDirection {
    Pull,
    Push,
    Both,
}

impl TrackerSyncDirection {
    /// CLI flag for this direction, or `None` for two-way sync. The trackers of `bd` differ:
    /// `bd linear` and `bd jira` know `--pull`, `bd github` and `bd gitlab` only `--pull-only`.
    pub fn flag(self, kind: TrackerKind) -> Option<&'static str> {
        let short = matches!(kind, TrackerKind::Linear | TrackerKind::Jira);
        match (self, short) {
            (Self::Pull, true) => Some("--pull"),
            (Self::Pull, false) => Some("--pull-only"),
            (Self::Push, true) => Some("--push"),
            (Self::Push, false) => Some("--push-only"),
            (Self::Both, _) => None,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Pull => "Pull",
            Self::Push => "Push",
            Self::Both => "Two-way sync",
        }
    }
}

/// What a dry run says about the state of both sides.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum TrackerSyncState {
    /// There is something to create or update, or a conflict.
    Changes,
    /// `bd` did a dry run and named no change.
    InSync,
    /// The output has lines that BeadSpec+ does not know, or does not say that this was a dry run.
    Unknown,
}

/// Parsed preview returned by `bd <kind> sync --dry-run`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct TrackerSyncPreview {
    pub direction: TrackerSyncDirection,
    pub command_preview: String,
    pub to_create: Vec<String>,
    pub to_update: Vec<String>,
    pub conflicts: Vec<String>,
    /// Lines that BeadSpec+ does not know. They may name more changes.
    pub not_understood: Vec<String>,
    pub raw_output: String,
    pub state: TrackerSyncState,
}

/// Outcome returned by `bd <kind> sync`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct TrackerSyncResult {
    pub direction: TrackerSyncDirection,
    pub command_preview: String,
    pub succeeded: bool,
    pub summary: String,
    pub raw_output: String,
}

/// Subcommand name `bd` uses for each issue tracker.
pub fn tracker_subcommand(kind: TrackerKind) -> &'static str {
    match kind {
        TrackerKind::Linear => "linear",
        TrackerKind::Jira => "jira",
        TrackerKind::Github => "github",
        TrackerKind::Gitlab => "gitlab",
    }
}

/// Build the `bd` CLI arguments for a tracker sync or dry-run preview.
pub fn build_sync_args(
    kind: TrackerKind,
    direction: TrackerSyncDirection,
    dry_run: bool,
) -> Vec<&'static str> {
    let mut args = vec![tracker_subcommand(kind), "sync"];
    if let Some(flag) = direction.flag(kind) {
        args.push(flag);
    }
    if dry_run {
        args.push("--dry-run");
    }
    args
}

/// Format the exact `bd` command shown to the user.
pub fn format_command_preview(args: &[&str]) -> String {
    format!("bd {}", args.join(" "))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Section {
    None,
    Create,
    Update,
    Conflict,
}

/// Parse stdout from `bd <kind> sync --dry-run` into creates, updates, and conflicts
/// while preserving the verbatim `raw_output`.
pub fn parse_dry_run_output(
    direction: TrackerSyncDirection,
    command_preview: String,
    raw_output: String,
) -> TrackerSyncPreview {
    let mut to_create = Vec::new();
    let mut to_update = Vec::new();
    let mut conflicts = Vec::new();
    let mut not_understood = Vec::new();
    let mut framed = false;
    let mut section = Section::None;

    for raw_line in raw_output.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            section = Section::None;
            continue;
        }

        // `bd` 1.4 names each change as "[dry-run] Would …: <title>". The title is free
        // text, so nothing after the verb may decide what the line means.
        if let Some(change) = strip_prefix_ignore_case(trimmed, "[dry-run]") {
            let lower = change.to_ascii_lowercase();
            if lower.starts_with("would create") || lower.starts_with("would import") {
                to_create.push(change.to_string());
            } else if lower.starts_with("would ") {
                to_update.push(change.to_string());
            } else {
                not_understood.push(change.to_string());
            }
            continue;
        }

        let lower = trimmed.to_ascii_lowercase();
        if is_frame_of_dry_run(&lower) {
            framed = true;
            continue;
        }

        // Detect section headers (e.g. "To create:", "Updates:", "Conflicts:")
        if trimmed.ends_with(':') {
            if lower.contains("conflict") {
                section = Section::Conflict;
                continue;
            }
            if lower.contains("create") || lower.contains("import") || lower.contains("new") {
                section = Section::Create;
                continue;
            }
            if lower.contains("update") || lower.contains("modif") || lower.contains("change") {
                section = Section::Update;
                continue;
            }
        }

        // Classify individual lines by explicit keywords / prefixes first.
        if lower.starts_with("conflict")
            || lower.starts_with("[conflict]")
            || trimmed.starts_with('!')
            || (trimmed.starts_with('⚠') && lower.contains("conflict"))
        {
            conflicts.push(clean_entry(trimmed));
        } else if lower.starts_with("would create")
            || lower.starts_with("create ")
            || lower.starts_with("create:")
            || lower.starts_with("creating ")
            || lower.starts_with("[create]")
            || lower.starts_with("import ")
            || lower.starts_with("would import")
            || trimmed.starts_with("+ ")
        {
            to_create.push(clean_entry(trimmed));
        } else if lower.starts_with("would ")
            || lower.starts_with("update ")
            || lower.starts_with("update:")
            || lower.starts_with("updating ")
            || lower.starts_with("[update]")
            || trimmed.starts_with("~ ")
        {
            to_update.push(clean_entry(trimmed));
        } else {
            // Fall back to the active section for bullet/indented items.
            match section {
                Section::Create => to_create.push(clean_entry(trimmed)),
                Section::Update => to_update.push(clean_entry(trimmed)),
                Section::Conflict => conflicts.push(clean_entry(trimmed)),
                Section::None => not_understood.push(trimmed.to_string()),
            }
        }
    }

    let state = if !to_create.is_empty() || !to_update.is_empty() || !conflicts.is_empty() {
        TrackerSyncState::Changes
    } else if framed && not_understood.is_empty() {
        TrackerSyncState::InSync
    } else {
        TrackerSyncState::Unknown
    };
    TrackerSyncPreview {
        direction,
        command_preview,
        to_create,
        to_update,
        conflicts,
        not_understood,
        raw_output,
        state,
    }
}

/// The lines around the changes, such as "Dry run mode - no changes will be made",
/// "Run without --dry-run to apply changes" and "✓ Dry run complete (no changes made)".
fn is_frame_of_dry_run(lower: &str) -> bool {
    let text = lower.trim_start_matches(['✓', '→', ' ']);
    [
        "dry run",
        "dry-run",
        "run without --dry-run",
        "no changes",
        "nothing to sync",
        "already up to date",
        "up-to-date",
        "everything up-to-date",
    ]
    .iter()
    .any(|known| text.starts_with(known))
}

fn strip_prefix_ignore_case<'a>(line: &'a str, prefix: &str) -> Option<&'a str> {
    let (start, rest) = line.split_at_checked(prefix.len())?;
    start.eq_ignore_ascii_case(prefix).then(|| rest.trim())
}

fn clean_entry(line: &str) -> String {
    let stripped = line
        .strip_prefix("- ")
        .or_else(|| line.strip_prefix("* "))
        .or_else(|| line.strip_prefix("• "))
        .unwrap_or(line);
    stripped.trim().to_string()
}

/// Build a concise human-readable summary for a completed sync run.
pub fn summarize_sync_result(
    kind: TrackerKind,
    direction: TrackerSyncDirection,
    succeeded: bool,
    raw_output: &str,
) -> String {
    let first_non_empty = raw_output
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty());
    if succeeded {
        match first_non_empty {
            Some(line) => line.to_string(),
            None => format!("{} with {} completed.", direction.label(), kind.name()),
        }
    } else {
        match first_non_empty {
            Some(line) => format!("{} with {} failed: {line}", direction.label(), kind.name()),
            None => format!("{} with {} failed.", direction.label(), kind.name()),
        }
    }
}

fn combine_output(stdout: &[u8], stderr: &[u8]) -> String {
    let out = String::from_utf8_lossy(stdout).trim().to_string();
    let err = String::from_utf8_lossy(stderr).trim().to_string();
    match (out.is_empty(), err.is_empty()) {
        (false, true) => out,
        (true, false) => err,
        (false, false) => format!("{out}\n{err}"),
        (true, true) => String::new(),
    }
}

/// Execute `bd <kind> sync --dry-run` for the given project and parse the preview.
pub async fn run_preview(
    project_path: &str,
    bd_override: &str,
    kind: TrackerKind,
    direction: TrackerSyncDirection,
) -> Result<TrackerSyncPreview, String> {
    let bd_path = find_bd(bd_override).ok_or_else(|| {
        "bd CLI not found — install Beads or set its path in Settings.".to_string()
    })?;
    let cwd = Path::new(project_path);
    if !cwd.is_dir() {
        return Err(format!(
            "Project directory is not accessible locally: {project_path}"
        ));
    }

    let args = build_sync_args(kind, direction, true);
    let command_preview = format_command_preview(&args);
    let bd_str = bd_path.to_string_lossy();
    let output = spawn_managed(&bd_str, &args, cwd, PREVIEW_TIMEOUT, &[])
        .await
        .map_err(|err| format!("Failed to run `{command_preview}`: {err}"))?;

    let raw_output = combine_output(&output.stdout, &output.stderr);
    if output.exit_code != Some(0) {
        let detail = if raw_output.is_empty() {
            format!("exit code {:?}", output.exit_code)
        } else {
            raw_output
        };
        return Err(format!("`{command_preview}` failed: {detail}"));
    }

    Ok(parse_dry_run_output(direction, command_preview, raw_output))
}

/// Execute `bd <kind> sync` for the given project after explicit user confirmation.
pub async fn run_sync(
    project_path: &str,
    bd_override: &str,
    kind: TrackerKind,
    direction: TrackerSyncDirection,
) -> Result<TrackerSyncResult, String> {
    let bd_path = find_bd(bd_override).ok_or_else(|| {
        "bd CLI not found — install Beads or set its path in Settings.".to_string()
    })?;
    let cwd = Path::new(project_path);
    if !cwd.is_dir() {
        return Err(format!(
            "Project directory is not accessible locally: {project_path}"
        ));
    }

    let args = build_sync_args(kind, direction, false);
    let command_preview = format_command_preview(&args);
    let bd_str = bd_path.to_string_lossy();
    let output = spawn_managed(&bd_str, &args, cwd, SYNC_TIMEOUT, &[])
        .await
        .map_err(|err| format!("Failed to run `{command_preview}`: {err}"))?;

    let raw_output = combine_output(&output.stdout, &output.stderr);
    let succeeded = output.exit_code == Some(0);
    let summary = summarize_sync_result(kind, direction, succeeded, &raw_output);

    Ok(TrackerSyncResult {
        direction,
        command_preview,
        succeeded,
        summary,
        raw_output,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_cli_args_for_every_kind_and_direction() {
        assert_eq!(
            build_sync_args(TrackerKind::Linear, TrackerSyncDirection::Pull, true),
            vec!["linear", "sync", "--pull", "--dry-run"]
        );
        assert_eq!(
            build_sync_args(TrackerKind::Jira, TrackerSyncDirection::Push, true),
            vec!["jira", "sync", "--push", "--dry-run"]
        );
        assert_eq!(
            build_sync_args(TrackerKind::Github, TrackerSyncDirection::Both, true),
            vec!["github", "sync", "--dry-run"]
        );
        assert_eq!(
            build_sync_args(TrackerKind::Gitlab, TrackerSyncDirection::Both, false),
            vec!["gitlab", "sync"]
        );
        assert_eq!(
            build_sync_args(TrackerKind::Github, TrackerSyncDirection::Pull, false),
            vec!["github", "sync", "--pull-only"]
        );
        assert_eq!(
            build_sync_args(TrackerKind::Gitlab, TrackerSyncDirection::Push, true),
            vec!["gitlab", "sync", "--push-only", "--dry-run"]
        );
        assert_eq!(
            format_command_preview(&build_sync_args(
                TrackerKind::Linear,
                TrackerSyncDirection::Push,
                true,
            )),
            "bd linear sync --push --dry-run"
        );
    }

    #[test]
    fn parses_prefixed_creates_updates_and_conflicts() {
        let raw = "\
Dry run: no changes will be written
+ HAR-12: Add retry backoff
Would create HAR-15: Support offline cache
~ HAR-4: Status open -> in_progress
Would update HAR-7: Priority P2 -> P1
CONFLICT: HAR-9 modified both locally and in Linear
⚠ HAR-11: Title diverged (conflict)
";
        let preview = parse_dry_run_output(
            TrackerSyncDirection::Both,
            "bd linear sync --dry-run".into(),
            raw.into(),
        );
        assert_eq!(preview.direction, TrackerSyncDirection::Both);
        assert_eq!(preview.command_preview, "bd linear sync --dry-run");
        assert_eq!(
            preview.to_create,
            vec![
                "+ HAR-12: Add retry backoff",
                "Would create HAR-15: Support offline cache",
            ]
        );
        assert_eq!(
            preview.to_update,
            vec![
                "~ HAR-4: Status open -> in_progress",
                "Would update HAR-7: Priority P2 -> P1",
            ]
        );
        assert_eq!(
            preview.conflicts,
            vec![
                "CONFLICT: HAR-9 modified both locally and in Linear",
                "⚠ HAR-11: Title diverged (conflict)",
            ]
        );
        assert_eq!(preview.state, TrackerSyncState::Changes);
        assert_eq!(preview.raw_output, raw);
    }

    #[test]
    fn parses_sectioned_dry_run_output() {
        let raw = "\
To create:
  - #42 Fix login redirect
  - #43 Document sync flags

To update:
  * #18 Update assignee to Maya

Conflicts:
  - #21 Status differs on both sides
";
        let preview = parse_dry_run_output(
            TrackerSyncDirection::Pull,
            "bd github sync --pull-only --dry-run".into(),
            raw.into(),
        );
        assert_eq!(
            preview.to_create,
            vec!["#42 Fix login redirect", "#43 Document sync flags"]
        );
        assert_eq!(preview.to_update, vec!["#18 Update assignee to Maya"]);
        assert_eq!(preview.conflicts, vec!["#21 Status differs on both sides"]);
        assert_eq!(preview.state, TrackerSyncState::Changes);
    }

    fn parsed(raw: &str) -> TrackerSyncPreview {
        parse_dry_run_output(
            TrackerSyncDirection::Both,
            "bd jira sync --dry-run".into(),
            raw.into(),
        )
    }

    /// The outputs in this test and the next were printed by bd 1.4.2 with a tracker on this computer.
    #[test]
    fn reads_the_changes_that_bd_prints() {
        let gitlab = parsed(
            "Dry run mode - no changes will be made\n\n  [dry-run] Would import: 7 - Fix the crane\n  [dry-run] Would create in GitLab: Local bead one\n\nRun without --dry-run to apply changes\n",
        );
        assert_eq!(
            gitlab.to_create,
            [
                "Would import: 7 - Fix the crane",
                "Would create in GitLab: Local bead one"
            ]
        );
        assert_eq!(gitlab.state, TrackerSyncState::Changes);
        assert!(gitlab.not_understood.is_empty());

        // A title is no conflict and no headline.
        let jira = parsed(
            "  [dry-run] Would import: HAR-7 - Fix merge conflict view:\n  [dry-run] Would update in Jira: No changes since May\n\n✓ Dry run complete (no changes made)\n",
        );
        assert_eq!(
            jira.to_create,
            ["Would import: HAR-7 - Fix merge conflict view:"]
        );
        assert_eq!(
            jira.to_update,
            ["Would update in Jira: No changes since May"]
        );
        assert!(jira.conflicts.is_empty() && jira.not_understood.is_empty());
    }

    #[test]
    fn says_in_sync_only_when_bd_did_a_dry_run_without_a_change() {
        for raw in [
            "Dry run mode - no changes will be made\n\n\nRun without --dry-run to apply changes\n",
            "\n✓ Dry run complete (no changes made)\n",
            "Dry run complete.\nNo changes detected.\n",
            "Already up to date.\n",
        ] {
            let preview = parsed(raw);
            assert_eq!(preview.state, TrackerSyncState::InSync, "raw={raw:?}");
            assert_eq!(preview.raw_output, raw);
        }
    }

    #[test]
    fn output_that_is_not_understood_is_unknown() {
        for raw in ["", "   \n\n  ", "3 issues differ\n"] {
            assert_eq!(parsed(raw).state, TrackerSyncState::Unknown, "raw={raw:?}");
        }
        let odd = parsed(
            "Warning: GitLab dependency link sync skipped\n[dry-run] 2 more items\n✓ Dry run complete (no changes made)",
        );
        assert_eq!(odd.state, TrackerSyncState::Unknown);
        assert_eq!(
            odd.not_understood,
            [
                "Warning: GitLab dependency link sync skipped",
                "2 more items"
            ]
        );
    }

    #[test]
    fn summarizes_sync_results() {
        assert_eq!(
            summarize_sync_result(
                TrackerKind::Github,
                TrackerSyncDirection::Pull,
                true,
                "Synced 3 issues from GitHub\nDone."
            ),
            "Synced 3 issues from GitHub"
        );
        assert_eq!(
            summarize_sync_result(TrackerKind::Linear, TrackerSyncDirection::Both, true, ""),
            "Two-way sync with Linear completed."
        );
        assert_eq!(
            summarize_sync_result(
                TrackerKind::Jira,
                TrackerSyncDirection::Push,
                false,
                "401 Unauthorized"
            ),
            "Push with Jira failed: 401 Unauthorized"
        );
    }
}

//! Normalized event protocol, run configuration, and notes/draft block extraction
//! for BeadSpec+ agent runs.

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Tauri event name emitted for every normalized agent run event.
pub const AGENT_RUN_EVENT: &str = "agent-run-event";

/// Maximum accepted size of an embedded `beadspec-notes` or `beadspec-draft` block (256 KiB).
pub const MAX_BLOCK_BYTES: usize = 256 * 1024;
/// Maximum items accepted from a single `beadspec-notes` block.
pub const MAX_NOTES_ITEMS: usize = 200;
/// Maximum characters kept for a note or decision title.
pub const MAX_TITLE_CHARS: usize = 300;

/// Workflow stage an agent run operates in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AgentRunMode {
    Explore,
    Draft,
    Build,
}

/// Rust-enforced permission policy for an agent run.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum PermissionMode {
    /// Agent may read files inside the workspace; all writes and commands are denied.
    PlanOnly,
    /// Agent may read files and run safe read-only checks; writes and other commands ask first.
    AskBeforeWrite,
    /// Agent may write non-sensitive files inside the workspace; sensitive paths and non-safe commands still ask.
    WorkspaceWrite,
}

/// Driver backing an agent run. Only the ones in [`AgentDriverKind::WORKING`] can start;
/// the other names stay readable in the logs of runs from older versions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AgentDriverKind {
    /// The built-in practice agent. It follows a script and calls no model.
    Fake,
    Claude,
    Codex,
    Acp,
    Custom,
}

impl AgentDriverKind {
    /// The drivers that can start a run. The frontend gets this list as `WORKING_AGENT_DRIVERS`.
    pub const WORKING: &'static [Self] = &[Self::Fake];

    pub fn name(self) -> &'static str {
        match self {
            Self::Fake => "the practice agent",
            Self::Claude => "Claude Code",
            Self::Codex => "Codex",
            Self::Acp => "ACP agents",
            Self::Custom => "your own agent command",
        }
    }
}

/// Hard safety limits enforced by the Rust run engine.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct RunLimits {
    /// Maximum wall-clock duration in seconds before the run is terminated.
    pub max_duration_secs: u32,
    /// Maximum estimated USD cost before the run is terminated.
    pub max_cost_usd_estimate: f64,
    /// Maximum agent turns before the run is terminated.
    pub max_turns: u32,
}

impl RunLimits {
    /// Conservative safe defaults for a given workflow mode.
    pub fn defaults_for(mode: AgentRunMode) -> Self {
        match mode {
            AgentRunMode::Explore => Self {
                max_duration_secs: 300,
                max_cost_usd_estimate: 1.0,
                max_turns: 8,
            },
            AgentRunMode::Draft => Self {
                max_duration_secs: 300,
                max_cost_usd_estimate: 2.0,
                max_turns: 8,
            },
            AgentRunMode::Build => Self {
                max_duration_secs: 900,
                max_cost_usd_estimate: 5.0,
                max_turns: 16,
            },
        }
    }

    /// Validates and clamps caller-supplied limits into safe finite bounds.
    pub fn validated(self) -> Result<Self, String> {
        if self.max_duration_secs == 0 || self.max_duration_secs > 7200 {
            return Err("Duration limit must be between 1 and 7200 seconds.".into());
        }
        if !self.max_cost_usd_estimate.is_finite()
            || self.max_cost_usd_estimate <= 0.0
            || self.max_cost_usd_estimate > 100.0
        {
            return Err("Cost limit must be greater than $0 and at most $100.".into());
        }
        if self.max_turns == 0 || self.max_turns > 100 {
            return Err("Turn limit must be between 1 and 100.".into());
        }
        Ok(self)
    }
}

/// Lifecycle state of an agent run.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AgentRunStatus {
    Running,
    WaitingForInput,
    Completed,
    Stopped,
    Failed,
    Interrupted,
}

impl AgentRunStatus {
    pub fn is_active(self) -> bool {
        matches!(self, Self::Running | Self::WaitingForInput)
    }
}

/// Option presented for an agent question.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct QuestionOption {
    pub id: String,
    pub label: String,
    pub description: Option<String>,
}

/// One proposed file inside a Draft preview.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct DraftFilePreview {
    /// Path relative to the change folder (e.g. `proposal.md`, `specs/berths/spec.md`).
    pub path: String,
    /// `new` or `changed`.
    pub kind: String,
    pub content: String,
}

/// Action requested by an agent tool call before execution.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ToolAction {
    Read {
        path: String,
    },
    Write {
        path: String,
    },
    Command {
        command: String,
        cwd: Option<String>,
    },
    Other {
        name: String,
        detail: String,
    },
}

/// Policy verdict decided by Rust before a tool call proceeds.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum PolicyDecision {
    Allow,
    Ask,
    Deny,
}

/// Normalized event emitted by every agent driver and persisted in the run log.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AgentRunEvent {
    Started {
        run_id: String,
        session_id: String,
        driver: AgentDriverKind,
        mode: AgentRunMode,
        permission_mode: PermissionMode,
        model: Option<String>,
        ts_ms: f64,
    },
    Message {
        id: String,
        role: String,
        text: String,
        streaming: bool,
        ts_ms: f64,
    },
    Note {
        id: String,
        title: String,
        body: Option<String>,
        status: String,
        source: String,
        ts_ms: f64,
    },
    Question {
        request_id: String,
        question_id: String,
        prompt: String,
        why: Option<String>,
        options: Vec<QuestionOption>,
        recommended: Option<String>,
        answered: Option<String>,
        ts_ms: f64,
    },
    Decision {
        id: String,
        title: String,
        why: Option<String>,
        confirmed_by_user: bool,
        ts_ms: f64,
    },
    Draft {
        id: String,
        summary: String,
        files: Vec<DraftFilePreview>,
        ts_ms: f64,
    },
    ToolRequest {
        request_id: String,
        tool_name: String,
        action: ToolAction,
        decision: PolicyDecision,
        reason: String,
        resolved: Option<bool>,
        ts_ms: f64,
    },
    Usage {
        turns: u32,
        input_tokens: u32,
        output_tokens: u32,
        cost_usd_estimate: f64,
        duration_secs: u32,
        ts_ms: f64,
    },
    Warning {
        message: String,
        ts_ms: f64,
    },
    Completed {
        summary: String,
        ts_ms: f64,
    },
    Stopped {
        reason: String,
        ts_ms: f64,
    },
    Failed {
        message: String,
        exit_code: Option<i32>,
        ts_ms: f64,
    },
}

/// Ordered event envelope sent over Tauri events and stored in `log.jsonl`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct AgentRunEnvelope {
    pub run_id: String,
    pub seq: u32,
    pub event: AgentRunEvent,
}

/// Summary record for a persisted or live agent run.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct AgentRunSummary {
    pub run_id: String,
    pub project_path: String,
    pub change_name: String,
    pub worktree_path: Option<String>,
    pub driver: AgentDriverKind,
    pub mode: AgentRunMode,
    pub permission_mode: PermissionMode,
    pub limits: RunLimits,
    pub status: AgentRunStatus,
    pub started_at_ms: f64,
    pub ended_at_ms: Option<f64>,
    pub turns: u32,
    pub input_tokens: u32,
    pub output_tokens: u32,
    pub cost_usd_estimate: f64,
    pub pending_requests: u32,
    pub last_message: Option<String>,
    pub stop_reason: Option<String>,
}

/// Request payload for `start_agent_run`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct StartAgentRunRequest {
    pub project_path: String,
    pub change_name: String,
    pub worktree_path: Option<String>,
    pub mode: AgentRunMode,
    pub driver: AgentDriverKind,
    pub permission_mode: PermissionMode,
    pub limits: Option<RunLimits>,
    pub prompt: String,
    /// The user agreed to start a coding agent outside BeadSpec+. The practice agent needs no consent.
    pub external_confirmed: bool,
    /// Optional scenario name for the local Fake driver.
    pub scenario: Option<String>,
    /// Reserved for a driver with a command of the user. No working driver reads it.
    pub custom_command: Option<String>,
}

/// User reply sent to an active run via `answer_agent_run`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AgentRunAnswer {
    QuestionAnswer {
        request_id: String,
        answer: String,
    },
    ToolApproval {
        request_id: String,
        allow: bool,
        allow_in_run: bool,
    },
    UserMessage {
        text: String,
    },
}

/// Persisted run summary plus bounded event log.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct AgentRunLog {
    pub run: AgentRunSummary,
    pub events: Vec<AgentRunEnvelope>,
    pub truncated: bool,
}

/// Extracted visible text and structured `beadspec-notes` / `beadspec-draft` payloads from an agent reply.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct SplitReply {
    pub visible_text: String,
    pub notes_items: Vec<ParsedNoteItem>,
    pub draft: Option<ParsedDraft>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedNoteItem {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub why: Option<String>,
    pub status: String,
    pub options: Vec<QuestionOption>,
    pub recommended: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedDraft {
    pub summary: String,
    pub files: Vec<DraftFilePreview>,
}

/// Strips fenced `beadspec-notes` and `beadspec-draft` blocks from an assistant message
/// and parses their JSON payloads safely without panicking on malformed input.
pub fn split_agent_reply(text: &str) -> SplitReply {
    let mut result = SplitReply::default();
    let mut visible = String::new();
    let mut lines = text.lines().peekable();

    while let Some(line) = lines.next() {
        let trimmed = line.trim();
        if let Some(tag) = trimmed.strip_prefix("```").map(str::trim) {
            if tag == "beadspec-notes" || tag == "beadspec-draft" {
                let mut block = String::new();
                let mut closed = false;
                for inner in lines.by_ref() {
                    if inner.trim() == "```" {
                        closed = true;
                        break;
                    }
                    if block.len() <= MAX_BLOCK_BYTES {
                        block.push_str(inner);
                        block.push('\n');
                    }
                }
                if !closed {
                    result
                        .warnings
                        .push(format!("Unclosed {tag} block was ignored."));
                    continue;
                }
                if block.len() > MAX_BLOCK_BYTES {
                    result
                        .warnings
                        .push(format!("Skipped {tag} block larger than 256 KB."));
                    continue;
                }
                if tag == "beadspec-notes" {
                    parse_notes_block(&block, &mut result);
                } else {
                    parse_draft_block(&block, &mut result);
                }
                continue;
            }
        }
        if !visible.is_empty() {
            visible.push('\n');
        }
        visible.push_str(line);
    }

    result.visible_text = visible.trim().to_owned();
    result
}

fn clamp_chars(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

fn parse_notes_block(block: &str, out: &mut SplitReply) {
    let parsed: Value = match serde_json::from_str(block) {
        Ok(value) => value,
        Err(error) => {
            out.warnings
                .push(format!("Could not parse beadspec-notes JSON: {error}"));
            return;
        }
    };
    let Some(items) = parsed.get("items").and_then(Value::as_array) else {
        out.warnings
            .push("beadspec-notes block is missing an items list.".into());
        return;
    };
    let mut invalid = 0usize;
    for item in items.iter().take(MAX_NOTES_ITEMS) {
        let id = item.get("id").and_then(Value::as_str).unwrap_or("").trim();
        let kind = item
            .get("kind")
            .and_then(Value::as_str)
            .unwrap_or("note")
            .trim();
        let title = item
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        if id.is_empty() || title.is_empty() {
            invalid += 1;
            continue;
        }
        let status = item
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("open")
            .trim()
            .to_owned();
        let why = item
            .get("why")
            .and_then(Value::as_str)
            .map(|s| clamp_chars(s.trim(), 1000))
            .filter(|s| !s.is_empty());
        let options = item
            .get("options")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(|opt| {
                        let opt_id = opt.get("id").and_then(Value::as_str)?.trim();
                        let label = opt.get("label").and_then(Value::as_str)?.trim();
                        if opt_id.is_empty() || label.is_empty() {
                            return None;
                        }
                        let description = opt
                            .get("description")
                            .and_then(Value::as_str)
                            .map(|d| clamp_chars(d.trim(), 300))
                            .filter(|d| !d.is_empty());
                        Some(QuestionOption {
                            id: opt_id.to_owned(),
                            label: clamp_chars(label, MAX_TITLE_CHARS),
                            description,
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();
        let recommended = item
            .get("recommend")
            .and_then(|rec| rec.get("option"))
            .and_then(Value::as_str)
            .map(str::to_owned);
        out.notes_items.push(ParsedNoteItem {
            id: clamp_chars(id, 100),
            kind: kind.to_owned(),
            title: clamp_chars(title, MAX_TITLE_CHARS),
            why,
            status,
            options,
            recommended,
        });
    }
    if invalid > 0 {
        out.warnings.push(format!(
            "Ignored {invalid} invalid item(s) in beadspec-notes."
        ));
    }
}

fn parse_draft_block(block: &str, out: &mut SplitReply) {
    let parsed: Value = match serde_json::from_str(block) {
        Ok(value) => value,
        Err(error) => {
            out.warnings
                .push(format!("Could not parse beadspec-draft JSON: {error}"));
            return;
        }
    };
    let summary = parsed
        .get("summary")
        .and_then(Value::as_str)
        .map(|s| clamp_chars(s.trim(), 600))
        .unwrap_or_else(|| "Draft outline generated from exploration notes.".into());
    let mut files = Vec::new();
    if let Some(entries) = parsed.get("files").and_then(Value::as_array) {
        for entry in entries.iter().take(40) {
            let Some(path) = entry.get("path").and_then(Value::as_str) else {
                continue;
            };
            let Some(content) = entry.get("content").and_then(Value::as_str) else {
                continue;
            };
            let kind = entry
                .get("kind")
                .and_then(Value::as_str)
                .unwrap_or("changed")
                .to_owned();
            if !path.is_empty() && !path.contains("..") && !path.starts_with('/') {
                files.push(DraftFilePreview {
                    path: path.to_owned(),
                    kind,
                    content: content.to_owned(),
                });
            }
        }
    }
    if !files.is_empty() {
        out.draft = Some(ParsedDraft { summary, files });
    } else {
        out.warnings
            .push("beadspec-draft block contained no valid draft files.".into());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_notes_and_draft_blocks_and_hides_them_from_visible_text() {
        let reply = "Here is my analysis.\n\n```beadspec-notes\n{\"v\":1,\"items\":[{\"id\":\"q1\",\"kind\":\"question\",\"status\":\"open\",\"title\":\"Which cut-off?\",\"options\":[{\"id\":\"24h\",\"label\":\"24 hours\"}],\"recommend\":{\"option\":\"24h\"}},{\"id\":\"d1\",\"kind\":\"decision\",\"status\":\"settled\",\"title\":\"Keep history\"}]}\n```\n\n```beadspec-draft\n{\"summary\":\"Draft files\",\"files\":[{\"path\":\"proposal.md\",\"kind\":\"changed\",\"content\":\"## Why\\nBetter flow\"}]}\n```";
        let split = split_agent_reply(reply);
        assert_eq!(split.visible_text, "Here is my analysis.");
        assert!(split.warnings.is_empty());
        assert_eq!(split.notes_items.len(), 2);
        assert_eq!(split.notes_items[0].recommended.as_deref(), Some("24h"));
        let draft = split.draft.unwrap();
        assert_eq!(draft.files.len(), 1);
        assert_eq!(draft.files[0].path, "proposal.md");
    }

    #[test]
    fn broken_notes_json_produces_warning_without_panicking() {
        let reply = "Done.\n```beadspec-notes\n{\"v\":1,\"items\":[bad]}\n```";
        let split = split_agent_reply(reply);
        assert_eq!(split.visible_text, "Done.");
        assert!(split.notes_items.is_empty());
        assert_eq!(split.warnings.len(), 1);
        assert!(split.warnings[0].contains("beadspec-notes"));
    }

    #[test]
    fn validates_run_limits_bounds() {
        assert!(RunLimits::defaults_for(AgentRunMode::Explore)
            .validated()
            .is_ok());
        assert!(RunLimits {
            max_duration_secs: 0,
            max_cost_usd_estimate: 1.0,
            max_turns: 4
        }
        .validated()
        .is_err());
        assert!(RunLimits {
            max_duration_secs: 60,
            max_cost_usd_estimate: 0.0,
            max_turns: 4
        }
        .validated()
        .is_err());
        assert!(RunLimits {
            max_duration_secs: 60,
            max_cost_usd_estimate: 1.0,
            max_turns: 0
        }
        .validated()
        .is_err());
    }
}

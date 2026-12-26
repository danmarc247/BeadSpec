//! Driver abstraction for BeadSpec+ agent runs, and the JSON-lines protocol of the
//! built-in practice agent. A driver for a real coding agent translates the protocol
//! of that agent into [`DriverSignal`].

use std::path::{Path, PathBuf};

use serde_json::Value;

use super::protocol::{DraftFilePreview, QuestionOption, StartAgentRunRequest, ToolAction};

/// Resolved command invocation for an agent driver.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DriverCommand {
    pub program: String,
    pub args: Vec<String>,
    pub cwd: PathBuf,
}

/// Normalized signal decoded from one JSON line emitted by an agent driver.
#[derive(Debug, Clone, PartialEq)]
pub enum DriverSignal {
    Started {
        session_id: String,
        model: Option<String>,
    },
    Message {
        id: String,
        text: String,
        streaming: bool,
    },
    Note {
        id: String,
        title: String,
        body: Option<String>,
        status: String,
    },
    Question {
        request_id: String,
        question_id: String,
        prompt: String,
        why: Option<String>,
        options: Vec<QuestionOption>,
        recommended: Option<String>,
    },
    Decision {
        id: String,
        title: String,
        why: Option<String>,
    },
    Draft {
        id: String,
        summary: String,
        files: Vec<DraftFilePreview>,
    },
    ToolRequest {
        request_id: String,
        tool_name: String,
        action: ToolAction,
    },
    Usage {
        turns: u32,
        input_tokens: u32,
        output_tokens: u32,
        cost_usd_estimate: f64,
    },
    Warning {
        message: String,
    },
    Completed {
        summary: String,
    },
    Stopped {
        reason: String,
    },
    Failed {
        message: String,
    },
    Ignore,
}

/// Pure wire-protocol driver interface (no process ownership).
pub trait AgentDriver: Send {
    fn build_command(
        &self,
        workspace: &Path,
        req: &StartAgentRunRequest,
    ) -> Result<DriverCommand, String>;
    fn init_messages(
        &mut self,
        run_id: &str,
        workspace: &Path,
        req: &StartAgentRunRequest,
    ) -> Vec<String>;
    fn user_message(&mut self, text: &str) -> Vec<String>;
    fn answer_question(&mut self, request_id: &str, answer: &str) -> Vec<String>;
    fn answer_tool(&mut self, request_id: &str, allow: bool, reason: &str) -> Vec<String>;
    fn interrupt_messages(&mut self) -> Vec<String>;
    fn parse_line(&mut self, line: &str) -> Result<DriverSignal, String>;
}

/// Decodes one JSON-line from the normalized BeadSpec+ agent protocol.
pub fn parse_json_line(line: &str) -> Result<DriverSignal, String> {
    let value: Value =
        serde_json::from_str(line).map_err(|error| format!("Invalid JSON line: {error}"))?;
    let kind = value
        .get("type")
        .and_then(Value::as_str)
        .ok_or_else(|| "Missing event type field.".to_owned())?;

    match kind {
        "started" => Ok(DriverSignal::Started {
            session_id: str_field(&value, "session_id").unwrap_or_else(|| "session".into()),
            model: str_field(&value, "model"),
        }),
        "message" => Ok(DriverSignal::Message {
            id: str_field(&value, "id").unwrap_or_else(|| "msg".into()),
            text: str_field(&value, "text").unwrap_or_default(),
            streaming: value
                .get("streaming")
                .and_then(Value::as_bool)
                .unwrap_or(false),
        }),
        "note" => Ok(DriverSignal::Note {
            id: str_field(&value, "id").unwrap_or_else(|| "note".into()),
            title: str_field(&value, "title").unwrap_or_default(),
            body: str_field(&value, "body"),
            status: str_field(&value, "status").unwrap_or_else(|| "open".into()),
        }),
        "decision" => Ok(DriverSignal::Decision {
            id: str_field(&value, "id").unwrap_or_else(|| "decision".into()),
            title: str_field(&value, "title").unwrap_or_default(),
            why: str_field(&value, "why"),
        }),
        "question" => {
            let options = value
                .get("options")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|opt| {
                            Some(QuestionOption {
                                id: str_field(opt, "id")?,
                                label: str_field(opt, "label")?,
                                description: str_field(opt, "description"),
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();
            Ok(DriverSignal::Question {
                request_id: str_field(&value, "request_id").unwrap_or_else(|| "q-req".into()),
                question_id: str_field(&value, "question_id").unwrap_or_else(|| "q".into()),
                prompt: str_field(&value, "prompt").unwrap_or_default(),
                why: str_field(&value, "why"),
                options,
                recommended: str_field(&value, "recommended"),
            })
        }
        "draft" => {
            let files = value
                .get("files")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|item| {
                            Some(DraftFilePreview {
                                path: str_field(item, "path")?,
                                kind: str_field(item, "kind").unwrap_or_else(|| "changed".into()),
                                content: str_field(item, "content")?,
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();
            Ok(DriverSignal::Draft {
                id: str_field(&value, "id").unwrap_or_else(|| "draft".into()),
                summary: str_field(&value, "summary").unwrap_or_default(),
                files,
            })
        }
        "tool_request" => {
            let action: ToolAction = value
                .get("action")
                .cloned()
                .ok_or_else(|| "tool_request missing action".to_owned())
                .and_then(|v| {
                    serde_json::from_value(v)
                        .map_err(|error| format!("Invalid tool_request action: {error}"))
                })?;
            Ok(DriverSignal::ToolRequest {
                request_id: str_field(&value, "request_id").unwrap_or_else(|| "tool-req".into()),
                tool_name: str_field(&value, "tool_name").unwrap_or_else(|| "tool".into()),
                action,
            })
        }
        "usage" => Ok(DriverSignal::Usage {
            turns: u32_field(&value, "turns").unwrap_or(1),
            input_tokens: u32_field(&value, "input_tokens").unwrap_or(0),
            output_tokens: u32_field(&value, "output_tokens").unwrap_or(0),
            cost_usd_estimate: value
                .get("cost_usd_estimate")
                .and_then(Value::as_f64)
                .unwrap_or(0.0),
        }),
        "warning" => Ok(DriverSignal::Warning {
            message: str_field(&value, "message").unwrap_or_default(),
        }),
        "completed" => Ok(DriverSignal::Completed {
            summary: str_field(&value, "summary").unwrap_or_else(|| "Run finished.".into()),
        }),
        "stopped" => Ok(DriverSignal::Stopped {
            reason: str_field(&value, "reason").unwrap_or_else(|| "Stopped.".into()),
        }),
        "failed" => Ok(DriverSignal::Failed {
            message: str_field(&value, "message").unwrap_or_else(|| "Agent run failed.".into()),
        }),
        _ => Ok(DriverSignal::Ignore),
    }
}

fn str_field(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(Value::as_str).map(str::to_owned)
}

fn u32_field(value: &Value, key: &str) -> Option<u32> {
    value
        .get(key)
        .and_then(Value::as_u64)
        .and_then(|n| u32::try_from(n).ok())
}

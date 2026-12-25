//! Driver abstraction for BeadSpec+ agent runs.
//!
//! External CLI drivers (Claude Code, Codex, ACP, Custom) are strictly opt-in,
//! require explicit user confirmation, always run in safe-start asking modes,
//! and are NEVER invoked automatically or inside automated tests.

use std::path::{Path, PathBuf};

use serde_json::Value;

use super::protocol::{
    AgentDriverKind, DraftFilePreview, PermissionMode, QuestionOption, StartAgentRunRequest,
    ToolAction,
};

/// Resolved command invocation for an agent driver.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DriverCommand {
    pub program: String,
    pub args: Vec<String>,
    pub env: Vec<(String, String)>,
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
    fn kind(&self) -> AgentDriverKind;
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

/// Forbidden unsafe bypass flags that BeadSpec+ never passes to any driver.
pub const FORBIDDEN_UNSAFE_FLAGS: &[&str] = &[
    "--dangerously-skip-permissions",
    "bypassPermissions",
    "--yolo",
    "danger-full-access",
    "--auto",
];

/// Pluggable external CLI driver specification.
///
/// Strictly requires `req.external_confirmed == true` and explicit opt-in configuration.
/// Safe-start flags keep untrusted project hooks and MCP servers off by default.
pub struct ExternalCliDriver {
    kind: AgentDriverKind,
}

impl ExternalCliDriver {
    pub fn new(kind: AgentDriverKind) -> Self {
        Self { kind }
    }
}

impl AgentDriver for ExternalCliDriver {
    fn kind(&self) -> AgentDriverKind {
        self.kind
    }

    fn build_command(
        &self,
        workspace: &Path,
        req: &StartAgentRunRequest,
    ) -> Result<DriverCommand, String> {
        if !req.external_confirmed {
            return Err(
                "External coding agents require explicit user confirmation before starting.".into(),
            );
        }
        let custom = req
            .custom_command
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());

        let (program, args, env) = match self.kind {
            AgentDriverKind::Fake => {
                return Err("Internal error: Fake driver must use FakeAgentDriver.".into())
            }
            AgentDriverKind::Claude => {
                let mut args = vec![
                    "-p".to_owned(),
                    "--input-format".to_owned(),
                    "stream-json".to_owned(),
                    "--output-format".to_owned(),
                    "stream-json".to_owned(),
                    "--setting-sources".to_owned(),
                    "user".to_owned(),
                    "--permission-prompt-tool".to_owned(),
                    "stdio".to_owned(),
                ];
                if req.permission_mode == PermissionMode::PlanOnly {
                    args.push("--permission-mode".to_owned());
                    args.push("plan".to_owned());
                }
                (custom.unwrap_or("claude").to_owned(), args, Vec::new())
            }
            AgentDriverKind::Codex => (
                custom.unwrap_or("codex").to_owned(),
                vec!["app-server".to_owned()],
                Vec::new(),
            ),
            AgentDriverKind::Acp => {
                let program = custom.ok_or_else(|| {
                    "Choose an ACP CLI binary path (for example gemini, opencode, or copilot) before starting an ACP run."
                        .to_owned()
                })?;
                let arg = if program.ends_with("opencode") {
                    "acp"
                } else {
                    "--acp"
                };
                (
                    program.to_owned(),
                    vec![arg.to_owned()],
                    vec![("OPENCODE_DISABLE_PROJECT_CONFIG".to_owned(), "1".to_owned())],
                )
            }
            AgentDriverKind::Custom => {
                let program = custom.ok_or_else(|| {
                    "Specify a custom agent command before starting a custom run.".to_owned()
                })?;
                (program.to_owned(), Vec::new(), Vec::new())
            }
        };

        for forbidden in FORBIDDEN_UNSAFE_FLAGS {
            if args.iter().any(|arg| arg.contains(forbidden)) {
                return Err(format!("Refused unsafe agent flag: {forbidden}"));
            }
        }

        Ok(DriverCommand {
            program,
            args,
            env,
            cwd: workspace.to_path_buf(),
        })
    }

    fn init_messages(
        &mut self,
        run_id: &str,
        workspace: &Path,
        req: &StartAgentRunRequest,
    ) -> Vec<String> {
        match self.kind {
            AgentDriverKind::Codex => {
                let path_str = workspace.to_string_lossy();
                let mut projects = serde_json::Map::new();
                projects.insert(
                    path_str.into_owned(),
                    serde_json::json!({ "trust_level": "untrusted" }),
                );
                let init = serde_json::json!({
                    "id": 1,
                    "method": "initialize",
                    "params": { "clientInfo": { "name": "beadspec", "version": "0.5.0" } }
                });
                let start = serde_json::json!({
                    "id": 2,
                    "method": "thread/start",
                    "params": {
                        "cwd": workspace.to_string_lossy(),
                        "approvalPolicy": "untrusted",
                        "sandbox": if req.permission_mode == PermissionMode::PlanOnly { "read-only" } else { "workspace-write" },
                        "config": { "projects": projects }
                    }
                });
                vec![init.to_string(), start.to_string()]
            }
            AgentDriverKind::Acp => {
                let init = serde_json::json!({
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "initialize",
                    "params": { "protocolVersion": 1 }
                });
                let session = serde_json::json!({
                    "jsonrpc": "2.0",
                    "id": 2,
                    "method": "session/new",
                    "params": { "cwd": workspace.to_string_lossy() }
                });
                vec![init.to_string(), session.to_string()]
            }
            AgentDriverKind::Claude => {
                let init = serde_json::json!({
                    "type": "control_request",
                    "request_id": format!("init-{run_id}"),
                    "request": { "subtype": "initialize" }
                });
                let user = serde_json::json!({
                    "type": "user",
                    "message": { "role": "user", "content": req.prompt }
                });
                vec![init.to_string(), user.to_string()]
            }
            AgentDriverKind::Custom | AgentDriverKind::Fake => {
                let init = serde_json::json!({
                    "type": "init",
                    "run_id": run_id,
                    "mode": req.mode,
                    "change": req.change_name,
                    "permission_mode": req.permission_mode,
                    "workspace": workspace.to_string_lossy(),
                });
                let msg = serde_json::json!({
                    "type": "user_message",
                    "text": req.prompt,
                });
                vec![init.to_string(), msg.to_string()]
            }
        }
    }

    fn user_message(&mut self, text: &str) -> Vec<String> {
        vec![serde_json::json!({
            "type": "user_message",
            "text": text,
        })
        .to_string()]
    }

    fn answer_question(&mut self, request_id: &str, answer: &str) -> Vec<String> {
        vec![serde_json::json!({
            "type": "question_answer",
            "request_id": request_id,
            "answer": answer,
        })
        .to_string()]
    }

    fn answer_tool(&mut self, request_id: &str, allow: bool, reason: &str) -> Vec<String> {
        vec![serde_json::json!({
            "type": "tool_decision",
            "request_id": request_id,
            "allow": allow,
            "reason": reason,
        })
        .to_string()]
    }

    fn interrupt_messages(&mut self) -> Vec<String> {
        match self.kind {
            AgentDriverKind::Claude => vec![serde_json::json!({
                "type": "control_request",
                "request_id": "interrupt",
                "request": { "subtype": "interrupt" }
            })
            .to_string()],
            AgentDriverKind::Codex => vec![serde_json::json!({
                "id": 9999,
                "method": "turn/interrupt",
                "params": {}
            })
            .to_string()],
            AgentDriverKind::Acp => vec![serde_json::json!({
                "jsonrpc": "2.0",
                "method": "session/cancel",
                "params": {}
            })
            .to_string()],
            AgentDriverKind::Custom | AgentDriverKind::Fake => {
                vec![serde_json::json!({ "type": "interrupt" }).to_string()]
            }
        }
    }

    fn parse_line(&mut self, line: &str) -> Result<DriverSignal, String> {
        parse_json_line(line)
    }
}

/// Decodes one JSON-line from the normalized BeadSpec+ agent protocol (used by Fake and Custom drivers).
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent_runs::protocol::{AgentRunMode, RunLimits};

    fn sample_req(driver: AgentDriverKind, external_confirmed: bool) -> StartAgentRunRequest {
        StartAgentRunRequest {
            project_path: "/projects/harbor".into(),
            change_name: "cancel-berth".into(),
            worktree_path: None,
            mode: AgentRunMode::Explore,
            driver,
            permission_mode: PermissionMode::PlanOnly,
            limits: Some(RunLimits::defaults_for(AgentRunMode::Explore)),
            prompt: "Explore cancellation rules".into(),
            external_confirmed,
            scenario: None,
            custom_command: None,
        }
    }

    #[test]
    fn external_drivers_refuse_without_explicit_confirmation() {
        for kind in [
            AgentDriverKind::Claude,
            AgentDriverKind::Codex,
            AgentDriverKind::Acp,
            AgentDriverKind::Custom,
        ] {
            let driver = ExternalCliDriver::new(kind);
            let err = driver
                .build_command(Path::new("/projects/harbor"), &sample_req(kind, false))
                .unwrap_err();
            assert!(err.contains("confirmation"), "{kind:?}: {err}");
        }
    }

    #[test]
    fn external_driver_commands_use_safe_start_and_no_bypass_flags() {
        let claude = ExternalCliDriver::new(AgentDriverKind::Claude);
        let cmd = claude
            .build_command(
                Path::new("/projects/harbor"),
                &sample_req(AgentDriverKind::Claude, true),
            )
            .unwrap();
        assert!(cmd.args.contains(&"--setting-sources".to_owned()));
        assert!(cmd.args.contains(&"user".to_owned()));
        for forbidden in FORBIDDEN_UNSAFE_FLAGS {
            assert!(!cmd.args.iter().any(|a| a.contains(forbidden)));
        }

        let mut codex = ExternalCliDriver::new(AgentDriverKind::Codex);
        let init = codex.init_messages(
            "run-1",
            Path::new("/projects/harbor"),
            &sample_req(AgentDriverKind::Codex, true),
        );
        assert!(init.iter().any(|line| line.contains("\"untrusted\"")));
    }
}

//! Local Fake Agent driver backed by the bundled `fake_agent.mjs` harness.
//!
//! Runs with Node.js (or Bun as fallback) over stdin/stdout JSON-lines so every
//! process-group kill, limit enforcement, permission check, and streaming parser
//! path is exercised without ever launching a real external coding agent.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use super::driver::{parse_json_line, AgentDriver, DriverCommand, DriverSignal};
use super::protocol::{AgentDriverKind, AgentRunMode, StartAgentRunRequest};

const FAKE_AGENT_SCRIPT: &str = include_str!("fake_agent.mjs");

pub struct FakeAgentDriver {
    script_dir: PathBuf,
}

impl FakeAgentDriver {
    pub fn new(script_dir: PathBuf) -> Self {
        Self { script_dir }
    }

    fn materialize_script(&self) -> Result<PathBuf, String> {
        fs::create_dir_all(&self.script_dir)
            .map_err(|error| format!("Could not prepare fake agent folder: {error}"))?;
        let script_path = self.script_dir.join("fake-agent.mjs");
        let needs_write = fs::read_to_string(&script_path)
            .map(|existing| existing != FAKE_AGENT_SCRIPT)
            .unwrap_or(true);
        if needs_write {
            let mut options = OpenOptions::new();
            options.write(true).create(true).truncate(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            let mut file = options
                .open(&script_path)
                .map_err(|error| format!("Could not write fake agent script: {error}"))?;
            file.write_all(FAKE_AGENT_SCRIPT.as_bytes())
                .map_err(|error| format!("Could not write fake agent script: {error}"))?;
        }
        Ok(script_path)
    }

    fn resolve_runtime() -> Result<String, String> {
        let candidates = if cfg!(windows) {
            ["node.exe", "node", "bun.exe", "bun"]
        } else {
            ["node", "bun", "nodejs", "node"]
        };
        if let Some(path_var) = std::env::var_os("PATH") {
            for dir in std::env::split_paths(&path_var) {
                for name in candidates {
                    let full = dir.join(name);
                    if full.is_file() {
                        return Ok(full.to_string_lossy().into_owned());
                    }
                }
            }
        }
        Err("Node.js (or Bun) is required to run the local fake agent harness.".into())
    }
}

impl AgentDriver for FakeAgentDriver {
    fn kind(&self) -> AgentDriverKind {
        AgentDriverKind::Fake
    }

    fn build_command(
        &self,
        workspace: &Path,
        req: &StartAgentRunRequest,
    ) -> Result<DriverCommand, String> {
        let runtime = Self::resolve_runtime()?;
        let script = self.materialize_script()?;
        let default_scenario = match req.mode {
            AgentRunMode::Explore => "explore",
            AgentRunMode::Draft => "draft",
            AgentRunMode::Build => "build",
        };
        let scenario = req
            .scenario
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(default_scenario);

        Ok(DriverCommand {
            program: runtime,
            args: vec![
                script.to_string_lossy().into_owned(),
                "--scenario".to_owned(),
                scenario.to_owned(),
            ],
            env: Vec::new(),
            cwd: workspace.to_path_buf(),
        })
    }

    fn init_messages(
        &mut self,
        run_id: &str,
        workspace: &Path,
        req: &StartAgentRunRequest,
    ) -> Vec<String> {
        let init = serde_json::json!({
            "type": "init",
            "run_id": run_id,
            "mode": req.mode,
            "change": req.change_name,
            "permission_mode": req.permission_mode,
            "workspace": workspace.to_string_lossy(),
        });
        let user = serde_json::json!({
            "type": "user_message",
            "text": req.prompt,
        });
        vec![init.to_string(), user.to_string()]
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
        vec![serde_json::json!({ "type": "interrupt" }).to_string()]
    }

    fn parse_line(&mut self, line: &str) -> Result<DriverSignal, String> {
        parse_json_line(line)
    }
}

//! Opt-in `SessionStart` hook configurations for coding agents (inspired by SpecTater).
//!
//! Each generated snippet runs a non-blocking local status summary when an agent
//! session begins, surfacing open `Needs you` decisions and pending OpenSpec reviews
//! for the current project without driving or blocking the agent.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct SessionStartHookConfig {
    pub agent_id: String,
    pub agent_name: String,
    pub config_path: String,
    pub format: String,
    pub snippet: String,
    pub note: String,
}

/// Returns copy-ready, non-blocking `SessionStart` hook configurations for
/// Claude Code, Codex, OpenCode, and GitHub Copilot CLI.
pub fn session_start_hook_configs(mcp_command: &str) -> Vec<SessionStartHookConfig> {
    let cmd = if mcp_command.trim().is_empty() {
        "beadspec-mcp"
    } else {
        mcp_command.trim()
    };

    vec![
        SessionStartHookConfig {
            agent_id: "claude".into(),
            agent_name: "Claude Code".into(),
            config_path: "~/.claude/settings.json".into(),
            format: "json".into(),
            snippet: format!(
                "{{\n  \"hooks\": {{\n    \"SessionStart\": [\n      {{\n        \"hooks\": [\n          {{\n            \"type\": \"command\",\n            \"command\": \"{cmd} --session-summary\"\n          }}\n        ]\n      }}\n    ]\n  }}\n}}"
            ),
            note: "Prints open Needs you items and pending OpenSpec reviews when a Claude Code session starts. Non-blocking; outputs nothing when idle.".into(),
        },
        SessionStartHookConfig {
            agent_id: "codex".into(),
            agent_name: "Codex".into(),
            config_path: "~/.codex/hooks.json".into(),
            format: "json".into(),
            snippet: format!(
                "{{\n  \"SessionStart\": [\n    {{\n      \"command\": \"{cmd} --session-summary\"\n    }}\n  ]\n}}"
            ),
            note: "Approve the hook once inside Codex with /hooks. Restart Codex sessions afterwards.".into(),
        },
        SessionStartHookConfig {
            agent_id: "opencode".into(),
            agent_name: "OpenCode".into(),
            config_path: "~/.config/opencode/plugins/beadspec.js".into(),
            format: "javascript".into(),
            snippet: format!(
                "import {{ execFileSync }} from 'node:child_process'\n\nexport const BeadSpecSessionPlugin = () => ({{\n  'session.created': () => {{\n    try {{\n      const out = execFileSync('{cmd}', ['--session-summary'], {{ encoding: 'utf8', timeout: 3000 }})\n      if (out.trim()) console.log(out.trim())\n    }} catch {{ /* non-blocking */ }}\n  }},\n}})\n"
            ),
            note: "Lightweight OpenCode plugin that logs pending BeadSpec+ reviews on session creation.".into(),
        },
        SessionStartHookConfig {
            agent_id: "copilot".into(),
            agent_name: "GitHub Copilot CLI".into(),
            config_path: "~/.copilot/hooks/beadspec.json".into(),
            format: "json".into(),
            snippet: format!(
                "{{\n  \"event\": \"SessionStart\",\n  \"command\": \"{cmd} --session-summary\"\n}}"
            ),
            note: "Surfaces pending BeadSpec+ reviews and open decisions at the start of a Copilot CLI session.".into(),
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_configs_for_all_four_agents_and_falls_back_to_default_cmd() {
        let configs = session_start_hook_configs("");
        assert_eq!(configs.len(), 4);
        assert_eq!(
            configs
                .iter()
                .map(|c| c.agent_id.as_str())
                .collect::<Vec<_>>(),
            vec!["claude", "codex", "opencode", "copilot"]
        );
        for cfg in &configs {
            assert!(
                cfg.snippet.contains("beadspec-mcp") && cfg.snippet.contains("--session-summary")
            );
            assert!(!cfg.config_path.is_empty());
        }
    }

    #[test]
    fn embeds_custom_binary_path_in_all_snippets() {
        let configs = session_start_hook_configs("/usr/local/bin/beadspec-mcp");
        assert!(configs
            .iter()
            .all(|c| c.snippet.contains("/usr/local/bin/beadspec-mcp")));
    }
}

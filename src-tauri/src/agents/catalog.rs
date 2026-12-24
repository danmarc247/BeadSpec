//! What BeadSpec+ knows about each coding agent: where it keeps its configuration, which form
//! an entry has, and what works.
//!
//! The facts come from the documentation and the source code of the versions named in
//! `checked_with`.
use std::collections::HashMap;

use serde_json::{json, Value};

use super::config::{Fields, Format};
use super::machine::{Facts, Machine, Program};
use super::names::{SERVER_NAME, SKILL_NAME};
use super::AgentId;
use crate::tools::version::parse_version;

pub struct Agent {
    pub name: &'static str,
    pub command: &'static str,
    pub checked_with: &'static str,
    /// Other agents that look into the folder this agent's skill goes to.
    pub skill_shared_with: &'static [&'static str],
    pub works: &'static [&'static str],
    pub limits: &'static [&'static str],
    /// What the person does after a change.
    pub afterwards: &'static str,
}

const SHARED_FOLDER: &[&str] = &["Codex", "OpenCode", "Pi", "Antigravity"];

impl AgentId {
    pub const ALL: [Self; 5] = [
        Self::ClaudeCode,
        Self::Codex,
        Self::Opencode,
        Self::Antigravity,
        Self::Pi,
    ];

    pub fn agent(self) -> &'static Agent {
        match self {
            Self::ClaudeCode => &Agent {
                name: "Claude Code",
                command: "claude",
                checked_with: "2.1.356",
                skill_shared_with: &["OpenCode"],
                works: &[
                    "The skill and the tools, in every project of your user account.",
                    "Claude Code makes the change to its own settings file. BeadSpec+ runs the command you see.",
                ],
                limits: &["Claude Code asks before it uses a tool, until you allow it there."],
                afterwards: "Start a new Claude Code session to get the tools.",
            },
            Self::Codex => &Agent {
                name: "Codex",
                command: "codex",
                checked_with: "0.179.0",
                skill_shared_with: SHARED_FOLDER,
                works: &[
                    "The skill and the tools. The Codex app, command and editor extension share this setup.",
                ],
                limits: &["Codex chooses skills mostly by name. If it does not use BeadSpec+, mention BeadSpec+ in your prompt."],
                afterwards: "Restart Codex.",
            },
            Self::Opencode => &Agent {
                name: "OpenCode",
                command: "opencode",
                checked_with: "1.19.6 and 2.6.7",
                skill_shared_with: SHARED_FOLDER,
                works: &["The skill and the tools, with OpenCode 1 and OpenCode 2."],
                limits: &[
                    "The two versions write their settings differently, and the wrong form can stop OpenCode 1 from starting. BeadSpec+ writes nothing for any other version.",
                    "After you change between OpenCode 1 and 2, look at this page again.",
                ],
                afterwards: "Restart OpenCode.",
            },
            Self::Antigravity => &Agent {
                name: "Antigravity",
                command: "agy",
                checked_with: "1.6.2",
                skill_shared_with: &[],
                works: &[
                    "The skill and the tools. The Antigravity app, editor and agy command share this setup.",
                ],
                limits: &[
                    "BeadSpec+ finds Antigravity by its agy command. With only the app or the editor it shows “Not found”.",
                    "In Paseo, Antigravity may not see the tools in its first answer. Ask again. This is an open problem in Paseo.",
                ],
                afterwards: "In agy, run /mcp. Restart the app or the editor.",
            },
            Self::Pi => &Agent {
                name: "Pi",
                command: "pi",
                checked_with: "1.11.0",
                skill_shared_with: SHARED_FOLDER,
                works: &["The skill and the tools, from Pi 0.99.0."],
                limits: &[
                    "Pi does not ask before every use of a tool.",
                    "With the extension pi-mcp-adapter, Pi ignores this setup.",
                ],
                afterwards: "Run /reload in Pi.",
            },
        }
    }

    /// The program of this agent, or a note about another one with the same name.
    pub fn program(self, facts: &Facts) -> (Option<&Program>, Option<String>) {
        let Some(program) = facts.programs.get(self.agent().command) else {
            return (None, None);
        };
        if self == Self::Pi {
            let ours = program.real.contains("pi-coding-agent")
                || parse_version(&program.version)
                    .is_some_and(|version| version.to_string() == program.version.trim());
            if !ours {
                let note = format!("{} seems to be another program.", program.path);
                return (None, Some(note));
            }
        }
        (Some(program), None)
    }

    /// Why BeadSpec+ writes nothing for this version.
    pub fn unsuitable(self, version: Option<&str>) -> Option<String> {
        let parsed = version.and_then(parse_version);
        match (self, parsed) {
            (Self::Opencode, None) => Some("The version of OpenCode could not be read. Versions 1 and 2 need different settings, and the wrong one can stop it from starting. So BeadSpec+ writes nothing.".into()),
            (Self::Opencode, Some(version)) if !matches!(version.major, 1 | 2) => Some(format!("BeadSpec+ supports the settings of OpenCode 1 and 2, but not of {version}. The wrong form can stop it from starting, so BeadSpec+ writes nothing.")),
            (Self::Pi, None) => Some("The version of Pi could not be read. The tools need Pi 0.99.0 or newer.".into()),
            (Self::Pi, Some(version)) if (version.major, version.minor) < (0, 99) => Some(format!("Pi {version} is too old: it cannot use MCP servers. Update Pi to 0.99.0 or newer.")),
            _ => None,
        }
    }

    /// The folder with this agent's settings.
    pub(super) fn config_folder(self, machine: &Machine, facts: &Facts) -> String {
        let moved = || facts.vars.get(self.folder_variable()?).cloned();
        let home = |rest: &str| machine.join(&facts.home, rest);
        match self {
            Self::ClaudeCode => moved().unwrap_or_else(|| home(".claude")),
            Self::Codex => moved().unwrap_or_else(|| home(".codex")),
            Self::Opencode => {
                let base = moved().unwrap_or_else(|| home(".config"));
                machine.join(&base, "opencode")
            }
            Self::Antigravity => home(".gemini/config"),
            Self::Pi => moved().unwrap_or_else(|| home(".pi/agent")),
        }
    }

    /// The variable that moves this agent's settings folder.
    fn folder_variable(self) -> Option<&'static str> {
        match self {
            Self::ClaudeCode => Some("CLAUDE_CONFIG_DIR"),
            Self::Codex => Some("CODEX_HOME"),
            Self::Opencode => Some("XDG_CONFIG_HOME"),
            Self::Antigravity => None,
            Self::Pi => Some("PI_CODING_AGENT_DIR"),
        }
    }

    /// Why the settings folder is not certain. A path that is not complete leads to another
    /// folder for each place the agent is started in.
    pub(super) fn unclear_folder(self, machine: &Machine, facts: &Facts) -> Option<String> {
        let name = self.folder_variable()?;
        let path = facts.vars.get(name)?;
        (!machine.is_full_path(path)).then(|| {
            format!("The variable {name} does not have a full path, so the settings folder is not certain. BeadSpec+ writes nothing.")
        })
    }

    /// The files that can hold the server entry. The last one is made when there is none.
    pub(super) fn config_files(self, machine: &Machine, facts: &Facts) -> Vec<String> {
        let folder = self.config_folder(machine, facts);
        let names: &[&str] = match self {
            // Next to the folder, but inside of one that was moved. An older file in the
            // folder comes first.
            Self::ClaudeCode if !facts.vars.contains_key("CLAUDE_CONFIG_DIR") => {
                return vec![
                    machine.join(&folder, ".config.json"),
                    machine.join(&facts.home, ".claude.json"),
                ]
            }
            Self::ClaudeCode => &[".config.json", ".claude.json"],
            Self::Codex => &["config.toml"],
            Self::Opencode => &["opencode.jsonc", "opencode.json"],
            Self::Antigravity => &["mcp_config.json"],
            Self::Pi => &["mcp.json"],
        };
        names
            .iter()
            .map(|name| machine.join(&folder, name))
            .collect()
    }

    /// Where the skill goes. Codex, OpenCode and Pi all read the shared folder. Antigravity
    /// reads it only in some of its programs, and always its own.
    pub(super) fn skill_folder(self, machine: &Machine, facts: &Facts) -> String {
        let folder = match self {
            Self::ClaudeCode | Self::Antigravity => {
                machine.join(&self.config_folder(machine, facts), "skills")
            }
            _ => machine.join(&facts.home, ".agents/skills"),
        };
        machine.join(&folder, SKILL_NAME)
    }

    pub fn format(self) -> Format {
        match self {
            Self::ClaudeCode | Self::Pi => Format::Json,
            Self::Codex => Format::Toml,
            Self::Opencode | Self::Antigravity => Format::Jsonc,
        }
    }

    /// The places where the entry can be, the one for this version first.
    pub fn places(self, version: Option<&str>) -> &'static [&'static [&'static str]] {
        match self {
            Self::Codex => &[&["mcp_servers", SERVER_NAME]],
            Self::Opencode => {
                if version
                    .and_then(parse_version)
                    .is_some_and(|v| v.major == 1)
                {
                    &[&["mcp", SERVER_NAME], &["mcp", "servers", SERVER_NAME]]
                } else {
                    &[&["mcp", "servers", SERVER_NAME], &["mcp", SERVER_NAME]]
                }
            }
            _ => &[&["mcpServers", SERVER_NAME]],
        }
    }

    /// Whether this version cannot start with an entry at `place`.
    pub fn wrong_place(self, version: Option<&str>, place: &[&str]) -> bool {
        self == Self::Opencode
            && place.len() == 3
            && version
                .and_then(parse_version)
                .is_some_and(|v| v.major == 1)
    }

    /// The entry that starts BeadSpec+'s server, and what only a new entry gets.
    pub fn entry(self, server: &str, place: &[&str]) -> (Fields, Fields) {
        match self {
            Self::Opencode => {
                let fresh = if place.len() == 2 {
                    vec![("enabled", Value::Bool(true))]
                } else {
                    vec![]
                };
                let ours = vec![("type", json!("local")), ("command", json!([server]))];
                (ours, fresh)
            }
            Self::ClaudeCode => {
                let kind = ("type", json!("stdio"));
                (
                    vec![kind, ("command", json!(server)), ("args", json!([]))],
                    vec![],
                )
            }
            _ => (
                vec![("command", json!(server)), ("args", json!([]))],
                vec![],
            ),
        }
    }
}

/// All files that say how the agents in `ids` are set up.
pub(super) fn files(ids: &[AgentId], machine: &Machine, facts: &Facts) -> Vec<String> {
    let mut paths: HashMap<String, ()> = HashMap::new();
    for id in ids {
        for path in id.config_files(machine, facts) {
            paths.insert(path, ());
        }
        paths.insert(skill_file(*id, machine, facts), ());
    }
    paths.into_keys().collect()
}

pub(super) fn skill_file(id: AgentId, machine: &Machine, facts: &Facts) -> String {
    machine.join(&id.skill_folder(machine, facts), "SKILL.md")
}

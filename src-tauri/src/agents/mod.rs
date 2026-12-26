//! Sets up coding agents to work with BeadSpec+: installs BeadSpec+'s skill and registers its
//! MCP server, in the settings of the person's user account.
//!
//! Three rules. Nothing is changed before the person saw the change and agreed to exactly
//! that. What the person wrote or edited stays, unless they choose otherwise, and then a copy
//! is kept. And settings that are not BeadSpec+'s are never shown or logged.
//!
//! An agent has a list of parts. Another kind of program can have a page of its own later by
//! filling the same report with other parts.
mod catalog;
pub mod config;
mod ledger;
mod machine;
mod names;
mod plan;
pub mod session_hooks;

use std::path::Path;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use self::ledger::Store;
use self::machine::{Facts, Local, Machine, Shell, WriteError};
use self::names::{SERVER_PROGRAM as SERVER, SKILL_TEXT};
use self::plan::{Look, Planned};
use crate::tools::probe::TargetEnvironment;
use crate::tools::version::parse_version;
use crate::tools::EnvironmentKind;

/// The skill, the same for every agent.
fn skill_text() -> String {
    SKILL_TEXT.replace("\r\n", "\n")
}

#[derive(
    Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize, specta::Type,
)]
#[serde(rename_all = "snake_case")]
pub enum AgentId {
    ClaudeCode,
    Codex,
    Opencode,
    Antigravity,
    Pi,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AgentPartKind {
    Skill,
    Server,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AgentPartState {
    Missing,
    Current,
    Outdated,
    /// BeadSpec+ wrote it, and the person changed it.
    Edited,
    /// It has our name, but BeadSpec+ did not write it.
    Foreign,
    /// It starts a program that is not there any more.
    ProgramMissing,
    /// The file cannot be read or understood.
    Unreadable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct AgentPart {
    pub kind: AgentPartKind,
    pub state: AgentPartState,
    pub path: String,
    pub notes: Vec<String>,
    /// The person switched it off in the agent's settings.
    pub off: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AgentActionKind {
    Install,
    Update,
    Remove,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct CodingAgent {
    pub id: AgentId,
    pub name: String,
    pub command: String,
    pub found: bool,
    pub version: Option<String>,
    pub program_path: Option<String>,
    /// The settings folder this row is about. An agent can be started with another one.
    pub config_folder: String,
    pub parts: Vec<AgentPart>,
    /// Why nothing can be installed or updated.
    pub blocked: Option<String>,
    pub actions: Vec<AgentActionKind>,
    pub works: Vec<String>,
    pub limits: Vec<String>,
    /// The version whose documentation this setup follows.
    pub checked_with: String,
}

/// BeadSpec+'s MCP server program where the agents run.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct AgentServerProgram {
    pub path: Option<String>,
    pub version: Option<String>,
    pub problem: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct CodingAgentsReport {
    pub environment_kind: EnvironmentKind,
    pub environment_label: String,
    pub server: AgentServerProgram,
    pub agents: Vec<CodingAgent>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AgentChangeKind {
    Create,
    Edit,
    Delete,
    /// Nothing happens to this part. The note says why.
    Keep,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AgentLineKind {
    Same,
    Added,
    Removed,
    /// Stands for content that BeadSpec+ does not show.
    Hidden,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct AgentChangeLine {
    pub kind: AgentLineKind,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct AgentChange {
    pub part: AgentPartKind,
    pub kind: AgentChangeKind,
    pub title: String,
    pub path: String,
    /// The agent's own command that makes the change, where BeadSpec+ does not write the file.
    pub commands: Vec<String>,
    pub lines: Vec<AgentChangeLine>,
    pub notes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct AgentPlan {
    pub agent_id: AgentId,
    pub action: AgentActionKind,
    pub changes: Vec<AgentChange>,
    /// Something of the person's is in the way. They can choose to replace it.
    pub has_own_version: bool,
    pub replace_own: bool,
    /// Whether there is anything to do.
    pub does_something: bool,
    pub afterwards: String,
    /// Stands for exactly this plan.
    pub token: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AgentActionOutcome {
    Succeeded,
    /// Some parts were changed, and one was not.
    Partly,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct AgentActionResult {
    pub agent_id: AgentId,
    pub action: AgentActionKind,
    pub outcome: AgentActionOutcome,
    pub message: String,
}

/// Where to look, and where BeadSpec+ keeps its own notes about it.
struct Place {
    kind: EnvironmentKind,
    label: String,
    machine: Machine,
    store: Store,
}

impl Place {
    fn resolve(target_path: Option<&str>, data_dir: &Path) -> Result<Self, String> {
        let (kind, label, key, machine) = match TargetEnvironment::resolve(target_path)? {
            TargetEnvironment::Local => {
                let os = crate::tools::probe::local_os().display_name();
                (
                    EnvironmentKind::Local,
                    format!("This computer ({os})"),
                    "local".to_owned(),
                    Machine::Local(Local::this_computer(data_dir)?),
                )
            }
            TargetEnvironment::Wsl(wsl) => (
                EnvironmentKind::Wsl,
                format!("WSL: {}", wsl.distro),
                format!("wsl:{}", wsl.distro.to_lowercase()),
                Machine::Shell(Shell::Wsl(wsl)),
            ),
            TargetEnvironment::Ssh(ssh) => (
                EnvironmentKind::Ssh,
                format!("SSH host: {}", ssh.host_label()),
                format!("ssh:{}", ssh.host_label()),
                Machine::Shell(Shell::Ssh(ssh)),
            ),
        };
        Ok(Self {
            kind,
            label,
            machine,
            store: Store::new(data_dir, key),
        })
    }

    fn server(&self, facts: &Facts) -> AgentServerProgram {
        let program = facts.programs.get(SERVER);
        let version = program
            .filter(|program| program.version.starts_with(SERVER))
            .and_then(|program| parse_version(&program.version))
            .map(|version| version.to_string());
        let problem = match (program, &version) {
            (Some(_), Some(_)) => None,
            (Some(program), None) => Some(format!(
                "{} is there, but it does not start.",
                program.path
            )),
            (None, _) => Some(match self.kind {
                EnvironmentKind::Wsl => format!("There is no Linux build of {SERVER} in this WSL distribution, and the Windows one does not work there. Install BeadSpec+'s Linux package in it, or build the program and put it into ~/.local/bin."),
                EnvironmentKind::Ssh => format!("There is no {SERVER} on this host. Install BeadSpec+ there, or build the program for it and put it into ~/.local/bin."),
                _ => format!("The program {SERVER} was not found next to BeadSpec+, or BeadSpec+ runs from a place that changes with every start, as an AppImage does. Install BeadSpec+ with a package, or build the program and put it into ~/.local/bin."),
            }),
        };
        AgentServerProgram {
            path: program
                .filter(|_| problem.is_none())
                .map(|program| program.path.clone()),
            version,
            problem,
        }
    }

    async fn look(&self, ids: &[AgentId]) -> Result<Look<'_>, String> {
        let commands: Vec<&str> = ids.iter().map(|id| id.agent().command).collect();
        let facts = self.machine.facts(&commands).await?;
        let files = catalog::files(ids, &self.machine, &facts);
        let server = self.server(&facts);
        Ok(Look {
            machine: &self.machine,
            files: self.machine.read(&files).await?,
            records: self.store.load()?,
            facts,
            server,
        })
    }

    async fn report(&self) -> Result<CodingAgentsReport, String> {
        let look = self.look(&AgentId::ALL).await?;
        Ok(CodingAgentsReport {
            environment_kind: self.kind,
            environment_label: self.label.clone(),
            agents: AgentId::ALL.iter().map(|id| look.agent(*id)).collect(),
            server: look.server,
        })
    }

    async fn preview(
        &self,
        id: AgentId,
        action: AgentActionKind,
        replace_own: bool,
    ) -> Result<AgentPlan, String> {
        let look = self.look(&[id]).await?;
        let planned = look.plan(id, action, replace_own)?;
        Ok(describe(id, action, replace_own, &planned))
    }

    async fn apply(
        &self,
        id: AgentId,
        action: AgentActionKind,
        replace_own: bool,
        token: &str,
    ) -> Result<AgentActionResult, String> {
        // Two changes at once could undo each other's notes.
        static TURN: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
        let _turn = TURN.lock().await;

        let look = self.look(&[id]).await?;
        let agreed = look.plan(id, action, replace_own)?;
        if describe(id, action, replace_own, &agreed).token != token {
            return Err(
                "Something changed in the meantime. Nothing was written. Check the change again."
                    .into(),
            );
        }
        let mut done = 0;
        for part in &agreed {
            match self.carry_out(id, action, replace_own, part).await {
                Ok(()) => done += usize::from(part.change.kind != AgentChangeKind::Keep),
                Err(problem) => {
                    let earlier = if done > 0 {
                        "The other part was changed. "
                    } else {
                        ""
                    };
                    return Ok(AgentActionResult {
                        agent_id: id,
                        action,
                        outcome: if done > 0 {
                            AgentActionOutcome::Partly
                        } else {
                            AgentActionOutcome::Failed
                        },
                        message: format!("{earlier}{}: {problem}", part.change.path),
                    });
                }
            }
        }
        if let Some(part) = agreed.iter().find(|part| part.stuck) {
            return Ok(AgentActionResult {
                agent_id: id,
                action,
                outcome: if done > 0 {
                    AgentActionOutcome::Partly
                } else {
                    AgentActionOutcome::Failed
                },
                message: format!("{}: {}", part.change.path, part.change.notes.join(" ")),
            });
        }
        let agent = id.agent();
        let kept = agreed.iter().any(|part| part.own_version && !replace_own);
        let message = match (action, kept) {
            (AgentActionKind::Remove, false) => {
                format!("BeadSpec+ is removed from {}.", agent.name)
            }
            (AgentActionKind::Remove, true) => {
                format!("Removed from {}, except for what you changed.", agent.name)
            }
            (_, false) => format!("{} is set up. {}", agent.name, agent.afterwards),
            (_, true) => format!("Done. Your own version was kept. {}", agent.afterwards),
        };
        Ok(AgentActionResult {
            agent_id: id,
            action,
            outcome: AgentActionOutcome::Succeeded,
            message,
        })
    }

    /// Makes one agreed change. When the file changed meanwhile, for example because the
    /// agent saved something else, looks again and goes on only if our change is the same.
    async fn carry_out(
        &self,
        id: AgentId,
        action: AgentActionKind,
        replace_own: bool,
        agreed: &Planned,
    ) -> Result<(), String> {
        const MOVED_ON: &str = "the file changed meanwhile, so nothing was written. Try again.";
        for _ in 0..4 {
            let look = self.look(&[id]).await?;
            let planned = look
                .plan(id, action, replace_own)?
                .into_iter()
                .find(|part| part.change.part == agreed.change.part)
                .filter(|part| part.change == agreed.change && part.basis == agreed.basis)
                .ok_or(MOVED_ON)?;
            let before = self.store.load()?;
            let mut after = before.clone();
            planned.note.write(id, &mut after);
            // Noted first when something is added, and last when it goes. If BeadSpec+ stops in
            // between, it never takes its own entry for the person's.
            let adds = action != AgentActionKind::Remove && after != before;
            if adds {
                self.store.save(&after)?;
            }
            let result = planned.step.run(&self.machine).await;
            if result.is_ok() && !adds && after != before {
                self.store.save(&after)?;
            }
            // An exit code is not proof, and neither is a finished write.
            let confirmed = match self.look(&[id]).await {
                Ok(look) => look.confirm(id, action, &planned),
                Err(problem) => Err(problem),
            };
            match result {
                Ok(()) => return confirmed,
                Err(error) => {
                    // A program that was stopped can have made the change all the same.
                    if adds && confirmed.is_err() {
                        self.store.save(&before)?;
                    }
                    if let WriteError::Failed(problem) = error {
                        return Err(problem);
                    }
                }
            }
        }
        Err(MOVED_ON.into())
    }
}

fn describe(
    id: AgentId,
    action: AgentActionKind,
    replace_own: bool,
    planned: &[Planned],
) -> AgentPlan {
    let changes: Vec<AgentChange> = planned.iter().map(|part| part.change.clone()).collect();
    let basis: Vec<_> = planned.iter().map(|part| &part.basis).collect();
    let text = serde_json::to_vec(&(id, action, replace_own, &changes, basis)).unwrap_or_default();
    let token = Sha256::digest(&text);
    AgentPlan {
        agent_id: id,
        action,
        has_own_version: planned.iter().any(|part| part.own_version),
        replace_own,
        does_something: planned.iter().any(Planned::does_something),
        afterwards: id.agent().afterwards.into(),
        token: token.iter().map(|byte| format!("{byte:02x}")).collect(),
        changes,
    }
}

pub async fn inspect(
    target_path: Option<&str>,
    data_dir: &Path,
) -> Result<CodingAgentsReport, String> {
    Place::resolve(target_path, data_dir)?.report().await
}

pub async fn preview(
    target_path: Option<&str>,
    data_dir: &Path,
    id: AgentId,
    action: AgentActionKind,
    replace_own: bool,
) -> Result<AgentPlan, String> {
    let place = Place::resolve(target_path, data_dir)?;
    place.preview(id, action, replace_own).await
}

/// `token` is that of the plan the person agreed to. Any other change is refused.
pub async fn apply(
    target_path: Option<&str>,
    data_dir: &Path,
    id: AgentId,
    action: AgentActionKind,
    replace_own: bool,
    token: &str,
) -> Result<AgentActionResult, String> {
    let place = Place::resolve(target_path, data_dir)?;
    place.apply(id, action, replace_own, token).await
}

#[cfg(test)]
mod tests;

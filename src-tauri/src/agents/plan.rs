//! Compares what is there with what BeadSpec+ would write, and plans the change.
use std::collections::{BTreeSet, HashMap};

use serde_json::Value;

use super::catalog::skill_file;
use super::config::{self, Entry};
use super::ledger::{Records, ServerRecord, SkillRecord};
use super::machine::{hash, Content, Facts, Machine, Snapshot, WriteError};
use super::names::{SERVER_NAME, SKILL_NAME};
use super::{
    skill_text, AgentActionKind, AgentChange, AgentChangeKind, AgentChangeLine, AgentId,
    AgentLineKind, AgentPart, AgentPartKind, AgentPartState, AgentServerProgram, CodingAgent,
};
use crate::tools::version::parse_version;

use AgentPartState::{Current, Edited, Foreign, Missing, Outdated, ProgramMissing, Unreadable};

/// Everything that was read for one decision.
pub struct Look<'a> {
    pub machine: &'a Machine,
    pub facts: Facts,
    pub files: HashMap<String, Snapshot>,
    pub records: Records,
    pub server: AgentServerProgram,
}

/// What to do on the computer.
pub enum Step {
    Nothing,
    Write {
        path: String,
        text: String,
        expected: Option<String>,
        copy: String,
    },
    Delete {
        path: String,
        expected: String,
        copy: String,
        /// Goes too if it is empty then.
        folder: Option<String>,
    },
    Claude {
        program: String,
        path: String,
        expected: Option<String>,
        copy: String,
        /// The entry to take out first. It comes back if the new one is refused.
        old: Option<String>,
        new: Option<String>,
    },
}

/// What to write into BeadSpec+'s own list afterwards.
pub enum Note {
    Nothing,
    Server(ServerRecord),
    /// BeadSpec+'s entry in this file is gone.
    ServerGone(String),
    /// The file now has this content and is used by this agent.
    SkillFor(String, String),
    /// This agent does not need the file any more.
    SkillWithout(String),
}

pub struct Planned {
    pub change: AgentChange,
    pub step: Step,
    pub note: Note,
    /// The part has something the person wrote.
    pub own_version: bool,
    /// Stands for the present content, also for what is not shown, so that nothing else is
    /// replaced than what was there when the person agreed.
    pub basis: Option<String>,
    /// BeadSpec+ wrote this and cannot remove it now.
    pub stuck: bool,
}

impl Planned {
    pub fn does_something(&self) -> bool {
        !matches!((&self.step, &self.note), (Step::Nothing, Note::Nothing))
    }
}

impl Note {
    pub fn write(&self, id: AgentId, records: &mut Records) {
        match self {
            Self::Nothing => {}
            Self::Server(record) => {
                records.servers.insert(record.path.clone(), record.clone());
            }
            Self::ServerGone(path) => {
                records.servers.remove(path);
            }
            Self::SkillFor(path, hash) => {
                let record = records.skills.entry(path.clone()).or_insert(SkillRecord {
                    name: String::new(),
                    hash: String::new(),
                    agents: BTreeSet::new(),
                });
                record.name = SKILL_NAME.into();
                record.hash.clone_from(hash);
                record.agents.insert(id);
            }
            Self::SkillWithout(path) => {
                if let Some(record) = records.skills.get_mut(path) {
                    record.agents.remove(&id);
                    if record.agents.is_empty() {
                        records.skills.remove(path);
                    }
                }
            }
        }
    }
}

impl Step {
    pub async fn run(&self, machine: &Machine) -> Result<(), WriteError> {
        match self {
            Self::Nothing => Ok(()),
            Self::Write {
                path,
                text,
                expected,
                copy,
            } => machine.write(path, text, expected.as_deref(), copy).await,
            Self::Delete {
                path,
                expected,
                copy,
                folder,
            } => {
                machine.delete(path, expected, copy).await?;
                if let Some(folder) = folder {
                    machine.remove_folder(folder).await;
                }
                Ok(())
            }
            Self::Claude {
                program,
                path,
                expected,
                copy,
                old,
                new,
            } => {
                machine.keep_copy(path, expected.as_deref(), copy).await?;
                let failed = |what: &str| {
                    WriteError::Failed(format!("Claude Code did not accept the change. {what}"))
                };
                let run = |args: &'static [&'static str], input: String| async move {
                    machine.run(program, args, &input).await == Ok(true)
                };
                if old.is_some() && !run(&CLAUDE_REMOVE, String::new()).await {
                    return Err(failed("Nothing was changed."));
                }
                let Some(new) = new else {
                    return Ok(());
                };
                if run(&CLAUDE_ADD, new.clone()).await {
                    return Ok(());
                }
                match old {
                    None => Err(failed("Nothing was changed.")),
                    Some(old) if run(&CLAUDE_ADD, old.clone()).await => {
                        Err(failed("Your earlier entry is back."))
                    }
                    Some(_) => Err(failed(
                        "The earlier entry is gone. A copy of the file is in BeadSpec+'s folder agent-backups.",
                    )),
                }
            }
        }
    }
}

const CLAUDE_ADD: [&str; 6] = ["mcp", "add-json", "--scope", "user", SERVER_NAME, "-"];
const CLAUDE_REMOVE: [&str; 5] = ["mcp", "remove", "--scope", "user", SERVER_NAME];

/// The entry of one agent, as it is in the file.
struct ServerView<'a> {
    path: String,
    place: &'static [&'static str],
    snapshot: &'a Snapshot,
    entry: Option<Entry>,
    state: AgentPartState,
    problem: Option<String>,
    /// BeadSpec+'s own note, if it is about this file.
    record: Option<&'a ServerRecord>,
}

struct SkillView<'a> {
    path: String,
    /// The name of the file in BeadSpec+'s notes.
    key: &'a str,
    snapshot: &'a Snapshot,
    state: AgentPartState,
    problem: Option<String>,
    record: Option<&'a SkillRecord>,
}

fn line(kind: AgentLineKind, text: impl Into<String>) -> AgentChangeLine {
    AgentChangeLine {
        kind,
        text: text.into(),
    }
}

fn added(lines: &[String]) -> Vec<AgentChangeLine> {
    let lines = lines.iter();
    lines.map(|text| line(AgentLineKind::Added, text)).collect()
}

fn removed(lines: &[String]) -> Vec<AgentChangeLine> {
    let lines = lines.iter();
    lines
        .map(|text| line(AgentLineKind::Removed, text))
        .collect()
}

/// The shortest list of removed and added lines that leads from `old` to `new`.
pub(super) fn difference(old: &[String], new: &[String]) -> Vec<AgentChangeLine> {
    /// Two texts of this many lines need a table of four million cells.
    const LONGEST: usize = 2000;
    if old.len() > LONGEST || new.len() > LONGEST {
        return [removed(old), added(new)].concat();
    }
    // common[i][j]: how many lines old[i..] and new[j..] have in common.
    let mut common = vec![vec![0u32; new.len() + 1]; old.len() + 1];
    for i in (0..old.len()).rev() {
        for j in (0..new.len()).rev() {
            common[i][j] = if old[i] == new[j] {
                common[i + 1][j + 1] + 1
            } else {
                common[i + 1][j].max(common[i][j + 1])
            };
        }
    }
    let (mut i, mut j) = (0, 0);
    let mut lines = Vec::new();
    while i < old.len() || j < new.len() {
        if i < old.len() && j < new.len() && old[i] == new[j] {
            lines.push(line(AgentLineKind::Same, &old[i]));
            (i, j) = (i + 1, j + 1);
        } else if i < old.len() && (j == new.len() || common[i + 1][j] >= common[i][j + 1]) {
            lines.push(line(AgentLineKind::Removed, &old[i]));
            i += 1;
        } else {
            lines.push(line(AgentLineKind::Added, &new[j]));
            j += 1;
        }
    }
    lines
}

fn lines_of(text: &str) -> Vec<String> {
    text.lines().map(str::to_owned).collect()
}

/// A name that sorts by time, as `machine` needs to drop the oldest copies.
fn copy_name(id: AgentId, part: &str) -> String {
    let time = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |time| time.as_millis());
    format!("{}-{part}-{time}", id.agent().command)
}

fn names(ids: impl Iterator<Item = AgentId>) -> String {
    ids.map(|id| id.agent().name).collect::<Vec<_>>().join(", ")
}

impl Look<'_> {
    fn version(&self, id: AgentId) -> Option<String> {
        let program = id.program(&self.facts).0?;
        parse_version(&program.version).map(|version| version.to_string())
    }

    /// A path as a person writes it.
    fn short(&self, path: &str) -> String {
        match path.strip_prefix(&self.facts.home) {
            Some(rest) if rest.starts_with(['/', '\\']) => format!("~{rest}"),
            _ => path.to_owned(),
        }
    }

    fn snapshot(&self, path: &str) -> &Snapshot {
        static UNREAD: std::sync::LazyLock<Snapshot> = std::sync::LazyLock::new(|| Snapshot {
            content: Content::Problem("was not read".into()),
            writable: false,
            real: String::new(),
        });
        self.files.get(path).unwrap_or(&UNREAD)
    }

    fn server_view(&self, id: AgentId) -> ServerView<'_> {
        let version = self.version(id);
        let places = id.places(version.as_deref());
        let mut files = id.config_files(self.machine, &self.facts);
        // Claude Code uses the older file alone, as long as it is there.
        if id == AgentId::ClaudeCode && self.snapshot(&files[0]).content != Content::Missing {
            files.truncate(1);
        }
        let mut problem = None;
        let mut found = None;
        for path in &files {
            let text = match &self.snapshot(path).content {
                Content::Missing => continue,
                Content::Problem(text) => {
                    problem.get_or_insert((path, text.clone()));
                    continue;
                }
                Content::Text(text) => text,
            };
            for place in places {
                match config::read(id.format(), text, place) {
                    Ok(Some(entry)) => found = found.or(Some((path, *place, entry))),
                    Ok(None) => {}
                    Err(text) => {
                        problem.get_or_insert((path, format!("cannot be used: {text}")));
                    }
                }
            }
        }
        let mut records = files.iter().map(|path| self.records.servers.get(path));
        let recorded = records.find_map(|record| record);
        if let Some((path, problem)) = problem {
            return ServerView {
                path: path.clone(),
                place: places[0],
                snapshot: self.snapshot(path),
                entry: None,
                state: Unreadable,
                problem: Some(problem),
                record: recorded,
            };
        }
        let Some((path, place, entry)) = found else {
            let there = |path: &&String| self.snapshot(path).content != Content::Missing;
            let path = files.iter().find(there).or(files.last());
            let path = path.cloned().unwrap_or_default();
            return ServerView {
                snapshot: self.snapshot(&path),
                path,
                place: places[0],
                entry: None,
                state: Missing,
                problem: None,
                record: recorded,
            };
        };
        let record = self.records.servers.get(path);
        let wanted = self.server.path.as_deref();
        let wanted = wanted.map(|server| config::comparable_fields(&id.entry(server, place).0));
        let ours = record.is_some_and(|record| record.ours == entry.ours);
        let misplaced = id.wrong_place(version.as_deref(), place);
        let state = if wanted.as_ref() == Some(&entry.ours) && !misplaced {
            Current
        } else if ours && wanted.is_none() {
            ProgramMissing
        } else if ours {
            Outdated
        } else if record.is_some() {
            Edited
        } else {
            Foreign
        };
        ServerView {
            path: path.clone(),
            place,
            snapshot: self.snapshot(path),
            entry: Some(entry),
            state,
            problem: None,
            record,
        }
    }

    fn skill_view(&self, id: AgentId) -> SkillView<'_> {
        let path = skill_file(id, self.machine, &self.facts);
        let snapshot = self.snapshot(&path);
        let key = snapshot.real.as_str();
        let record = self.records.skills.get(key);
        let mut problem = None;
        let state = match &snapshot.content {
            Content::Missing => Missing,
            Content::Problem(text) => {
                problem = Some(text.clone());
                Unreadable
            }
            Content::Text(text) if *text == skill_text() => Current,
            Content::Text(text) => match record {
                Some(record) if record.hash == hash(text.as_bytes()) => Outdated,
                Some(_) => Edited,
                None => Foreign,
            },
        };
        SkillView {
            path,
            key,
            snapshot,
            state,
            problem,
            record,
        }
    }

    pub fn agent(&self, id: AgentId) -> CodingAgent {
        let about = id.agent();
        let (program, other) = id.program(&self.facts);
        let version = self.version(id);
        let server = self.server_view(id);
        let skill = self.skill_view(id);

        let skill_recorded = skill
            .record
            .is_some_and(|record| record.agents.contains(&id));
        let recorded = server.record.is_some() || skill_recorded;
        let states = [server.state, skill.state];
        let complete = states == [Current; 2];

        let unusable = |path: &str, problem: &Option<String>, writable: bool, state| {
            let path = self.short(path);
            match problem {
                Some(problem) => Some(format!(
                    "{path} {problem}. BeadSpec+ does not change the file until that is repaired."
                )),
                None if !writable && state != Current => Some(format!(
                    "{path} is read-only, so BeadSpec+ does not change it."
                )),
                None => None,
            }
        };
        let blocked = if program.is_none() {
            None
        } else {
            id.unsuitable(version.as_deref())
                .or_else(|| id.unclear_folder(self.machine, &self.facts))
                .or_else(|| {
                    unusable(
                        &server.path,
                        &server.problem,
                        server.snapshot.writable,
                        server.state,
                    )
                })
                .or_else(|| {
                    unusable(
                        &skill.path,
                        &skill.problem,
                        skill.snapshot.writable,
                        skill.state,
                    )
                })
                .or_else(|| {
                    let missing = self.server.problem.is_some();
                    missing.then(|| "BeadSpec+'s MCP server is missing here. See above.".to_owned())
                })
        };
        let mut actions = Vec::new();
        if program.is_some() && blocked.is_none() && !complete {
            actions.push(if recorded {
                AgentActionKind::Update
            } else {
                AgentActionKind::Install
            });
        }
        if recorded {
            actions.push(AgentActionKind::Remove);
        }

        let mut server_notes = Vec::new();
        if server.entry.as_ref().is_some_and(|entry| entry.off) {
            server_notes.push(format!("You switched it off in {}.", about.name));
        }
        if server.state == Current && server.record.is_none() {
            server_notes
                .push("You added this entry yourself. BeadSpec+ will not remove it.".into());
        }
        let mut skill_notes = Vec::new();
        if let Some(record) = skill.record.filter(|_| skill.state != Missing) {
            let others = names(record.agents.iter().copied().filter(|other| *other != id));
            if !others.is_empty() {
                skill_notes.push(format!("The same file is used by {others}."));
            }
        }
        CodingAgent {
            id,
            name: about.name.into(),
            command: about.command.into(),
            found: program.is_some(),
            version,
            program_path: program.map(|program| program.path.clone()),
            config_folder: self.short(&id.config_folder(self.machine, &self.facts)),
            parts: vec![
                AgentPart {
                    kind: AgentPartKind::Skill,
                    state: skill.state,
                    path: self.short(&skill.path),
                    notes: skill_notes,
                    off: false,
                },
                AgentPart {
                    kind: AgentPartKind::Server,
                    state: server.state,
                    path: self.short(&server.path),
                    notes: server_notes,
                    off: server.entry.as_ref().is_some_and(|entry| entry.off),
                },
            ],
            blocked: blocked.or(other),
            actions,
            works: about.works.iter().map(|text| (*text).into()).collect(),
            limits: about.limits.iter().map(|text| (*text).into()).collect(),
            checked_with: about.checked_with.into(),
        }
    }

    pub fn plan(
        &self,
        id: AgentId,
        action: AgentActionKind,
        replace_own: bool,
    ) -> Result<Vec<Planned>, String> {
        let agent = self.agent(id);
        if action == AgentActionKind::Remove {
            return Ok(self.with_basis(
                id,
                self.remove_server(id, replace_own)?,
                self.remove_skill(id, replace_own),
            ));
        }
        if !agent.found {
            return Err(format!("{} was not found here.", agent.name));
        }
        if let Some(reason) = agent.blocked {
            return Err(reason);
        }
        let program = self.server.path.as_deref().unwrap_or_default();
        Ok(self.with_basis(
            id,
            self.add_server(id, program, replace_own)?,
            self.add_skill(id, replace_own),
        ))
    }

    fn with_basis(&self, id: AgentId, mut server: Planned, mut skill: Planned) -> Vec<Planned> {
        let entry = self.server_view(id).entry;
        server.basis = entry.map(|entry| hash(entry.whole.to_string().as_bytes()));
        skill.basis = self.skill_view(id).snapshot.hash();
        vec![server, skill]
    }

    fn change(&self, part: AgentPartKind, kind: AgentChangeKind, path: &str) -> AgentChange {
        let what = match part {
            AgentPartKind::Skill => "the skill",
            AgentPartKind::Server => "the MCP server",
        };
        let title = match kind {
            AgentChangeKind::Create => format!("Add {what}"),
            AgentChangeKind::Edit => format!("Update {what}"),
            AgentChangeKind::Delete => format!("Remove {what}"),
            AgentChangeKind::Keep => format!("No change to {what}"),
        };
        AgentChange {
            part,
            kind,
            title,
            path: self.short(path),
            commands: vec![],
            lines: vec![],
            notes: vec![],
        }
    }

    fn keep(&self, part: AgentPartKind, path: &str, note: Option<String>, own: bool) -> Planned {
        let mut change = self.change(part, AgentChangeKind::Keep, path);
        change.notes.extend(note);
        Planned {
            change,
            step: Step::Nothing,
            note: Note::Nothing,
            own_version: own,
            basis: None,
            stuck: false,
        }
    }

    /// Leaves something of BeadSpec+'s where it is, because it cannot be removed.
    fn stuck(&self, part: AgentPartKind, path: &str, note: String) -> Planned {
        Planned {
            stuck: true,
            ..self.keep(part, path, Some(note), false)
        }
    }

    fn add_server(&self, id: AgentId, program: &str, replace: bool) -> Result<Planned, String> {
        let view = self.server_view(id);
        let part = AgentPartKind::Server;
        let own = matches!(view.state, Edited | Foreign);
        if view.state == Current {
            let note = "It is already set up.".to_owned();
            return Ok(self.keep(part, &view.path, Some(note), false));
        }
        if own && !replace {
            let note = if view.state == Edited {
                "You changed this entry. BeadSpec+ leaves it as it is."
            } else {
                "There is an entry with this name that BeadSpec+ did not write. BeadSpec+ leaves it as it is."
            };
            return Ok(self.keep(part, &view.path, Some(note.into()), true));
        }

        let place = id.places(self.version(id).as_deref())[0];
        // OpenCode 2 also reads the older place. A second entry would only confuse.
        let moves = view.entry.is_some() && id.wrong_place(self.version(id).as_deref(), view.place);
        let place = if view.entry.is_some() && !moves {
            view.place
        } else {
            place
        };
        let (ours, fresh) = id.entry(program, place);
        let all: config::Fields = ours.iter().chain(&fresh).cloned().collect();
        let updates = view.entry.as_ref().is_some_and(|entry| !entry.remote) && !moves;
        let shown = config::show(id.format(), place, if updates { &ours } else { &all });

        let mut change = self.change(
            part,
            if view.entry.is_some() {
                AgentChangeKind::Edit
            } else {
                AgentChangeKind::Create
            },
            &view.path,
        );
        change.lines = match (&view.entry, view.record) {
            (None, _) => added(&shown),
            (Some(_), Some(record)) if !own => difference(&record.lines, &shown),
            // It can hold a password, so it is only mentioned.
            (Some(_), _) => {
                let mut lines = vec![line(AgentLineKind::Hidden, "your present settings")];
                lines.extend(added(&shown));
                lines
            }
        };
        if view.entry.is_some() {
            change.notes.push(if updates {
                "Other settings in this entry stay as they are.".into()
            } else {
                "The whole entry is replaced.".into()
            });
        }
        let text = match &view.snapshot.content {
            Content::Text(text) => text.as_str(),
            _ => "",
        };
        let new_file = view.snapshot.content == Content::Missing;
        change.notes.push(if new_file {
            "The file is new.".into()
        } else {
            "Everything else in the file stays, and a copy of it is kept.".into()
        });

        let copy = copy_name(id, "settings");
        let expected = view.snapshot.hash();
        // An update must not forget what the first change made.
        let (mut made_file, mut new_groups) = match view.record {
            Some(record) if view.entry.is_some() => (record.new_file, record.new_groups),
            _ => (new_file, 0),
        };
        let step = if id == AgentId::ClaudeCode {
            made_file = false;
            let old = view.entry.as_ref().map(|entry| entry.whole.to_string());
            let mut new = match &view.entry {
                Some(entry) if updates => entry.whole.clone(),
                _ => Value::Object(serde_json::Map::new()),
            };
            for (key, value) in &ours {
                new[*key] = value.clone();
            }
            if old.is_some() {
                change.commands.push(claude_command(&CLAUDE_REMOVE));
            }
            change.commands.push(claude_command(&CLAUDE_ADD));
            Step::Claude {
                program: self.claude()?,
                path: view.path.clone(),
                expected,
                copy,
                old,
                new: Some(new.to_string()),
            }
        } else {
            let mut text = text.to_owned();
            let failed = |problem| format!("{}: {problem}", self.short(&view.path));
            if moves {
                text =
                    config::remove(id.format(), &text, view.place, new_groups).map_err(failed)?;
                new_groups = 0;
            }
            let written = config::write(id.format(), &text, place, &ours, &fresh);
            let written = written.map_err(failed)?;
            if new_groups == 0 {
                new_groups = written.new_groups;
            }
            Step::Write {
                path: view.path.clone(),
                text: written.text,
                expected,
                copy,
            }
        };
        let record = ServerRecord {
            agent: id,
            name: SERVER_NAME.into(),
            path: view.path.clone(),
            ours: config::comparable_fields(&ours),
            lines: config::show(id.format(), place, &ours),
            new_file: made_file,
            new_groups,
        };
        Ok(Planned {
            change,
            step,
            note: Note::Server(record),
            own_version: own,
            basis: None,
            stuck: false,
        })
    }

    fn claude(&self) -> Result<String, String> {
        let program = AgentId::ClaudeCode.program(&self.facts).0;
        program.map(|program| program.path.clone()).ok_or_else(|| {
            "Claude Code is not here any more. Only its own command can change this file.".into()
        })
    }

    fn remove_server(&self, id: AgentId, replace: bool) -> Result<Planned, String> {
        let view = self.server_view(id);
        let part = AgentPartKind::Server;
        let keep = |note: String| self.keep(part, &view.path, Some(note), false);
        let Some(entry) = &view.entry else {
            if let Some(problem) = &view.problem {
                let note = "BeadSpec+ does not change the file until that is repaired.";
                let note = format!("The file {problem}. {note}");
                return Ok(match view.record {
                    Some(_) => self.stuck(part, &view.path, note),
                    None => keep(note),
                });
            }
            let mut kept = keep("It is not there.".into());
            if let Some(record) = view.record {
                kept.note = Note::ServerGone(record.path.clone());
            }
            return Ok(kept);
        };
        let Some(record) = view.record else {
            let note = "BeadSpec+ did not write this entry, so it stays.";
            return Ok(keep(note.into()));
        };
        let own = view.state == Edited;
        if own && !replace {
            let note = "You changed this entry. BeadSpec+ leaves it as it is.".to_owned();
            return Ok(self.keep(part, &view.path, Some(note), true));
        }
        if !view.snapshot.writable {
            let note = "The file is read-only, so the entry stays.";
            return Ok(self.stuck(part, &view.path, note.into()));
        }
        let mut change = self.change(part, AgentChangeKind::Delete, &view.path);
        change.lines = if own {
            vec![line(AgentLineKind::Hidden, "your present settings")]
        } else {
            removed(&record.lines)
        };
        let extra = entry.whole.as_object().is_some_and(|settings| {
            let ours = record.ours.as_object();
            settings.iter().any(|(key, value)| {
                !["type", "args"].contains(&key.as_str())
                    && !(key == "enabled" && *value == Value::Bool(true))
                    && !ours.is_some_and(|ours| ours.contains_key(key))
            })
        });
        if extra {
            let note = "Settings that you added to this entry go with it.";
            change.notes.push(note.into());
        }
        let rest = "Everything else in the file stays, and a copy of it is kept.";
        change.notes.push(rest.into());

        let copy = copy_name(id, "settings");
        let expected = view.snapshot.hash();
        let step = if id == AgentId::ClaudeCode {
            let Ok(program) = self.claude() else {
                let note = "Claude Code is not here any more, and only its own command can change this file. So the entry stays.";
                return Ok(self.stuck(part, &view.path, note.into()));
            };
            change.commands.push(claude_command(&CLAUDE_REMOVE));
            Step::Claude {
                program,
                path: view.path.clone(),
                expected,
                copy,
                old: Some(entry.whole.to_string()),
                new: None,
            }
        } else {
            let text = match &view.snapshot.content {
                Content::Text(text) => text.as_str(),
                _ => "",
            };
            let new = config::remove(id.format(), text, view.place, record.new_groups)
                .map_err(|problem| format!("{}: {problem}", self.short(&view.path)))?;
            match expected {
                Some(expected) if record.new_file && matches!(new.trim(), "" | "{}") => {
                    let note =
                        "BeadSpec+ made this file and nothing else is in it, so it is deleted.";
                    change.notes = vec![note.into()];
                    Step::Delete {
                        path: view.path.clone(),
                        expected,
                        copy,
                        folder: None,
                    }
                }
                expected => Step::Write {
                    path: view.path.clone(),
                    text: new,
                    expected,
                    copy,
                },
            }
        };
        Ok(Planned {
            change,
            step,
            note: Note::ServerGone(view.path.clone()),
            own_version: own,
            basis: None,
            stuck: false,
        })
    }

    fn add_skill(&self, id: AgentId, replace: bool) -> Planned {
        let view = self.skill_view(id);
        let part = AgentPartKind::Skill;
        let new = skill_text();
        let new_hash = hash(new.as_bytes());
        let uses = Note::SkillFor(view.key.to_owned(), new_hash);
        if view.state == Current {
            let used = view
                .record
                .is_some_and(|record| record.agents.contains(&id));
            let Some(record) = view.record.filter(|_| !used) else {
                return self.keep(part, &view.path, Some("It is already there.".into()), false);
            };
            let others = names(record.agents.iter().copied());
            let note = format!(
                "It is already there for {others}. {} uses the same file.",
                id.agent().name
            );
            let mut kept = self.keep(part, &view.path, Some(note), false);
            kept.note = uses;
            return kept;
        }
        let own = matches!(view.state, Edited | Foreign);
        if own && !replace {
            let note = if view.state == Edited {
                "You changed this file. BeadSpec+ leaves it as it is."
            } else {
                "There is a file with this name that BeadSpec+ did not write. BeadSpec+ leaves it as it is."
            };
            let mut kept = self.keep(part, &view.path, Some(note.into()), true);
            // The skill is BeadSpec+'s own text, so the difference can be shown.
            if let (Edited, Content::Text(old)) = (view.state, &view.snapshot.content) {
                kept.change.lines = difference(&lines_of(&new), &lines_of(old));
                kept.change
                    .notes
                    .push("Below is what you changed, compared to BeadSpec+'s version.".into());
            }
            return kept;
        }
        let create = view.state == Missing;
        let kind = if create {
            AgentChangeKind::Create
        } else {
            AgentChangeKind::Edit
        };
        let mut change = self.change(part, kind, &view.path);
        change.lines = match (&view.snapshot.content, view.state) {
            (Content::Text(_), Foreign) => {
                let mut lines = vec![line(AgentLineKind::Hidden, "the present file")];
                lines.extend(added(&lines_of(&new)));
                lines
            }
            (Content::Text(old), _) => difference(&lines_of(old), &lines_of(&new)),
            _ => added(&lines_of(&new)),
        };
        if !create {
            change
                .notes
                .push("A copy of the present file is kept.".into());
        }
        let shared: Vec<&str> = (id.agent().skill_shared_with.iter().copied())
            .filter(|name| *name != id.agent().name)
            .collect();
        if !shared.is_empty() {
            let shared = shared.join(", ");
            change.notes.push(format!(
                "This folder is shared: {shared} can see the skill as well."
            ));
        }
        Planned {
            change,
            step: Step::Write {
                path: view.path.clone(),
                text: new,
                expected: view.snapshot.hash(),
                copy: copy_name(id, "skill"),
            },
            note: uses,
            own_version: own,
            basis: None,
            stuck: false,
        }
    }

    fn remove_skill(&self, id: AgentId, replace: bool) -> Planned {
        let view = self.skill_view(id);
        let part = AgentPartKind::Skill;
        let keep = |note: String, own| self.keep(part, &view.path, Some(note), own);
        let without = || Note::SkillWithout(view.key.to_owned());
        let Some(record) = view.record.filter(|record| record.agents.contains(&id)) else {
            let note = match (view.state, view.record) {
                (Missing, _) => "It is not there.".to_owned(),
                (_, Some(record)) => {
                    let others = names(record.agents.iter().copied());
                    format!("It was installed for {others} and stays.")
                }
                _ => "BeadSpec+ did not write this file, so it stays.".to_owned(),
            };
            return keep(note, false);
        };
        let others = names(record.agents.iter().copied().filter(|other| *other != id));
        if !others.is_empty() {
            let mut kept = keep(
                format!("The file stays, because it is also used by {others}."),
                false,
            );
            kept.note = without();
            return kept;
        }
        let expected = match (view.state, view.snapshot.hash()) {
            (Missing, _) => {
                let mut kept = keep("It is not there.".into(), false);
                kept.note = without();
                return kept;
            }
            (_, Some(expected)) if view.snapshot.writable => expected,
            _ => {
                let note = "The file cannot be changed, so it stays.";
                return self.stuck(part, &view.path, note.into());
            }
        };
        let own = view.state == Edited;
        if own && !replace {
            let note = "You changed this file. BeadSpec+ leaves it as it is.";
            return keep(note.into(), true);
        }
        let mut change = self.change(part, AgentChangeKind::Delete, &view.path);
        change.notes.push(
            "The file is deleted, and its folder if nothing else is in it. A copy is kept.".into(),
        );
        Planned {
            change,
            step: Step::Delete {
                path: view.path.clone(),
                expected,
                copy: copy_name(id, "skill"),
                folder: Some(id.skill_folder(self.machine, &self.facts)),
            },
            note: without(),
            own_version: own,
            basis: None,
            stuck: false,
        }
    }

    /// Whether a change had the expected result.
    pub fn confirm(
        &self,
        id: AgentId,
        action: AgentActionKind,
        planned: &Planned,
    ) -> Result<(), String> {
        if planned.change.kind == AgentChangeKind::Keep {
            return Ok(());
        }
        let state = match planned.change.part {
            AgentPartKind::Skill => self.skill_view(id).state,
            AgentPartKind::Server => self.server_view(id).state,
        };
        let expected = match action {
            AgentActionKind::Remove => Missing,
            _ => Current,
        };
        if state == expected {
            Ok(())
        } else {
            Err("the change was made, but the result is not as expected. Check again.".into())
        }
    }
}

fn claude_command(args: &[&str]) -> String {
    format!("claude {}", args.join(" "))
}

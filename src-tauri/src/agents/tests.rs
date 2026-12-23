use std::path::PathBuf;

use super::machine::tests::machines;
use super::names::{SERVER_NAME, SKILL_NAME};
use super::AgentPartState::*;
use super::*;

const SECRET: &str = "s3cret-token";
/// The agents whose files BeadSpec writes itself.
const FILE_AGENTS: [AgentId; 4] = [
    AgentId::Codex,
    AgentId::Opencode,
    AgentId::Antigravity,
    AgentId::Pi,
];

/// A computer in a temporary folder, with stand-ins that only tell a version. No real agent
/// is started and no real settings are read.
struct Trial {
    root: tempfile::TempDir,
    place: Place,
}

fn program(root: &Path, name: &str, version: &str) -> PathBuf {
    let bin = root.join("bin");
    std::fs::create_dir_all(&bin).unwrap();
    #[cfg(windows)]
    let (path, text) = (
        bin.join(format!("{name}.cmd")),
        format!("@echo {version}\r\n"),
    );
    #[cfg(not(windows))]
    let (path, text) = (bin.join(name), format!("#!/bin/sh\necho '{version}'\n"));
    std::fs::write(&path, text).unwrap();
    make_runnable(&path);
    path
}

fn make_runnable(_path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(_path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
}

/// The same computer twice: reached directly, and through the scripts for WSL and SSH.
fn trials() -> Vec<Trial> {
    let kinds = machines(tempfile::tempdir().unwrap().path()).len();
    (0..kinds)
        .map(|index| {
            let root = tempfile::tempdir().unwrap();
            program(root.path(), "codex", "codex-cli 0.179.0");
            program(root.path(), "opencode", "1.19.6");
            program(root.path(), "agy", "1.6.2");
            program(root.path(), "pi", "1.11.0");
            let server = program(root.path(), SERVER, "beadspec-mcp 0.9.0");
            let mut machine = machines(root.path()).swap_remove(index);
            if let Machine::Local(local) = &mut machine {
                local.server = Some(server);
            }
            let place = Place {
                kind: EnvironmentKind::Local,
                label: "Test".into(),
                machine,
                store: Store::new(&root.path().join("data"), "local".into()),
            };
            Trial { root, place }
        })
        .collect()
}

impl Trial {
    fn home(&self, path: &str) -> PathBuf {
        path.split('/')
            .fold(self.root.path().join("home"), |all, part| all.join(part))
    }

    fn write(&self, path: &str, text: &str) {
        let path = self.home(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn read(&self, path: &str) -> String {
        std::fs::read_to_string(self.home(path)).unwrap()
    }

    /// As an older BeadSpec in another place would have left it.
    fn make_older(&self, id: AgentId) {
        let mut records = self.place.store.load().unwrap();
        let file = settings_file(id);
        self.write(file, &self.read(file).replace(SERVER, "old-program"));
        let record = server_record(&mut records, id);
        let old = record.ours.to_string().replace(SERVER, "old-program");
        record.ours = serde_json::from_str(&old).unwrap();
        for line in &mut record.lines {
            *line = line.replace(SERVER, "old-program");
        }
        self.write(&skill(id), "older skill\n");
        for record in records.skills.values_mut() {
            record.hash = machine::hash(b"older skill\n");
        }
        self.place.store.save(&records).unwrap();
    }

    async fn agent(&self, id: AgentId) -> CodingAgent {
        let report = self.place.report().await.unwrap();
        assert!(!format!("{report:?}").contains(SECRET));
        report.agents.into_iter().find(|a| a.id == id).unwrap()
    }

    async fn states(&self, id: AgentId) -> [AgentPartState; 2] {
        let agent = self.agent(id).await;
        [agent.parts[0].state, agent.parts[1].state]
    }

    /// Previews and agrees, as the page does. Nothing it shows may be a secret.
    async fn act(&self, id: AgentId, action: AgentActionKind, replace: bool) -> AgentActionResult {
        let plan = self.place.preview(id, action, replace).await.unwrap();
        assert!(!format!("{plan:?}").contains(SECRET), "{plan:?}");
        let result = self.place.apply(id, action, replace, &plan.token).await;
        let result = result.unwrap();
        assert!(!format!("{result:?}").contains(SECRET));
        result
    }

    async fn succeeds(&self, id: AgentId, action: AgentActionKind, replace: bool) {
        let result = self.act(id, action, replace).await;
        assert_eq!(result.outcome, AgentActionOutcome::Succeeded, "{result:?}");
    }
}

use AgentActionKind::{Install, Remove, Update};

fn server_record(records: &mut ledger::Records, id: AgentId) -> &mut ledger::ServerRecord {
    let mut records = records.servers.values_mut();
    records.find(|record| record.agent == id).unwrap()
}

fn settings_file(id: AgentId) -> &'static str {
    match id {
        AgentId::ClaudeCode => ".claude.json",
        AgentId::Codex => ".codex/config.toml",
        AgentId::Opencode => ".config/opencode/opencode.json",
        AgentId::Antigravity => ".gemini/config/mcp_config.json",
        AgentId::Pi => ".pi/agent/mcp.json",
    }
}

fn skill(id: AgentId) -> String {
    let folder = match id {
        AgentId::ClaudeCode => ".claude/skills",
        AgentId::Antigravity => ".gemini/config/skills",
        _ => ".agents/skills",
    };
    format!("{folder}/{SKILL_NAME}/SKILL.md")
}

/// Settings of a person, with a secret and what the format allows.
fn own_settings(id: AgentId) -> String {
    match id {
        AgentId::Codex => format!("# mine\nmodel = \"x\"\n\n[mcp_servers.other]\ncommand = \"o\" # keep\nenv = {{ KEY = \"{SECRET}\" }}\n"),
        AgentId::Opencode => format!("{{\n  // mine\n  \"mcp\": {{\n    \"other\": {{ \"type\": \"local\", \"command\": [\"o\"], \"environment\": {{ \"K\": \"{SECRET}\" }} }}, // keep\n  }},\n}}\n"),
        AgentId::Antigravity => format!("{{\n  // mine\n  \"mcpServers\": {{\n    \"other\": {{ \"command\": \"o\", \"env\": {{ \"K\": \"{SECRET}\" }} }} // keep\n  }}\n}}\n"),
        _ => format!("{{\n  \"z\": 1,\n  \"mcpServers\": {{\n    \"other\": {{ \"command\": \"o\", \"env\": {{ \"K\": \"{SECRET}\" }} }}\n  }},\n  \"a\": 2\n}}\n"),
    }
}

#[tokio::test]
async fn a_fresh_install_can_be_repeated_and_leaves_nothing_behind() {
    for trial in trials() {
        for id in FILE_AGENTS {
            let agent = trial.agent(id).await;
            assert!(agent.found && agent.blocked.is_none(), "{agent:?}");
            assert_eq!(agent.actions, [Install]);
            assert!(agent.config_folder.starts_with('~'), "{agent:?}");
            assert_eq!(trial.states(id).await, [Missing, Missing]);

            trial.succeeds(id, Install, false).await;
            assert_eq!(trial.states(id).await, [Current, Current]);
            assert_eq!(trial.agent(id).await.actions, [Remove]);
            assert_eq!(trial.read(&skill(id)), skill_text());
            // A version with other names has to find these.
            let mut records = trial.place.store.load().unwrap();
            assert_eq!(server_record(&mut records, id).name, SERVER_NAME);
            assert!(records
                .skills
                .values()
                .all(|record| record.name == SKILL_NAME));

            // Again: nothing to do, and nothing done.
            let before = trial.read(settings_file(id));
            let plan = trial.place.preview(id, Install, false).await.unwrap();
            assert!(!plan.does_something, "{plan:?}");
            trial.succeeds(id, Install, false).await;
            assert_eq!(trial.read(settings_file(id)), before);

            trial.succeeds(id, Remove, false).await;
            assert_eq!(trial.states(id).await, [Missing, Missing]);
            assert!(!trial.home(settings_file(id)).exists(), "{id:?}");
            let folder = trial.home(&skill(id)).parent().unwrap().to_owned();
            assert!(!folder.exists());
            trial.succeeds(id, Remove, false).await;
        }
    }
}

#[tokio::test]
async fn the_rest_of_a_file_comes_back_exactly() {
    for trial in trials() {
        for id in FILE_AGENTS {
            let own = own_settings(id);
            trial.write(settings_file(id), &own);
            trial.succeeds(id, Install, false).await;
            let with = trial.read(settings_file(id));
            assert!(with.contains(SERVER) && with.contains(SECRET));
            if id != AgentId::Pi {
                assert!(with.contains("mine") && with.contains("keep"));
            }
            trial.succeeds(id, Remove, false).await;
            let after = trial.read(settings_file(id));
            // An added comma may stay where the format allows it.
            let plain = |text: &str| text.replace(',', "");
            assert_eq!(plain(&after), plain(&own), "{id:?}");
        }
    }
}

#[tokio::test]
async fn what_the_person_added_themselves_is_never_removed() {
    for trial in trials() {
        let id = AgentId::Pi;
        trial.succeeds(id, Install, false).await;
        std::fs::remove_file(trial.root.path().join("data/agent-setup.json")).unwrap();
        // Without BeadSpec's note the same setup is the person's.
        let agent = trial.agent(id).await;
        assert_eq!([agent.parts[0].state, agent.parts[1].state], [Current; 2]);
        assert!(agent.actions.is_empty());
        trial.succeeds(id, Remove, false).await;
        assert_eq!(trial.states(id).await, [Current; 2]);
    }
}

#[tokio::test]
async fn an_entry_of_someone_else_is_replaced_only_by_choice() {
    for trial in trials() {
        for id in FILE_AGENTS {
            let own = own_settings(id).replace("other", SERVER_NAME);
            trial.write(settings_file(id), &own);
            trial.write(&skill(id), SECRET);
            assert_eq!(trial.states(id).await, [Foreign, Foreign], "{id:?}");

            let plan = trial.place.preview(id, Install, false).await.unwrap();
            assert!(plan.has_own_version && !plan.does_something);
            trial.succeeds(id, Install, false).await;
            assert_eq!(trial.read(settings_file(id)), own);
            // Removing does not touch it, even by choice.
            trial.succeeds(id, Remove, true).await;
            assert_eq!(trial.read(settings_file(id)), own);
            assert_eq!(trial.read(&skill(id)), SECRET);

            trial.succeeds(id, Install, true).await;
            assert_eq!(trial.states(id).await, [Current, Current]);
            // The person's other settings of the entry stay.
            assert!(trial.read(settings_file(id)).contains(SECRET));
            trial.succeeds(id, Remove, false).await;
            assert_eq!(trial.states(id).await, [Missing, Missing]);
        }
    }
}

#[tokio::test]
async fn edits_stay_unless_the_person_chooses_otherwise() {
    for trial in trials() {
        for id in FILE_AGENTS {
            trial.succeeds(id, Install, false).await;
            let edited = format!("{}\nMy own line.\n", skill_text());
            trial.write(&skill(id), &edited);
            let file = settings_file(id);
            let changed = trial.read(file).replace(SERVER, SECRET);
            trial.write(file, &changed);
            assert_eq!(trial.states(id).await, [Edited, Edited], "{id:?}");
            assert_eq!(trial.agent(id).await.actions, [Update, Remove]);

            let plan = trial.place.preview(id, Update, false).await.unwrap();
            assert!(plan.has_own_version && !plan.does_something);
            // The skill is our text, so what was changed in it can be shown.
            let skill_lines = &plan.changes[1].lines;
            let mine = |line: &&AgentChangeLine| line.kind == AgentLineKind::Added;
            let added: Vec<_> = skill_lines.iter().filter(mine).map(|l| &l.text).collect();
            assert!(added.iter().any(|text| *text == "My own line."));
            assert!(added.len() <= 2, "{added:?}");

            trial.succeeds(id, Update, false).await;
            trial.succeeds(id, Remove, false).await;
            assert_eq!(trial.read(file), changed);
            assert_eq!(trial.read(&skill(id)), edited);

            trial.succeeds(id, Update, true).await;
            assert_eq!(trial.states(id).await, [Current, Current]);
            trial.write(&skill(id), &edited);
            trial.succeeds(id, Remove, true).await;
            assert_eq!(trial.states(id).await, [Missing, Missing]);
        }
    }
}

#[tokio::test]
async fn an_older_setup_is_updated() {
    for trial in trials() {
        for id in FILE_AGENTS {
            trial.succeeds(id, Install, false).await;
            trial.make_older(id);
            let file = settings_file(id);
            assert_eq!(trial.states(id).await, [Outdated, Outdated], "{id:?}");

            let plan = trial.place.preview(id, Update, false).await.unwrap();
            assert!(!plan.has_own_version);
            let lines = &plan.changes[0].lines;
            let of = |kind| lines.iter().filter(move |line| line.kind == kind);
            assert_eq!(of(AgentLineKind::Removed).count(), 1, "{lines:?}");
            assert_eq!(of(AgentLineKind::Added).count(), 1, "{lines:?}");
            trial.succeeds(id, Update, false).await;
            assert_eq!(trial.states(id).await, [Current, Current]);
            // The file is still known to be ours.
            trial.succeeds(id, Remove, false).await;
            assert!(!trial.home(file).exists());
        }
    }
}

#[tokio::test]
async fn a_file_that_is_not_understood_is_left_alone() {
    for trial in trials() {
        for id in FILE_AGENTS {
            for broken in [
                format!("{{ [ \"{SECRET}"),
                format!("mcpServers = \"{SECRET}\"\n{{"),
            ] {
                trial.write(settings_file(id), &broken);
                let agent = trial.agent(id).await;
                assert_eq!(agent.parts[1].state, Unreadable);
                assert!(agent.blocked.is_some() && agent.actions.is_empty());
                let error = trial.place.preview(id, Install, false).await.unwrap_err();
                assert!(!error.contains(SECRET), "{error}");
                assert_eq!(trial.read(settings_file(id)), broken);
                assert!(!trial.home(&skill(id)).exists());
            }
        }
    }
}

#[tokio::test]
async fn an_empty_file_is_filled() {
    for trial in trials() {
        for id in FILE_AGENTS {
            trial.write(settings_file(id), "");
            trial.succeeds(id, Install, false).await;
            assert_eq!(trial.states(id).await, [Current, Current], "{id:?}");
            trial.succeeds(id, Remove, false).await;
            assert!(trial.home(settings_file(id)).exists());
        }
    }
}

#[tokio::test]
async fn a_plan_is_carried_out_only_as_agreed() {
    for trial in trials() {
        let id = AgentId::Codex;
        let plan = trial.place.preview(id, Install, false).await.unwrap();
        trial.write(&skill(id), "something new");
        let result = trial.place.apply(id, Install, false, &plan.token).await;
        assert!(result.unwrap_err().contains("Nothing was written"));
        // Agreeing to keep is not agreeing to replace.
        let plan = trial.place.preview(id, Install, false).await.unwrap();
        let result = trial.place.apply(id, Install, true, &plan.token).await;
        assert!(result.is_err());
        assert!(!trial.home(settings_file(id)).exists());
    }
}

#[tokio::test]
async fn a_change_by_the_agent_at_the_same_moment_is_kept() {
    let trial = trials().remove(0);
    let id = AgentId::Codex;
    trial.write(settings_file(id), "model = \"a\"\n");
    let file = trial.home(settings_file(id));
    let Machine::Local(local) = &trial.place.machine else {
        unreachable!()
    };
    *local.before_write.lock().unwrap() = Some(Box::new(move || {
        std::fs::write(file, "model = \"b\"\n").unwrap();
    }));
    trial.succeeds(id, Install, false).await;
    assert!(trial.read(settings_file(id)).starts_with("model = \"b\"\n"));
    assert_eq!(trial.states(id).await, [Current, Current]);

    // But not when it is our own entry that changed.
    trial.succeeds(id, Remove, false).await;
    let file = trial.home(settings_file(id));
    *local.before_write.lock().unwrap() = Some(Box::new(move || {
        std::fs::write(file, "[mcp_servers.beadspec]\ncommand = \"mine\"\n").unwrap();
    }));
    let result = trial.act(id, Install, false).await;
    assert_eq!(result.outcome, AgentActionOutcome::Failed, "{result:?}");
    assert!(trial.read(settings_file(id)).contains("mine"));
    assert!(!trial.home(&skill(id)).exists());
}

#[tokio::test]
async fn the_shared_skill_stays_while_an_agent_needs_it() {
    for trial in trials() {
        trial.succeeds(AgentId::Codex, Install, false).await;
        assert_eq!(trial.states(AgentId::Pi).await, [Current, Missing]);
        let notes = &trial.agent(AgentId::Pi).await.parts[0].notes;
        assert!(notes[0].contains("Codex"), "{notes:?}");
        trial.succeeds(AgentId::Pi, Install, false).await;
        trial.succeeds(AgentId::Codex, Remove, false).await;
        assert_eq!(trial.states(AgentId::Codex).await, [Current, Missing]);
        assert_eq!(trial.states(AgentId::Pi).await, [Current, Current]);
        trial.succeeds(AgentId::Pi, Remove, false).await;
        assert!(!trial.home(&skill(AgentId::Pi)).exists());
        assert!(!trial.home(".gemini").exists());
    }
}

#[tokio::test]
async fn opencode_gets_the_form_of_its_version() {
    let id = AgentId::Opencode;
    for trial in trials() {
        let file = settings_file(id);
        let entry = |text: &str, pointer: &str| {
            let value: serde_json::Value = serde_json::from_str(text).unwrap();
            value.pointer(pointer).cloned()
        };
        for (version, wanted, other) in [
            ("1.19.6", "/mcp/beadspec", "/mcp/servers/beadspec"),
            ("opencode v2.6.7", "/mcp/servers/beadspec", "/mcp/beadspec"),
        ] {
            program(trial.root.path(), "opencode", version);
            trial.succeeds(id, Install, false).await;
            let text = trial.read(file);
            assert!(entry(&text, wanted).is_some(), "{text}");
            assert!(entry(&text, other).is_none(), "{text}");
            assert_eq!(
                entry(&text, wanted).unwrap()["command"]
                    .as_array()
                    .unwrap()
                    .len(),
                1
            );
            if version != "1.19.6" {
                // Back to OpenCode 1, which cannot start with this.
                program(trial.root.path(), "opencode", "1.19.6");
                assert_eq!(trial.states(id).await, [Current, Outdated]);
                trial.succeeds(id, Update, false).await;
                let text = trial.read(file);
                assert!(entry(&text, "/mcp/beadspec").is_some(), "{text}");
                assert!(entry(&text, "/mcp/servers").is_none(), "{text}");
            }
            trial.succeeds(id, Remove, false).await;
            assert!(!trial.home(file).exists());
        }
        for version in ["3.0.0", "development"] {
            program(trial.root.path(), "opencode", version);
            let agent = trial.agent(id).await;
            assert!(agent.blocked.unwrap().contains("writes nothing"));
            assert!(agent.actions.is_empty());
            assert!(trial.place.preview(id, Install, false).await.is_err());
            assert!(!trial.home(file).exists());
        }
        // The file that is there is used, whatever its name.
        program(trial.root.path(), "opencode", "2.6.7");
        trial.write(".config/opencode/opencode.jsonc", "{ /* mine */ }");
        trial.succeeds(id, Install, false).await;
        assert!(trial
            .read(".config/opencode/opencode.jsonc")
            .contains("mine */"));
        assert!(!trial.home(file).exists());
    }
}

#[tokio::test]
async fn an_old_or_other_pi_is_not_set_up() {
    for trial in trials() {
        program(trial.root.path(), "pi", "0.60.0");
        let agent = trial.agent(AgentId::Pi).await;
        assert!(agent.blocked.unwrap().contains("too old"));
        program(trial.root.path(), "pi", "Raspberry tool 3.1.0");
        let agent = trial.agent(AgentId::Pi).await;
        assert!(!agent.found && agent.actions.is_empty());
        assert!(agent.blocked.unwrap().contains("another program"));
    }
}

#[tokio::test]
async fn without_a_server_program_nothing_is_installed_but_all_can_be_removed() {
    for mut trial in trials() {
        let id = AgentId::Antigravity;
        trial.succeeds(id, Install, false).await;
        for file in std::fs::read_dir(trial.root.path().join("bin")).unwrap() {
            let path = file.unwrap().path();
            if path
                .file_stem()
                .is_some_and(|name| name == SERVER || name == "agy")
            {
                std::fs::remove_file(path).unwrap();
            }
        }
        if let Machine::Local(local) = &mut trial.place.machine {
            local.server = None;
        }
        let report = trial.place.report().await.unwrap();
        assert!(report.server.path.is_none() && report.server.problem.is_some());
        let pi = trial.agent(AgentId::Pi).await;
        assert!(pi.blocked.is_some() && pi.actions.is_empty());
        let agent = trial.agent(id).await;
        assert!(!agent.found);
        assert_eq!(agent.parts[1].state, ProgramMissing);
        assert_eq!(agent.actions, [Remove]);
        trial.succeeds(id, Remove, false).await;
        assert_eq!(trial.states(id).await, [Missing, Missing]);
    }
}

#[tokio::test]
async fn a_moved_settings_folder_is_followed_and_shown() {
    let mut trial = trials().remove(0);
    let other = trial.root.path().join("elsewhere");
    let Machine::Local(local) = &mut trial.place.machine else {
        unreachable!()
    };
    let moved = other.to_string_lossy().into_owned();
    local.vars.insert("CODEX_HOME".into(), moved.clone());
    assert_eq!(trial.agent(AgentId::Codex).await.config_folder, moved);
    trial.succeeds(AgentId::Codex, Install, false).await;
    assert!(other.join("config.toml").exists());
    assert!(!trial.home(".codex").exists());
}

/// BeadSpec started from a terminal can see another settings folder than from the desktop.
#[tokio::test]
async fn setups_in_two_settings_folders_are_kept_apart() {
    let mut trial = trials().remove(0);
    let id = AgentId::Codex;
    let other = trial.root.path().join("elsewhere");
    let moved = other.to_string_lossy().into_owned();
    let set = |trial: &mut Trial, value: Option<&String>| {
        let Machine::Local(local) = &mut trial.place.machine else {
            unreachable!()
        };
        match value {
            Some(value) => local.vars.insert("CODEX_HOME".into(), value.clone()),
            None => local.vars.remove("CODEX_HOME"),
        };
    };
    trial.succeeds(id, Install, false).await;
    set(&mut trial, Some(&moved));
    assert_eq!(trial.states(id).await, [Current, Missing]);
    trial.succeeds(id, Install, false).await;
    set(&mut trial, None);
    assert_eq!(trial.agent(id).await.actions, [Remove]);
    trial.succeeds(id, Remove, false).await;
    assert!(!trial.home(settings_file(id)).exists());
    set(&mut trial, Some(&moved));
    trial.succeeds(id, Remove, false).await;
    assert!(!other.join("config.toml").exists());
}

#[tokio::test]
async fn a_settings_folder_without_a_full_path_is_not_guessed() {
    let mut trial = trials().remove(0);
    let Machine::Local(local) = &mut trial.place.machine else {
        unreachable!()
    };
    local.vars.insert("CODEX_HOME".into(), "some/folder".into());
    let agent = trial.agent(AgentId::Codex).await;
    assert!(agent.blocked.unwrap().contains("CODEX_HOME"));
    assert!(agent.actions.is_empty());
    let plan = trial.place.preview(AgentId::Codex, Install, false).await;
    assert!(plan.is_err());
}

#[tokio::test]
async fn an_entry_that_changed_since_the_preview_is_not_replaced() {
    for trial in trials() {
        let id = AgentId::Codex;
        let own = own_settings(id).replace("other", SERVER_NAME);
        trial.write(settings_file(id), &own);
        let plan = trial.place.preview(id, Install, true).await.unwrap();
        let newer = own.replace("\"o\"", "\"newer\"");
        trial.write(settings_file(id), &newer);
        let result = trial.place.apply(id, Install, true, &plan.token).await;
        assert!(result.unwrap_err().contains("Nothing was written"));
        assert_eq!(trial.read(settings_file(id)), newer);

        trial.write(&skill(id), "one");
        let plan = trial.place.preview(id, Install, true).await.unwrap();
        trial.write(&skill(id), "two");
        let result = trial.place.apply(id, Install, true, &plan.token).await;
        assert!(result.is_err());
        assert_eq!(trial.read(&skill(id)), "two");
    }
}

/// The same setup in the place of OpenCode 2, written by the person.
#[tokio::test]
async fn an_own_entry_in_the_place_of_the_other_opencode_is_moved_only_by_choice() {
    for trial in trials() {
        let id = AgentId::Opencode;
        let server = trial.place.report().await.unwrap().server.path.unwrap();
        let own = serde_json::json!({"mcp": {"servers": {"beadspec": {
            "type": "local", "command": [server], "environment": {"K": SECRET}
        }}}});
        trial.write(settings_file(id), &own.to_string());
        assert_eq!(trial.states(id).await, [Missing, Foreign]);
        trial.succeeds(id, Install, false).await;
        assert_eq!(trial.read(settings_file(id)), own.to_string());
        trial.succeeds(id, Install, true).await;
        assert_eq!(trial.states(id).await, [Current, Current]);
    }
}

#[tokio::test]
async fn a_server_that_was_switched_off_is_not_called_ready() {
    for trial in trials() {
        let id = AgentId::Codex;
        trial.succeeds(id, Install, false).await;
        assert!(!trial.agent(id).await.parts[1].off);
        let text = trial.read(settings_file(id)) + "enabled = false\n";
        trial.write(settings_file(id), &text);
        let agent = trial.agent(id).await;
        assert!(agent.parts[1].off && !agent.parts[0].off);
        assert_eq!(agent.parts[1].state, Current);
    }
}

/// As when the person copies their settings from another computer.
#[tokio::test]
async fn what_became_current_in_another_way_is_still_removed() {
    for trial in trials() {
        let id = AgentId::Pi;
        trial.succeeds(id, Install, false).await;
        let [file, text] = [settings_file(id).to_owned(), skill(id)].map(|path| {
            let text = trial.read(&path);
            (path, text)
        });
        trial.make_older(id);
        for (path, text) in [file, text] {
            trial.write(&path, &text);
        }
        assert_eq!(trial.states(id).await, [Current; 2]);
        trial.succeeds(id, Remove, false).await;
        assert_eq!(trial.states(id).await, [Missing; 2]);
    }
}

#[tokio::test]
async fn removing_tells_what_could_not_be_removed() {
    for trial in trials() {
        let id = AgentId::Codex;
        trial.succeeds(id, Install, false).await;
        let broken = trial.read(settings_file(id)) + "x = \n";
        trial.write(settings_file(id), &broken);
        let result = trial.act(id, Remove, false).await;
        assert_eq!(result.outcome, AgentActionOutcome::Partly, "{result:?}");
        assert!(result.message.contains("config.toml"), "{result:?}");
        assert!(!trial.home(&skill(id)).exists());
        // Once it is repaired, the entry can still go.
        trial.write(settings_file(id), broken.trim_end_matches("x = \n"));
        trial.succeeds(id, Remove, false).await;
        assert!(!trial.home(settings_file(id)).exists());
    }
}

#[test]
fn the_skill_is_valid_and_names_only_tools_that_exist() {
    let text = skill_text();
    let (_, rest) = text.split_once("---\n").unwrap();
    let (head, body) = rest.split_once("\n---\n").unwrap();
    let field = |name: &str| {
        let start = format!("{name}: ");
        head.lines()
            .find_map(|line| line.strip_prefix(&start))
            .unwrap()
    };
    assert_eq!(field("name"), SKILL_NAME);
    assert!((1..=1024).contains(&field("description").len()));
    let mut tools = 0;
    for word in body.split('`').skip(1).step_by(2) {
        let area = word.split('_').next().unwrap_or_default();
        let areas = [
            "project", "issue", "change", "decision", "code", "city", "focus",
        ];
        if word.contains('_') && areas.contains(&area) && !word.contains([' ', '*']) {
            assert!(crate::mcp::has_tool(word), "{word}");
            tools += 1;
        }
    }
    assert!(tools > 10, "{tools}");
}

#[test]
fn a_difference_is_the_shortest_one() {
    let lines = |text: &str| -> Vec<String> { text.chars().map(String::from).collect() };
    let marked: String = plan::difference(&lines("abcd"), &lines("axcde"))
        .iter()
        .map(|line| match line.kind {
            AgentLineKind::Added => format!("+{}", line.text),
            AgentLineKind::Removed => format!("-{}", line.text),
            _ => line.text.clone(),
        })
        .collect();
    assert_eq!(marked, "a-b+xcd+e");
}

#[cfg(unix)]
mod unix {
    use super::*;
    use std::os::unix::fs::{symlink, PermissionsExt};

    const CLAUDE: AgentId = AgentId::ClaudeCode;
    const OWN: &str = "{\n\"token\": \"s3cret-token\",\n\"mcpServers\": {\n}\n}\n";

    /// Does to the file what `claude mcp` does, as far as these tests need it.
    fn claude(trial: &Trial) {
        let path = program(trial.root.path(), "claude", "");
        let script = r#"#!/bin/sh
[ "$1" = --version ] && { echo '2.1.356 (Claude Code)'; exit 0; }
file=$HOME/.claude.json
[ -f "$HOME/.claude/.config.json" ] && file=$HOME/.claude/.config.json
echo "$*" >>"$HOME/calls"
echo 's3cret-token'
[ "$3 $4 $5" = '--scope user beadspec' ] || exit 2
[ -f "$file" ] || printf '{\n"mcpServers": {\n}\n}\n' >"$file"
case "$2" in
  add-json)
    entry=$(cat)
    [ "$6" = - ] || exit 2
    grep -q '"beadspec":' "$file" && exit 1
    [ -f "$HOME/refuse" ] && case "$entry" in *beadspec-mcp*) exit 1 ;; esac
    while IFS= read -r line; do
      printf '%s\n' "$line"
      [ "$line" = '"mcpServers": {' ] && printf '"beadspec": %s\n' "$entry"
    done <"$file" >"$file.new" ;;
  remove)
    grep -q '"beadspec":' "$file" || exit 1
    grep -v '"beadspec":' "$file" >"$file.new" ;;
  *) exit 2 ;;
esac
mv "$file.new" "$file"
"#;
        std::fs::write(&path, script).unwrap();
        make_runnable(&path);
    }

    #[tokio::test]
    async fn claude_code_is_changed_by_its_own_command() {
        for trial in trials() {
            claude(&trial);
            trial.write(".claude.json", OWN);
            let plan = trial.place.preview(CLAUDE, Install, false).await.unwrap();
            assert_eq!(
                plan.changes[0].commands,
                ["claude mcp add-json --scope user beadspec -"]
            );
            trial.succeeds(CLAUDE, Install, false).await;
            assert_eq!(trial.states(CLAUDE).await, [Current, Current]);
            assert!(trial.read(&skill(CLAUDE)).contains(SKILL_NAME));
            trial.succeeds(CLAUDE, Install, false).await;
            trial.succeeds(CLAUDE, Remove, false).await;
            assert_eq!(trial.read(".claude.json"), OWN);
            assert_eq!(trial.states(CLAUDE).await, [Missing, Missing]);
            assert_eq!(trial.read("calls").lines().count(), 2);
        }
    }

    #[tokio::test]
    async fn an_entry_that_claude_code_refuses_to_replace_comes_back() {
        for trial in trials() {
            claude(&trial);
            let own = OWN.replace(
                "{\n}",
                "{\n\"beadspec\": {\"command\":\"mine\",\"env\":{\"K\":\"s3cret-token\"}}\n}",
            );
            trial.write(".claude.json", &own);
            assert_eq!(trial.states(CLAUDE).await, [Missing, Foreign]);
            trial.write("refuse", "");
            let result = trial.act(CLAUDE, Install, true).await;
            assert_eq!(result.outcome, AgentActionOutcome::Failed);
            assert!(result.message.contains("is back"), "{result:?}");
            assert_eq!(trial.read(".claude.json"), own);
            assert!(!trial.home(&skill(CLAUDE)).exists());

            std::fs::remove_file(trial.home("refuse")).unwrap();
            trial.succeeds(CLAUDE, Install, true).await;
            // The person's own setting of the entry is still in it.
            assert_eq!(trial.read(".claude.json").matches(SECRET).count(), 2);

            // Without the program, only the skill can go.
            std::fs::remove_file(trial.root.path().join("bin/claude")).unwrap();
            let kept = trial.read(".claude.json");
            let result = trial.act(CLAUDE, Remove, false).await;
            assert_eq!(result.outcome, AgentActionOutcome::Partly, "{result:?}");
            assert!(result.message.contains("only its own command"));
            assert_eq!(trial.read(".claude.json"), kept);
            assert_eq!(trial.states(CLAUDE).await, [Missing, Current]);
        }
    }

    #[tokio::test]
    async fn a_broken_claude_file_is_left_alone() {
        for trial in trials() {
            claude(&trial);
            trial.write(".claude.json", "{ // s3cret-token\n}");
            let agent = trial.agent(CLAUDE).await;
            assert_eq!(agent.parts[1].state, Unreadable);
            assert!(trial.place.preview(CLAUDE, Install, false).await.is_err());
            assert!(!trial.home("calls").exists());
        }
    }

    /// Claude Code uses an older settings file as long as it is there, and only that.
    #[tokio::test]
    async fn the_older_settings_file_of_claude_code_is_used() {
        for trial in trials() {
            claude(&trial);
            let old = ".claude/.config.json";
            trial.write(old, OWN);
            trial.write(
                ".claude.json",
                &OWN.replace("{\n}", "{\n\"beadspec\": {\"command\":\"x\"}\n}"),
            );
            assert_eq!(trial.states(CLAUDE).await, [Missing, Missing]);
            let agent = trial.agent(CLAUDE).await;
            assert_eq!(agent.parts[1].path, format!("~/{old}"));
            trial.succeeds(CLAUDE, Install, false).await;
            assert_eq!(trial.states(CLAUDE).await, [Current, Current]);
            trial.succeeds(CLAUDE, Remove, false).await;
            assert_eq!(trial.read(old), OWN);
        }
    }

    /// Without the note, BeadSpec would take its own entry for the person's.
    #[tokio::test]
    async fn nothing_is_written_that_cannot_be_noted() {
        for trial in trials() {
            let id = AgentId::Codex;
            let data = trial.root.path().join("data");
            std::fs::create_dir_all(&data).unwrap();
            std::fs::set_permissions(&data, std::fs::Permissions::from_mode(0o500)).unwrap();
            if std::fs::write(data.join("probe"), "").is_ok() {
                return; // Root may write everywhere.
            }
            let result = trial.act(id, Install, false).await;
            std::fs::set_permissions(&data, std::fs::Permissions::from_mode(0o700)).unwrap();
            assert_eq!(result.outcome, AgentActionOutcome::Failed, "{result:?}");
            assert!(!trial.home(settings_file(id)).exists());
            assert!(!trial.home(&skill(id)).exists());
        }
    }

    /// Many people link one skills folder to another.
    #[tokio::test]
    async fn a_skill_in_a_linked_folder_stays_while_an_agent_needs_it() {
        for trial in trials() {
            claude(&trial);
            std::fs::create_dir_all(trial.home(".agents/skills")).unwrap();
            std::fs::create_dir_all(trial.home(".claude")).unwrap();
            symlink("../.agents/skills", trial.home(".claude/skills")).unwrap();
            for [first, second] in [[CLAUDE, AgentId::Codex], [AgentId::Codex, CLAUDE]] {
                trial.succeeds(first, Install, false).await;
                trial.succeeds(second, Install, false).await;
                trial.succeeds(first, Remove, false).await;
                assert_eq!(trial.states(second).await, [Current, Current]);
                trial.succeeds(second, Remove, false).await;
                assert_eq!(trial.states(second).await, [Missing, Missing]);
            }
        }
    }

    #[tokio::test]
    async fn linked_settings_stay_linked() {
        for trial in trials() {
            for id in FILE_AGENTS {
                let own = own_settings(id);
                let file = trial.home(settings_file(id));
                std::fs::create_dir_all(file.parent().unwrap()).unwrap();
                trial.write("dotfiles/settings", &own);
                symlink(trial.home("dotfiles/settings"), &file).unwrap();
                trial.succeeds(id, Install, false).await;
                assert!(file.is_symlink());
                assert!(trial.read("dotfiles/settings").contains(SERVER));
                trial.succeeds(id, Remove, false).await;
                assert!(file.is_symlink());
                assert!(!trial.read("dotfiles/settings").contains(SERVER));
            }
        }
    }

    #[tokio::test]
    async fn read_only_settings_are_left_alone() {
        for trial in trials() {
            claude(&trial);
            for id in AgentId::ALL {
                let own = if id == CLAUDE {
                    OWN.into()
                } else {
                    own_settings(id)
                };
                trial.write(settings_file(id), &own);
                let file = trial.home(settings_file(id));
                std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o400)).unwrap();
                if std::fs::OpenOptions::new().write(true).open(&file).is_ok() {
                    return; // Root may write everywhere.
                }
                let agent = trial.agent(id).await;
                assert!(agent.blocked.unwrap().contains("read-only"), "{id:?}");
                assert!(trial.place.preview(id, Install, false).await.is_err());
                assert_eq!(trial.read(settings_file(id)), own);
                assert!(!trial.home(&skill(id)).exists());
            }
        }
    }

    /// The demo shows what this really returns. After a change, run this test with
    /// `UPDATE_DEMO=1` to write the file again.
    #[tokio::test]
    async fn the_demo_shows_real_reports_and_plans() {
        use serde_json::{json, Map};
        let mut trial = trials().remove(0);
        let root = trial.root.path().to_string_lossy().into_owned();
        claude(&trial);
        std::fs::remove_file(trial.root.path().join("bin/agy")).unwrap();
        trial.succeeds(AgentId::Codex, Install, false).await;
        trial.succeeds(AgentId::Opencode, Install, false).await;
        let mut records = trial.place.store.load().unwrap();
        let older = trial.read(settings_file(AgentId::Opencode));
        let old = |text: &str| text.replace(&format!("{root}/bin"), "/opt/beadspec-0.3");
        trial.write(settings_file(AgentId::Opencode), &old(&older));
        let record = server_record(&mut records, AgentId::Opencode);
        record.ours = serde_json::from_str(&old(&record.ours.to_string())).unwrap();
        record.lines = record.lines.iter().map(|line| old(line)).collect();
        trial.place.store.save(&records).unwrap();
        trial.write(
            settings_file(AgentId::Pi),
            r#"{"mcpServers":{"beadspec":{"command":"/home/sam/bin/beadspec-mcp","args":["--read-only"]}}}"#,
        );

        let mut report = trial.place.report().await.unwrap();
        report.environment_kind = EnvironmentKind::Demo;
        report.environment_label = "Demo (read-only)".into();
        let mut plans = Map::new();
        for agent in &report.agents {
            for action in &agent.actions {
                for replace in [false, true] {
                    let plan = trial.place.preview(agent.id, *action, replace).await;
                    let mut plan = plan.unwrap();
                    plan.token = "demo".into();
                    let name = json!([agent.id, action, replace]);
                    let name = name.as_array().unwrap().iter().map(|part| {
                        part.as_str()
                            .map_or_else(|| part.to_string(), str::to_owned)
                    });
                    let name = name.collect::<Vec<_>>().join(" ");
                    plans.insert(name, json!(plan));
                }
            }
        }
        if let Machine::Local(local) = &mut trial.place.machine {
            local.server = None;
        }
        let mut without_server = trial.place.report().await.unwrap();
        without_server.environment_kind = EnvironmentKind::Demo;
        without_server.environment_label = "Demo (read-only)".into();

        let demo = json!({ "report": report, "without_server": without_server, "plans": plans });
        let text = serde_json::to_string_pretty(&demo).unwrap() + "\n";
        let text = text
            .replace(&format!("{root}/home"), "/home/sam")
            .replace(&format!("{root}/bin"), "/usr/bin");
        assert!(!text.contains(&root));
        let file = Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/demo/agents.json");
        if std::env::var_os("UPDATE_DEMO").is_some() {
            std::fs::write(&file, &text).unwrap();
        }
        let saved = std::fs::read_to_string(&file).unwrap();
        assert!(saved == text, "src/demo/agents.json is out of date");
    }
}

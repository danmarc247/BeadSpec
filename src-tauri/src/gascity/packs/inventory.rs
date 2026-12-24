//! What a pack adds and what of it can run, read from its files.
//! The rules for file names are those of Gas City 1.5.3.
use super::git::{is_commit, Files, Place};
use super::model::*;
use serde_json::Value as Json;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use toml::{Table, Value};

const MAX_README: usize = 200 * 1024;
const MAX_DESCRIPTION: usize = 240;

/// Settings of an agent that hold a command, and when it runs.
const AGENT_COMMANDS: [(&str, RunMoment); 9] = [
    ("on_boot", RunMoment::AtOnce),
    ("scale_check", RunMoment::Repeatedly),
    ("work_query", RunMoment::Repeatedly),
    ("start_command", RunMoment::WithAgent),
    ("pre_start", RunMoment::WithAgent),
    ("session_setup", RunMoment::WithAgent),
    ("session_setup_script", RunMoment::WithAgent),
    ("session_live", RunMoment::WithAgent),
    ("on_death", RunMoment::WithAgent),
];

/// `None` when the folder has no readable `pack.toml`.
pub(super) fn contents(pack: &PackRef, files: &Files) -> Option<PackContents> {
    let text = |path: &str| {
        let file = files.get(path)?;
        Some(String::from_utf8_lossy(&file.content).into_owned())
    };
    let table = |path: &str| text(path).and_then(|text| text.parse::<Table>().ok());
    let main = table("pack.toml")?;
    let about = main.get("pack").and_then(Value::as_table)?;
    let hash = folder_hash(files);
    let mut runs = Vec::new();

    let mut agents = BTreeMap::new();
    for (name, path) in parts(files, "agents", &["agent.toml"], "prompt") {
        let agent = path.and_then(|path| Some((table(path)?, path)));
        let (agent, path) = agent.unwrap_or((Table::new(), ""));
        for (key, moment) in AGENT_COMMANDS {
            for command in commands(agent.get(key)) {
                runs.push(PackRun {
                    moment,
                    kind: RunKind::Agent,
                    name: name.to_owned(),
                    command,
                    file: path.to_owned(),
                });
            }
        }
        agents.insert(name.to_owned(), agent);
    }
    for agent in tables(&main, "agent") {
        if let Some(name) = string(agent, "name") {
            agents.insert(name, agent.clone());
        }
    }
    let always: Vec<String> = tables(&main, "named_session")
        .filter(|session| string(session, "mode").as_deref() == Some("always"))
        .filter_map(|session| string(session, "template"))
        .collect();
    for name in &always {
        runs.push(PackRun {
            moment: RunMoment::AlwaysOn,
            kind: RunKind::Agent,
            name: name.clone(),
            command: "[[named_session]] mode = \"always\"".into(),
            file: "pack.toml".into(),
        });
    }
    let defaults = main.get("agent_defaults").and_then(Value::as_table);
    let agents = agents
        .into_iter()
        .map(|(name, agent)| {
            let setting = |key: &str| {
                string(&agent, key).or_else(|| defaults.and_then(|all| string(all, key)))
            };
            PackAgent {
                description: described(string(&agent, "description")),
                scope: setting("scope"),
                provider: setting("provider"),
                always_on: always.contains(&name),
                name,
            }
        })
        .collect();

    let mut orders = Vec::new();
    for (name, path) in parts(files, "orders", &["order.toml"], "") {
        let Some(path) = path else { continue };
        let file = table(path).unwrap_or_default();
        let Some(order) = file.get("order").and_then(Value::as_table) else {
            continue;
        };
        let first = |keys: &[&str]| keys.iter().find_map(|key| string(order, key));
        let formula = string(order, "formula");
        let mut add = |moment, command: String| {
            runs.push(PackRun {
                moment,
                kind: RunKind::Order,
                name: name.to_owned(),
                command,
                file: path.to_owned(),
            });
        };
        if let Some(command) = string(order, "exec") {
            add(RunMoment::Schedule, command);
        } else if let Some(formula) = &formula {
            add(RunMoment::Schedule, format!("formula {formula}"));
        }
        if let Some(command) = string(order, "check") {
            add(RunMoment::Repeatedly, command);
        }
        orders.push(PackOrder {
            name: name.to_owned(),
            description: described(string(order, "description")),
            trigger: first(&["trigger", "gate"]),
            when: first(&["interval", "schedule", "on"]),
            formula,
        });
    }

    let formulas = files
        .keys()
        .filter_map(|path| Some((single(path, "formulas")?, path)))
        .map(|(name, path)| {
            let formula = table(path).unwrap_or_default();
            let listed = formula.get("catalog").and_then(Value::as_table);
            let text = listed.and_then(|listed| string(listed, "description"));
            PackFormula {
                name: name.to_owned(),
                description: described(text.or_else(|| string(&formula, "description"))),
                internal: formula.get("internal").and_then(Value::as_bool) == Some(true),
            }
        })
        .collect();

    let mut services = Vec::new();
    for service in tables(&main, "service") {
        let Some(name) = string(service, "name") else {
            continue;
        };
        let process = service.get("process").and_then(Value::as_table);
        if let Some(command) = process.and_then(|process| line(process.get("command"))) {
            runs.push(PackRun {
                moment: RunMoment::AtOnce,
                kind: RunKind::Service,
                name: name.clone(),
                command,
                file: "pack.toml".into(),
            });
        }
        services.push(PackPart {
            name,
            description: None,
        });
    }
    let global = main.get("global").and_then(Value::as_table);
    for command in commands(global.and_then(|global| global.get("session_live"))) {
        runs.push(PackRun {
            moment: RunMoment::WithAgent,
            kind: RunKind::AllAgents,
            name: "session_live".into(),
            command,
            file: "pack.toml".into(),
        });
    }
    for (key, kind) in [
        ("runtimes", RunKind::Runtime),
        ("providers", RunKind::Provider),
    ] {
        let entries = main.get(key).and_then(Value::as_table);
        for (name, entry) in entries.into_iter().flatten() {
            if let Some(command) = line(entry.get("command")) {
                runs.push(PackRun {
                    moment: RunMoment::WithAgent,
                    kind,
                    name: name.clone(),
                    command,
                    file: "pack.toml".into(),
                });
            }
        }
    }
    for path in files.keys() {
        if let Some(server) = mcp_server(path) {
            let server_file = table(path).unwrap_or_default();
            if let Some(command) = line(server_file.get("command")) {
                runs.push(PackRun {
                    moment: RunMoment::WithAgent,
                    kind: RunKind::McpServer,
                    name: string(&server_file, "name").unwrap_or_else(|| server.to_owned()),
                    command,
                    file: path.clone(),
                });
            }
        }
        if is_hook_file(path) {
            let hooks = text(path).and_then(|text| serde_json::from_str(&text).ok());
            for command in hooks.iter().flat_map(hook_commands) {
                runs.push(PackRun {
                    moment: RunMoment::WithAgent,
                    kind: RunKind::Hook,
                    name: path.rsplit('/').next().unwrap_or(path).to_owned(),
                    command,
                    file: path.clone(),
                });
            }
        }
    }
    let commands = scripts(files, &main, "commands", "command.toml", &table);
    let checks = scripts(files, &main, "doctor", "doctor.toml", &table);
    for (parts, kind, folder) in [
        (&commands, RunKind::Command, "commands"),
        (&checks, RunKind::Check, "doctor"),
    ] {
        runs.extend(parts.iter().map(|part| PackRun {
            moment: RunMoment::OnRequest,
            kind,
            name: part.name.clone(),
            command: format!("{folder}/{}", part.name),
            file: format!("{folder}/"),
        }));
    }
    runs.sort_by_key(|run| run.moment);

    Some(PackContents {
        name: string(about, "name"),
        requires_gc: string(about, "requires_gc"),
        hash_matches: pack.hash.as_ref().map(|expected| *expected == hash),
        hash,
        agents,
        orders,
        formulas,
        commands,
        skills: skills(files, &text),
        services,
        checks,
        imports: imports(&main, pack),
        runs,
        readme: text("README.md").filter(|text| text.len() <= MAX_README),
    })
}

/// The SHA-256 that `gc` and the registry use: path, mode and content of every file.
fn folder_hash(files: &Files) -> String {
    let mut lines: Vec<String> = files
        .iter()
        .map(|(path, file)| {
            let mode = match file.mode.as_str() {
                "120000" => "0777".to_owned(),
                mode => format!("0{}", mode.get(3..).unwrap_or(mode)),
            };
            format!("{path} {mode} {}", hex(&file.content))
        })
        .collect();
    lines.sort();
    format!("sha256:{}", hex(lines.join("\n").as_bytes()))
}

pub(super) fn hex(content: &[u8]) -> String {
    let digest = Sha256::digest(content);
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// `<folder>/<name>/<file>` and `<folder>/<name>.toml`, with the settings file if there is one.
/// A file that starts with `also` makes a part too, but holds no settings.
fn parts<'a>(
    files: &'a Files,
    folder: &str,
    settings: &[&str],
    also: &str,
) -> BTreeMap<&'a str, Option<&'a str>> {
    let mut found = BTreeMap::new();
    for path in files.keys() {
        let Some(rest) = inside(path, folder) else {
            continue;
        };
        if let Some((name, file)) = rest.split_once('/') {
            if settings.contains(&file) {
                found.insert(name, Some(path.as_str()));
            } else if !also.is_empty() && file.starts_with(also) && !file.contains('/') {
                found.entry(name).or_insert(None);
            }
        } else if also.is_empty() {
            if let Some(name) = single(path, folder) {
                found.insert(name, Some(path.as_str()));
            }
        }
    }
    found
}

fn inside<'a>(path: &'a str, folder: &str) -> Option<&'a str> {
    path.strip_prefix(folder)?.strip_prefix('/')
}

/// The name in `<folder>/<name>.toml` or `<folder>/<name>.formula.toml`.
fn single<'a>(path: &'a str, folder: &str) -> Option<&'a str> {
    let name = inside(path, folder)?.strip_suffix(".toml")?;
    let name = name
        .strip_suffix(".formula")
        .or_else(|| name.strip_suffix(".order"))
        .unwrap_or(name);
    (!name.contains('/')).then_some(name)
}

/// Commands or checks: a folder with `run.sh` or settings, or an entry in `pack.toml`.
fn scripts(
    files: &Files,
    main: &Table,
    folder: &str,
    settings: &str,
    table: &impl Fn(&str) -> Option<Table>,
) -> Vec<PackPart> {
    let mut found: BTreeMap<String, Option<String>> = BTreeMap::new();
    for path in files.keys() {
        let Some((name, file)) = inside(path, folder).and_then(|rest| rest.rsplit_once('/')) else {
            continue;
        };
        if file == settings {
            let text = table(path).and_then(|entry| string(&entry, "description"));
            found.insert(name.to_owned(), described(text));
        } else if file == "run.sh" {
            found.entry(name.to_owned()).or_default();
        }
    }
    for entry in tables(main, folder) {
        if let Some(name) = string(entry, "name") {
            found.insert(name, described(string(entry, "description")));
        }
    }
    let part = |(name, description)| PackPart { name, description };
    found.into_iter().map(part).collect()
}

fn skills(files: &Files, text: &impl Fn(&str) -> Option<String>) -> Vec<PackPart> {
    let skill = |path: &String| {
        let name = inside(path, "skills")?.strip_suffix("/SKILL.md")?;
        (!name.contains('/')).then(|| PackPart {
            name: name.to_owned(),
            description: described(text(path).as_deref().and_then(front_matter_description)),
        })
    };
    files.keys().filter_map(skill).collect()
}

/// `description:` between the two `---` lines at the start of a skill.
fn front_matter_description(text: &str) -> Option<String> {
    let mut lines = text.lines();
    (lines.next()?.trim() == "---").then_some(())?;
    let mut lines = lines.take_while(|line| line.trim() != "---");
    let first = lines.find_map(|line| line.strip_prefix("description:"))?;
    let more = lines.take_while(|line| line.starts_with([' ', '\t']));
    let first = first.trim().trim_start_matches(['>', '|', '-', '+']);
    let words: Vec<&str> = std::iter::once(first)
        .chain(more)
        .flat_map(str::split_whitespace)
        .collect();
    let text = words.join(" ");
    Some(text.trim_matches(['"', '\'']).to_owned())
}

fn imports(main: &Table, pack: &PackRef) -> Vec<PackImport> {
    let entries = main.get("imports").and_then(Value::as_table);
    entries
        .into_iter()
        .flatten()
        .filter_map(|(name, entry)| {
            let source = entry.get("source")?.as_str()?;
            let version = entry.get("version").and_then(Value::as_str);
            let pinned = version
                .and_then(|version| version.strip_prefix("sha:"))
                .filter(|commit| is_commit(commit));
            let near = source
                .starts_with('.')
                .then(|| beside(&pack.source, source));
            Some(PackImport {
                name: name.clone(),
                commit: match &near {
                    Some(_) => Some(pack.commit.clone()),
                    None => pinned.map(str::to_owned),
                },
                source: near.flatten().unwrap_or_else(|| source.to_owned()),
            })
        })
        .collect()
}

/// `../gascity` next to `https://github.com/a/b/tree/main/bmad`.
fn beside(source: &str, relative: &str) -> Option<String> {
    let folder = Place::parse(source)?.folder;
    let root = source.strip_suffix(&folder)?;
    let mut parts: Vec<&str> = folder.split('/').filter(|part| !part.is_empty()).collect();
    for part in relative.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            part => parts.push(part),
        }
    }
    Some(format!("{root}{}", parts.join("/")))
}

fn mcp_server(path: &str) -> Option<&str> {
    let (folder, file) = path.rsplit_once('/')?;
    let name = file.strip_suffix(".toml")?;
    let of_agent = folder
        .strip_prefix("agents/")
        .and_then(|rest| rest.strip_suffix("/mcp"))
        .is_some_and(|agent| !agent.contains('/'));
    (folder == "mcp" || of_agent).then_some(name)
}

/// Files that a coding tool reads its hooks from, once Gas City has copied them.
fn is_hook_file(path: &str) -> bool {
    let copied = path.starts_with("overlay/") || path.contains("/overlay/");
    let name = path.rsplit('/').next().unwrap_or(path);
    copied && matches!(name, "settings.json" | "settings.local.json" | "hooks.json")
}

fn hook_commands(hooks: &Json) -> Vec<String> {
    match hooks {
        Json::Object(entries) => entries
            .iter()
            .flat_map(|(key, value)| match value {
                Json::String(command) if key == "command" => vec![command.clone()],
                value => hook_commands(value),
            })
            .collect(),
        Json::Array(entries) => entries.iter().flat_map(hook_commands).collect(),
        _ => Vec::new(),
    }
}

fn tables<'a>(from: &'a Table, key: &str) -> impl Iterator<Item = &'a Table> {
    let entries = from.get(key).and_then(Value::as_array);
    entries.into_iter().flatten().filter_map(Value::as_table)
}

fn string(from: &Table, key: &str) -> Option<String> {
    from.get(key)?.as_str().map(str::to_owned)
}

/// A command as text, or as a list of its parts.
fn line(value: Option<&Value>) -> Option<String> {
    match value? {
        Value::String(text) if !text.trim().is_empty() => Some(text.clone()),
        Value::Array(parts) => {
            let parts: Vec<&str> = parts.iter().filter_map(Value::as_str).collect();
            (!parts.is_empty()).then(|| parts.join(" "))
        }
        _ => None,
    }
}

/// One command, or a list of commands.
fn commands(value: Option<&Value>) -> Vec<String> {
    match value {
        Some(Value::Array(entries)) => entries.iter().filter_map(|one| line(Some(one))).collect(),
        value => line(value).into_iter().collect(),
    }
}

/// The first sentence, on one line.
fn described(text: Option<String>) -> Option<String> {
    let text = text?.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.is_empty() {
        return None;
    }
    let end = text
        .match_indices(['.', '!', '?'])
        .map(|(at, _)| at + 1)
        .find(|end| *end > 12 && text[*end..].starts_with(' '));
    let first = &text[..end.unwrap_or(text.len())];
    if first.chars().count() <= MAX_DESCRIPTION {
        return Some(first.to_owned());
    }
    let short: String = first.chars().take(MAX_DESCRIPTION).collect();
    let cut = short.rfind(' ').unwrap_or(short.len());
    Some(format!("{}…", &short[..cut]))
}

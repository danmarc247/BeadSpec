//! Discord through the pack `discord` of Gas City: what is set up, and the commands of a change.
//!
//! BeadSpec+ contains nothing of the pack, which has no licence. It runs the commands that the
//! page of the pack describes, after the user saw and confirmed them.
use super::facts::{text, Config, Facts};
use super::model::*;
use super::plan::{word, Commands, Plan, RESTARTS_SERVICE, TEST_TEXT};
use super::script;
use crate::wsl::quote_posix;
use serde_json::Value;

/// The name under which the pack has to be added. Its instructions tell an agent to answer with
/// `gc discord reply-current`, where `discord` is the name of the import.
pub(super) const NAME: &str = "discord";
const SOURCE: &str = "https://github.com/gastownhall/gascity-packs/tree/main/discord";
/// Where the pack looks for Gas City when nothing else is set.
const USUAL_ADDRESS: &str = "http://127.0.0.1:8372";
/// The only agent to which the pack hands a fix.
const FIXER: &str = "polecat";
const FOLDER: &str = ".gc/services/discord";

fn words(value: &Value, key: &str) -> Vec<String> {
    let list = value.get(key).and_then(Value::as_array);
    let list = list.into_iter().flatten().filter_map(Value::as_str);
    list.map(str::to_owned).collect()
}

fn filled(text: &str) -> Option<String> {
    (!text.is_empty()).then(|| text.to_owned())
}

fn bot(name: &str, app: &Value, policy: &Value, gateways: &Value) -> DiscordBot {
    let gateway = gateways.get(if name.is_empty() { "default" } else { name });
    let count = |key: &str| {
        let count = gateway.and_then(|gateway| gateway.get(key)?.as_u64());
        count.unwrap_or_default().min(u32::MAX.into()) as u32
    };
    DiscordBot {
        name: name.to_owned(),
        application_id: text(app, "application_id").to_owned(),
        public_key: text(app, "public_key").to_owned(),
        token: app.get("bot_token_present").and_then(Value::as_bool) == Some(true),
        servers: words(policy, "guild_allowlist"),
        channels: words(policy, "channel_allowlist"),
        roles: words(policy, "role_allowlist"),
        state: gateway.and_then(|gateway| filled(text(gateway, "state"))),
        delivered: count("routed_messages"),
        failed: count("failed_messages"),
    }
}

fn room(entry: &Value, kind: DiscordRoomKind) -> Option<DiscordRoom> {
    let policy = entry.get("policy").unwrap_or(&Value::Null);
    let allows = |key: &str| policy.get(key).and_then(Value::as_bool) == Some(true);
    let answers_all = text(entry, "response_mode") == "respond_all";
    Some(DiscordRoom {
        id: filled(text(entry, "id"))?,
        kind,
        bot: text(entry, "app").to_owned(),
        server: text(entry, "guild_id").to_owned(),
        channel: text(entry, "conversation_id").to_owned(),
        agents: words(entry, "session_names"),
        default_agent: filled(text(entry, "default_qualified_handle")),
        reads: if answers_all || allows("allow_untargeted_ambient_delivery") {
            DiscordReads::Everything
        } else if allows("ambient_read_enabled") {
            DiscordReads::Named
        } else {
            DiscordReads::Mentions
        },
        between_agents: allows("peer_fanout_enabled"),
    })
}

/// Reads the answer of `gc discord status --json`.
pub(super) fn setup(answer: &str) -> Option<DiscordSetup> {
    let status: Value = serde_json::from_str(answer).ok()?;
    let config = status.get("config")?;
    let gateways = status.get("gateway_statuses").unwrap_or(&Value::Null);
    let entries = |key: &str| {
        let part = config.get(key).and_then(Value::as_object);
        part.into_iter().flatten()
    };
    let default = config.get("app").unwrap_or(&Value::Null);
    let default = bot("", default, config.get("policy")?, gateways);
    let named = entries("apps").map(|(name, app)| {
        let policy = app.get("policy").unwrap_or(&Value::Null);
        bot(name, app, policy, gateways)
    });
    let bots = Some(default)
        .filter(|bot| !bot.application_id.is_empty())
        .into_iter()
        .chain(named)
        .collect();
    let listed = |key: &str| {
        status
            .get(key)
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
    };
    let bindings = listed("chat_bindings").filter_map(|entry| {
        let direct = text(entry, "kind") == "dm";
        room(
            entry,
            if direct {
                DiscordRoomKind::Direct
            } else {
                DiscordRoomKind::Room
            },
        )
    });
    let launchers =
        listed("chat_launchers").filter_map(|entry| room(entry, DiscordRoomKind::Launch));
    let fix = |(id, entry): (&String, &Value), place: &str| DiscordFix {
        id: id.clone(),
        server: text(entry, "guild_id").to_owned(),
        channel: (place == "channel_id").then(|| text(entry, place).to_owned()),
        rig: text(entry, "target")
            .split('/')
            .next()
            .unwrap_or_default()
            .to_owned(),
    };
    Some(DiscordSetup {
        bots,
        rooms: bindings.chain(launchers).collect(),
        fixes: entries("channels")
            .map(|entry| fix(entry, "channel_id"))
            .chain(entries("rigs").map(|entry| fix(entry, "rig_name")))
            .collect(),
        address: filled(text(&status, "interactions_url"))
            .map(|url| format!("{}/v0/discord/interactions", url.trim_end_matches('/'))),
        last_message: listed("recent_chat_ingress")
            .next()
            .map(|message| DiscordMessage {
                time: filled(text(message, "created_at")),
                channel: text(message, "conversation_id").to_owned(),
                status: text(message, "status").to_owned(),
            }),
    })
}

/// Why the services of the pack do not find Gas City. `service` is what the background service
/// hands to them.
pub(super) fn wrong_address(service: &str, api: &str) -> Option<DiscordAddress> {
    match service {
        "unscoped" => Some(DiscordAddress::Slack),
        "" if api != USUAL_ADDRESS => Some(DiscordAddress::Moved),
        _ => None,
    }
}

/// Reads the answer of `gc agent list --json`: the rigs that have the agent for fixes.
pub(super) fn fix_rigs(answer: &str) -> Vec<String> {
    let list: Value = serde_json::from_str(answer).unwrap_or_default();
    let agents = list.get("agents").and_then(Value::as_array);
    agents
        .into_iter()
        .flatten()
        .filter_map(|agent| text(agent, "qualified_name").split_once('/'))
        .filter(|(_, name)| *name == FIXER)
        .map(|(rig, _)| rig.to_owned())
        .collect()
}

fn id(text: &str, what: &str) -> Result<(), String> {
    if (15..=20).contains(&text.len()) && text.bytes().all(|b| b.is_ascii_digit()) {
        return Ok(());
    }
    Err(format!(
        "The {what} has to be the number that Discord copies with Copy ID."
    ))
}

fn bot_name(name: &str) -> Result<(), String> {
    let mut letters = name.chars();
    let valid = name.len() <= 32
        && letters.next().is_none_or(|c| c.is_ascii_lowercase())
        && letters.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "_-".contains(c))
        && name != "default";
    if valid {
        return Ok(());
    }
    Err("A bot name starts with a small letter and has only small letters, digits, _ and -. The name default is reserved.".into())
}

/// The name of the session that Gas City starts for a named agent. A city with its own pattern
/// for these names finds the session by the name of the agent.
fn session(config: &Config, agent: &str) -> Result<String, String> {
    if !config.agents.iter().any(|name| name == agent) {
        return Err(format!("The city has no named session {agent}."));
    }
    Ok(if config.own_session_names {
        agent.to_owned()
    } else {
        agent.replace('/', "--").replace('.', "__")
    })
}

pub(super) fn needs_token(change: &DiscordChange) -> bool {
    matches!(
        change,
        DiscordChange::SaveBot {
            with_token: true,
            ..
        }
    )
}

/// Commands that are shown and run in the same form, in the folder of the city: `gc` hands
/// `--city` on to the program of a pack, which does not accept it.
pub(super) fn plan(
    facts: &Facts,
    config: &Config,
    folder: &str,
    change: &DiscordChange,
) -> Result<Plan, String> {
    let setup = &facts.discord.setup;
    let pack = config
        .packs
        .iter()
        .find(|pack| pack.kind == ChatPackKind::Discord);
    let installed = || {
        match (pack, setup) {
        (None, _) => Err("Add the Discord pack first.".to_owned()),
        (Some(pack), _) if pack.name != NAME => Err(format!(
            "The pack was added as {}. Its instructions for the agents need the name {NAME}. Remove it and add it here again.",
            pack.name
        )),
        (_, None) => Err("The Discord pack did not report its settings.".to_owned()),
        (_, Some(setup)) => Ok(setup),
    }
    };
    let running = || {
        if facts.running {
            Ok(())
        } else {
            Err("The city is not running.".to_owned())
        }
    };
    let known_bot = |name: &str| {
        let bots = &installed()?.bots;
        if bots.iter().any(|bot| bot.name == name) {
            Ok(())
        } else if name.is_empty() {
            Err("Add the bot of the city first.".to_owned())
        } else {
            Err(format!("The city has no bot {name}."))
        }
    };
    let gc = |args: &[&str]| {
        let args: Vec<String> = args.iter().map(|arg| word(arg)).collect();
        format!("gc {}", args.join(" "))
    };
    let mut commands = vec![format!("cd {}", word(folder))];
    let mut before = String::new();
    let mut after = String::new();
    let mut changes: Vec<String> = Vec::new();
    let done = match change {
        DiscordChange::Install => {
            if let Some(pack) = pack {
                return Err(format!(
                    "The city has the Discord pack already, as {}.",
                    pack.name
                ));
            }
            if !facts.discord.python {
                return Err(
                    "The Discord pack needs Python 3.11 or newer on the computer of the city."
                        .into(),
                );
            }
            commands.push(gc(&["import", "add", SOURCE, "--name", NAME]));
            changes.push("pack.toml and packs.lock of the city list the Discord pack.".into());
            changes.push("The pack is downloaded from GitHub. It has no licence, and Gas City runs its programs as your user.".into());
            "The city has the Discord pack.".to_owned()
        }
        DiscordChange::SaveBot {
            name,
            application_id,
            public_key,
            servers,
            channels,
            roles,
            with_token,
        } => {
            let known = installed()?.bots.iter().find(|bot| bot.name == *name);
            bot_name(name)?;
            id(application_id, "application ID")?;
            if public_key.len() != 64 || !public_key.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err("The public key has 64 characters, 0 to 9 and a to f.".into());
            }
            if !with_token && !known.is_some_and(|bot| bot.token) {
                return Err("Enter the bot token.".into());
            }
            if known.is_some_and(|bot| !name.is_empty() && bot.application_id != *application_id) {
                return Err("The application ID of a named bot cannot change. Add the other application under a new name.".into());
            }
            let mut args = vec![NAME, "import-app"];
            if !name.is_empty() {
                args.extend(["--app", name]);
            }
            args.extend([
                "--application-id",
                application_id,
                "--public-key",
                public_key,
            ]);
            for (flag, list, what) in [
                ("--guild-allowlist", servers, "server ID"),
                ("--channel-allowlist", channels, "channel ID"),
                ("--role-allowlist", roles, "role ID"),
            ] {
                for entry in list {
                    id(entry, what)?;
                    args.extend([flag, entry]);
                }
                if list.is_empty() {
                    // The pack keeps a list that is not named, and empties one with an empty entry.
                    args.extend([flag, ""]);
                }
            }
            let import = gc(&args);
            if *with_token {
                commands.push(format!("{import} --bot-token-file /dev/stdin"));
                changes.push(format!(
                    "The token is passed as input, so it is in no command. The pack stores it in {FOLDER}/secrets, readable only for your user."
                ));
                if !name.is_empty() {
                    changes.push(
                        "The pack signs in to Discord once to check the token of a named bot."
                            .into(),
                    );
                }
            } else {
                commands.push(import);
            }
            if servers.is_empty() && channels.is_empty() && roles.is_empty() {
                changes.push("There is no limit: everyone who can write to the bot can give work to the agents.".into());
            }
            if facts.running {
                commands.push(gc(&["service", "restart", "discord-gateway"]));
                changes.push(RESTARTS_SERVICE.into());
            }
            "The bot is saved.".into()
        }
        DiscordChange::ForgetBot { name } => {
            known_bot(name)?;
            let rooms = &installed()?.rooms;
            if rooms.iter().any(|room| room.bot == *name) {
                return Err("Disconnect the channels of this bot first.".into());
            }
            let key = if name.is_empty() {
                vec!["app"]
            } else {
                vec!["apps", name]
            };
            before = forget(&key);
            let secret = if name.is_empty() {
                "bot-token.txt".into()
            } else {
                format!("bot-token-{name}.txt")
            };
            before += &format!(
                "rm -f {} || exit 1\n",
                quote_posix(&format!("{FOLDER}/secrets/{secret}"))
            );
            changes.push(format!(
                "The bot is taken out of {FOLDER}/data/config.json, and its token is deleted."
            ));
            if facts.running {
                commands.push(gc(&["service", "restart", "discord-gateway"]));
                changes.push(RESTARTS_SERVICE.into());
            }
            "The bot was removed from the city. Delete or reset its token at Discord as well."
                .into()
        }
        DiscordChange::Connect {
            bot,
            server,
            channel,
            agents,
            reads,
            between_agents,
        } => {
            known_bot(bot)?;
            id(server, "server ID")?;
            id(channel, "channel ID")?;
            let sessions = sessions(config, agents)?;
            if *reads == DiscordReads::Everything && sessions.len() != 1 {
                return Err("Only one agent can get all messages of a channel.".into());
            }
            if *between_agents && sessions.iter().any(|name| *name != name.to_lowercase()) {
                return Err(
                    "Agents can only write to each other when their names have no capital letters."
                        .into(),
                );
            }
            let mut args = vec![NAME, "bind-room"];
            if !bot.is_empty() {
                args.extend(["--app", bot]);
            }
            args.extend(["--guild-id", server]);
            args.push(if *reads == DiscordReads::Mentions {
                "--disable-ambient-read"
            } else {
                "--enable-ambient-read"
            });
            args.push(if *reads == DiscordReads::Everything {
                "--allow-untargeted-ambient-delivery"
            } else {
                "--disallow-untargeted-ambient-delivery"
            });
            args.push(if *between_agents {
                "--enable-peer-fanout"
            } else {
                "--disable-peer-fanout"
            });
            args.push(channel);
            args.extend(sessions.iter().map(String::as_str));
            commands.push(gc(&args));
            format!(
                "The channel {channel} is connected with {}.",
                agents.join(", ")
            )
        }
        DiscordChange::ConnectDirect {
            bot,
            channel,
            agent,
        } => {
            known_bot(bot)?;
            id(channel, "ID of the direct message")?;
            let session = session(config, agent)?;
            let mut args = vec![NAME, "bind-dm"];
            if !bot.is_empty() {
                args.extend(["--app", bot]);
            }
            args.extend([channel.as_str(), &session]);
            commands.push(gc(&args));
            format!("The direct messages go to {agent}.")
        }
        DiscordChange::Launch { server, channel } => {
            known_bot("")?;
            id(server, "server ID")?;
            id(channel, "channel ID")?;
            commands.push(gc(&[
                NAME,
                "enable-room-launch",
                "--guild-id",
                server,
                channel,
            ]));
            format!("People can start agents in the channel {channel}.")
        }
        DiscordChange::Disconnect { id } => {
            let rooms = &installed()?.rooms;
            let room = rooms
                .iter()
                .find(|room| room.id == *id)
                .ok_or("This channel is not connected.")?;
            let part = if room.kind == DiscordRoomKind::Launch {
                "launchers"
            } else {
                "bindings"
            };
            before = forget(&["chat", part, id]);
            changes.push(format!("The pack has no command for this. The entry {id} is taken out of {FOLDER}/data/config.json."));
            "The channel is no longer connected.".into()
        }
        DiscordChange::Test { id } => {
            running()?;
            let rooms = &installed()?.rooms;
            let room = rooms
                .iter()
                .find(|room| room.id == *id)
                .ok_or("This channel is not connected.")?;
            if room.kind == DiscordRoomKind::Launch {
                return Err(
                    "The pack sends to this channel only when an agent answers a message there."
                        .into(),
                );
            }
            let mut args = vec![NAME, "publish"];
            if !room.bot.is_empty() {
                args.extend(["--app", &room.bot]);
            }
            args.extend(["--binding", id, "--body", TEST_TEXT]);
            commands.push(gc(&args));
            changes.push("The message is visible to everyone in the channel.".into());
            "Discord accepted the message.".into()
        }
        DiscordChange::Fix {
            server,
            channel,
            rig,
        } => {
            known_bot("")?;
            id(server, "server ID")?;
            if !facts.discord.rigs.contains(rig) {
                return Err(format!(
                    "The rig {rig} has no agent {FIXER}, which the pack needs for a fix."
                ));
            }
            let target = format!("{rig}/{FIXER}");
            commands.push(match channel {
                Some(channel) => {
                    id(channel, "channel ID")?;
                    gc(&[NAME, "map-channel", server, channel, &target])
                }
                None => gc(&[NAME, "map-rig", server, rig, &target]),
            });
            format!("/gc fix starts work in {rig}.")
        }
        DiscordChange::ForgetFix { id } => {
            let fixes = &installed()?.fixes;
            let fix = fixes
                .iter()
                .find(|fix| fix.id == *id)
                .ok_or("This entry does not exist.")?;
            before = forget(&[
                if fix.channel.is_some() {
                    "channels"
                } else {
                    "rigs"
                },
                id,
            ]);
            changes.push(format!("The pack has no command for this. The entry {id} is taken out of {FOLDER}/data/config.json."));
            "The entry was removed.".into()
        }
        DiscordChange::OfferCommand { server } => {
            known_bot("")?;
            id(server, "server ID")?;
            commands.push(gc(&[NAME, "sync-commands", server]));
            changes.push("Discord shows the command /gc on this server.".into());
            "Discord has the command /gc.".into()
        }
        DiscordChange::Restart => {
            installed()?;
            running()?;
            commands.push(gc(&["service", "restart", "discord-gateway"]));
            changes.push(RESTARTS_SERVICE.into());
            "The Discord service was restarted.".into()
        }
        DiscordChange::Remove => {
            let pack = pack.ok_or("The city has no Discord pack.")?;
            commands.push(gc(&["import", "remove", &pack.name]));
            after = format!(
                "rm -rf {} || exit 1\n",
                quote_posix(&format!("{FOLDER}/secrets"))
            );
            changes.push("The Discord pack is taken out of pack.toml and packs.lock.".into());
            changes.push(format!("The tokens in {FOLDER}/secrets are deleted."));
            changes.push(format!(
                "The list of channels and the received messages stay in {FOLDER}/data."
            ));
            "Discord was removed from the city. Reset the tokens at Discord as well, which makes them invalid.".into()
        }
    };
    // The pack reads GC_API_BASE_URL in another way than the Slack pack, so its own name is used.
    let mut script = format!(
        "find_gc || exit 1\ngc() {{ \"$gc\" \"$@\"; }}\nunset GC_API_BASE_URL\nexport GC_SUPERVISOR_API_BASE_URL={}\ncd \"$city\" || exit 1\n{}{before}",
        quote_posix(&facts.api),
        script::DISCORD_FORGET,
    );
    let mut shown = Commands(vec![]);
    for command in commands {
        if needs_token(change) && command.ends_with("/dev/stdin") {
            script += &format!("printf '%s\\n' \"$token\" | {command} || exit 1\nunset token\n");
        } else {
            script += &Commands(vec![command.clone()]).script();
        }
        shown.0.push(command);
    }
    if shown.0.len() == 1 {
        // Only a file is changed.
        shown.0.clear();
    }
    Ok(Plan {
        shown: ChatPlan {
            command: shown.0.join("\n"),
            changes,
        },
        script: script + &after,
        done,
    })
}

fn sessions(config: &Config, agents: &[String]) -> Result<Vec<String>, String> {
    if agents.is_empty() {
        return Err("Choose an agent.".into());
    }
    agents.iter().map(|agent| session(config, agent)).collect()
}

fn forget(keys: &[&str]) -> String {
    let keys: Vec<String> = keys.iter().map(|key| quote_posix(key)).collect();
    format!("discord_forget {} || exit 1\n", keys.join(" "))
}

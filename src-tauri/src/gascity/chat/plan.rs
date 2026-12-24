//! What a confirmed action runs, and how it is shown before.
use super::facts::{Facts, SLACK_NAME};
use super::model::*;
use super::{discord, script, store_script};
use crate::wsl::quote_posix;

const SOURCE: &str = "https://github.com/gastownhall/gascity-packs/tree/main/slack-channel";
/// The first release that connects without a public address. `gc` checks its content.
const VERSION: &str = "0.1.2";
pub(super) const TEST_TEXT: &str =
    "Test message from BeadSpec+. Mention me here to write to an agent.";

pub(super) struct Plan {
    pub shown: ChatPlan,
    /// Runs after `script::COMMON`.
    pub script: String,
    /// Shown when every command succeeded.
    pub done: String,
}

/// Leaves simple words without quotes, so that the shown command is easy to read.
pub(super) fn word(text: &str) -> String {
    let simple = |c: char| c.is_ascii_alphanumeric() || "-_./:=,@".contains(c);
    if !text.is_empty() && text.chars().all(simple) {
        text.to_owned()
    } else {
        quote_posix(text)
    }
}

pub(super) fn gc(folder: &str, args: &[&str]) -> String {
    let words: Vec<String> = ["gc", "--city", folder]
        .iter()
        .chain(args)
        .map(|arg| word(arg))
        .collect();
    words.join(" ")
}

/// Shown and run in the same form. `gc` in the script is the program that was found.
pub(super) struct Commands(pub Vec<String>);

impl Commands {
    pub fn script(&self) -> String {
        self.0
            .iter()
            .map(|command| format!("{command} || exit 1\n"))
            .collect()
    }
}

fn channel_kind(channel: &str) -> Result<&'static str, String> {
    let valid = (6..=32).contains(&channel.len())
        && channel
            .chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit());
    match channel.chars().next() {
        Some('C' | 'G') if valid => Ok("room"),
        Some('D') if valid => Ok("dm"),
        _ => Err("A channel ID starts with C, G or D and has only capital letters and digits. Slack shows it at the end of the channel details.".into()),
    }
}

/// `city.toml` with the given default agent for Slack, or without one. None when nothing changes.
fn with_route(config: &str, agent: Option<&str>) -> Result<Option<String>, String> {
    use toml_edit::{value, ArrayOfTables, DocumentMut, Item, Table};
    let mut document: DocumentMut = config
        .parse()
        .map_err(|_| "city.toml is not valid TOML, so it was not changed.".to_string())?;
    let odd =
        || "city.toml lists default routes in a form that BeadSpec+ cannot change.".to_string();
    let is_slack = |route: &Table| route.get("provider").and_then(Item::as_str) == Some("slack");
    if document.get("extmsg").is_none() {
        let Some(_) = agent else { return Ok(None) };
        let mut extmsg = Table::new();
        extmsg.set_implicit(true);
        document.insert("extmsg", Item::Table(extmsg));
    }
    let extmsg = document["extmsg"].as_table_mut().ok_or_else(odd)?;
    if !extmsg.contains_key("default_route") {
        if agent.is_none() {
            return Ok(None);
        }
        extmsg.insert("default_route", Item::ArrayOfTables(ArrayOfTables::new()));
    }
    let routes = extmsg["default_route"]
        .as_array_of_tables_mut()
        .ok_or_else(odd)?;
    match agent {
        Some(agent) => {
            let known = routes.iter().position(is_slack);
            if let Some(route) = known.and_then(|index| routes.get_mut(index)) {
                route["agent"] = value(agent);
            } else {
                let mut route = Table::new();
                route["provider"] = value("slack");
                route["agent"] = value(agent);
                routes.push(route);
            }
        }
        None => routes.retain(|route| !is_slack(route)),
    }
    let changed = document.to_string();
    Ok((changed != config).then_some(changed))
}

fn write_city(old: &str, new: &str) -> String {
    format!(
        "{}old_config={}\nnew_config={}\nwrite_city || exit 1\n",
        script::WRITE_CITY,
        quote_posix(old),
        quote_posix(new)
    )
}

fn refresh_shown() -> String {
    format!(
        "GC_SUPERVISOR_ENV={} gc supervisor install",
        script::NAMES.join(",")
    )
}

const RESTARTS: &str =
    "The background service of Gas City restarts. Agents that are working keep their sessions.";

pub(super) const RESTARTS_SERVICE: &str =
    "The Discord service connects again, which takes a few seconds.";

/// A command of the pack, run in the folder of the city: `gc` hands `--city` on to the program
/// of a pack, which takes it for the channel.
fn of_pack(folder: &str, args: &[&str]) -> [String; 2] {
    let args: Vec<String> = args.iter().map(|arg| word(arg)).collect();
    [
        format!("cd {}", word(folder)),
        format!("gc {}", args.join(" ")),
    ]
}

pub(super) fn plan(facts: &Facts, folder: &str, action: &ChatAction) -> Result<Plan, String> {
    if facts.city_file.is_empty() {
        return Err("There is no city in this folder.".into());
    }
    if !facts.gc {
        return Err("Gas City (gc) was not found on this computer.".into());
    }
    let Some(config) = &facts.config else {
        return Err("Gas City could not read the configuration of this city.".into());
    };
    if let ChatAction::Discord { change } = action {
        return discord::plan(facts, config, folder, change);
    }
    let pack = facts.slack_pack();
    if let Some(other) = pack.filter(|pack| pack.kind != ChatPackKind::SlackChannel) {
        return Err(format!(
            "The city has another Slack pack, {}. A city can use one Slack pack.",
            other.name
        ));
    }
    let named = |agent: &str| {
        if config.agents.iter().any(|name| name == agent) {
            Ok(())
        } else {
            Err(format!("The city has no named session {agent}."))
        }
    };
    let name = pack.map_or(SLACK_NAME, |pack| pack.name.as_str());
    let service = || {
        if facts.manager == "none" {
            Err("The background service of Gas City needs systemd or launchd for your user.")
        } else if !facts.has_service {
            Err("Start the city once with gc start. That creates the background service.")
        } else {
            Ok(())
        }
    };
    let running = || {
        if pack.is_none() {
            Err("Set up Slack first.")
        } else if !facts.running {
            Err("The city is not running.")
        } else {
            Ok(())
        }
    };
    // The commands of the pack ask Gas City under this address.
    let start = format!(
        "find_gc || exit 1\ngc() {{ \"$gc\" \"$@\"; }}\ncd \"$city\" || exit 1\nexport GC_API_BASE_URL={}\n",
        quote_posix(&facts.api)
    );
    match action {
        ChatAction::SetUp { agent } => {
            named(agent)?;
            service()?;
            facts.owns_values()?;
            if !facts.has_values() {
                return Err("Save the tokens and the workspace ID first.".into());
            }
            let mut body = start;
            let mut shown = Vec::new();
            let mut changes = Vec::new();
            if let Some(new) = with_route(&facts.city_file, Some(agent))? {
                body += &write_city(&facts.city_file, &new);
                changes.push(format!(
                    "city.toml gets a default route: messages from Slack go to {agent}."
                ));
            }
            if pack.is_none() {
                let add = gc(
                    folder,
                    &[
                        "import",
                        "add",
                        SOURCE,
                        "--name",
                        SLACK_NAME,
                        "--version",
                        VERSION,
                    ],
                );
                body += &Commands(vec![add.clone()]).script();
                shown.push(add);
                changes.push(
                    "pack.toml and packs.lock of the city list the Slack Channel pack.".into(),
                );
            }
            let target = [("SLACK_CHANNEL_INBOUND_TARGET", agent.clone())];
            body += &store_script(&target, &[]);
            body += "find_unit\n";
            body += script::REFRESH;
            body += "refresh || exit 1\n";
            shown.push(refresh_shown());
            changes.push(
                "The background service of Gas City gets the values for Slack. It keeps all values it has."
                    .into(),
            );
            changes.push(RESTARTS.into());
            if facts.discord_pack().is_some() {
                changes.push("The Discord pack of this city can then no longer deliver messages to the agents, because it reads one of these values in another way.".into());
            }
            Ok(Plan {
                shown: ChatPlan {
                    command: shown.join("\n"),
                    changes,
                },
                script: body,
                done: "Slack is set up. The first start takes a few minutes, because the program is built on this computer.".into(),
            })
        }
        ChatAction::Restart => {
            running()?;
            simple(
                start,
                gc(folder, &["service", "restart", "slack-channel"]),
                vec![],
                "The Slack service was restarted.",
            )
        }
        ChatAction::Connect { channel, agent } => {
            let kind = channel_kind(channel)?;
            named(agent)?;
            running()?;
            let workspace = facts
                .values
                .workspace
                .as_deref()
                .ok_or("The workspace ID is missing.")?;
            let verb = if kind == "dm" { "bind-dm" } else { "bind-room" };
            let [place, bind] = of_pack(folder, &[name, verb, channel, agent]);
            let commands = [
                place,
                bind,
                gc(
                    folder,
                    &[
                        "extmsg",
                        "handoff",
                        "--provider",
                        "slack",
                        "--account-id",
                        workspace,
                        "--conversation-id",
                        channel,
                        "--kind",
                        kind,
                        "--to",
                        agent,
                    ],
                ),
            ];
            Ok(Plan {
                script: start + &Commands(commands.to_vec()).script(),
                shown: ChatPlan {
                    command: commands.join("\n"),
                    changes: vec![],
                },
                done: format!("Messages in {channel} go to {agent}."),
            })
        }
        ChatAction::Disconnect { channel } => {
            let kind = channel_kind(channel)?;
            running()?;
            if !facts.channels.iter().any(|known| known.id == *channel) {
                return Err("This channel is not connected.".into());
            }
            let workspace = facts
                .values
                .workspace
                .as_deref()
                .ok_or("The workspace ID is missing.")?;
            let commands = [
                gc(folder, &["service", "restart", "slack-channel"]),
                gc(
                    folder,
                    &[
                        "extmsg",
                        "unbind",
                        "--provider",
                        "slack",
                        "--account-id",
                        workspace,
                        "--conversation-id",
                        channel,
                        "--kind",
                        kind,
                    ],
                ),
            ];
            Ok(Plan {
                script: format!(
                    "{start}{}forget_channel {} || exit 1\n{}",
                    script::FORGET_CHANNEL,
                    quote_posix(&format!("{workspace}:{channel}")),
                    Commands(commands.to_vec()).script()
                ),
                shown: ChatPlan {
                    command: commands.join("\n"),
                    changes: vec![
                        "The channel is taken out of .gc/slack-channel/channel_mappings.json in the city.".into(),
                    ],
                },
                done: "The channel is no longer connected. The bot still answers when it is mentioned there.".into(),
            })
        }
        ChatAction::SendTest { channel } => {
            channel_kind(channel)?;
            running()?;
            let send = [
                name,
                "publish-to-channel",
                "--channel",
                channel,
                "--body",
                TEST_TEXT,
            ];
            simple(
                start,
                of_pack(folder, &send).join("\n"),
                vec!["The message is visible to everyone in the channel.".into()],
                "Slack accepted the message.",
            )
        }
        ChatAction::Remove => {
            facts.owns_values()?;
            service()?;
            let mut body = start;
            let mut shown = Vec::new();
            let mut changes = Vec::new();
            if pack.is_some() {
                let remove = gc(folder, &["import", "remove", name]);
                body += &Commands(vec![remove.clone()]).script();
                shown.push(remove);
                changes.push(
                    "The Slack Channel pack is taken out of pack.toml and packs.lock.".into(),
                );
            }
            if let Some(new) = with_route(&facts.city_file, None)? {
                body += &write_city(&facts.city_file, &new);
                changes.push("The default route for Slack is taken out of city.toml.".into());
            }
            body += &store_script(&[], &script::NAMES);
            changes.push(format!(
                "The tokens and the workspace ID are deleted from {}.",
                facts.values.file
            ));
            body += "find_unit\n";
            body += script::REFRESH;
            body += "refresh || exit 1\n";
            shown.push(refresh_shown());
            changes.push(RESTARTS.into());
            changes.push(
                "The list of connected channels and the log stay in the .gc folder of the city."
                    .into(),
            );
            Ok(Plan {
                shown: ChatPlan {
                    command: shown.join("\n"),
                    changes,
                },
                script: body,
                done: "Slack was removed from the city. Delete the app at Slack as well, which makes its tokens invalid.".into(),
            })
        }
        ChatAction::Discord { .. } | ChatAction::Github { .. } => {
            Err("This action does not belong to Slack.".into())
        }
    }
}

fn simple(
    start: String,
    command: String,
    changes: Vec<String>,
    done: &str,
) -> Result<Plan, String> {
    Ok(Plan {
        script: start + &Commands(vec![command.clone()]).script(),
        shown: ChatPlan { command, changes },
        done: done.to_owned(),
    })
}

/// The cause behind an answer of Slack or Gas City that only names a code.
pub(super) fn explain(output: &str) -> Option<&'static str> {
    [
        ("not_in_channel", "The bot is not in this channel. Invite it there with /invite."),
        ("channel_not_found", "Slack has no such channel, or the bot is not in it. Check the channel ID and invite the bot."),
        ("is_archived", "This channel is archived."),
        ("missing_scope", "The app has too few permissions. Install it again with the text from step 4."),
        ("invalid_auth", "Slack refused the bot token. Save a new one."),
        ("not_authed", "Slack refused the bot token. Save a new one."),
        ("token_revoked", "The bot token was revoked. Save a new one."),
        ("account_inactive", "The app was removed from the workspace. Install it again."),
        ("does not resolve to a configured named session", "Gas City has no named session for this agent."),
        ("service unavailable", "The Slack service does not run yet."),
        ("(HTTP 401)", "Discord refused the bot token. Reset it in the Developer Portal and enter the new one."),
        ("401: Unauthorized", "Discord refused the bot token. Reset it in the Developer Portal and enter the new one."),
        ("Missing Access", "The bot is not on this server, or it cannot see the channel. Invite it first."),
        ("Unknown Channel", "Discord has no such channel, or the bot cannot see it. Check the ID and invite the bot."),
        ("guild_not_allowed", "The server is not in the list of allowed servers of this bot."),
        ("channel_not_allowed", "The channel is not in the list of allowed channels of this bot."),
        ("does not match Discord channel guild", "The channel is on another server than the server ID says."),
        ("room launch is already enabled", "People can already start agents in this channel. Disconnect it first."),
        ("directly bound room", "This channel is connected with an agent already. Disconnect it first."),
        ("application_id is already configured", "Another bot of this city has this application ID already."),
    ]
    .iter()
    .find(|(code, _)| output.contains(code))
    .map(|(_, text)| *text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_default_route_is_added_changed_and_removed_without_other_edits() {
        let city =
            "# Harbor\n[workspace]\nname = \"port-city\"\n\n[[rigs]]\nname = \"harbor\" # main\n";
        let added = with_route(city, Some("mayor")).unwrap().unwrap();
        assert!(added.starts_with(city), "{added}");
        assert!(
            added.ends_with("[[extmsg.default_route]]\nprovider = \"slack\"\nagent = \"mayor\"\n"),
            "{added}"
        );
        assert_eq!(with_route(&added, Some("mayor")).unwrap(), None);
        let other = with_route(&added, Some("harbor/lead")).unwrap().unwrap();
        assert!(other.contains("agent = \"harbor/lead\"") && !other.contains("\"mayor\""));
        assert_eq!(
            with_route(&added, None).unwrap().unwrap().trim_end(),
            city.trim_end()
        );
        assert_eq!(with_route(city, None).unwrap(), None);
    }

    #[test]
    fn other_routes_stay() {
        let city = "[[extmsg.default_route]]\nprovider = \"voice\"\nagent = \"mayor\"\n";
        let added = with_route(city, Some("mayor")).unwrap().unwrap();
        assert!(added.starts_with(city));
        assert_eq!(
            with_route(&added, None).unwrap().unwrap().trim_end(),
            city.trim_end()
        );
        assert!(with_route("[broken", Some("mayor")).is_err());
        assert!(with_route(
            "[extmsg]\ndefault_route = [{provider=\"slack\"}]\n",
            Some("x")
        )
        .is_err());
    }

    #[test]
    fn only_channel_ids_are_accepted() {
        assert_eq!(channel_kind("C0HARBOR1"), Ok("room"));
        assert_eq!(channel_kind("D0HARBOR1"), Ok("dm"));
        for wrong in [
            "",
            "general",
            "#general",
            "C0;rm -rf",
            "--help",
            "U0HARBOR1",
        ] {
            assert!(channel_kind(wrong).is_err(), "{wrong}");
        }
    }
}

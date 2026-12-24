//! Turns the answer of the look at a city into facts, and facts into what the window shows.
use super::super::{api, detect};
use super::discord;
use super::log::{self, LogState};
use super::model::*;
use serde_json::Value;
use std::collections::HashMap;

/// The name under which the Slack pack has to be added. Gas City tells an agent to answer with
/// `gc slack reply-current`, where `slack` is the name of the import.
pub(super) const SLACK_NAME: &str = "slack";

#[derive(Debug, Clone, Default)]
pub(super) struct Facts {
    pub city_name: String,
    pub city_file: String,
    pub gc: bool,
    pub missing_tools: Vec<String>,
    pub manager: String,
    pub has_service: bool,
    pub api: String,
    pub values: SlackValues,
    /// None when `gc` could not read the city.
    pub config: Option<Config>,
    pub running: bool,
    pub channels: Vec<ChatChannel>,
    pub log: LogState,
    /// Without the pack, which is part of `config`.
    pub discord: DiscordChat,
}

#[derive(Debug, Clone, Default)]
pub(super) struct Config {
    pub packs: Vec<ChatPack>,
    pub agents: Vec<String>,
    pub route: Option<String>,
    /// The city has its own pattern for the names of sessions.
    pub own_session_names: bool,
}

/// Splits `P <name> <bytes>` parts. The last part is called `end`.
pub(super) fn parts(output: &[u8]) -> Result<HashMap<String, String>, String> {
    let broken = || "The answer from the computer of the city was not complete".to_string();
    let mut parts = HashMap::new();
    let mut rest = output;
    loop {
        // A login message can come first.
        let end = rest.iter().position(|b| *b == b'\n').ok_or_else(broken)?;
        let header = String::from_utf8_lossy(&rest[..end]).into_owned();
        rest = &rest[end + 1..];
        let mut words = header.split(' ');
        let (Some("P"), Some(name), Some(Ok(size)), None) = (
            words.next(),
            words.next(),
            words.next().map(str::parse::<usize>),
            words.next(),
        ) else {
            continue;
        };
        if rest.len() <= size {
            return Err(broken());
        }
        if name == "end" {
            return Ok(parts);
        }
        parts.insert(
            name.to_owned(),
            String::from_utf8_lossy(&rest[..size]).into_owned(),
        );
        rest = &rest[size + 1..];
    }
}

pub(super) fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or_default()
}

fn pack_kind(source: &str) -> Option<ChatPackKind> {
    let source = source.trim_end_matches(['/', '\\']);
    match source.rsplit(['/', '\\', '#']).next()? {
        "slack-channel" => Some(ChatPackKind::SlackChannel),
        "slack-mini" => Some(ChatPackKind::SlackMini),
        "slack-full" | "slack" => Some(ChatPackKind::SlackFull),
        "discord" => Some(ChatPackKind::Discord),
        _ => None,
    }
}

/// The parts of `gc config show --json` that matter here. The rest can hold values of agents
/// and is dropped.
fn config(text_: &str, services: &Value) -> Option<Config> {
    let value: Value = serde_json::from_str(text_).ok()?;
    let config = value.get("config")?;
    let mut packs: Vec<ChatPack> = config
        .get("Imports")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .filter_map(|(name, import)| {
            let source = text(import, "Source");
            let kind = pack_kind(source)?;
            Some(ChatPack {
                kind,
                name: name.clone(),
                source: source.to_owned(),
                service_state: None,
                service_reason: None,
            })
        })
        .collect();
    packs.sort_by(|a, b| a.name.cmp(&b.name));
    for pack in &mut packs {
        let services = services.get("services").and_then(Value::as_array);
        let own = services.into_iter().flatten().find(|service| {
            let name = text(service, "service_name");
            match pack.kind {
                ChatPackKind::SlackChannel => name == "slack-channel",
                ChatPackKind::SlackMini => name.starts_with("slack-mini"),
                ChatPackKind::SlackFull => name == "slack",
                // The other two serve slash commands.
                ChatPackKind::Discord => name == "discord-gateway",
            }
        });
        if let Some(service) = own {
            let state = Some(text(service, "state"))
                .filter(|state| !state.is_empty())
                .unwrap_or_else(|| text(service, "local_state"));
            pack.service_state = Some(state.to_owned());
            pack.service_reason = Some(text(service, "reason"))
                .filter(|reason| !reason.is_empty())
                .map(str::to_owned);
        }
    }
    let mut agents: Vec<String> = config
        .get("NamedSessions")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|session| {
            let name = Some(text(session, "Name"))
                .filter(|name| !name.is_empty())
                .unwrap_or_else(|| text(session, "Template"));
            let folder = text(session, "Dir");
            (!name.is_empty()).then(|| {
                if folder.is_empty() {
                    name.to_owned()
                } else {
                    format!("{folder}/{name}")
                }
            })
        })
        .collect();
    agents.sort();
    agents.dedup();
    let route = config
        .pointer("/ExtMsg/DefaultRoutes")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .find(|route| text(route, "Provider") == "slack")
        .map(|route| text(route, "Agent").to_owned());
    let pattern = config.pointer("/Workspace/SessionTemplate");
    Some(Config {
        packs,
        agents,
        route,
        own_session_names: pattern
            .and_then(Value::as_str)
            .is_some_and(|pattern| !pattern.is_empty()),
    })
}

fn channels(text_: &str) -> Vec<ChatChannel> {
    let value: Value = serde_json::from_str(text_).unwrap_or_default();
    let mut channels: Vec<ChatChannel> = value
        .as_object()
        .into_iter()
        .flatten()
        .map(|(_, entry)| ChatChannel {
            id: text(entry, "channel_id").to_owned(),
            direct: text(entry, "kind") == "dm",
            agents: entry
                .get("session_ids")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|id| id.as_str().map(str::to_owned))
                .collect(),
        })
        .filter(|channel| !channel.id.is_empty())
        .collect();
    channels.sort_by(|a, b| a.id.cmp(&b.id));
    channels
}

impl Facts {
    pub(super) fn read(output: &[u8]) -> Result<Self, String> {
        let mut parts = parts(output)?;
        let mut take = |name: &str| parts.remove(name).unwrap_or_default();
        let city = take("city");
        let city_file = take("city_file");
        let services: Value = serde_json::from_str(&take("services")).unwrap_or_default();
        let kept = take("kept");
        let value = |name: &str| {
            kept.lines()
                .find_map(|line| line.strip_prefix(name)?.strip_prefix('='))
        };
        let shown = |name: &str| value(name).map(str::to_owned);
        let tools = take("tools");
        let has = |tool: &&str| tools.split_whitespace().any(|found| found == *tool);
        let city_name = detect::city_name(&city, &take("cities"), &take("site"), &city_file);
        let file = take("secrets");
        let applied = take("applied") == "yes";
        let private = take("private") != "no";
        let values = match shown("GC_CITY_NAME").filter(|owner| *owner != city_name) {
            // They belong to another city, which has to stay as it is.
            Some(other) => SlackValues {
                file,
                private,
                other_city: Some(other),
                ..SlackValues::default()
            },
            None => SlackValues {
                file,
                bot_token: value("SLACK_BOT_TOKEN").is_some(),
                app_token: value("SLACK_APP_TOKEN").is_some(),
                workspace: shown("SLACK_WORKSPACE_ID"),
                other_city: None,
                applied,
                private,
            },
        };
        let base = api::parse_base_url(&take("supervisor"));
        let api = base.map_or_else(String::new, |url| {
            url.as_str().trim_end_matches('/').to_owned()
        });
        Ok(Self {
            city_name,
            discord: DiscordChat {
                pack: None,
                python: take("python") == "yes",
                address: discord::wrong_address(&take("address"), &api),
                setup: discord::setup(&take("discord")),
                rigs: discord::fix_rigs(&take("agents")),
            },
            gc: !take("gc").is_empty(),
            missing_tools: ["go", "jq", "curl", "git"]
                .iter()
                .filter(|tool| !has(tool))
                .map(|tool| (*tool).to_owned())
                .collect(),
            manager: take("manager"),
            has_service: !take("unit").is_empty(),
            api,
            values,
            config: config(&take("config"), &services),
            running: services.get("live").and_then(Value::as_bool) == Some(true),
            channels: channels(&take("channels")),
            log: log::read(&take("log"), log::offset(&take("zone"))),
            city_file,
        })
    }

    pub(super) fn discord_pack(&self) -> Option<&ChatPack> {
        let packs = &self.config.as_ref()?.packs;
        packs.iter().find(|pack| pack.kind == ChatPackKind::Discord)
    }

    pub(super) fn slack_pack(&self) -> Option<&ChatPack> {
        let packs = &self.config.as_ref()?.packs;
        packs.iter().find(|pack| pack.kind != ChatPackKind::Discord)
    }

    /// Refuses when the stored values belong to another city.
    pub(super) fn owns_values(&self) -> Result<(), String> {
        match &self.values.other_city {
            Some(other) => Err(format!(
                "Slack is already set up for the city {other} on this computer. Remove it there first."
            )),
            None => Ok(()),
        }
    }

    pub(super) fn has_values(&self) -> bool {
        self.values.bot_token && self.values.app_token && self.values.workspace.is_some()
    }

    fn blocker(&self) -> Option<ChatBlocker> {
        if self.city_file.is_empty() {
            return Some(ChatBlocker::NoCity);
        }
        if !self.gc {
            return Some(ChatBlocker::NoGasCity);
        }
        let Some(config) = &self.config else {
            return Some(ChatBlocker::BadConfig);
        };
        if self.manager == "none" {
            return Some(ChatBlocker::NoServiceManager);
        }
        if !self.has_service {
            return Some(ChatBlocker::NoService);
        }
        config.agents.is_empty().then_some(ChatBlocker::NoAgents)
    }

    fn slack(&self) -> SlackChat {
        let pack = self.slack_pack().cloned();
        let route = self.config.as_ref().and_then(|config| config.route.clone());
        let own = pack
            .as_ref()
            .filter(|pack| pack.kind == ChatPackKind::SlackChannel);
        let service = pack.as_ref().and_then(|pack| pack.service_state.as_deref());
        let ready = service == Some("ready");
        let mut problem = self.log.problem;
        let mut detail = self.log.detail.clone();
        let state = match (&pack, own) {
            (None, _) if self.values == empty_values(&self.values) => ChatState::NotSetUp,
            (None, _) => ChatState::Unfinished,
            // Another Slack pack is only shown.
            (Some(_), None) if !self.running => ChatState::CityStopped,
            (Some(_), None) if ready => ChatState::Running,
            (Some(_), None) => ChatState::Failed,
            (_, Some(own)) => {
                let set = self.has_values() && self.values.applied && route.is_some();
                if !set && !ready {
                    // Gas City drops the values when it is started from another shell.
                    if self.has_values() && !self.values.applied && self.log.started {
                        problem = Some(ChatProblem::ValuesMissing);
                        ChatState::Failed
                    } else {
                        problem = None;
                        ChatState::Unfinished
                    }
                } else if !self.running {
                    ChatState::CityStopped
                } else if route.is_none() {
                    problem = Some(ChatProblem::NoRoute);
                    ChatState::Failed
                } else if own.name != SLACK_NAME {
                    problem = Some(ChatProblem::WrongName);
                    ChatState::Failed
                } else if matches!(problem, Some(ChatProblem::CityNotReady)) {
                    ChatState::Starting
                } else if problem.is_some() {
                    ChatState::Failed
                } else if service == Some("stopped") {
                    problem = Some(ChatProblem::ServiceStopped);
                    detail = own.service_reason.clone();
                    ChatState::Failed
                } else if self.log.connected && ready {
                    ChatState::Running
                } else {
                    ChatState::Starting
                }
            }
        };
        if !matches!(state, ChatState::Failed) {
            problem = None;
        }
        if problem.is_none() {
            detail = None;
        }
        SlackChat {
            state,
            connected: self.log.connected && ready && self.running,
            pack,
            values: self.values.clone(),
            default_agent: route,
            problem,
            detail,
            last_message: self.log.last_message.clone(),
            channels: self.channels.clone(),
        }
    }

    pub(super) fn into_chat(self, city_path: &str, environment_label: String) -> CityChat {
        CityChat {
            city_path: city_path.to_owned(),
            blocker: self.blocker(),
            slack: self.slack(),
            discord: DiscordChat {
                pack: self.discord_pack().cloned(),
                ..self.discord
            },
            agents: self
                .config
                .map_or_else(Vec::new, |config| config.agents.clone()),
            city_name: self.city_name,
            environment_label,
            missing_tools: self.missing_tools,
            city_running: self.running,
        }
    }
}

/// The same place with nothing stored.
fn empty_values(values: &SlackValues) -> SlackValues {
    SlackValues {
        file: values.file.clone(),
        applied: values.applied,
        private: values.private,
        other_city: values.other_city.clone(),
        ..SlackValues::default()
    }
}

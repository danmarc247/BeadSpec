//! Turns API and CLI answers into UI rows. Fields may be missing, null or new
//! in any answer, so nothing here fails on an unexpected shape.
use super::detect::CityFiles;
use super::host::Host;
use super::model::*;
use serde_json::Value;
use std::collections::{HashMap, HashSet};

pub(crate) const MAX_ROWS: usize = 200;
pub(crate) const MAX_EVENTS: usize = 150;
pub(crate) const MAX_HIGHLIGHTS: usize = 25;
const MAX_TEXT: usize = 4000;

pub(crate) fn text(value: &Value, key: &str) -> Option<String> {
    let text = value.get(key)?.as_str()?.trim();
    match text.char_indices().nth(MAX_TEXT) {
        _ if text.is_empty() => None,
        Some((end, _)) => Some(format!("{}…", &text[..end])),
        None => Some(text.to_owned()),
    }
}

/// gc writes year 1 for "never".
pub(crate) fn time(value: &Value, key: &str) -> Option<String> {
    text(value, key).filter(|time| !time.starts_with("0001-"))
}

pub(crate) fn flag(value: &Value, key: &str) -> bool {
    value.get(key).and_then(Value::as_bool) == Some(true)
}

pub(crate) fn number(value: &Value, key: &str) -> Option<u32> {
    let number = value.get(key)?;
    number
        .as_u64()
        .map(|number| u32::try_from(number).unwrap_or(u32::MAX))
}

fn decimal(value: &Value, key: &str) -> f64 {
    value.get(key).and_then(Value::as_f64).unwrap_or(0.0)
}

pub(crate) fn list<'a>(value: &'a Value, key: &str) -> &'a [Value] {
    value
        .get(key)
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

pub(crate) fn count(length: usize) -> u32 {
    u32::try_from(length).unwrap_or(u32::MAX)
}

/// Links issues to the project they live in.
pub(crate) struct Reader<'a> {
    pub city: &'a CityFiles,
    pub host: &'a Host,
}

fn issue_type(value: &Value) -> Option<String> {
    text(value, "issue_type").or_else(|| text(value, "type"))
}

/// Gas City also stores sessions, mail, convoys and order runs as beads.
pub(crate) fn is_bookkeeping(bead: &Value) -> bool {
    matches!(
        issue_type(bead).as_deref(),
        Some("session" | "message" | "convoy")
    ) || list(bead, "labels")
        .iter()
        .filter_map(Value::as_str)
        .any(|label| label == "order-tracking" || label == "gc:session")
}

const BUILT_IN_PACKS: [&str; 4] = ["core", "bd", "dolt", "maintenance"];

pub(crate) fn split_rig(name: &str) -> (Option<&str>, &str) {
    match name.split_once('/') {
        Some((rig, rest)) => (Some(rig), rest),
        None => (None, name),
    }
}

pub(crate) fn is_built_in_agent(name: &str) -> bool {
    split_rig(name)
        .1
        .split_once('.')
        .is_some_and(|(pack, _)| BUILT_IN_PACKS.contains(&pack))
}

pub(crate) fn without_slot(name: &str) -> &str {
    match name.rsplit_once('-') {
        Some((base, slot)) if !slot.is_empty() && slot.bytes().all(|b| b.is_ascii_digit()) => base,
        _ => name,
    }
}

impl Reader<'_> {
    pub(crate) fn bead(&self, id: &str) -> BeadLink {
        self.city.bead(self.host, id)
    }

    pub(crate) fn bead_from(&self, value: &Value) -> Option<BeadLink> {
        Some(BeadLink {
            title: text(value, "title"),
            status: text(value, "status"),
            issue_type: issue_type(value),
            ..self.bead(&text(value, "id")?)
        })
    }

    pub(crate) fn sessions(
        &self,
        sessions: &[Value],
        pending: &[Value],
        titles: &HashMap<String, BeadLink>,
    ) -> Vec<SessionRow> {
        let waiting: HashMap<_, _> = pending
            .iter()
            .filter_map(|entry| {
                let kind = text(entry, "kind").unwrap_or_else(|| "question".into());
                Some((text(entry, "session_id")?, kind))
            })
            .collect();
        sessions
            .iter()
            .filter_map(|session| {
                let id = text(session, "id")?;
                let state = text(session, "state").unwrap_or_else(|| "unknown".into());
                let template = text(session, "template");
                Some(SessionRow {
                    session_name: text(session, "session_name"),
                    title: text(session, "title"),
                    alias: text(session, "alias"),
                    // The API has no agent name, but titles default to it.
                    agent: text(session, "agent_name").or_else(|| template.clone()),
                    rig: text(session, "rig")
                        .or_else(|| split_rig(template.as_deref()?).0.map(str::to_owned)),
                    provider: text(session, "display_name").or_else(|| text(session, "provider")),
                    live: session
                        .get("running")
                        .and_then(Value::as_bool)
                        .unwrap_or(matches!(state.as_str(), "active" | "awake")),
                    state,
                    attached: flag(session, "attached"),
                    last_active: time(session, "last_active"),
                    active_bead: text(session, "active_bead")
                        .map(|id| titles.get(&id).cloned().unwrap_or_else(|| self.bead(&id))),
                    waiting_for: waiting.get(&id).cloned(),
                    bead: self.bead(&id),
                    id,
                })
            })
            .collect()
    }

    /// `listed` comes from the city status. `details` are configuration or
    /// cached agent rows; right after a start those still say "stopped", so
    /// they never decide whether an agent runs.
    pub(crate) fn agents(
        &self,
        listed: &[Value],
        details: &[Value],
        sessions: Vec<SessionRow>,
        state: CityState,
    ) -> (Vec<AgentRow>, Vec<SessionRow>) {
        let details: HashMap<String, &Value> = details
            .iter()
            .filter_map(|agent| {
                Some((
                    text(agent, "qualified_name").or_else(|| text(agent, "name"))?,
                    agent,
                ))
            })
            .collect();
        let mut free: Vec<Option<SessionRow>> = sessions.into_iter().map(Some).collect();
        let agents = listed
            .iter()
            .filter_map(|agent| {
                let name = text(agent, "qualified_name").or_else(|| text(agent, "name"))?;
                let session_name = text(agent, "session_name");
                let belongs = |session: &SessionRow| {
                    session_name
                        .as_deref()
                        .is_some_and(|name| session.session_name.as_deref() == Some(name))
                        || [&session.title, &session.alias, &session.agent]
                            .into_iter()
                            .any(|label| label.as_deref() == Some(name.as_str()))
                };
                let at = free
                    .iter()
                    .position(|s| s.as_ref().is_some_and(|s| s.live && belongs(s)))
                    .or_else(|| free.iter().position(|s| s.as_ref().is_some_and(belongs)));
                let session = at.and_then(|at| free[at].take());
                let detail = details
                    .get(&name)
                    .or_else(|| details.get(without_slot(&name)))
                    .copied()
                    .unwrap_or(&Value::Null);
                let running = flag(agent, "running") || session.as_ref().is_some_and(|s| s.live);
                let agent_state = if text(detail, "state").as_deref() == Some("quarantined")
                    || session.as_ref().is_some_and(|s| s.state == "quarantined")
                {
                    AgentState::Quarantined
                } else if flag(agent, "suspended") {
                    AgentState::Suspended
                } else if session
                    .as_ref()
                    .is_some_and(|s| s.live && s.active_bead.is_some())
                {
                    AgentState::Working
                } else if running {
                    AgentState::Idle
                } else if agent.get("running").is_some()
                    || matches!(state, CityState::Stopped | CityState::SupervisorOff)
                {
                    AgentState::Stopped
                } else {
                    AgentState::Unknown
                };
                Some(AgentRow {
                    rig: split_rig(&name).0.map(str::to_owned),
                    pool: text(detail, "pool")
                        .or_else(|| text(agent, "group_name"))
                        .or_else(|| session.as_ref()?.agent.clone())
                        .filter(|pool| *pool != name),
                    scale: text(agent, "scale_label").or_else(|| pool_size(agent)),
                    provider: text(detail, "display_name")
                        .or_else(|| text(detail, "provider"))
                        .or_else(|| session.as_ref()?.provider.clone())
                        .or_else(|| text(agent, "provider")),
                    description: text(detail, "description"),
                    state: agent_state,
                    housekeeping: is_built_in_agent(&name),
                    session,
                    name,
                })
            })
            .collect();
        (agents, free.into_iter().flatten().collect())
    }

    /// `sessions` is `None` when they could not be read.
    pub(crate) fn working(
        &self,
        beads: &[Value],
        sessions: Option<&[SessionRow]>,
        agents: &[Value],
    ) -> Vec<WorkingItem> {
        beads
            .iter()
            .filter(|bead| !is_bookkeeping(bead))
            .filter_map(|bead| {
                let assignee = text(bead, "assignee")?;
                let session = sessions.unwrap_or_default().iter().find(|session| {
                    session.id == assignee
                        || [&session.session_name, &session.alias, &session.agent]
                            .into_iter()
                            .any(|name| name.as_deref() == Some(assignee.as_str()))
                });
                let known_agent = || {
                    agents
                        .iter()
                        .filter_map(|agent| text(agent, "qualified_name"))
                        .find(|name| *name == assignee || without_slot(name) == assignee)
                        // gc records the session on work it handed out itself.
                        .or_else(|| {
                            text(bead.get("metadata")?, "gc.session_name").map(|_| assignee.clone())
                        })
                };
                Some(WorkingItem {
                    agent_name: session
                        .and_then(|s| {
                            let title = s.title.clone().filter(|title| title.contains('/'));
                            s.alias.clone().or(title).or_else(|| s.agent.clone())
                        })
                        .or_else(known_agent),
                    live: sessions.map(|_| session.is_some_and(|session| session.live)),
                    updated_at: time(bead, "updated_at"),
                    bead: self.bead_from(bead)?,
                    assignee,
                })
            })
            .collect()
    }

    /// `closed` holds the status of known issues, by ID.
    pub(crate) fn convoys(
        &self,
        convoys: &[Value],
        statuses: Option<&HashMap<String, String>>,
    ) -> Vec<ConvoyRow> {
        convoys
            .iter()
            .filter_map(|convoy| {
                let progress = convoy.get("progress");
                let members: HashSet<_> = list(convoy, "dependencies")
                    .iter()
                    .filter(|link| text(link, "type").as_deref() == Some("tracks"))
                    .filter_map(|link| text(link, "depends_on_id"))
                    .collect();
                let closed = || {
                    let statuses = statuses?;
                    let known: Option<Vec<_>> = members.iter().map(|id| statuses.get(id)).collect();
                    Some(count(known?.into_iter().filter(|s| *s == "closed").count()))
                };
                Some(ConvoyRow {
                    closed: progress
                        .and_then(|progress| number(progress, "closed"))
                        .or_else(closed),
                    total: progress
                        .and_then(|progress| number(progress, "total"))
                        .unwrap_or(count(members.len())),
                    created_at: time(convoy, "created_at"),
                    updated_at: time(convoy, "updated_at"),
                    bead: self.bead_from(convoy)?,
                })
            })
            .collect()
    }

    pub(crate) fn members(&self, detail: &Value) -> Vec<ConvoyMember> {
        list(detail, "children")
            .iter()
            .filter_map(|child| {
                Some(ConvoyMember {
                    bead: self.bead_from(child)?,
                    assignee: text(child, "assignee"),
                })
            })
            .collect()
    }

    pub(crate) fn mail(&self, messages: &[Value]) -> Vec<MailRow> {
        let mut mail: Vec<MailRow> = messages
            .iter()
            .filter_map(|message| {
                let to = text(message, "to").unwrap_or_default();
                Some(MailRow {
                    bead: self.bead(&text(message, "id")?),
                    from: text(message, "from").unwrap_or_else(|| "unknown".into()),
                    subject: text(message, "subject").unwrap_or_else(|| "(no subject)".into()),
                    body: text(message, "body").unwrap_or_default(),
                    created_at: time(message, "created_at"),
                    read: flag(message, "read"),
                    for_you: to == "human",
                    rig: text(message, "rig"),
                    to,
                })
            })
            .collect();
        mail.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        mail
    }

    pub(crate) fn runs(&self, runs: &[Value]) -> Vec<RunRow> {
        runs.iter()
            .filter_map(|run| {
                let mut bead = self.bead(&text(run, "run_id")?);
                bead.title = text(run, "title");
                Some(RunRow {
                    bead,
                    formula: text(run, "formula"),
                    status: text(run, "status").unwrap_or_else(|| "unknown".into()),
                    target: text(run, "target"),
                    started_at: time(run, "started_at"),
                    updated_at: time(run, "updated_at"),
                    error: run
                        .get("last_error")
                        .and_then(|error| text(error, "message").or_else(|| text(error, "code"))),
                })
            })
            .collect()
    }

    /// Newest first. Returns the rows and how many routine events were skipped.
    pub(crate) fn events(&self, events: &[Value], routine: bool) -> (Vec<CityEventRow>, u32) {
        let mut sorted: Vec<&Value> = events.iter().collect();
        sorted.sort_by_key(|event| {
            std::cmp::Reverse(event.get("seq").and_then(Value::as_u64).unwrap_or(0))
        });
        let mut hidden = 0;
        let rows = sorted
            .into_iter()
            .filter(|event| {
                let keep = routine || !is_routine(event);
                hidden += u32::from(!keep);
                keep
            })
            .enumerate()
            .filter_map(|(index, event)| self.event(event, index))
            .collect();
        (rows, hidden)
    }

    fn event(&self, event: &Value, index: usize) -> Option<CityEventRow> {
        let kind = text(event, "type")?;
        let payload = event.get("payload").unwrap_or(&Value::Null);
        let subject = text(event, "subject");
        let bead = payload
            .get("bead")
            .or_else(|| payload.get("message"))
            .and_then(|bead| self.bead_from(bead))
            .or_else(|| Some(self.bead(&text(payload, "bead_id")?)))
            .or_else(|| {
                kind.starts_with("convoy.")
                    .then(|| self.bead(subject.as_deref().unwrap_or_default()))
                    .filter(|bead| !bead.id.is_empty())
            });
        let detail = payload
            .get("message")
            .and_then(|mail| {
                let to = text(mail, "to")?;
                Some(format!(
                    "To {to}: {}",
                    text(mail, "subject").unwrap_or_default()
                ))
            })
            .or_else(|| text(event, "message"))
            .or_else(|| text(payload, "reason"))
            .or_else(|| bead.as_ref()?.title.clone());
        Some(CityEventRow {
            city: text(event, "city"),
            key: number(event, "seq").map_or_else(|| format!("row-{index}"), |seq| seq.to_string()),
            at: time(event, "ts"),
            actor: text(event, "actor"),
            failure: is_failure(&kind),
            kind,
            subject,
            detail,
            bead,
        })
    }
}

fn pool_size(agent: &Value) -> Option<String> {
    let pool = agent.get("pool")?;
    let min = pool.get("min")?.as_i64()?;
    match pool.get("max")?.as_i64()? {
        max if max < 0 => Some(format!("scaled (min={min}, no maximum)")),
        max => Some(format!("scaled (min={min}, max={max})")),
    }
}

fn is_failure(kind: &str) -> bool {
    [
        "failed",
        "crashed",
        "stalled",
        "quarantined",
        "stranded",
        "timeout",
    ]
    .iter()
    .any(|word| kind.contains(word))
}

fn is_routine(event: &Value) -> bool {
    let kind = event.get("type").and_then(Value::as_str).unwrap_or("");
    if is_failure(kind) {
        return false;
    }
    match kind {
        "order.fired" | "order.completed" | "bead.updated" | "supervisor.request"
        | "worker.operation" | "session.updated" => true,
        "bead.created" | "bead.closed" | "bead.deleted" => {
            event.pointer("/payload/bead").is_some_and(is_bookkeeping)
        }
        kind => ["beads.", "storage.", "execution.", "gc.store.", "events."]
            .iter()
            .any(|prefix| kind.starts_with(prefix)),
    }
}

/// Merges orders with their trigger checks. `own` lists the city's own files.
pub(crate) fn orders(orders: &[Value], checks: &[Value], own: &HashSet<String>) -> Vec<OrderRow> {
    let checks: HashMap<String, &Value> = checks
        .iter()
        .filter_map(|check| {
            Some((
                text(check, "scoped_name").or_else(|| text(check, "name"))?,
                check,
            ))
        })
        .collect();
    let mut rows: Vec<OrderRow> = orders
        .iter()
        .filter_map(|order| {
            let base = text(order, "name")?;
            let name = text(order, "scoped_name").unwrap_or_else(|| base.clone());
            let check = checks.get(&name).copied().unwrap_or(&Value::Null);
            Some(OrderRow {
                description: text(order, "description"),
                rig: text(order, "rig"),
                kind: text(order, "type"),
                formula: text(order, "formula"),
                trigger: text(order, "trigger").or_else(|| text(order, "gate")),
                when: ["interval", "schedule", "on", "check"]
                    .into_iter()
                    .find_map(|key| text(order, key)),
                enabled: order.get("enabled").and_then(Value::as_bool) != Some(false),
                from_pack: !own.contains(&base),
                due: check.get("due").and_then(Value::as_bool),
                reason: text(check, "reason"),
                last_run: time(check, "last_run"),
                last_outcome: text(check, "last_run_outcome"),
                name,
            })
        })
        .collect();
    rows.sort_by(|a, b| (a.from_pack, &a.name).cmp(&(b.from_pack, &b.name)));
    rows
}

pub(crate) fn usage_window(value: &Value, key: &str) -> Option<UsageWindow> {
    let window = value.get(key)?.as_object()?;
    let window = Value::Object(window.clone());
    Some(UsageWindow {
        model_calls: number(&window, "invocations").unwrap_or(0),
        input_tokens: decimal(&window, "input_tokens"),
        output_tokens: decimal(&window, "output_tokens"),
        cache_tokens: decimal(&window, "cache_read_tokens")
            + decimal(&window, "cache_creation_tokens"),
        compute_seconds: decimal(&window, "wall_seconds"),
        cost_usd: decimal(&window, "cost_usd_estimate"),
        unpriced: number(&window, "unpriced").unwrap_or(0),
    })
}

/// `(running, total)` agents per rig, from the city status. The rig list's own
/// `running` field is wrong for rigs, and `/rigs` reports 0 when it times out.
pub(crate) fn agents_by_rig(status: &Value) -> HashMap<String, (u32, u32)> {
    let mut rigs: HashMap<String, (u32, u32)> = HashMap::new();
    for agent in status_agents(status) {
        let name = text(agent, "qualified_name").unwrap_or_default();
        if let Some(rig) = split_rig(&name).0 {
            let counts = rigs.entry(rig.to_owned()).or_default();
            counts.0 += u32::from(flag(agent, "running"));
            counts.1 += 1;
        }
    }
    rigs
}

/// The API and the CLI name this list differently.
pub(crate) fn status_agents(status: &Value) -> &[Value] {
    match list(status, "agent_details") {
        [] => list(status, "agents"),
        agents => agents,
    }
}

pub(crate) fn agent_counts(status: &Value) -> Option<AgentCounts> {
    if let Some(agents) = status.get("agents").filter(|agents| agents.is_object()) {
        return Some(AgentCounts {
            running: number(agents, "running")?,
            total: number(agents, "total")?,
            suspended: number(agents, "suspended"),
            quarantined: number(agents, "quarantined"),
        });
    }
    let summary = status.get("summary")?;
    Some(AgentCounts {
        running: number(summary, "running_agents")?,
        total: number(summary, "total_agents")?,
        suspended: Some(count(
            list(status, "agents")
                .iter()
                .filter(|agent| flag(agent, "suspended"))
                .count(),
        )),
        quarantined: None,
    })
}

/// The table of `gc convoy stranded`: a convoy, an issue and its title in each line.
pub(crate) fn stranded(reader: &Reader<'_>, table: &str) -> Vec<StrandedRow> {
    let mut lines = table.lines().skip_while(|line| {
        let mut words = line.split_whitespace();
        words.next() != Some("CONVOY") || words.next() != Some("ISSUE")
    });
    lines.next();
    lines
        .filter_map(|line| {
            let (convoy, rest) = line.trim().split_once(char::is_whitespace)?;
            let rest = rest.trim_start();
            let (issue, title) = rest.split_once(char::is_whitespace).unwrap_or((rest, ""));
            let title = Some(title.trim().to_owned()).filter(|title| !title.is_empty());
            Some(StrandedRow {
                convoy: reader.bead(convoy),
                issue: BeadLink {
                    title,
                    ..reader.bead(issue)
                },
            })
        })
        .collect()
}

/// Agents from /config or `gc agent list`, without the entry gc derives per
/// provider. /config gives the rig apart from the name.
pub(crate) fn configured_agents(agents: &[Value]) -> Vec<Value> {
    agents
        .iter()
        .filter_map(|agent| {
            let name = text(agent, "name").filter(|_| agent.is_object())?;
            if Some(&name) == text(agent, "provider").as_ref() {
                return None;
            }
            let mut agent = agent.clone();
            if text(&agent, "qualified_name").is_none() {
                let full = match text(&agent, "dir") {
                    Some(rig) => format!("{rig}/{name}"),
                    None => name,
                };
                agent["qualified_name"] = full.into();
            }
            Some(agent)
        })
        .collect()
}

/// Configured agents that the status does not mention: those that run only on
/// demand. The status can list one by the alias of its session instead.
pub(crate) fn unlisted_agents(
    listed: &[Value],
    configured: Vec<Value>,
    sessions: &[Value],
) -> Vec<Value> {
    let mut names: HashSet<String> = listed
        .iter()
        .filter_map(|agent| text(agent, "qualified_name").or_else(|| text(agent, "name")))
        .collect();
    let aliased: Vec<String> = sessions
        .iter()
        .filter(|session| text(session, "alias").is_some_and(|alias| names.contains(&alias)))
        .filter_map(|session| text(session, "template"))
        .collect();
    let pools: Vec<String> = names.iter().map(|n| without_slot(n).to_owned()).collect();
    names.extend(aliased);
    names.extend(pools);
    configured
        .into_iter()
        .filter(|agent| text(agent, "qualified_name").is_some_and(|name| !names.contains(&name)))
        .collect()
}

#[cfg(test)]
#[path = "read_tests.rs"]
mod tests;

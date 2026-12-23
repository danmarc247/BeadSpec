//! Agents that have a task and do not get on with it. gc calls such a session active or idle,
//! whatever keeps it, so this looks at what does not happen: a routed task that a running
//! agent never claims, and sessions that stop again and again before their task is done.
//!
//! The limits come from a recorded run (gc 1.5.3, Codex 0.180, Linux): a healthy worker claimed
//! its task 15 seconds after it was started, and one that could not was replaced every 15
//! seconds to 2 minutes.
use super::model::*;
use super::read::{count, flag, is_bookkeeping, is_built_in_agent, list, text, time, Reader};
use super::{Answer, City, Gather};
use serde_json::Value;
use sqlx::types::chrono::{DateTime, Utc};
use std::collections::HashSet;

const NO_CLAIM: &str = "session.demand_claim_divergence";
const UNFINISHED: &str = "session.drain_acked_with_assigned_work";
/// gc answers with the newest ones, and never with more.
const MAX_OPEN: usize = 1000;
/// Time to start, read its instructions and claim.
const PATIENCE_MINUTES: i64 = 3;
/// Stopping once can be an accident.
const MIN_STOPS: usize = 2;

/// What is read for this only. Everything else comes from what the caller has anyway.
#[derive(Default)]
pub(super) struct WorkerSignals {
    pub open: Vec<Value>,
    pub no_claim: Vec<Value>,
    pub unfinished: Vec<Value>,
}

impl City {
    /// Three requests, all answered by gc from memory or its own log.
    pub(super) async fn worker_answers(&self) -> [Answer; 3] {
        let events = |kind: &'static str| async move {
            // The texts for `stops` name this time.
            let query = [("type", kind), ("since", "15m"), ("limit", "200")];
            self.api(&["events"], &query).await
        };
        let (open, no_claim, unfinished) = tokio::join!(
            self.api(&["beads"], &[("status", "open"), ("limit", "1000")]),
            events(NO_CLAIM),
            events(UNFINISHED),
        );
        [open, no_claim, unfinished]
    }
}

impl WorkerSignals {
    pub(super) fn new(answers: [Answer; 3], gather: &mut Gather) -> Self {
        let [open, no_claim, unfinished] = answers.map(|answer| {
            let answer = gather.take(answer).unwrap_or_default();
            list(&answer, "items").to_vec()
        });
        if open.len() >= MAX_OPEN {
            gather.fail(format!(
                "Only the newest {MAX_OPEN} open beads were checked for agents that do not start"
            ));
        }
        Self {
            open,
            no_claim,
            unfinished,
        }
    }
}

pub(super) struct WorkerInput<'a> {
    pub reader: &'a Reader<'a>,
    pub signals: &'a WorkerSignals,
    /// `None` when they could not be read: then nobody knows which session is free.
    pub in_progress: Option<&'a [Value]>,
    pub sessions: &'a [Value],
    pub rows: &'a [SessionRow],
    /// To the user.
    pub mail: &'a [Value],
    pub suspended: bool,
}

fn moment(value: &Value, key: &str) -> Option<DateTime<Utc>> {
    let time = DateTime::parse_from_rfc3339(&time(value, key)?).ok()?;
    Some(time.to_utc())
}

/// The agent that a task was given to, if anybody could start on it now.
fn waiting_route(bead: &Value, now: DateTime<Utc>) -> Option<String> {
    let is_free = text(bead, "status").as_deref() == Some("open")
        && text(bead, "assignee").is_none()
        && !flag(bead, "is_blocked")
        && moment(bead, "defer_until").is_none_or(|until| until <= now)
        && !is_bookkeeping(bead);
    let route = text(bead.get("metadata")?, "gc.routed_to")?;
    (is_free && !is_built_in_agent(&route)).then_some(route)
}

fn is_agent(row: &SessionRow, agent: &str) -> bool {
    [&row.agent, &row.alias, &row.title]
        .into_iter()
        .any(|name| name.as_deref() == Some(agent))
}

fn is_named(row: &SessionRow, name: &str) -> bool {
    row.id == name || row.session_name.as_deref() == Some(name) || is_agent(row, name)
}

impl WorkerInput<'_> {
    fn is_idle(&self, row: &SessionRow, in_progress: &[Value], now: DateTime<Utc>) -> bool {
        let is_old = self
            .sessions
            .iter()
            .find(|session| text(session, "id").as_ref() == Some(&row.id))
            .and_then(|session| moment(session, "created_at"))
            .is_some_and(|start| (now - start).num_minutes() >= PATIENCE_MINUTES);
        let has_work = || {
            in_progress
                .iter()
                .filter_map(|bead| text(bead, "assignee"))
                .any(|assignee| is_named(row, &assignee))
        };
        // A question that gc can see is listed itself.
        row.live && is_old && row.active_bead.is_none() && row.waiting_for.is_none() && !has_work()
    }

    /// Whether the worker wrote that it cannot commit, since it has this task.
    fn says_git_is_read_only(&self, agent: &str, since: Option<DateTime<Utc>>) -> bool {
        self.mail.iter().any(|message| {
            let is_from_worker = text(message, "from").is_some_and(|from| {
                from == agent
                    || self
                        .rows
                        .iter()
                        .any(|row| is_agent(row, agent) && is_named(row, &from))
            });
            let is_recent = since
                .zip(moment(message, "created_at"))
                .is_some_and(|(since, sent)| sent >= since);
            let said = [text(message, "subject"), text(message, "body")]
                .into_iter()
                .flatten()
                .collect::<Vec<_>>()
                .join("\n")
                .to_lowercase();
            is_from_worker && is_recent && said.contains("read-only") && said.contains(".git/")
        })
    }

    fn worker(
        &self,
        problem: WorkerProblem,
        agent: String,
        row: Option<&SessionRow>,
    ) -> StuckWorker {
        let session = row.and_then(|row| {
            self.sessions
                .iter()
                .find(|session| text(session, "id").as_ref() == Some(&row.id))
        });
        let options = session.and_then(|session| session.get("options"));
        let is_codex = session.and_then(|session| {
            let names = [text(session, "provider"), text(session, "display_name")];
            let mut names = names.into_iter().flatten().peekable();
            names.peek()?;
            Some(names.any(|name| name.to_lowercase().contains("codex")))
        });
        StuckWorker {
            problem,
            stops: 0,
            waiting: 0,
            provider: row.and_then(|row| row.provider.clone()),
            model: options.and_then(|options| text(options, "model")),
            // gc's own names for how it starts Codex.
            sandboxed: options
                .filter(|_| is_codex == Some(true))
                .and_then(|options| text(options, "permission_mode"))
                .and_then(|mode| match mode.as_str() {
                    "unrestricted" => Some(false),
                    "auto-edit" | "suggest" => Some(true),
                    _ => None,
                }),
            is_codex,
            evidence: Vec::new(),
            agent,
        }
    }

    fn session_of(&self, agent: &str) -> Option<&SessionRow> {
        let mut own = self.rows.iter().filter(|row| is_agent(row, agent));
        let first = own.clone().next();
        own.find(|row| row.live).or(first)
    }
}

/// The events about one task, if there are enough of them.
fn stops_of<'a>(events: &'a [Value], kind: &str, key: &str, id: &str) -> Option<Vec<&'a Value>> {
    let events: Vec<_> = events
        .iter()
        .filter(|event| text(event, "type").as_deref() == Some(kind))
        .filter_map(|event| event.get("payload"))
        .filter(|payload| text(payload, key).as_deref() == Some(id))
        .filter(|payload| {
            // Another worker was faster, or the task has to wait. Both are as they should be.
            !matches!(
                text(payload, "classification").as_deref(),
                Some("benign" | "blocked")
            )
        })
        .collect();
    (events.len() >= MIN_STOPS).then_some(events)
}

/// One entry for a task. An agent with several waiting tasks gets one for the oldest.
pub(super) fn stuck_workers(input: &WorkerInput<'_>, now: DateTime<Utc>) -> Vec<AttentionItem> {
    let mut stuck = Vec::new();
    let mut agents = HashSet::new();
    let mut add = |bead: &Value, since: &str, row: Option<&SessionRow>, worker: StuckWorker| {
        let Some(link) = input.reader.bead_from(bead) else {
            return;
        };
        let StuckWorker {
            agent,
            stops,
            waiting,
            ..
        } = &worker;
        let others = match waiting {
            0 => String::new(),
            1 => " One more task waits for it.".into(),
            more => format!(" {more} more tasks wait for it."),
        };
        let (title, detail) = match worker.problem {
            WorkerProblem::Idle => (
                format!("{} is not picked up", link.id),
                format!("It was given to {agent}, which is running but has not claimed it.{others}"),
            ),
            WorkerProblem::Replaced => (
                format!("{} is not picked up", link.id),
                format!("It was given to {agent}, which stopped {stops} times in 15 minutes without claiming it."),
            ),
            WorkerProblem::Unfinished => (
                format!("{} does not get finished", link.id),
                format!("{agent} has claimed it, but stopped {stops} times in 15 minutes before it was done."),
            ),
        };
        stuck.push(AttentionItem {
            kind: AttentionKind::Worker,
            title,
            detail: Some(detail),
            at: Some(since.to_owned()),
            target: row.map(|row| row.id.clone()),
            bead: Some(link),
            worker: Some(worker),
        });
    };

    for bead in input.in_progress.unwrap_or_default() {
        let Some(id) = text(bead, "id") else { continue };
        let events = stops_of(&input.signals.unfinished, UNFINISHED, "bead_id", &id);
        let (Some(events), Some(updated)) = (events, time(bead, "updated_at")) else {
            continue;
        };
        let Some(agent) = events.iter().find_map(|event| text(event, "template")) else {
            continue;
        };
        // The last change would make the entry look new after every restart.
        let since = bead
            .get("metadata")
            .and_then(|metadata| time(metadata, "gc.claimed_at"))
            .unwrap_or(updated);
        let claimed = DateTime::parse_from_rfc3339(&since).ok();
        let row = input.session_of(&agent);
        let mut worker = input.worker(WorkerProblem::Unfinished, agent, row);
        worker.stops = count(events.len());
        if input.says_git_is_read_only(&worker.agent, claimed.map(|time| time.to_utc())) {
            worker.evidence.push(WorkerEvidence::GitReadOnly);
        }
        add(bead, &since, row, worker);
    }

    let waiting: Vec<_> = input
        .signals
        .open
        .iter()
        .filter_map(|bead| Some((bead, waiting_route(bead, now)?, time(bead, "updated_at")?)))
        .collect();
    for (bead, agent, since) in &waiting {
        let id = text(bead, "id").unwrap_or_default();
        let Some(events) = stops_of(&input.signals.no_claim, NO_CLAIM, "trigger_bead_id", &id)
        else {
            continue;
        };
        let row = input.session_of(agent);
        let mut worker = input.worker(WorkerProblem::Replaced, agent.clone(), row);
        worker.stops = count(events.len());
        let is_unreadable = |event: &&Value| {
            text(event, "trigger_status_at_drain").as_deref() == Some("unreadable")
        };
        if events.iter().any(is_unreadable) {
            worker.evidence.push(WorkerEvidence::TaskUnreadable);
        }
        agents.insert(agent.as_str());
        add(bead, since, row, worker);
    }

    let Some(in_progress) = input.in_progress.filter(|_| !input.suspended) else {
        return stuck;
    };
    let is_overdue = |bead: &Value| {
        moment(bead, "updated_at")
            .is_some_and(|since| (now - since).num_minutes() >= PATIENCE_MINUTES)
    };
    // gc lists the newest first.
    for (bead, agent, since) in waiting.iter().rev().filter(|(bead, ..)| is_overdue(bead)) {
        let mut rows = input.rows.iter().filter(|row| is_agent(row, agent));
        let Some(row) = rows.find(|row| input.is_idle(row, in_progress, now)) else {
            continue;
        };
        if !agents.insert(agent.as_str()) {
            continue;
        }
        let mut worker = input.worker(WorkerProblem::Idle, agent.clone(), Some(row));
        let same = waiting.iter().filter(|(_, other, _)| other == agent);
        worker.waiting = count(same.count() - 1);
        add(bead, since, Some(row), worker);
    }
    stuck
}

#[cfg(test)]
#[path = "workers_tests.rs"]
mod tests;

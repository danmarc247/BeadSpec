//! What in a running city waits for a person, and the answers gc accepts.
//!
//! gc knows of a waiting session only when its provider asks for permission in a way that gc
//! can read. A question with several answers stays invisible to it, so an empty list never
//! means that no agent waits.
use super::api::{Api, ApiError};
use super::model::*;
use super::read::{agent_counts, flag, list, status_agents, text, time};
use super::workers::{stuck_workers, WorkerInput, WorkerSignals};
use super::{bounded, stuck, Answer, City, GasCity, Gather, StuckInput};
use chrono::Utc;
use serde_json::{json, Value};
use std::collections::HashMap;

/// Active runs whose steps are looked at. Each one is a request of its own.
const MAX_RUNS: usize = 10;
const MAX_ITEMS: usize = 100;
/// Errors of the controller can hold whole stack traces.
const MAX_REASON: usize = 600;

/// The failed steps of a run and the change they were read at.
pub(super) type KnownSteps = HashMap<(String, String), (Option<String>, Vec<FailedStep>)>;

fn shorten(reason: String) -> String {
    match reason.char_indices().nth(MAX_REASON) {
        Some((end, _)) => format!("{}…", &reason[..end]),
        None => reason,
    }
}

/// A step that will not be tried again. A single failed try is not one: the step around it
/// starts the next try, or fails itself.
fn failed_steps(run: &RunRow, rig: Option<&str>, workflow: &Value) -> Vec<FailedStep> {
    list(workflow, "beads")
        .iter()
        .filter(|bead| text(bead, "status").as_deref() == Some("failed"))
        .filter(|bead| text(bead, "kind").as_deref() != Some("workflow"))
        .filter_map(|bead| {
            let metadata = bead.get("metadata").unwrap_or(&Value::Null);
            let is_one_try = text(bead, "logical_bead_id").is_some()
                || text(metadata, "gc.ralph_step_id").is_some();
            if is_one_try {
                return None;
            }
            let reason = text(metadata, "gc.controller_error")
                .or_else(|| text(metadata, "gc.failure_reason").map(|r| r.replace('_', " ")));
            Some(FailedStep {
                id: text(bead, "id")?,
                title: text(bead, "title").unwrap_or_else(|| "Untitled step".into()),
                run_id: run.bead.id.clone(),
                run_title: run.bead.title.clone(),
                rig: rig.map(str::to_owned),
                reason: reason.map(shorten),
                at: run.updated_at.clone(),
            })
        })
        .collect()
}

fn scope(run: &Value) -> Option<(String, String)> {
    let scope = run.get("scope")?;
    Some((text(scope, "kind")?, text(scope, "ref")?))
}

impl City {
    pub(super) fn writable(&self) -> Result<(&Api, &str), String> {
        match &self.api {
            Some((api, name)) => Ok((api, name)),
            None => Err(format!("{} is not running", self.files.name)),
        }
    }
}

/// An address part, so that an ID cannot lead to another command.
pub(super) fn check(id: &str) -> Result<(), String> {
    match id {
        "" | "." | ".." => Err(format!("invalid id '{id}'")),
        _ => Ok(()),
    }
}

/// Whether the question says everything about what would be allowed. gc reads it from the
/// terminal: it cuts long texts with "…", and names no tool when the start has scrolled away.
fn is_complete(question: &SessionQuestion) -> bool {
    let is_cut = |text: &str| text.trim_end().ends_with('…');
    let Some(tool) = &question.tool else {
        return false;
    };
    match &question.command {
        Some(command) => !is_cut(question.description.as_ref().unwrap_or(command)),
        // Without its command, nobody can know what a shell would run.
        None => tool != "Bash" && question.prompt.contains(": ") && !is_cut(&question.prompt),
    }
}

fn rig_query(rig: Option<&str>) -> Vec<(&str, &str)> {
    rig.map(|rig| ("rig", rig)).into_iter().collect()
}

impl GasCity {
    /// Empty for a city that is not running: nothing in it can wait then.
    pub async fn needs_you(&self, city_path: &str) -> Result<CityNeeds, String> {
        let city = self.open(city_path).await?;
        let mut gather = Gather::new(&city);
        if city.api.is_none() {
            return Ok(CityNeeds {
                info: gather.finish(&city),
                questions: Vec::new(),
                mail: Vec::new(),
                failed: Vec::new(),
                stuck: Vec::new(),
                truncated: false,
            });
        }
        let (status, mail, sessions, beads, pending, runs, stalled, workers) = tokio::join!(
            city.api(&["status"], &[]),
            // Unread only. Without the name, mail between agents would fill the whole answer.
            city.api(&["mail"], &[("agent", "human"), ("limit", "200")]),
            city.api(&["sessions"], &[("limit", "500")]),
            city.api(&["beads"], &[("status", "in_progress"), ("limit", "200")]),
            city.api(&["pending"], &[]),
            city.api(&["runs"], &[("limit", "100")]),
            city.api(
                &["events"],
                &[
                    ("type", "execution.step_stalled"),
                    ("since", "30m"),
                    ("limit", "50")
                ]
            ),
            city.worker_answers(),
        );
        let signals = WorkerSignals::new(workers, &mut gather);
        let beads = gather.take(beads);
        let in_progress = beads.as_ref().map(|beads| list(beads, "items"));
        let mut take = |answer: Answer| gather.take(answer).unwrap_or_default();
        let (status, mail, sessions) = (take(status), take(mail), take(sessions));
        let pending = take(pending);
        let (runs, stalled) = (take(runs), take(stalled));

        let reader = city.reader();
        let all_sessions = list(&sessions, "items");
        let sessions = reader.sessions(all_sessions, list(&pending, "items"), &HashMap::new());
        let working = reader.working(
            in_progress.unwrap_or_default(),
            Some(&sessions),
            status_agents(&status),
        );
        let failed = self
            .failed_work(&city, city_path, list(&runs, "runs"), &mut gather)
            .await;
        let workers = stuck_workers(
            &WorkerInput {
                reader: &reader,
                signals: &signals,
                in_progress,
                sessions: all_sessions,
                rows: &sessions,
                mail: list(&mail, "items"),
                suspended: flag(&status, "suspended"),
            },
            Utc::now(),
        );
        let stuck = stuck(StuckInput {
            workers,
            city: &city,
            status: &status,
            agents: agent_counts(&status).as_ref(),
            work: None,
            working: &working,
            // Failed runs are listed on their own.
            runs: &[],
            stalled: list(&stalled, "items")
                .iter()
                .filter_map(|event| text(event, "subject"))
                .collect(),
        });
        let mail = list(&mail, "items")
            .iter()
            .filter(|message| text(message, "to").as_deref() == Some("human"))
            .filter(|message| !flag(message, "read"))
            .filter_map(|message| {
                Some(CityMessage {
                    id: text(message, "id")?,
                    rig: text(message, "rig"),
                    from: text(message, "from").unwrap_or_else(|| "unknown".into()),
                    subject: text(message, "subject").unwrap_or_default(),
                    body: text(message, "body").unwrap_or_default(),
                    at: time(message, "created_at"),
                })
            })
            .collect();
        let mut questions = sessions;
        questions.retain(|session| session.waiting_for.is_some());

        let (questions, _, a) = bounded(questions, None, MAX_ITEMS);
        let (mail, _, b) = bounded(mail, None, MAX_ITEMS);
        let (failed, _, c) = bounded(failed, None, MAX_ITEMS);
        let (stuck, _, d) = bounded(stuck, None, MAX_ITEMS);
        Ok(CityNeeds {
            info: gather.finish(&city),
            questions,
            mail,
            failed,
            stuck,
            truncated: a || b || c || d,
        })
    }

    /// Runs that failed, and failed steps in runs that gc still calls active.
    async fn failed_work(
        &self,
        city: &City,
        city_path: &str,
        runs: &[Value],
        gather: &mut Gather,
    ) -> Vec<FailedStep> {
        let rows = city.reader().runs(runs);
        let mut failed = Vec::new();
        let mut looked_at = 0;
        for run in &rows {
            let scope = runs
                .iter()
                .find(|value| text(value, "run_id").as_ref() == Some(&run.bead.id))
                .and_then(scope);
            let rig = scope
                .as_ref()
                .filter(|(kind, _)| kind == "rig")
                .map(|(_, name)| name.as_str());
            if run.status == "failed" {
                failed.push(FailedStep {
                    id: run.bead.id.clone(),
                    title: run
                        .bead
                        .title
                        .clone()
                        .unwrap_or_else(|| run.bead.id.clone()),
                    run_id: run.bead.id.clone(),
                    run_title: None,
                    rig: rig.map(str::to_owned),
                    reason: run.error.clone().map(shorten),
                    at: run.updated_at.clone(),
                });
                continue;
            }
            let (Some((kind, name)), "active") = (&scope, run.status.as_str()) else {
                continue;
            };
            let key = (city_path.to_owned(), run.bead.id.clone());
            let known = self.steps.lock().await.get(&key).cloned();
            if let Some((_, steps)) = known.filter(|(at, _)| at.is_some() && *at == run.updated_at)
            {
                failed.extend(steps);
                continue;
            }
            looked_at += 1;
            if looked_at > MAX_RUNS {
                // Runs that failed as a whole can still follow.
                continue;
            }
            let query = [("scope_kind", kind.as_str()), ("scope_ref", name.as_str())];
            let answer = city.api(&["workflow", &run.bead.id], &query).await;
            let Some(workflow) = gather.take(answer) else {
                continue;
            };
            let steps = failed_steps(run, rig, &workflow);
            let mut cache = self.steps.lock().await;
            cache.insert(key, (run.updated_at.clone(), steps.clone()));
            failed.extend(steps);
        }
        if looked_at > MAX_RUNS {
            gather.fail(format!(
                "Only the steps of {MAX_RUNS} active runs were checked"
            ));
        }
        let mut cache = self.steps.lock().await;
        cache
            .retain(|(path, id), _| path != city_path || rows.iter().any(|run| run.bead.id == *id));
        failed
    }

    /// The question a session shows right now, if gc can read it.
    pub async fn session_question(
        &self,
        city_path: &str,
        session_id: &str,
    ) -> Result<Option<SessionQuestion>, String> {
        check(session_id)?;
        let city = self.open(city_path).await?;
        let (api, name) = city.writable()?;
        let answer = api
            .city(name, &["session", session_id, "pending"], &[])
            .await?;
        let Some(pending) = answer.get("pending").filter(|p| p.is_object()) else {
            return Ok(None);
        };
        let metadata = pending.get("metadata").unwrap_or(&Value::Null);
        // Never shortened: somebody allows exactly what is shown.
        let whole = |value: &Value, key: &str| {
            let text = value.get(key)?.as_str()?;
            (!text.trim().is_empty()).then(|| text.to_owned())
        };
        let Some(request_id) = text(pending, "request_id") else {
            return Ok(None);
        };
        let mut question = SessionQuestion {
            request_id,
            kind: text(pending, "kind").unwrap_or_else(|| "question".into()),
            prompt: whole(pending, "prompt").unwrap_or_default(),
            tool: text(metadata, "tool_name"),
            command: whole(metadata, "command"),
            description: whole(metadata, "description"),
            is_complete: false,
        };
        question.is_complete = is_complete(&question);
        Ok(Some(question))
    }

    /// Answers `shown`, the question that was on screen, and nothing else. gc makes its
    /// request IDs from the first 500 bytes, so two long commands can have the same one:
    /// the whole question is compared, too.
    pub async fn answer_session(
        &self,
        city_path: &str,
        session_id: &str,
        shown: &SessionQuestion,
        allow: bool,
    ) -> Result<SessionAnswer, String> {
        check(session_id)?;
        if shown.request_id.is_empty() {
            return Err("The question has no ID, so it cannot be answered from here".into());
        }
        if allow && !is_complete(shown) {
            return Err(
                "Only a part of this request is known, so it can only be allowed in the session"
                    .into(),
            );
        }
        if self.session_question(city_path, session_id).await?.as_ref() != Some(shown) {
            return Ok(SessionAnswer::NotWaiting);
        }
        let city = self.open(city_path).await?;
        let (api, name) = city.writable()?;
        let action = if allow { "approve" } else { "deny" };
        let body = json!({ "action": action, "request_id": shown.request_id });
        let path = ["session", session_id, "respond"];
        match api.post(name, &path, &[], Some(&body)).await {
            Ok(_) => Ok(SessionAnswer::Sent),
            Err(ApiError {
                status: Some(409), ..
            }) => Ok(SessionAnswer::NotWaiting),
            Err(error) => Err(error.message),
        }
    }

    /// Sends the reply and marks the message as read. `false` when only the second failed.
    pub async fn reply_to_mail(
        &self,
        city_path: &str,
        mail_id: &str,
        rig: Option<&str>,
        subject: &str,
        reply: &str,
    ) -> Result<bool, String> {
        check(mail_id)?;
        if reply.trim().is_empty() {
            return Err("The reply is empty".into());
        }
        let subject = match subject.trim() {
            subject if subject.to_lowercase().starts_with("re:") => subject.to_owned(),
            subject => format!("Re: {subject}"),
        };
        let city = self.open(city_path).await?;
        let (api, name) = city.writable()?;
        let body = json!({ "from": "human", "subject": subject.trim(), "body": reply });
        api.post(
            name,
            &["mail", mail_id, "reply"],
            &rig_query(rig),
            Some(&body),
        )
        .await
        .map_err(|error| error.message)?;
        Ok(self.mark_mail(city_path, mail_id, rig, true).await.is_ok())
    }

    pub async fn mark_mail(
        &self,
        city_path: &str,
        mail_id: &str,
        rig: Option<&str>,
        read: bool,
    ) -> Result<(), String> {
        check(mail_id)?;
        let city = self.open(city_path).await?;
        let (api, name) = city.writable()?;
        let action = if read { "read" } else { "mark-unread" };
        api.post(name, &["mail", mail_id, action], &rig_query(rig), None)
            .await
            .map_err(|error| error.message)?;
        Ok(())
    }
}

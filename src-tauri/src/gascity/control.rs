//! A look into a session, and the controls of a city, its rigs, agents and sessions.
use super::api::ApiError;
use super::model::*;
use super::needs_you::check;
use super::read::{list, text, time};
use super::{CityState, GasCity};
use serde_json::{json, Value};
use std::collections::HashMap;

/// The newest turns of a conversation. Older ones are in the terminal.
const MAX_TURNS: usize = 60;
const MAX_TURN: usize = 20_000;
const MAX_SCREEN_LINES: usize = 200;

/// Text of an agent without terminal codes.
fn readable(text: &str) -> String {
    let mut clean = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            // CSI sequences end with a letter, OSC sequences with a bell or ESC \.
            '\u{1b}' => match chars.next() {
                Some('[') => while chars.next().is_some_and(|c| !('@'..='~').contains(&c)) {},
                Some(']') => {
                    while let Some(c) = chars.next() {
                        if c == '\u{7}' || (c == '\u{1b}' && chars.next_if_eq(&'\\').is_some()) {
                            break;
                        }
                    }
                }
                _ => {}
            },
            '\n' | '\t' => clean.push(c),
            // gc types Ctrl+U before a message to empty the input line.
            c if c.is_control() => {}
            c => clean.push(c),
        }
    }
    clean.trim().to_owned()
}

fn shortened(mut text: String) -> String {
    if let Some((end, _)) = text.char_indices().nth(MAX_TURN) {
        text.truncate(end);
        text.push('…');
    }
    text
}

fn turns(transcript: &Value) -> (Vec<SessionTurn>, bool) {
    let all = list(transcript, "turns");
    let first = all.len().saturating_sub(MAX_TURNS);
    let turns = all[first..]
        .iter()
        .filter_map(|turn| {
            let said = shortened(readable(turn.get("text")?.as_str()?));
            (!said.is_empty()).then(|| SessionTurn {
                role: text(turn, "role").unwrap_or_else(|| "assistant".into()),
                text: said,
                at: time(turn, "timestamp"),
            })
        })
        .collect();
    (turns, first > 0)
}

fn screen(session: &Value) -> Option<String> {
    let text = readable(session.get("last_output")?.as_str()?);
    let lines: Vec<_> = text.lines().map(str::trim_end).collect();
    let shown = lines[lines.len().saturating_sub(MAX_SCREEN_LINES)..].join("\n");
    (!shown.trim().is_empty()).then_some(shown)
}

/// The address of an agent: `agent/{rig}/{name}`, or `agent/{name}` for one of the city.
fn agent_path<'a>(name: &'a str, action: &'a str) -> Result<Vec<&'a str>, String> {
    let parts: Vec<_> = name.split('/').collect();
    if parts.len() > 2 {
        return Err(format!("invalid name '{name}'"));
    }
    for part in &parts {
        check(part)?;
    }
    Ok([&["agent"], parts.as_slice(), &[action]].concat())
}

impl GasCity {
    /// What a session shows and what was said in it. Starts nothing, and works while it sleeps.
    pub async fn look_at_session(
        &self,
        city_path: &str,
        session_id: &str,
    ) -> Result<SessionLook, String> {
        check(session_id)?;
        let city = self.open(city_path).await?;
        let (api, name) = city.writable()?;
        let path = ["session", session_id, "transcript"];
        let (session, transcript, pending) = tokio::join!(
            api.city(name, &path[..2], &[("peek", "true")]),
            // Counted in parts between two summaries of the conversation, not in turns.
            api.city(name, &path, &[("format", "conversation"), ("tail", "1")]),
            api.city(name, &["pending"], &[]),
        );
        let session = session?;
        let mut problems = Vec::new();
        let mut take = |answer: Result<Value, String>| {
            answer.unwrap_or_else(|problem| {
                problems.push(problem);
                Value::Null
            })
        };
        let (transcript, pending) = (take(transcript), take(pending));
        let row = city
            .reader()
            .sessions(
                std::slice::from_ref(&session),
                list(&pending, "items"),
                &HashMap::new(),
            )
            .pop()
            .ok_or("The answer of Gas City has no session")?;
        let options = session.get("options").unwrap_or(&Value::Null);
        let (turns, truncated) = turns(&transcript);
        Ok(SessionLook {
            model: text(&session, "model"),
            effort: text(options, "effort"),
            permission_mode: text(options, "permission_mode"),
            is_busy: text(&session, "activity").map(|activity| activity != "idle"),
            screen: screen(&session),
            turns,
            truncated,
            session: row,
            problems,
        })
    }

    pub async fn change_city(&self, city_path: &str, change: &CityChange) -> Result<(), String> {
        let city = self.open(city_path).await?;
        let (api, name) = city.writable()?;
        let path = match change {
            CityChange::PauseCity | CityChange::ResumeCity => {
                let body = json!({ "suspended": *change == CityChange::PauseCity });
                return api
                    .patch(name, &body)
                    .await
                    .map(drop)
                    .map_err(|error| error.message);
            }
            CityChange::PauseRig { name } => vec!["rig", name, "suspend"],
            CityChange::ResumeRig { name } => vec!["rig", name, "resume"],
            CityChange::PauseAgent { name } => agent_path(name, "suspend")?,
            CityChange::ResumeAgent { name } => agent_path(name, "resume")?,
            CityChange::SleepSession { id } => vec!["session", id, "suspend"],
            CityChange::WakeSession { id } => vec!["session", id, "wake"],
            CityChange::RestartSession { id } => vec!["session", id, "kill"],
            CityChange::CloseSession { id } => vec!["session", id, "close"],
            CityChange::EnableOrder { name } => vec!["order", name, "enable"],
            CityChange::DisableOrder { name } => vec!["order", name, "disable"],
            CityChange::CancelRun { id } => vec!["runs", id, "cancel"],
        };
        for part in &path {
            check(part)?;
        }
        api.post(name, &path, &[], None)
            .await
            .map(drop)
            .map_err(|error| error.message)
    }

    /// Writes to an agent. `interrupt` ends what it does now; otherwise it reads the message
    /// when it is ready for one.
    pub async fn write_to_session(
        &self,
        city_path: &str,
        session_id: &str,
        message: &str,
        interrupt: bool,
    ) -> Result<WriteOutcome, String> {
        check(session_id)?;
        if message.trim().is_empty() {
            return Err("The message is empty".into());
        }
        let city = self.open(city_path).await?;
        let (api, name) = city.writable()?;
        // gc accepts a message to a closed session and drops it.
        let session = api.city(name, &["session", session_id], &[]).await?;
        if text(&session, "state").as_deref() == Some("closed") {
            return Ok(WriteOutcome::Closed);
        }
        let intent = if interrupt {
            "interrupt_now"
        } else {
            "default"
        };
        let body = json!({ "message": message, "intent": intent });
        let path = ["session", session_id, "submit"];
        match api.post(name, &path, &[], Some(&body)).await {
            Ok(_) => Ok(WriteOutcome::Sent),
            Err(ApiError {
                status: Some(409),
                message,
            }) if message.contains("pending_interaction") => Ok(WriteOutcome::HasQuestion),
            Err(error) => Err(error.message),
        }
    }

    pub async fn send_mail(
        &self,
        city_path: &str,
        to: &str,
        subject: &str,
        body: &str,
    ) -> Result<(), String> {
        let (to, subject) = (to.trim(), subject.trim());
        if to.is_empty() || subject.is_empty() {
            return Err("Mail needs a recipient and a subject".into());
        }
        let city = self.open(city_path).await?;
        let (api, name) = city.writable()?;
        let body = json!({ "from": "human", "to": to, "subject": subject, "body": body });
        api.post(name, &["mail"], &[], Some(&body))
            .await
            .map(drop)
            .map_err(|error| error.message)
    }

    /// Starts or stops a whole city with gc: the API has no call for either.
    pub async fn power_city(&self, city_path: &str, on: bool) -> Result<(), String> {
        let city = self.open(city_path).await?;
        let name = &city.files.name;
        match city.state {
            CityState::Remote => {
                return Err(format!(
                    "{name} is on another computer. Start and stop it there."
                ));
            }
            CityState::Missing => return Err(format!("{} has no city.toml", city.files.path)),
            CityState::Running | CityState::Starting if on => return Ok(()),
            CityState::Stopped if !on => return Ok(()),
            _ => {}
        }
        let command = if on { "start" } else { "stop" };
        let result = city
            .host
            .gc_power(city.gc.as_deref(), &city.files.path, command)
            .await;
        // Also after a failure: a start that timed out can still have started the city.
        *self.supervisor.lock().await = None;
        result.map(drop).map_err(|failure| failure.message)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn terminal_codes_are_not_shown() {
        let raw =
            "\u{15}\u{1b}[1;32mok\u{1b}[0m\u{1b}]0;title\u{7} done\r\n\u{1b}]8;;x\u{1b}\\link";
        assert_eq!(readable(raw), "ok done\nlink");
    }

    #[test]
    fn a_long_message_loses_its_end_and_a_long_screen_its_start() {
        assert_eq!(shortened("ä".repeat(MAX_TURN)).chars().last(), Some('ä'));
        let long = shortened("ä".repeat(MAX_TURN + 1));
        assert!(long.ends_with("ä…") && long.chars().count() == MAX_TURN + 1);

        let lines: Vec<_> = (0..MAX_SCREEN_LINES + 50)
            .map(|n| format!("{n} {}", "x".repeat(200)))
            .collect();
        let shown = screen(&json!({ "last_output": lines.join("\n") })).unwrap();
        assert!(shown.starts_with("50 x"));
        assert!(shown.contains(&format!("\n{} x", MAX_SCREEN_LINES + 49)));
    }

    #[test]
    fn only_the_newest_turns_are_kept() {
        let all: Vec<_> = (0..MAX_TURNS + 5)
            .map(|n| json!({"role": "user", "text": format!("t{n}")}))
            .collect();
        let (kept, truncated) = turns(&json!({ "turns": all }));
        assert!(truncated);
        assert_eq!((kept.len(), kept[0].text.as_str()), (MAX_TURNS, "t5"));
        // Nothing but control characters is no message.
        assert_eq!(turns(&json!({"turns": [{"text": "\u{15}"}]})).0, []);
    }

    #[test]
    fn names_lead_to_the_agent_and_nowhere_else() {
        assert_eq!(
            agent_path("web/builder", "suspend").unwrap(),
            ["agent", "web", "builder", "suspend"]
        );
        assert_eq!(
            agent_path("mayor", "resume").unwrap(),
            ["agent", "mayor", "resume"]
        );
        for name in ["", "a/b/c", "../x", "web/"] {
            assert!(agent_path(name, "suspend").is_err(), "{name}");
        }
    }
}

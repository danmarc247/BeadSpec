//! Reads the log of the Slack service. Gas City reports the service as ready also while Slack
//! refuses the connection, so the log decides.
use super::model::{ChatMessage, ChatProblem};
use chrono::{FixedOffset, NaiveDateTime, TimeZone};

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct LogState {
    /// The service wrote something since its last start.
    pub started: bool,
    pub connected: bool,
    pub problem: Option<ChatProblem>,
    pub detail: Option<String>,
    pub last_message: Option<ChatMessage>,
}

impl LogState {
    fn fail(&mut self, problem: ChatProblem, detail: &str) {
        self.problem = Some(problem);
        self.detail = (!detail.is_empty()).then(|| detail.trim().to_owned());
    }

    fn solved(&mut self) {
        self.problem = None;
        self.detail = None;
    }
}

/// Splits Go's `2026/12/24 10:00:00 ` from a line. Lines of the start script have no time.
fn split_time(line: &str, offset: FixedOffset) -> (Option<String>, &str) {
    let time = line.get(..19).and_then(|text| {
        let time = NaiveDateTime::parse_from_str(text, "%Y/%m/%d %H:%M:%S").ok()?;
        Some(offset.from_local_datetime(&time).single()?.to_rfc3339())
    });
    match time {
        Some(time) => (Some(time), line[19..].trim_start()),
        None => (None, line.trim()),
    }
}

/// `date +%z`, such as `+0100`.
pub(super) fn offset(text: &str) -> FixedOffset {
    let text = text.trim();
    let minutes = text.get(1..3).zip(text.get(3..5)).and_then(|(h, m)| {
        let minutes = h.parse::<i32>().ok()? * 60 + m.parse::<i32>().ok()?;
        Some(if text.starts_with('-') {
            -minutes
        } else {
            minutes
        })
    });
    FixedOffset::east_opt(minutes.unwrap_or(0) * 60)
        .unwrap_or_else(|| FixedOffset::east_opt(0).expect("zero is a valid offset"))
}

fn field<'a>(text: &'a str, name: &str) -> &'a str {
    text.split_whitespace()
        .find_map(|word| word.strip_prefix(name)?.strip_prefix('='))
        .unwrap_or_default()
}

pub(super) fn read(log: &str, offset: FixedOffset) -> LogState {
    let mut state = LogState::default();
    for line in log.lines() {
        let (time, text) = split_time(line, offset);
        if let Some(script) = text.strip_prefix("gc-slack-channel-adapter run.sh: ") {
            state.started = true;
            state.connected = false;
            if script.starts_with("ERROR: no Go toolchain found") {
                state.fail(ChatProblem::NoGo, "");
            } else if let Some(versions) = script.strip_prefix("ERROR: need Go >= ") {
                state.fail(
                    ChatProblem::OldGo,
                    versions.split([',', ' ']).next().unwrap_or(""),
                );
            } else if script.starts_with("ERROR: go build failed") {
                state.fail(ChatProblem::BuildFailed, "");
            } else if script.starts_with("building with ") {
                state.solved();
            }
        } else if text.starts_with("starting gc-slack-channel-adapter") {
            state = LogState {
                started: true,
                last_message: state.last_message,
                ..LogState::default()
            };
        } else if let Some(cause) = text.strip_prefix("config: ") {
            state.started = true;
            state.connected = false;
            match cause.strip_prefix("missing required env vars: ") {
                Some(names) => state.fail(ChatProblem::ValuesMissing, names),
                None if cause.contains("SLACK_APP_TOKEN") => {
                    state.fail(ChatProblem::WrongAppToken, "");
                }
                None => state.fail(ChatProblem::ServiceStopped, cause),
            }
        } else if text.starts_with("register adapter: succeeded") || text.starts_with("registered ")
        {
            if state.problem == Some(ChatProblem::CityNotReady) {
                state.solved();
            }
        } else if text.starts_with("register adapter: ") {
            state.fail(ChatProblem::CityNotReady, "");
        } else if text.starts_with("socket mode: connected") {
            state.connected = true;
            if matches!(
                state.problem,
                Some(ChatProblem::AppTokenRefused | ChatProblem::NoConnection)
            ) {
                state.solved();
            }
        } else if let Some(cause) = text.strip_prefix("socket mode: connect failed: ") {
            state.connected = false;
            let (problem, answer) = connect_failure(cause);
            state.fail(problem, answer);
        } else if text.starts_with("socket mode: connection ") {
            state.connected = false;
        } else if let Some(teams) = text.strip_prefix("dropping event from unexpected team ") {
            state.fail(
                ChatProblem::WrongWorkspace,
                teams.split(' ').next().unwrap_or(""),
            );
        } else if text.starts_with("inbound POST failed ") {
            state.fail(ChatProblem::DeliveryFailed, "");
        } else if let Some(message) = text.strip_prefix("inbound: ") {
            state.last_message = Some(ChatMessage {
                time,
                channel: field(message, "chan").to_owned(),
                agent: field(message, "target").to_owned(),
            });
            if matches!(
                state.problem,
                Some(ChatProblem::WrongWorkspace | ChatProblem::DeliveryFailed)
            ) {
                state.solved();
            }
        }
    }
    state
}

fn connect_failure(cause: &str) -> (ChatProblem, &'static str) {
    /// The answers of Slack's `apps.connections.open` that mean the token itself.
    const REFUSED: [&str; 8] = [
        "invalid_auth",
        "not_authed",
        "account_inactive",
        "token_revoked",
        "token_expired",
        "not_allowed_token_type",
        "missing_scope",
        "no_permission",
    ];
    match REFUSED.iter().find(|answer| cause.contains(*answer)) {
        Some(answer) => (ChatProblem::AppTokenRefused, answer),
        None => (ChatProblem::NoConnection, ""),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read_utc(log: &str) -> LogState {
        read(log, offset("+0000"))
    }

    const START: &str = "gc-slack-channel-adapter run.sh: building with /usr/bin/go (go version go1.25.9 linux/amd64)\n\
        2026/12/24 10:00:00 starting gc-slack-channel-adapter inbound=socket-mode (no public listener) internal=uds:/x gc=http://127.0.0.1:8372 city=port-city registry=/x target=mayor\n";

    #[test]
    fn the_last_start_decides() {
        let log = format!(
            "2026/12/24 09:00:00 config: missing required env vars: SLACK_BOT_TOKEN, GC_CITY_NAME\n{START}\
             2026/12/24 10:00:01 register adapter: attempt 1 failed (city not ready?), retrying in 1s: 404\n"
        );
        let state = read_utc(&log);
        assert_eq!(state.problem, Some(ChatProblem::CityNotReady));
        let log = format!(
            "{log}2026/12/24 10:00:02 registered with gc as provider=slack account=T1 callback=x\n\
             2026/12/24 10:00:03 socket mode: connected\n"
        );
        let state = read_utc(&log);
        assert!(state.started && state.connected);
        assert_eq!((state.problem, state.detail), (None, None));
    }

    #[test]
    fn every_known_failure_has_its_cause() {
        for (line, problem, detail) in [
            ("gc-slack-channel-adapter run.sh: ERROR: no Go toolchain found (checked PATH)", ChatProblem::NoGo, None),
            ("gc-slack-channel-adapter run.sh: ERROR: need Go >= 1.25.9, found 1.20 at /usr/bin/go (GOTOOLCHAIN=local pins this toolchain)", ChatProblem::OldGo, Some("1.25.9")),
            ("gc-slack-channel-adapter run.sh: ERROR: go build failed (compiler output above) — service cannot start", ChatProblem::BuildFailed, None),
            ("2026/12/24 10:00:05 config: missing required env vars: SLACK_BOT_TOKEN, GC_CITY_NAME", ChatProblem::ValuesMissing, Some("SLACK_BOT_TOKEN, GC_CITY_NAME")),
            ("2026/12/24 10:00:05 config: SLACK_APP_TOKEN must be an app-level token", ChatProblem::WrongAppToken, None),
            ("2026/12/24 10:00:05 socket mode: connect failed: apps.connections.open: invalid_auth (app-level token needs the connections:write scope) (retrying in 1s)", ChatProblem::AppTokenRefused, Some("invalid_auth")),
            ("2026/12/24 10:00:05 socket mode: connect failed: dial tcp: lookup slack.com: no such host (retrying in 1s)", ChatProblem::NoConnection, None),
            ("2026/12/24 10:00:05 dropping event from unexpected team T0OTHER (want T0HARBOR)", ChatProblem::WrongWorkspace, Some("T0OTHER")),
            ("2026/12/24 10:00:05 inbound POST failed (target=mayor): post inbound: 404", ChatProblem::DeliveryFailed, None),
        ] {
            let state = read_utc(&format!("{START}{line}\n"));
            assert_eq!(state.problem, Some(problem), "{line}");
            assert_eq!(state.detail.as_deref(), detail, "{line}");
        }
    }

    #[test]
    fn a_delivered_message_ends_an_earlier_failure() {
        let log = format!(
            "{START}2026/12/24 10:00:05 dropping event from unexpected team T1 (want T2)\n\
             2026/12/24 10:01:00 inbound: chan=C0HARBOR user=U1 ts=1.2 target=harbor/reviewer text=5ch\n"
        );
        let state = read(&log, offset("+0130"));
        assert_eq!(state.problem, None);
        assert_eq!(
            state.last_message,
            Some(ChatMessage {
                time: Some("2026-12-24T10:01:00+01:30".into()),
                channel: "C0HARBOR".into(),
                agent: "harbor/reviewer".into(),
            })
        );
    }

    #[test]
    fn a_lost_connection_is_not_shown_as_connected() {
        let log = format!(
            "{START}2026/12/24 10:00:03 socket mode: connected\n\
             2026/12/24 10:30:03 socket mode: connection ended: EOF (reconnecting in 1s)\n"
        );
        assert!(!read_utc(&log).connected);
    }

    #[test]
    fn text_of_any_language_does_not_break_the_reader() {
        let state = read_utc("ääääääääääääääääääääää\n\n2026/13/45 99:00:00 x\n");
        assert_eq!(state, LogState::default());
    }
}

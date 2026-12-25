//! Reads what CASS prints.
//!
//! Written from the public documentation of CASS 0.12, without the program. Apart from the
//! path of a session, every field may be missing, unknown ones are ignored, and an answer in
//! another form is an error with its own kind.
use super::error::{shorten, CassError};
use serde_json::Value;

const MAX_TEXT_CHARS: usize = 20_000;
/// Smaller numbers are seconds since 1970, larger ones milliseconds.
const FIRST_MILLISECONDS: f64 = 1e11;

#[derive(Debug, Clone, Copy, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CassIndexState {
    Ready,
    /// Sessions may have been added since CASS last read them.
    Old,
    Missing,
    /// CASS did not say.
    Unknown,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, specta::Type)]
pub struct CassStatus {
    pub version: Option<String>,
    pub index: CassIndexState,
    /// Milliseconds since 1970.
    pub indexed_at: Option<f64>,
    /// The names CASS uses for the coding agents it can read.
    pub agents: Vec<String>,
    /// What CASS recommends to do.
    pub advice: Option<String>,
    /// For how many seconds BeadSpec+ has been building the index.
    pub building_for: Option<u32>,
}

/// One message that contains the searched words.
#[derive(Debug, Clone, PartialEq, serde::Serialize, specta::Type)]
pub struct SessionHit {
    /// The file with the session.
    pub source_path: String,
    /// The computer the session came from, as CASS names it.
    pub source_id: Option<String>,
    pub conversation_id: Option<String>,
    /// The position of the message in the session.
    pub message_index: Option<u32>,
    pub agent: Option<String>,
    pub title: Option<String>,
    /// The words around the match, which is marked with `**`.
    pub snippet: String,
    pub text: String,
    /// The folder the agent worked in.
    pub workspace: Option<String>,
    /// Milliseconds since 1970.
    pub created_at: Option<f64>,
    /// Copied from another computer.
    pub is_remote: bool,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, specta::Type)]
pub struct SessionHits {
    pub hits: Vec<SessionHit>,
    pub total: Option<u32>,
    /// There can be more than `total`.
    pub total_is_minimum: bool,
    pub next_cursor: Option<String>,
    /// CASS stopped early, so an empty list does not mean that there is nothing.
    pub timed_out: bool,
    /// CASS found nothing for the whole words and looked for parts of them.
    pub is_loose: bool,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, specta::Type)]
pub struct SessionMessage {
    pub index: Option<u32>,
    /// Such as `user` or `assistant`.
    pub role: Option<String>,
    pub text: String,
    pub is_hit: bool,
}

pub(super) fn version(output: &str) -> Option<String> {
    let is_version = |word: &&str| {
        word.starts_with(|c: char| c.is_ascii_digit()) && word.contains('.') && word.len() < 40
    };
    output
        .split_whitespace()
        .map(|word| word.trim_start_matches('v'))
        .find(is_version)
        .map(str::to_owned)
}

pub(super) struct Index {
    pub state: CassIndexState,
    pub indexed_at: Option<f64>,
    pub advice: Option<String>,
}

impl Index {
    pub fn unknown(advice: Option<String>) -> Self {
        Self {
            state: CassIndexState::Unknown,
            indexed_at: None,
            advice,
        }
    }

    pub fn missing() -> Self {
        Self {
            state: CassIndexState::Missing,
            ..Self::unknown(None)
        }
    }
}

/// `cass status --json`
pub(super) fn index(output: &str) -> Option<Index> {
    let answer: Value = serde_json::from_str(output.trim()).ok()?;
    if !answer.is_object() || answer.get("error").is_some_and(Value::is_object) {
        return None;
    }
    let at = |path: &str| answer.pointer(path);
    let is = |path: &str, wanted: bool| at(path).and_then(Value::as_bool) == Some(wanted);
    let status = at("/index/status")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let state = if is("/index/exists", false)
        || matches!(status, "missing" | "not_initialized" | "not-initialized")
    {
        CassIndexState::Missing
    } else if is("/index/fresh", false) || is("/source_scan/overdue", true) || status == "stale" {
        CassIndexState::Old
    } else if is("/index/fresh", true) || is("/healthy", true) {
        CassIndexState::Ready
    } else {
        CassIndexState::Unknown
    };
    Some(Index {
        state,
        indexed_at: at("/source_scan/last_completed_at_ms").and_then(time),
        advice: string(&answer, &["recommended_action"]).map(|text| shorten(&text)),
    })
}

/// The agents in `cass capabilities --json`: names, or objects with a name.
pub(super) fn agents(output: &str) -> Vec<String> {
    let answer: Value = serde_json::from_str(output.trim()).unwrap_or_default();
    let mut agents: Vec<String> = list(&answer, &["connectors"])
        .into_iter()
        .flatten()
        .filter_map(|item| match item {
            Value::String(name) => Some(name.clone()),
            item => string(item, &["slug", "id", "name"]),
        })
        .filter(|name| is_agent(name))
        .collect();
    agents.sort();
    agents.dedup();
    agents
}

pub(super) fn is_agent(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 60
        && !name.starts_with('-')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

/// `cass search --robot --robot-meta`
pub(super) fn hits(output: &str) -> Result<SessionHits, CassError> {
    let answer: Value =
        serde_json::from_str(output.trim()).map_err(|_| CassError::unknown_answer())?;
    let hits = list(&answer, &["hits"]).ok_or_else(CassError::unknown_answer)?;
    let is = |path: &str| answer.pointer(path).and_then(Value::as_bool) == Some(true);
    let next_cursor = answer.pointer("/_meta/next_cursor").and_then(Value::as_str);
    let precision = answer.pointer("/_meta/cursor_manifest/count_precision");
    Ok(SessionHits {
        hits: hits.iter().filter_map(hit).collect(),
        total: answer.get("total_matches").and_then(count),
        total_is_minimum: precision.and_then(Value::as_str) == Some("lower_bound"),
        next_cursor: next_cursor
            .filter(|cursor| !cursor.is_empty())
            .map(str::to_owned),
        timed_out: is("/budget/timed_out") || is("/_meta/timed_out"),
        is_loose: is("/_meta/wildcard_fallback"),
    })
}

fn hit(item: &Value) -> Option<SessionHit> {
    let text = string(item, &["content"]).unwrap_or_default();
    let snippet = string(item, &["snippet"]).unwrap_or_else(|| shorten(&text));
    Some(SessionHit {
        source_path: string(item, &["source_path"])?,
        source_id: string(item, &["source_id"]),
        conversation_id: item.get("conversation_id").and_then(|id| match id {
            Value::Number(id) => Some(id.to_string()),
            id => id.as_str().map(str::to_owned),
        }),
        // CASS calls this a line number, but it counts the messages.
        message_index: item.get("line_number").and_then(count),
        agent: string(item, &["agent"]),
        title: string(item, &["title"]),
        snippet,
        text: capped(&text),
        workspace: string(item, &["workspace"]),
        created_at: item.get("created_at").and_then(time),
        is_remote: string(item, &["origin_kind"]).as_deref() == Some("remote"),
    })
}

/// `cass expand --json`. The documentation does not show this answer, so the usual forms are
/// accepted: one list of messages, or the messages before, at and after the match.
pub(super) fn messages(output: &str, hit: u32) -> Result<Vec<SessionMessage>, CassError> {
    let answer: Value =
        serde_json::from_str(output.trim()).map_err(|_| CassError::unknown_answer())?;
    let lists = &["messages", "context", "window", "lines"];
    let items = match &answer {
        Value::Array(items) => items.clone(),
        answer => match list(answer, lists) {
            Some(items) => items.clone(),
            None => around_the_hit(answer),
        },
    };
    let messages: Vec<SessionMessage> =
        items.iter().filter_map(|item| message(item, hit)).collect();
    if messages.is_empty() {
        return Err(CassError::unknown_answer());
    }
    Ok(messages)
}

fn around_the_hit(answer: &Value) -> Vec<Value> {
    let answer = answer
        .get("context")
        .filter(|context| context.is_object())
        .unwrap_or(answer);
    let side = |name: &str| list(answer, &[name]).cloned().unwrap_or_default();
    let target = ["target", "message", "match", "hit"]
        .iter()
        .find_map(|name| answer.get(*name))
        .filter(|target| target.is_object())
        .map(|target| {
            let mut target = target.clone();
            target["is_target"] = true.into();
            target
        });
    let mut items = side("before");
    items.extend(target);
    items.extend(side("after"));
    items
}

fn message(item: &Value, hit: u32) -> Option<SessionMessage> {
    let text = ["content", "text", "snippet"]
        .iter()
        .find_map(|name| written(item.get(*name)?))?;
    let index = ["message_index", "idx", "index", "line_number", "line"]
        .iter()
        .find_map(|name| item.get(*name).and_then(count));
    let is_marked = ["is_target", "is_match", "highlighted"]
        .iter()
        .any(|name| item.get(*name).and_then(Value::as_bool) == Some(true));
    Some(SessionMessage {
        is_hit: is_marked || index == Some(hit),
        index,
        role: string(item, &["role", "author"]),
        text: capped(&text),
    })
}

/// A text, or the texts of a message that is made of parts.
fn written(value: &Value) -> Option<String> {
    let text = match value {
        Value::String(text) => text.clone(),
        Value::Array(parts) => parts
            .iter()
            .filter_map(|part| part.as_str().or_else(|| part.get("text")?.as_str()))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => return None,
    };
    (!text.trim().is_empty()).then_some(text)
}

fn list<'a>(item: &'a Value, names: &[&str]) -> Option<&'a Vec<Value>> {
    names.iter().find_map(|name| item.get(*name)?.as_array())
}

fn string(item: &Value, names: &[&str]) -> Option<String> {
    names
        .iter()
        .filter_map(|name| item.get(*name)?.as_str())
        .find(|text| !text.trim().is_empty())
        .map(str::to_owned)
}

fn count(value: &Value) -> Option<u32> {
    value.as_u64().and_then(|count| u32::try_from(count).ok())
}

fn time(value: &Value) -> Option<f64> {
    if let Some(text) = value.as_str() {
        let time = chrono::DateTime::parse_from_rfc3339(text).ok()?;
        return Some(time.timestamp_millis() as f64);
    }
    let number = value.as_f64().filter(|number| *number > 0.0)?;
    Some(if number < FIRST_MILLISECONDS {
        number * 1000.0
    } else {
        number
    })
}

fn capped(text: &str) -> String {
    text.chars().take(MAX_TEXT_CHARS).collect()
}

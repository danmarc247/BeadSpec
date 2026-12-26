//! Reads one session log. It keeps what it found, so that the next look at a log
//! reads only what was added since.

use super::pricing::{estimate_call_cost_usd, TokenCounts};
use super::AgentKind;
use serde_json::Value;
use std::collections::HashMap;
use std::fs::File;
use std::io::{self, BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

/// A longer line is skipped. Counters are in short lines; long ones hold pictures and files.
pub(super) const MAX_LINE_BYTES: u64 = 8 * 1024 * 1024;

/// Bytes before the place where reading stopped. They show whether the log only grew.
const TAIL_BYTES: u64 = 64;

/// Different texts of one session that may name an issue, such as its branches.
const MAX_ISSUE_HINTS: usize = 32;

/// A log file as the folder lists it.
pub(super) struct LogFile {
    pub path: PathBuf,
    pub agent: AgentKind,
    pub size: u64,
    pub modified: SystemTime,
}

/// One answer of a model.
pub(super) struct ModelCall {
    /// The same answer can be in several logs, for example after a session was forked.
    pub message_id: Option<String>,
    pub model: Option<String>,
    pub tokens: TokenCounts,
    /// Answered in fast mode, which has prices of its own.
    fast: bool,
}

impl ModelCall {
    pub fn cost_usd(&self) -> Option<f64> {
        if self.fast {
            return None;
        }
        estimate_call_cost_usd(self.model.as_deref(), &self.tokens)
    }
}

/// What a log says, without any text of the conversation.
#[derive(Default)]
pub(super) struct Session {
    pub id: Option<String>,
    pub model: Option<String>,
    pub project_cwd: Option<String>,
    /// Folder, branches and issue fields, in the order of the log.
    pub issue_hints: Vec<String>,
    pub latest_ms: f64,
    pub calls: Vec<ModelCall>,
    call_of_message: HashMap<String, usize>,
    /// The counters of the whole session that Codex wrote last.
    codex_total: Option<CodexUsage>,
}

#[derive(Default)]
pub(super) struct SessionLog {
    pub session: Session,
    /// Where the next unread line starts.
    offset: u64,
    tail: Vec<u8>,
    /// Size and time of the file when it was read to its end.
    read_to_end: Option<(u64, SystemTime)>,
}

impl SessionLog {
    /// Reads until the folder of the session is known, which is near the start.
    pub fn read_folder(&mut self, file: &LogFile) -> io::Result<()> {
        if self.session.project_cwd.is_some() && file.size >= self.offset {
            return Ok(());
        }
        self.read(file, true)
    }

    /// Reads everything that was added since the last time.
    pub fn read_all(&mut self, file: &LogFile) -> io::Result<()> {
        self.read(file, false)
    }

    fn read(&mut self, file: &LogFile, only_folder: bool) -> io::Result<()> {
        let result = self.read_added(file, only_folder);
        if result.is_err() {
            // Half of an addition may be counted. Start again next time.
            *self = Self::default();
        }
        result
    }

    fn read_added(&mut self, file: &LogFile, only_folder: bool) -> io::Result<()> {
        let stamp = (file.size, file.modified);
        if self.read_to_end == Some(stamp) {
            return Ok(());
        }
        let mut source = File::open(&file.path)?;
        if is_json_document(&file.path) {
            *self = Self::default();
            if file.size <= MAX_LINE_BYTES {
                let mut text = Vec::new();
                source.take(MAX_LINE_BYTES).read_to_end(&mut text)?;
                match serde_json::from_slice(&text) {
                    Ok(Value::Array(items)) => {
                        for item in &items {
                            self.session.add(file.agent, item);
                        }
                    }
                    Ok(value) => self.session.add(file.agent, &value),
                    Err(_) => {}
                }
            }
            self.read_to_end = Some(stamp);
            return Ok(());
        }

        let changed_in_place = self.read_to_end.is_some_and(|(size, _)| size == file.size);
        if changed_in_place || file.size < self.offset || !self.continues(&mut source)? {
            *self = Self::default();
        }
        source.seek(SeekFrom::Start(self.offset))?;
        let mut reader = BufReader::with_capacity(64 * 1024, &source).take(file.size - self.offset);
        let session = &mut self.session;
        let mut stopped = false;
        self.offset += read_lines(&mut reader, |line| {
            if let Ok(value) = serde_json::from_slice::<Value>(line) {
                session.add(file.agent, &value);
            } else if !line.ends_with(b"\n") {
                // The agent is still writing this line.
                return Step::Unread;
            }
            stopped = only_folder && session.project_cwd.is_some();
            if stopped {
                Step::Stop
            } else {
                Step::Next
            }
        })?;
        self.read_to_end = (!stopped).then_some(stamp);
        self.tail = vec![0; self.offset.min(TAIL_BYTES) as usize];
        source.seek(SeekFrom::Start(self.offset - self.tail.len() as u64))?;
        source.read_exact(&mut self.tail)
    }

    /// Whether the part that was read is still there.
    fn continues(&self, source: &mut File) -> io::Result<bool> {
        let mut tail = vec![0; self.tail.len()];
        source.seek(SeekFrom::Start(self.offset - self.tail.len() as u64))?;
        source.read_exact(&mut tail)?;
        Ok(tail == self.tail)
    }
}

fn is_json_document(path: &Path) -> bool {
    path.extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("json"))
}

enum Step {
    Next,
    /// This line was the last one to read.
    Stop,
    /// Stop, and read this line again next time.
    Unread,
}

/// Gives each line with its line break to `on_line` and returns how many bytes were read.
/// Never holds more than one line of at most [`MAX_LINE_BYTES`] in memory.
fn read_lines(
    reader: &mut impl BufRead,
    mut on_line: impl FnMut(&[u8]) -> Step,
) -> io::Result<u64> {
    let mut read = 0;
    let mut line = Vec::new();
    loop {
        line.clear();
        let mut length = 0;
        let mut complete = false;
        while !complete {
            let chunk = reader.fill_buf()?;
            if chunk.is_empty() {
                break;
            }
            let end = chunk.iter().position(|byte| *byte == b'\n');
            let used = end.map_or(chunk.len(), |end| end + 1);
            complete = end.is_some();
            length += used as u64;
            if length <= MAX_LINE_BYTES {
                line.extend_from_slice(&chunk[..used]);
            }
            reader.consume(used);
        }
        let too_long = length > MAX_LINE_BYTES;
        if length == 0 || (too_long && !complete) {
            return Ok(read);
        }
        let step = if too_long { Step::Next } else { on_line(&line) };
        if !matches!(step, Step::Unread) {
            read += length;
        }
        if !matches!(step, Step::Next) {
            return Ok(read);
        }
    }
}

impl Session {
    fn add(&mut self, agent: AgentKind, value: &Value) {
        match agent {
            AgentKind::ClaudeCode => self.add_claude(value),
            AgentKind::Codex => self.add_codex(value),
            AgentKind::OpenCode => self.add_opencode(value),
        }
    }

    fn note_folder(&mut self, cwd: Option<&str>) {
        if let (None, Some(cwd)) = (&self.project_cwd, cwd) {
            self.project_cwd = Some(cwd.to_string());
            self.note_issue_hint(cwd);
        }
    }

    fn note_issue_hint(&mut self, text: &str) {
        if self.issue_hints.len() < MAX_ISSUE_HINTS && !self.issue_hints.iter().any(|h| h == text) {
            self.issue_hints.push(text.to_string());
        }
    }

    fn note_time(&mut self, value: Option<&Value>) {
        if let Some(ms) = parse_timestamp_ms(value) {
            self.latest_ms = self.latest_ms.max(ms);
        }
    }

    /// Adds a call, or replaces what an earlier line said about the same message.
    fn add_call(&mut self, message_id: Option<&str>, tokens: TokenCounts, fast: bool) {
        if tokens.is_empty() {
            return;
        }
        let call = ModelCall {
            message_id: message_id.map(str::to_string),
            model: self.model.clone(),
            tokens,
            fast,
        };
        if let Some(id) = message_id {
            if let Some(index) = self.call_of_message.get(id) {
                self.calls[*index] = call;
                return;
            }
            self.call_of_message
                .insert(id.to_string(), self.calls.len());
        }
        self.calls.push(call);
    }

    fn add_claude(&mut self, value: &Value) {
        if self.id.is_none() {
            self.id = text(value, &["sessionId", "session_id"]);
        }
        self.note_folder(str_field(value, &["cwd", "project_cwd"]));
        for key in ["issue_id", "issueId", "bead_id", "gitBranch", "branch"] {
            if let Some(hint) = str_field(value, &[key]) {
                self.note_issue_hint(hint);
            }
        }
        self.note_time(value.get("timestamp"));

        // Claude Code records model and usage under `message`, or directly at top level.
        let message = value.get("message").unwrap_or(value);
        let Some(usage) = message.get("usage").or_else(|| value.get("usage")) else {
            return;
        };
        let written = num_field(
            usage,
            &["cache_creation_input_tokens", "cacheCreationInputTokens"],
        );
        let by_duration = |key| {
            usage
                .get("cache_creation")
                .map_or(0.0, |parts| num_field(parts, &[key]))
        };
        let written_1h = by_duration("ephemeral_1h_input_tokens");
        let tokens = TokenCounts {
            input: num_field(usage, &["input_tokens", "inputTokens"]),
            output: num_field(usage, &["output_tokens", "outputTokens"]),
            cache_read: num_field(usage, &["cache_read_input_tokens", "cacheReadInputTokens"]),
            cache_write: (written - written_1h).max(by_duration("ephemeral_5m_input_tokens")),
            cache_write_1h: written_1h,
        };
        if tokens.is_empty() {
            // Messages of Claude Code itself name the model "<synthetic>".
            return;
        }
        if let Some(model) = text(message, &["model"]).or_else(|| text(value, &["model"])) {
            self.model = Some(model);
        }
        // Claude Code writes one line for each part of an answer, all with the usage so far.
        let message_id = value
            .get("message")
            .and_then(|message| str_field(message, &["id"]));
        let fast = str_field(usage, &["speed"]) == Some("fast");
        self.add_call(message_id, tokens, fast);
    }

    fn add_codex(&mut self, value: &Value) {
        self.note_time(value.get("timestamp"));
        let payload = value.get("payload").unwrap_or(value);

        if self.id.is_none() || str_field(value, &["type"]) == Some("session_meta") {
            let id = text(payload, &["id", "session_id", "sessionId"])
                .or_else(|| text(value, &["session_id", "sessionId"]));
            self.id = id.or(self.id.take());
        }
        self.note_folder(
            str_field(payload, &["cwd", "project_cwd"])
                .or_else(|| str_field(value, &["cwd", "project_cwd"])),
        );
        if let Some(branch) = payload
            .get("git")
            .and_then(|git| str_field(git, &["branch"]))
            .or_else(|| str_field(payload, &["branch", "gitBranch", "issue_id"]))
        {
            self.note_issue_hint(branch);
        }
        if let Some(model) = text(payload, &["model"]).or_else(|| text(value, &["model"])) {
            self.model = Some(model);
        }

        if str_field(payload, &["type"]) == Some("token_count") {
            let info = payload.get("info");
            let usage = |key| info.and_then(|info| info.get(key)).map(CodexUsage::read);
            if let Some(model) = info.and_then(|info| text(info, &["model"])) {
                self.model = Some(model);
            }
            self.add_codex_counters(usage("total_token_usage"), usage("last_token_usage"));
        } else if let Some(usage) = payload.get("usage").or_else(|| value.get("usage")) {
            // Response items with a usage of their own.
            self.add_call(None, CodexUsage::read(usage).tokens(), false);
        }
    }

    /// `total` counts the whole session and `last` the latest call. Codex repeats both
    /// when only its rate limits changed, so the growth of `total` is what counts.
    fn add_codex_counters(&mut self, total: Option<CodexUsage>, last: Option<CodexUsage>) {
        let added = match (total, self.codex_total) {
            (Some(total), Some(before)) => total.since(&before).or(last).unwrap_or(total),
            (Some(total), None) => last.unwrap_or(total),
            (None, _) => last.unwrap_or_default(),
        };
        self.codex_total = total.or(self.codex_total);
        self.add_call(None, added.tokens(), false);
    }

    fn add_opencode(&mut self, value: &Value) {
        if self.id.is_none() {
            self.id = text(value, &["sessionID", "sessionId", "session_id", "id"]);
        }
        self.note_folder(
            str_field(value, &["directory", "cwd", "project_cwd"]).or_else(|| {
                value
                    .get("path")
                    .and_then(|path| str_field(path, &["cwd", "root"]))
            }),
        );
        for key in ["issue_id", "issueId", "branch", "gitBranch"] {
            if let Some(hint) = str_field(value, &[key]) {
                self.note_issue_hint(hint);
            }
        }
        self.note_time(
            value
                .get("time")
                .and_then(|time| time.get("updated").or_else(|| time.get("completed")))
                .or_else(|| value.get("timestamp")),
        );
        let model = text(value, &["modelID", "model_id", "model"]).or_else(|| {
            value
                .get("model")
                .and_then(|model| text(model, &["modelID", "id"]))
        });
        if let Some(model) = model {
            self.model = Some(model);
        }

        let tokens = if let Some(tokens) = value.get("tokens") {
            let cache = tokens.get("cache");
            TokenCounts {
                input: num_field(tokens, &["input", "input_tokens"]),
                output: num_field(tokens, &["output", "output_tokens"])
                    + num_field(tokens, &["reasoning", "reasoning_tokens"]),
                cache_read: cache.map_or_else(
                    || num_field(tokens, &["cache_read", "cached_tokens"]),
                    |cache| num_field(cache, &["read"]),
                ),
                cache_write: cache.map_or(0.0, |cache| num_field(cache, &["write"])),
                cache_write_1h: 0.0,
            }
        } else if let Some(usage) = value.get("usage") {
            TokenCounts {
                input: num_field(usage, &["input_tokens", "input"]),
                output: num_field(usage, &["output_tokens", "output"]),
                cache_read: num_field(usage, &["cache_tokens", "cached_tokens"]),
                ..Default::default()
            }
        } else {
            return;
        };
        self.add_call(None, tokens, false);
    }
}

/// Counters as Codex writes them: `input` includes `cached`, and `output` includes reasoning.
#[derive(Debug, Clone, Copy, Default)]
struct CodexUsage {
    input: f64,
    cached: f64,
    output: f64,
}

impl CodexUsage {
    fn read(usage: &Value) -> Self {
        Self {
            input: num_field(usage, &["input_tokens", "prompt_tokens"]),
            cached: num_field(
                usage,
                &[
                    "cached_input_tokens",
                    "cache_read_input_tokens",
                    "cached_tokens",
                ],
            ),
            output: num_field(usage, &["output_tokens", "completion_tokens"]),
        }
    }

    /// The growth since `before`, or `None` when the counters started again.
    fn since(&self, before: &Self) -> Option<Self> {
        let grew = self.input >= before.input
            && self.cached >= before.cached
            && self.output >= before.output;
        grew.then_some(Self {
            input: self.input - before.input,
            cached: self.cached - before.cached,
            output: self.output - before.output,
        })
    }

    fn tokens(&self) -> TokenCounts {
        let cache_read = self.cached.min(self.input);
        TokenCounts {
            input: self.input - cache_read,
            output: self.output,
            cache_read,
            ..Default::default()
        }
    }
}

fn str_field<'a>(value: &'a Value, keys: &[&str]) -> Option<&'a str> {
    keys.iter()
        .filter_map(|key| value.get(*key)?.as_str())
        .map(str::trim)
        .find(|text| !text.is_empty())
}

fn text(value: &Value, keys: &[&str]) -> Option<String> {
    str_field(value, keys).map(str::to_string)
}

fn num_field(value: &Value, keys: &[&str]) -> f64 {
    keys.iter()
        .filter_map(|key| value.get(*key)?.as_f64())
        .find(|number| number.is_finite() && *number > 0.0)
        .unwrap_or(0.0)
}

fn parse_timestamp_ms(value: Option<&Value>) -> Option<f64> {
    let value = value?;
    if let Some(number) = value.as_f64() {
        // Seconds or milliseconds.
        let ms = if number < 10_000_000_000.0 {
            number * 1000.0
        } else {
            number
        };
        return (number > 0.0).then_some(ms);
    }
    let time = chrono::DateTime::parse_from_rfc3339(value.as_str()?).ok()?;
    Some(time.timestamp_millis() as f64)
}

//! Strictly local, read-only scanner for coding-agent session token & cost logs.
//!
//! Scans bounded local logs from:
//! - `~/.claude/projects/**/*.jsonl` (`claude-code`)
//! - `~/.codex/sessions/**/*.jsonl` (`codex`)
//! - `~/.local/share/opencode/**/*.json*` (`opencode`)
//!
//! Privacy & safety invariants:
//! - Strictly read-only, zero network calls, zero child processes.
//! - Extracts ONLY session/model/cwd/branch metadata and numeric token counters.
//! - Never reads, stores, returns, or logs prompt text, assistant replies, or secrets.
//! - Bounded to at most `MAX_FILES` newest files and `MAX_FILE_BYTES` bytes per file.

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};

/// Maximum number of newest session log files scanned across all agent roots.
pub const MAX_FILES: usize = 200;

/// Maximum bytes read from any single session log file (8 MiB).
pub const MAX_FILE_BYTES: u64 = 8 * 1024 * 1024;

/// Token and estimated cost summary for a single local coding-agent session.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct LocalAgentCost {
    pub session_id: String,
    /// `"claude-code"`, `"codex"`, or `"opencode"`.
    pub agent: String,
    pub model: Option<String>,
    pub project_cwd: Option<String>,
    pub issue_id: Option<String>,
    pub input_tokens: f64,
    pub output_tokens: f64,
    pub cache_tokens: f64,
    pub model_calls: u32,
    pub cost_usd_estimate: f64,
    /// Number of model calls whose model had no entry in the bundled pricing table.
    pub unpriced: u32,
    pub updated_at_ms: f64,
}

#[derive(Debug, Clone, Copy)]
struct ModelPricing {
    /// USD per 1,000,000 input tokens.
    input_per_m: f64,
    /// USD per 1,000,000 output tokens.
    output_per_m: f64,
    /// USD per 1,000,000 cached input tokens.
    cache_per_m: f64,
}

/// Bundled static model pricing table (USD per 1M tokens).
/// Order matters: more specific prefixes appear before broader families.
const MODEL_PRICES: &[(&str, ModelPricing)] = &[
    // Anthropic Claude
    (
        "claude-opus-4",
        ModelPricing {
            input_per_m: 15.0,
            output_per_m: 75.0,
            cache_per_m: 1.5,
        },
    ),
    (
        "claude-3-opus",
        ModelPricing {
            input_per_m: 15.0,
            output_per_m: 75.0,
            cache_per_m: 1.5,
        },
    ),
    (
        "claude-sonnet-4",
        ModelPricing {
            input_per_m: 3.0,
            output_per_m: 15.0,
            cache_per_m: 0.3,
        },
    ),
    (
        "claude-3-7-sonnet",
        ModelPricing {
            input_per_m: 3.0,
            output_per_m: 15.0,
            cache_per_m: 0.3,
        },
    ),
    (
        "claude-3-5-sonnet",
        ModelPricing {
            input_per_m: 3.0,
            output_per_m: 15.0,
            cache_per_m: 0.3,
        },
    ),
    (
        "claude-3-sonnet",
        ModelPricing {
            input_per_m: 3.0,
            output_per_m: 15.0,
            cache_per_m: 0.3,
        },
    ),
    (
        "claude-haiku-4",
        ModelPricing {
            input_per_m: 1.0,
            output_per_m: 5.0,
            cache_per_m: 0.1,
        },
    ),
    (
        "claude-3-5-haiku",
        ModelPricing {
            input_per_m: 0.8,
            output_per_m: 4.0,
            cache_per_m: 0.08,
        },
    ),
    (
        "claude-3-haiku",
        ModelPricing {
            input_per_m: 0.25,
            output_per_m: 1.25,
            cache_per_m: 0.03,
        },
    ),
    // OpenAI GPT-5 / GPT-4.1 / GPT-4o / o3 / o4
    (
        "gpt-5-nano",
        ModelPricing {
            input_per_m: 0.05,
            output_per_m: 0.4,
            cache_per_m: 0.005,
        },
    ),
    (
        "gpt-5-mini",
        ModelPricing {
            input_per_m: 0.25,
            output_per_m: 2.0,
            cache_per_m: 0.025,
        },
    ),
    (
        "gpt-5",
        ModelPricing {
            input_per_m: 1.25,
            output_per_m: 10.0,
            cache_per_m: 0.125,
        },
    ),
    (
        "gpt-4.1-nano",
        ModelPricing {
            input_per_m: 0.1,
            output_per_m: 0.4,
            cache_per_m: 0.025,
        },
    ),
    (
        "gpt-4.1-mini",
        ModelPricing {
            input_per_m: 0.4,
            output_per_m: 1.6,
            cache_per_m: 0.1,
        },
    ),
    (
        "gpt-4.1",
        ModelPricing {
            input_per_m: 2.0,
            output_per_m: 8.0,
            cache_per_m: 0.5,
        },
    ),
    (
        "gpt-4o-mini",
        ModelPricing {
            input_per_m: 0.15,
            output_per_m: 0.6,
            cache_per_m: 0.075,
        },
    ),
    (
        "gpt-4o",
        ModelPricing {
            input_per_m: 2.5,
            output_per_m: 10.0,
            cache_per_m: 1.25,
        },
    ),
    (
        "o3-mini",
        ModelPricing {
            input_per_m: 1.1,
            output_per_m: 4.4,
            cache_per_m: 0.55,
        },
    ),
    (
        "o3-pro",
        ModelPricing {
            input_per_m: 20.0,
            output_per_m: 80.0,
            cache_per_m: 5.0,
        },
    ),
    (
        "o3",
        ModelPricing {
            input_per_m: 2.0,
            output_per_m: 8.0,
            cache_per_m: 0.5,
        },
    ),
    (
        "o4-mini",
        ModelPricing {
            input_per_m: 1.1,
            output_per_m: 4.4,
            cache_per_m: 0.275,
        },
    ),
    (
        "o4",
        ModelPricing {
            input_per_m: 2.0,
            output_per_m: 8.0,
            cache_per_m: 0.5,
        },
    ),
    // Google Gemini
    (
        "gemini-2.5-flash",
        ModelPricing {
            input_per_m: 0.15,
            output_per_m: 0.6,
            cache_per_m: 0.0375,
        },
    ),
    (
        "gemini-2.5-pro",
        ModelPricing {
            input_per_m: 1.25,
            output_per_m: 10.0,
            cache_per_m: 0.3125,
        },
    ),
    (
        "gemini-2.0-flash",
        ModelPricing {
            input_per_m: 0.1,
            output_per_m: 0.4,
            cache_per_m: 0.025,
        },
    ),
    (
        "gemini-1.5-flash",
        ModelPricing {
            input_per_m: 0.075,
            output_per_m: 0.3,
            cache_per_m: 0.01875,
        },
    ),
    (
        "gemini-1.5-pro",
        ModelPricing {
            input_per_m: 1.25,
            output_per_m: 5.0,
            cache_per_m: 0.3125,
        },
    ),
    (
        "gemini-3",
        ModelPricing {
            input_per_m: 1.25,
            output_per_m: 10.0,
            cache_per_m: 0.3125,
        },
    ),
];

fn lookup_pricing(model: &str) -> Option<ModelPricing> {
    let lower = model.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return None;
    }
    // Strip optional provider prefix like "anthropic/" or "openai/".
    let bare = lower.rsplit('/').next().unwrap_or(&lower);
    for (pattern, pricing) in MODEL_PRICES {
        if bare.contains(pattern) {
            return Some(*pricing);
        }
    }
    None
}

/// Estimates USD cost for one call. Returns `None` when the model is unknown.
pub fn estimate_call_cost_usd(
    model: Option<&str>,
    input_tokens: f64,
    output_tokens: f64,
    cache_tokens: f64,
) -> Option<f64> {
    let pricing = lookup_pricing(model?)?;
    let cost = (input_tokens * pricing.input_per_m
        + output_tokens * pricing.output_per_m
        + cache_tokens * pricing.cache_per_m)
        / 1_000_000.0;
    Some(if cost.is_finite() && cost > 0.0 {
        cost
    } else {
        0.0
    })
}

/// Scans the current user's local coding-agent log directories for sessions matching `project_path`.
pub fn scan_local_agent_costs(project_path: &str) -> Vec<LocalAgentCost> {
    let Some(home) = crate::paths::home_dir() else {
        return Vec::new();
    };
    scan_local_agent_costs_in(&home, project_path)
}

/// Pure, testable core of [`scan_local_agent_costs`] rooted at `home_dir`.
pub fn scan_local_agent_costs_in(home_dir: &Path, project_path: &str) -> Vec<LocalAgentCost> {
    let target = ProjectTarget::new(project_path);
    if target.normalized.is_empty() {
        return Vec::new();
    }

    let mut candidates: Vec<LogCandidate> = Vec::new();
    collect_files(
        &home_dir.join(".claude").join("projects"),
        AgentKind::ClaudeCode,
        &mut candidates,
    );
    collect_files(
        &home_dir.join(".codex").join("sessions"),
        AgentKind::Codex,
        &mut candidates,
    );
    collect_files(
        &home_dir.join(".local").join("share").join("opencode"),
        AgentKind::OpenCode,
        &mut candidates,
    );

    // Keep at most MAX_FILES newest files by modified timestamp.
    candidates.sort_by(|a, b| b.mtime_ms.total_cmp(&a.mtime_ms));
    candidates.truncate(MAX_FILES);

    let mut by_key: BTreeMap<(String, String), LocalAgentCost> = BTreeMap::new();
    for candidate in candidates {
        let Some(parsed) = parse_log_file(&candidate, &target) else {
            continue;
        };
        if !target.matches(parsed.project_cwd.as_deref()) {
            continue;
        }
        if parsed.input_tokens <= 0.0
            && parsed.output_tokens <= 0.0
            && parsed.cache_tokens <= 0.0
            && parsed.model_calls == 0
        {
            continue;
        }
        let key = (parsed.agent.clone(), parsed.session_id.clone());
        match by_key.get_mut(&key) {
            Some(existing) => merge_session(existing, parsed),
            None => {
                by_key.insert(key, parsed);
            }
        }
    }

    let mut results: Vec<LocalAgentCost> = by_key.into_values().collect();
    results.sort_by(|a, b| b.updated_at_ms.total_cmp(&a.updated_at_ms));
    results
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum AgentKind {
    ClaudeCode,
    Codex,
    OpenCode,
}

impl AgentKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::ClaudeCode => "claude-code",
            Self::Codex => "codex",
            Self::OpenCode => "opencode",
        }
    }

    fn accepts_extension(self, path: &Path) -> bool {
        let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
            return false;
        };
        match self {
            Self::ClaudeCode | Self::Codex => ext.eq_ignore_ascii_case("jsonl"),
            Self::OpenCode => ext.eq_ignore_ascii_case("json") || ext.eq_ignore_ascii_case("jsonl"),
        }
    }
}

struct LogCandidate {
    path: PathBuf,
    agent: AgentKind,
    mtime_ms: f64,
}

fn collect_files(root: &Path, agent: AgentKind, out: &mut Vec<LogCandidate>) {
    if !root.is_dir() {
        return;
    }
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if meta.is_dir() {
                stack.push(path);
            } else if meta.is_file() && agent.accepts_extension(&path) {
                let mtime_ms = meta.modified().ok().map(system_time_to_ms).unwrap_or(0.0);
                out.push(LogCandidate {
                    path,
                    agent,
                    mtime_ms,
                });
            }
        }
    }
}

fn system_time_to_ms(time: SystemTime) -> f64 {
    time.duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}

struct ProjectTarget {
    normalized: String,
    basename: Option<String>,
}

impl ProjectTarget {
    fn new(project_path: &str) -> Self {
        let normalized = normalize_path(project_path);
        let basename = normalized
            .rsplit('/')
            .find(|segment| !segment.is_empty())
            .map(ToOwned::to_owned);
        Self {
            normalized,
            basename,
        }
    }

    fn matches(&self, cwd: Option<&str>) -> bool {
        let Some(raw_cwd) = cwd else {
            return false;
        };
        let cwd_norm = normalize_path(raw_cwd);
        if cwd_norm.is_empty() {
            return false;
        }
        if cwd_norm == self.normalized {
            return true;
        }
        if cwd_norm.starts_with(&self.normalized)
            && cwd_norm
                .as_bytes()
                .get(self.normalized.len())
                .is_some_and(|b| *b == b'/')
        {
            return true;
        }
        // Basename fallback when cwd points to another checkout/mount of the same repo.
        if let Some(ref base) = self.basename {
            let cwd_base = cwd_norm.rsplit('/').find(|s| !s.is_empty());
            if cwd_base == Some(base.as_str()) {
                return true;
            }
        }
        false
    }
}

fn normalize_path(raw: &str) -> String {
    let trimmed = raw.trim().replace('\\', "/");
    let stripped = trimmed.trim_end_matches('/');
    if cfg!(windows) {
        stripped.to_ascii_lowercase()
    } else {
        stripped.to_string()
    }
}

fn merge_session(target: &mut LocalAgentCost, add: LocalAgentCost) {
    target.input_tokens += add.input_tokens;
    target.output_tokens += add.output_tokens;
    target.cache_tokens += add.cache_tokens;
    target.model_calls = target.model_calls.saturating_add(add.model_calls);
    target.cost_usd_estimate += add.cost_usd_estimate;
    target.unpriced = target.unpriced.saturating_add(add.unpriced);
    if target.model.is_none() {
        target.model = add.model;
    }
    if target.project_cwd.is_none() {
        target.project_cwd = add.project_cwd;
    }
    if target.issue_id.is_none() {
        target.issue_id = add.issue_id;
    }
    if add.updated_at_ms > target.updated_at_ms {
        target.updated_at_ms = add.updated_at_ms;
    }
}

#[derive(Default)]
struct SessionAccumulator {
    session_id: Option<String>,
    model: Option<String>,
    project_cwd: Option<String>,
    issue_id: Option<String>,
    input_tokens: f64,
    output_tokens: f64,
    cache_tokens: f64,
    model_calls: u32,
    cost_usd_estimate: f64,
    unpriced: u32,
    updated_at_ms: f64,
    // For Codex logs that only emit cumulative `total_token_usage` without `last_token_usage`.
    codex_cumulative_input: f64,
    codex_cumulative_output: f64,
    codex_cumulative_cache: f64,
    codex_saw_incremental: bool,
}

impl SessionAccumulator {
    fn record_usage(&mut self, model: Option<&str>, input: f64, output: f64, cache: f64) {
        let inp = sanitize_count(input);
        let out = sanitize_count(output);
        let cac = sanitize_count(cache);
        if inp == 0.0 && out == 0.0 && cac == 0.0 {
            return;
        }
        if let Some(m) = model.filter(|s| !s.trim().is_empty()) {
            self.model = Some(m.trim().to_string());
        }
        let active_model = model
            .filter(|s| !s.trim().is_empty())
            .or(self.model.as_deref());
        self.input_tokens += inp;
        self.output_tokens += out;
        self.cache_tokens += cac;
        self.model_calls = self.model_calls.saturating_add(1);
        match estimate_call_cost_usd(active_model, inp, out, cac) {
            Some(usd) => self.cost_usd_estimate += usd,
            None => self.unpriced = self.unpriced.saturating_add(1),
        }
    }

    fn note_timestamp(&mut self, ts_ms: f64) {
        if ts_ms.is_finite() && ts_ms > self.updated_at_ms {
            self.updated_at_ms = ts_ms;
        }
    }

    fn note_issue_candidate(&mut self, text: &str, project_prefix: Option<&str>) {
        if self.issue_id.is_some() {
            return;
        }
        if let Some(id) = extract_issue_id(text, project_prefix) {
            self.issue_id = Some(id);
        }
    }

    fn finalize(mut self, candidate: &LogCandidate) -> LocalAgentCost {
        if !self.codex_saw_incremental
            && self.model_calls == 0
            && (self.codex_cumulative_input > 0.0
                || self.codex_cumulative_output > 0.0
                || self.codex_cumulative_cache > 0.0)
        {
            let inp = self.codex_cumulative_input;
            let out = self.codex_cumulative_output;
            let cac = self.codex_cumulative_cache;
            self.record_usage(None, inp, out, cac);
        }

        let fallback_id = candidate
            .path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("unknown")
            .to_string();

        LocalAgentCost {
            session_id: self.session_id.unwrap_or(fallback_id),
            agent: candidate.agent.as_str().to_string(),
            model: self.model,
            project_cwd: self.project_cwd,
            issue_id: self.issue_id,
            input_tokens: self.input_tokens,
            output_tokens: self.output_tokens,
            cache_tokens: self.cache_tokens,
            model_calls: self.model_calls,
            cost_usd_estimate: self.cost_usd_estimate,
            unpriced: self.unpriced,
            updated_at_ms: if self.updated_at_ms > 0.0 {
                self.updated_at_ms
            } else {
                candidate.mtime_ms
            },
        }
    }
}

fn sanitize_count(n: f64) -> f64 {
    if n.is_finite() && n > 0.0 {
        n
    } else {
        0.0
    }
}

fn parse_log_file(candidate: &LogCandidate, target: &ProjectTarget) -> Option<LocalAgentCost> {
    let file = File::open(&candidate.path).ok()?;
    let limited = file.take(MAX_FILE_BYTES);
    let prefix = target.basename.as_deref();
    let mut acc = SessionAccumulator {
        updated_at_ms: candidate.mtime_ms,
        ..Default::default()
    };

    let is_json_doc = candidate
        .path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("json"));

    if is_json_doc {
        let mut raw = String::new();
        let mut reader = BufReader::new(limited);
        if reader.read_to_string(&mut raw).is_err() {
            return None;
        }
        let value: Value = serde_json::from_str(&raw).ok()?;
        match value {
            Value::Array(items) => {
                for item in &items {
                    ingest_value(candidate.agent, item, prefix, &mut acc);
                }
            }
            other => ingest_value(candidate.agent, &other, prefix, &mut acc),
        }
    } else {
        let reader = BufReader::new(limited);
        for line in reader.lines() {
            let Ok(line) = line else {
                break;
            };
            let trimmed = line.trim();
            if trimmed.is_empty() || !trimmed.starts_with('{') {
                continue;
            }
            if let Ok(value) = serde_json::from_str::<Value>(trimmed) {
                ingest_value(candidate.agent, &value, prefix, &mut acc);
            }
        }
    }

    Some(acc.finalize(candidate))
}

fn ingest_value(
    agent: AgentKind,
    value: &Value,
    project_prefix: Option<&str>,
    acc: &mut SessionAccumulator,
) {
    match agent {
        AgentKind::ClaudeCode => ingest_claude(value, project_prefix, acc),
        AgentKind::Codex => ingest_codex(value, project_prefix, acc),
        AgentKind::OpenCode => ingest_opencode(value, project_prefix, acc),
    }
}

fn ingest_claude(value: &Value, project_prefix: Option<&str>, acc: &mut SessionAccumulator) {
    if acc.session_id.is_none() {
        if let Some(id) = str_field(value, &["sessionId", "session_id"]) {
            acc.session_id = Some(id.to_string());
        }
    }
    if acc.project_cwd.is_none() {
        if let Some(cwd) = str_field(value, &["cwd", "project_cwd"]) {
            acc.project_cwd = Some(cwd.to_string());
            acc.note_issue_candidate(cwd, project_prefix);
        }
    }
    for meta_key in ["issue_id", "issueId", "bead_id", "gitBranch", "branch"] {
        if let Some(text) = value.get(meta_key).and_then(Value::as_str) {
            acc.note_issue_candidate(text, project_prefix);
        }
    }
    if let Some(ts) = parse_timestamp_ms(value.get("timestamp")) {
        acc.note_timestamp(ts);
    }

    // Claude Code records model + usage under `message`, or directly at top level.
    let container = value.get("message").unwrap_or(value);
    let model = str_field(container, &["model"]).or_else(|| str_field(value, &["model"]));
    if let Some(m) = model {
        acc.model = Some(m.to_string());
    }
    if let Some(usage) = container.get("usage").or_else(|| value.get("usage")) {
        let input = num_field(usage, &["input_tokens", "inputTokens"]);
        let output = num_field(usage, &["output_tokens", "outputTokens"]);
        let cache_read = num_field(usage, &["cache_read_input_tokens", "cacheReadInputTokens"]);
        let cache_create = num_field(
            usage,
            &["cache_creation_input_tokens", "cacheCreationInputTokens"],
        );
        acc.record_usage(model, input, output, cache_read + cache_create);
    }
}

fn ingest_codex(value: &Value, project_prefix: Option<&str>, acc: &mut SessionAccumulator) {
    if let Some(ts) = parse_timestamp_ms(value.get("timestamp")) {
        acc.note_timestamp(ts);
    }

    let event_type = value.get("type").and_then(Value::as_str).unwrap_or("");
    let payload = value.get("payload").unwrap_or(value);

    if event_type == "session_meta" || acc.session_id.is_none() {
        if let Some(id) = str_field(payload, &["id", "session_id", "sessionId"])
            .or_else(|| str_field(value, &["session_id", "sessionId"]))
        {
            acc.session_id = Some(id.to_string());
        }
    }

    if acc.project_cwd.is_none() {
        if let Some(cwd) = str_field(payload, &["cwd", "project_cwd"])
            .or_else(|| str_field(value, &["cwd", "project_cwd"]))
        {
            acc.project_cwd = Some(cwd.to_string());
            acc.note_issue_candidate(cwd, project_prefix);
        }
    }

    if let Some(branch) = payload
        .get("git")
        .and_then(|g| g.get("branch"))
        .and_then(Value::as_str)
        .or_else(|| str_field(payload, &["branch", "gitBranch", "issue_id"]))
    {
        acc.note_issue_candidate(branch, project_prefix);
    }

    if let Some(model) = str_field(payload, &["model"]).or_else(|| str_field(value, &["model"])) {
        acc.model = Some(model.to_string());
    }

    // Codex token_count events carry `payload.info.last_token_usage` and/or `total_token_usage`.
    let payload_type = payload.get("type").and_then(Value::as_str).unwrap_or("");
    if payload_type == "token_count" {
        if let Some(info) = payload.get("info") {
            let model = str_field(info, &["model"]).or_else(|| str_field(payload, &["model"]));
            if let Some(last) = info.get("last_token_usage") {
                acc.codex_saw_incremental = true;
                let input = num_field(last, &["input_tokens"]);
                let output = num_field(last, &["output_tokens"])
                    + num_field(last, &["reasoning_output_tokens"]);
                let cache = num_field(last, &["cached_input_tokens", "cache_read_input_tokens"]);
                acc.record_usage(model, input, output, cache);
            } else if let Some(total) = info.get("total_token_usage") {
                let input = num_field(total, &["input_tokens"]);
                let output = num_field(total, &["output_tokens"])
                    + num_field(total, &["reasoning_output_tokens"]);
                let cache = num_field(total, &["cached_input_tokens", "cache_read_input_tokens"]);
                acc.codex_cumulative_input = acc.codex_cumulative_input.max(sanitize_count(input));
                acc.codex_cumulative_output =
                    acc.codex_cumulative_output.max(sanitize_count(output));
                acc.codex_cumulative_cache = acc.codex_cumulative_cache.max(sanitize_count(cache));
            }
        }
        return;
    }

    // Fallback for Codex response items with a direct `usage` object.
    if let Some(usage) = payload.get("usage").or_else(|| value.get("usage")) {
        let model = str_field(payload, &["model"]).or_else(|| str_field(value, &["model"]));
        let input = num_field(usage, &["input_tokens", "prompt_tokens"]);
        let output = num_field(usage, &["output_tokens", "completion_tokens"]);
        let cache = num_field(usage, &["cached_input_tokens", "cached_tokens"]);
        acc.record_usage(model, input, output, cache);
    }
}

fn ingest_opencode(value: &Value, project_prefix: Option<&str>, acc: &mut SessionAccumulator) {
    if acc.session_id.is_none() {
        if let Some(id) = str_field(value, &["sessionID", "sessionId", "session_id", "id"]) {
            acc.session_id = Some(id.to_string());
        }
    }
    if acc.project_cwd.is_none() {
        let cwd = str_field(value, &["directory", "cwd", "project_cwd"]).or_else(|| {
            value
                .get("path")
                .and_then(|p| str_field(p, &["cwd", "root"]))
        });
        if let Some(cwd) = cwd {
            acc.project_cwd = Some(cwd.to_string());
            acc.note_issue_candidate(cwd, project_prefix);
        }
    }
    for meta_key in ["issue_id", "issueId", "branch", "gitBranch"] {
        if let Some(text) = value.get(meta_key).and_then(Value::as_str) {
            acc.note_issue_candidate(text, project_prefix);
        }
    }
    if let Some(ts) = value
        .get("time")
        .and_then(|t| t.get("updated").or_else(|| t.get("completed")))
        .and_then(|v| parse_timestamp_ms(Some(v)))
        .or_else(|| parse_timestamp_ms(value.get("timestamp")))
    {
        acc.note_timestamp(ts);
    }

    let model = str_field(value, &["modelID", "model_id", "model"]).or_else(|| {
        value
            .get("model")
            .and_then(|m| str_field(m, &["modelID", "id"]))
    });
    if let Some(m) = model {
        acc.model = Some(m.to_string());
    }

    if let Some(tokens) = value.get("tokens") {
        let input = num_field(tokens, &["input", "input_tokens"]);
        let output = num_field(tokens, &["output", "output_tokens"])
            + num_field(tokens, &["reasoning", "reasoning_tokens"]);
        let cache = tokens
            .get("cache")
            .map(|c| num_field(c, &["read"]) + num_field(c, &["write"]))
            .unwrap_or_else(|| num_field(tokens, &["cache_read", "cached_tokens"]));
        acc.record_usage(model, input, output, cache);
    } else if let Some(usage) = value.get("usage") {
        let input = num_field(usage, &["input_tokens", "input"]);
        let output = num_field(usage, &["output_tokens", "output"]);
        let cache = num_field(usage, &["cache_tokens", "cached_tokens"]);
        acc.record_usage(model, input, output, cache);
    }
}

fn str_field<'a>(value: &'a Value, keys: &[&str]) -> Option<&'a str> {
    for key in keys {
        if let Some(s) = value.get(*key).and_then(Value::as_str) {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                return Some(trimmed);
            }
        }
    }
    None
}

fn num_field(value: &Value, keys: &[&str]) -> f64 {
    for key in keys {
        if let Some(n) = value.get(*key).and_then(Value::as_f64) {
            if n.is_finite() && n > 0.0 {
                return n;
            }
        }
    }
    0.0
}

fn parse_timestamp_ms(value: Option<&Value>) -> Option<f64> {
    let v = value?;
    if let Some(n) = v.as_f64() {
        if n.is_finite() && n > 0.0 {
            // Heuristic: seconds vs milliseconds
            return Some(if n < 10_000_000_000.0 { n * 1000.0 } else { n });
        }
    }
    if let Some(s) = v.as_str() {
        if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(s) {
            return Some(dt.timestamp_millis() as f64);
        }
    }
    None
}

fn issue_id_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)\b([a-z][a-z0-9]{1,15}-[a-z0-9]{2,8}(?:\.\d+)?)\b")
            .expect("valid issue id regex")
    })
}

/// Extracts a Beads-style issue ID (e.g., `harbor-9k2.2` or `BEADSPEC-142`) from metadata/branch/cwd.
/// Prefers IDs matching `project_prefix` when present.
fn extract_issue_id(text: &str, project_prefix: Option<&str>) -> Option<String> {
    let prefix_lower = project_prefix.map(str::to_ascii_lowercase);
    let mut fallback: Option<String> = None;
    for cap in issue_id_regex().captures_iter(text) {
        let candidate = cap.get(1)?.as_str();
        let Some((head, tail)) = candidate.split_once('-') else {
            continue;
        };
        // Avoid matching common date segments or git/worktree words without digits.
        if !tail.chars().any(|c| c.is_ascii_digit()) {
            continue;
        }
        if head.eq_ignore_ascii_case("claude")
            || head.eq_ignore_ascii_case("gpt")
            || head.eq_ignore_ascii_case("gemini")
            || head.eq_ignore_ascii_case("rollout")
            || head.eq_ignore_ascii_case("session")
        {
            continue;
        }
        if prefix_lower
            .as_deref()
            .is_some_and(|p| head.eq_ignore_ascii_case(p))
        {
            return Some(candidate.to_string());
        }
        if fallback.is_none() {
            fallback = Some(candidate.to_string());
        }
    }
    fallback
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_claude_codex_and_opencode_fixtures_filtered_to_project() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        let project = "/workspace/harbor";

        // 1. Claude Code fixture matching project (with gitBranch issue ID)
        let claude_dir = home.join(".claude/projects/-workspace-harbor");
        fs::create_dir_all(&claude_dir).unwrap();
        fs::write(
            claude_dir.join("sess-claude-1.jsonl"),
            concat!(
                r#"{"sessionId":"sess-claude-1","cwd":"/workspace/harbor","gitBranch":"feat/harbor-9k2.2-berths","timestamp":"2026-12-25T10:00:00Z","message":{"model":"claude-sonnet-4-5-20250929","content":"SECRET_PROMPT_DO_NOT_LEAK","usage":{"input_tokens":100000,"output_tokens":20000,"cache_read_input_tokens":50000}}}"#,
                "\n",
                r#"{"sessionId":"sess-claude-1","cwd":"/workspace/harbor","timestamp":"2026-12-25T10:05:00Z","message":{"model":"claude-sonnet-4-5-20250929","usage":{"input_tokens":50000,"output_tokens":10000,"cache_creation_input_tokens":10000}}}"#,
                "\n",
            ),
        )
        .unwrap();

        // 2. Claude Code fixture for a DIFFERENT project (must be excluded)
        let other_dir = home.join(".claude/projects/-workspace-other");
        fs::create_dir_all(&other_dir).unwrap();
        fs::write(
            other_dir.join("sess-other.jsonl"),
            r#"{"sessionId":"sess-other","cwd":"/workspace/other","message":{"model":"claude-opus-4-1","usage":{"input_tokens":999999,"output_tokens":999999}}}"#,
        )
        .unwrap();

        // 3. Codex fixture matching project subdirectory
        let codex_dir = home.join(".codex/sessions/2026/12/25");
        fs::create_dir_all(&codex_dir).unwrap();
        fs::write(
            codex_dir.join("rollout-codex-1.jsonl"),
            concat!(
                r#"{"type":"session_meta","timestamp":"2026-12-25T11:00:00Z","payload":{"id":"codex-sess-1","cwd":"/workspace/harbor/packages/api","git":{"branch":"fix/harbor-4fd"}}}"#,
                "\n",
                r#"{"type":"turn_context","payload":{"model":"o3"}}"#,
                "\n",
                r#"{"type":"event_msg","timestamp":"2026-12-25T11:02:00Z","payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":200000,"cached_input_tokens":100000,"output_tokens":25000}}}}"#,
                "\n",
            ),
        )
        .unwrap();

        // 4. OpenCode fixture matching repo basename fallback
        let opencode_dir = home.join(".local/share/opencode/storage/message/ses_oc1");
        fs::create_dir_all(&opencode_dir).unwrap();
        fs::write(
            opencode_dir.join("msg_1.json"),
            r#"{"sessionID":"oc-sess-1","directory":"/mnt/worktrees/harbor","modelID":"gemini-2.5-pro","time":{"updated":1766664000000},"tokens":{"input":80000,"output":10000,"cache":{"read":40000,"write":0}}}"#,
        )
        .unwrap();

        let results = scan_local_agent_costs_in(home, project);
        assert_eq!(results.len(), 3);

        let claude = results
            .iter()
            .find(|r| r.agent == "claude-code")
            .expect("claude-code result");
        assert_eq!(claude.session_id, "sess-claude-1");
        assert_eq!(claude.issue_id.as_deref(), Some("harbor-9k2.2"));
        assert_eq!(claude.input_tokens, 150_000.0);
        assert_eq!(claude.output_tokens, 30_000.0);
        assert_eq!(claude.cache_tokens, 60_000.0);
        assert_eq!(claude.model_calls, 2);
        assert_eq!(claude.unpriced, 0);
        // 150k * $3/M + 30k * $15/M + 60k * $0.30/M = 0.45 + 0.45 + 0.018 = 0.918
        assert!((claude.cost_usd_estimate - 0.918).abs() < 1e-6);

        let codex = results
            .iter()
            .find(|r| r.agent == "codex")
            .expect("codex result");
        assert_eq!(codex.session_id, "codex-sess-1");
        assert_eq!(codex.issue_id.as_deref(), Some("harbor-4fd"));
        assert_eq!(codex.input_tokens, 200_000.0);
        assert_eq!(codex.output_tokens, 25_000.0);
        assert_eq!(codex.cache_tokens, 100_000.0);
        assert_eq!(codex.model_calls, 1);
        assert_eq!(codex.unpriced, 0);
        // o3: 200k * $2/M + 25k * $8/M + 100k * $0.5/M = 0.40 + 0.20 + 0.05 = 0.65
        assert!((codex.cost_usd_estimate - 0.65).abs() < 1e-6);

        let opencode = results
            .iter()
            .find(|r| r.agent == "opencode")
            .expect("opencode result");
        assert_eq!(opencode.session_id, "oc-sess-1");
        assert_eq!(opencode.input_tokens, 80_000.0);
        assert_eq!(opencode.output_tokens, 10_000.0);
        assert_eq!(opencode.cache_tokens, 40_000.0);
        assert_eq!(opencode.unpriced, 0);
        assert!(opencode.cost_usd_estimate > 0.0);

        // Ensure prompt text is never present in serialized output.
        let serialized = serde_json::to_string(&results).unwrap();
        assert!(!serialized.contains("SECRET_PROMPT_DO_NOT_LEAK"));
    }

    #[test]
    fn unknown_models_return_zero_cost_with_unpriced_count() {
        let tmp = tempfile::tempdir().unwrap();
        let claude_dir = tmp.path().join(".claude/projects/p");
        fs::create_dir_all(&claude_dir).unwrap();
        fs::write(
            claude_dir.join("unknown.jsonl"),
            r#"{"sessionId":"s-unk","cwd":"/repo/app","message":{"model":"mystery-local-llm-7b","usage":{"input_tokens":5000,"output_tokens":1000}}}"#,
        )
        .unwrap();

        let results = scan_local_agent_costs_in(tmp.path(), "/repo/app");
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].cost_usd_estimate, 0.0);
        assert_eq!(results[0].unpriced, 1);
        assert_eq!(results[0].input_tokens, 5_000.0);
        assert_eq!(results[0].output_tokens, 1_000.0);
    }

    #[test]
    fn malformed_lines_and_missing_dirs_do_not_fail() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(scan_local_agent_costs_in(tmp.path(), "/repo/app").is_empty());

        let claude_dir = tmp.path().join(".claude/projects/p");
        fs::create_dir_all(&claude_dir).unwrap();
        fs::write(
            claude_dir.join("mixed.jsonl"),
            concat!(
                "not json at all\n",
                "{broken json\n",
                r#"{"sessionId":"ok-1","cwd":"/repo/app","message":{"model":"gpt-4o","usage":{"input_tokens":1000,"output_tokens":500}}}"#,
                "\n",
            ),
        )
        .unwrap();

        let results = scan_local_agent_costs_in(tmp.path(), "/repo/app");
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].session_id, "ok-1");
        assert_eq!(results[0].model_calls, 1);
    }

    #[test]
    fn respects_max_files_limit() {
        let tmp = tempfile::tempdir().unwrap();
        let claude_dir = tmp.path().join(".claude/projects/p");
        fs::create_dir_all(&claude_dir).unwrap();
        for i in 0..(MAX_FILES + 15) {
            fs::write(
                claude_dir.join(format!("s-{i:04}.jsonl")),
                format!(
                    r#"{{"sessionId":"s-{i:04}","cwd":"/repo/app","message":{{"model":"gpt-5-mini","usage":{{"input_tokens":100,"output_tokens":50}}}}}}"#
                ),
            )
            .unwrap();
        }

        let results = scan_local_agent_costs_in(tmp.path(), "/repo/app");
        assert_eq!(results.len(), MAX_FILES);
    }

    #[test]
    fn pricing_table_covers_major_model_families() {
        for model in [
            "claude-sonnet-4-5",
            "claude-opus-4-1",
            "claude-haiku-4-5",
            "gpt-4o",
            "gpt-4o-mini",
            "o3",
            "o4-mini",
            "gpt-5",
            "gemini-2.5-pro",
            "gemini-2.5-flash",
        ] {
            let cost = estimate_call_cost_usd(Some(model), 1_000_000.0, 1_000_000.0, 0.0);
            assert!(cost.is_some_and(|v| v > 0.0), "expected price for {model}");
        }
        assert_eq!(
            estimate_call_cost_usd(Some("unknown-model-x"), 10_000.0, 10_000.0, 0.0),
            None
        );
    }
}

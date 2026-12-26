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
//! - Never stores, returns, or logs prompt text, assistant replies, or secrets.
//! - Counts at most `MAX_FILES` logs of the project, the newest first, and holds one line
//!   in memory at a time. A log that was read before is read on from where it ended.

mod pricing;
mod session_log;

use regex::Regex;
use serde::{Deserialize, Serialize};
use session_log::{LogFile, SessionLog};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

/// Maximum number of logs of one project that are counted, the newest first. OpenCode
/// writes a file for each message, so there the folder of a session counts as one log.
pub const MAX_FILES: usize = 200;

/// Token and estimated cost summary for a single local coding-agent session.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct LocalAgentCost {
    pub session_id: String,
    /// `"claude-code"`, `"codex"`, or `"opencode"`.
    pub agent: String,
    pub model: Option<String>,
    pub project_cwd: Option<String>,
    pub issue_id: Option<String>,
    /// Input that did not come from a cache.
    pub input_tokens: f64,
    /// Output with reasoning.
    pub output_tokens: f64,
    /// Input read from or written to a cache.
    pub cache_tokens: f64,
    pub model_calls: u32,
    /// Without the calls in `unpriced`.
    pub cost_usd_estimate: f64,
    /// Number of model calls whose price is unknown.
    pub unpriced: u32,
    pub updated_at_ms: f64,
}

/// Scans the current user's local coding-agent log directories for sessions matching `project_path`.
pub fn scan_local_agent_costs(project_path: &str) -> Vec<LocalAgentCost> {
    static SCANNER: Mutex<Option<Scanner>> = Mutex::new(None);
    let Some(home) = crate::paths::home_dir() else {
        return Vec::new();
    };
    let mut scanner = SCANNER.lock().unwrap_or_else(|error| error.into_inner());
    scanner
        .get_or_insert_with(Scanner::default)
        .scan(&home, project_path)
}

/// Remembers what each log said, so that a refresh reads only what was added.
#[derive(Default)]
struct Scanner {
    logs: HashMap<PathBuf, SessionLog>,
}

impl Scanner {
    fn scan(&mut self, home: &Path, project_path: &str) -> Vec<LocalAgentCost> {
        let target = ProjectTarget::new(project_path);
        if target.folders.is_empty() {
            return Vec::new();
        }
        let files = list_logs(home);
        let present: HashSet<&PathBuf> = files.iter().map(|file| &file.path).collect();
        self.logs.retain(|path, _| present.contains(path));

        let mut counted: HashSet<&Path> = HashSet::new();
        let mut ours: Vec<&LogFile> = Vec::new();
        for file in &files {
            let log = self.logs.entry(file.path.clone()).or_default();
            if log.read_folder(file).is_err()
                || !target.matches(log.session.project_cwd.as_deref())
                || log.read_all(file).is_err()
                || log.session.calls.is_empty()
            {
                continue;
            }
            let unit = file.unit();
            if counted.len() == MAX_FILES && !counted.contains(unit) {
                break;
            }
            counted.insert(unit);
            ours.push(file);
        }

        // The oldest first: a forked session starts with a copy of the messages before it.
        let mut messages: HashSet<&str> = HashSet::new();
        let mut sessions: BTreeMap<(AgentKind, String), LocalAgentCost> = BTreeMap::new();
        for file in ours.into_iter().rev() {
            let session = &self.logs[&file.path].session;
            let id = session.id.clone().unwrap_or_else(|| file.name());
            let sum = sessions
                .entry((file.agent, id.clone()))
                .or_insert_with(|| LocalAgentCost {
                    session_id: id,
                    agent: file.agent.as_str().to_string(),
                    model: None,
                    project_cwd: None,
                    issue_id: None,
                    input_tokens: 0.0,
                    output_tokens: 0.0,
                    cache_tokens: 0.0,
                    model_calls: 0,
                    cost_usd_estimate: 0.0,
                    unpriced: 0,
                    updated_at_ms: 0.0,
                });
            for call in &session.calls {
                if let Some(message) = &call.message_id {
                    if !messages.insert(message) {
                        continue;
                    }
                }
                sum.input_tokens += call.tokens.input;
                sum.output_tokens += call.tokens.output;
                sum.cache_tokens += call.tokens.cache();
                sum.model_calls = sum.model_calls.saturating_add(1);
                match call.cost_usd() {
                    Some(usd) => sum.cost_usd_estimate += usd,
                    None => sum.unpriced = sum.unpriced.saturating_add(1),
                }
            }
            let issue = session
                .issue_hints
                .iter()
                .find_map(|hint| extract_issue_id(hint, target.name.as_deref()));
            // The newest log of a session has the last word.
            sum.model = session.model.clone().or(sum.model.take());
            sum.project_cwd = session.project_cwd.clone().or(sum.project_cwd.take());
            sum.issue_id = issue.or(sum.issue_id.take());
            sum.updated_at_ms = sum
                .updated_at_ms
                .max(session.latest_ms)
                .max(system_time_to_ms(file.modified));
        }

        let mut results: Vec<LocalAgentCost> = sessions
            .into_values()
            .filter(|session| session.model_calls > 0)
            .collect();
        results.sort_by(|a, b| b.updated_at_ms.total_cmp(&a.updated_at_ms));
        results
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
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

impl LogFile {
    /// What counts as one log for [`MAX_FILES`].
    fn unit(&self) -> &Path {
        match self.agent {
            AgentKind::OpenCode => self.path.parent().unwrap_or(&self.path),
            AgentKind::ClaudeCode | AgentKind::Codex => &self.path,
        }
    }

    fn name(&self) -> String {
        let name = self.path.file_stem().unwrap_or_default();
        name.to_string_lossy().into_owned()
    }
}

/// All logs in the folders of the agents, the newest first.
fn list_logs(home: &Path) -> Vec<LogFile> {
    let mut files = Vec::new();
    let opencode = home.join(".local").join("share").join("opencode");
    for (root, agent) in [
        (home.join(".claude").join("projects"), AgentKind::ClaudeCode),
        (home.join(".codex").join("sessions"), AgentKind::Codex),
        (opencode.clone(), AgentKind::OpenCode),
    ] {
        let mut folders = vec![root];
        while let Some(folder) = folders.pop() {
            // Parts of messages: texts and tool results, without the folder of the project.
            if folder == opencode.join("storage").join("part") {
                continue;
            }
            let Ok(entries) = fs::read_dir(&folder) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                let Ok(meta) = entry.metadata() else {
                    continue;
                };
                if meta.is_dir() {
                    folders.push(path);
                } else if meta.is_file() && agent.accepts_extension(&path) {
                    files.push(LogFile {
                        path,
                        agent,
                        size: meta.len(),
                        modified: meta.modified().unwrap_or(UNIX_EPOCH),
                    });
                }
            }
        }
    }
    files.sort_by(|a, b| (b.modified, &a.path).cmp(&(a.modified, &b.path)));
    files
}

fn system_time_to_ms(time: SystemTime) -> f64 {
    time.duration_since(UNIX_EPOCH)
        .map_or(0.0, |d| d.as_secs_f64() * 1000.0)
}

/// The folders of a project: its own and its other Git worktrees. The name of a folder
/// alone says nothing, because different projects can have the same one.
struct ProjectTarget {
    folders: Vec<String>,
    name: Option<String>,
}

impl ProjectTarget {
    fn new(project_path: &str) -> Self {
        let path = Path::new(project_path);
        let mut folders = vec![normalize_path(project_path)];
        let real = dunce::canonicalize(path).into_iter();
        folders.extend(
            real.chain(linked_worktrees(path))
                .map(|folder| normalize_path(&folder.to_string_lossy())),
        );
        folders.retain(|folder| !folder.is_empty());
        let name = folders
            .first()
            .and_then(|folder| folder.rsplit('/').next())
            .map(str::to_string);
        Self { folders, name }
    }

    fn matches(&self, cwd: Option<&str>) -> bool {
        let Some(cwd) = cwd.map(normalize_path) else {
            return false;
        };
        self.folders.iter().any(|folder| {
            cwd.strip_prefix(folder.as_str())
                .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
        })
    }
}

/// The worktrees that Git lists in the main checkout of a project.
fn linked_worktrees(project: &Path) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(project.join(".git").join("worktrees")) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter_map(|entry| {
            let link = fs::read_to_string(entry.path().join("gitdir")).ok()?;
            // Usually absolute. With worktree.useRelativePaths it starts at this folder.
            let git_file = entry.path().join(link.trim());
            let worktree = git_file.parent()?;
            Some(dunce::canonicalize(worktree).unwrap_or_else(|_| worktree.to_path_buf()))
        })
        .collect()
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
mod tests;

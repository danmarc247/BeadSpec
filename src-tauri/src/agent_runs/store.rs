//! Persistent bounded run log and metadata store in the BeadSpec+ app data directory.
//!
//! Layout: `<app_data_dir>/agent-runs/<project-hash>/<run-id>/{run.json, log.jsonl}`
//! On Unix, directories are `0o700` and files are `0o600`. Log entries are sanitized
//! to strip ANSI escape sequences and redact emails/tokens, and bounded at 2 MiB per run.

use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use regex::Regex;
use sha2::{Digest, Sha256};

use super::protocol::{
    AgentRunEnvelope, AgentRunEvent, AgentRunLog, AgentRunStatus, AgentRunSummary,
};

/// Hard cap per run's `log.jsonl` (2 MiB).
pub const MAX_LOG_BYTES: u64 = 2 * 1024 * 1024;
/// Maximum number of runs returned per project listing.
const MAX_LISTED_RUNS: usize = 60;

#[derive(Debug, Clone)]
pub struct RunStore {
    root: PathBuf,
}

impl RunStore {
    pub fn new(app_data_dir: PathBuf) -> Self {
        Self {
            root: app_data_dir.join("agent-runs"),
        }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn project_hash(project_path: &str) -> String {
        let normalized = project_path.trim_end_matches(['/', '\\']);
        let digest = Sha256::digest(normalized.as_bytes());
        digest.iter().take(12).map(|b| format!("{b:02x}")).collect()
    }

    fn run_dir(&self, project_path: &str, run_id: &str) -> PathBuf {
        self.root
            .join(Self::project_hash(project_path))
            .join(run_id)
    }

    fn find_run_dir(&self, run_id: &str) -> Option<PathBuf> {
        if !is_safe_run_id(run_id) {
            return None;
        }
        let entries = fs::read_dir(&self.root).ok()?;
        for entry in entries.flatten() {
            let candidate = entry.path().join(run_id);
            if candidate.join("run.json").is_file() {
                return Some(candidate);
            }
        }
        None
    }

    /// Saves `run.json` atomically with `0o600` permissions on Unix.
    pub fn save_summary(&self, summary: &AgentRunSummary) -> Result<(), String> {
        if !is_safe_run_id(&summary.run_id) {
            return Err("Invalid run ID.".into());
        }
        let dir = self.run_dir(&summary.project_path, &summary.run_id);
        ensure_private_dir(&self.root)?;
        if let Some(parent) = dir.parent() {
            ensure_private_dir(parent)?;
        }
        ensure_private_dir(&dir)?;

        let json = serde_json::to_vec_pretty(summary)
            .map_err(|error| format!("Could not serialize run summary: {error}"))?;
        let target = dir.join("run.json");
        let tmp = dir.join(format!(".run.{}.tmp", std::process::id()));
        write_private_file(&tmp, &json)?;
        fs::rename(&tmp, &target).map_err(|error| {
            let _ = fs::remove_file(&tmp);
            format!("Could not save run summary: {error}")
        })?;
        Ok(())
    }

    /// Appends a sanitized event envelope to `log.jsonl`, respecting `MAX_LOG_BYTES`.
    /// Returns `true` if written, or `false` if the bounded cap has been reached.
    pub fn append_event(
        &self,
        project_path: &str,
        envelope: &AgentRunEnvelope,
    ) -> Result<bool, String> {
        if !is_safe_run_id(&envelope.run_id) {
            return Err("Invalid run ID.".into());
        }
        let dir = self.run_dir(project_path, &envelope.run_id);
        ensure_private_dir(&self.root)?;
        if let Some(parent) = dir.parent() {
            ensure_private_dir(parent)?;
        }
        ensure_private_dir(&dir)?;

        let log_path = dir.join("log.jsonl");
        let current_len = fs::metadata(&log_path).map(|m| m.len()).unwrap_or(0);
        if current_len >= MAX_LOG_BYTES {
            return Ok(false);
        }

        let sanitized = sanitize_envelope(envelope);
        let mut line = serde_json::to_string(&sanitized)
            .map_err(|error| format!("Could not serialize event: {error}"))?;
        line.push('\n');

        if current_len + line.len() as u64 > MAX_LOG_BYTES {
            return Ok(false);
        }

        let mut file = open_private_append(&log_path)?;
        file.write_all(line.as_bytes())
            .map_err(|error| format!("Could not write run log: {error}"))?;
        Ok(true)
    }

    /// Lists runs for `project_path`, optionally filtered to `change_name`, newest first.
    /// Any run persisted as active that is not in `live_ids` is marked `Interrupted`.
    pub fn list_runs(
        &self,
        project_path: &str,
        change_name: Option<&str>,
        live_ids: &std::collections::HashSet<String>,
    ) -> Result<Vec<AgentRunSummary>, String> {
        let project_dir = self.root.join(Self::project_hash(project_path));
        if !project_dir.is_dir() {
            return Ok(Vec::new());
        }
        let mut runs = Vec::new();
        let entries = fs::read_dir(&project_dir)
            .map_err(|error| format!("Could not read saved runs: {error}"))?;
        for entry in entries.flatten() {
            let summary_path = entry.path().join("run.json");
            let Ok(bytes) = fs::read(&summary_path) else {
                continue;
            };
            let Ok(mut summary) = serde_json::from_slice::<AgentRunSummary>(&bytes) else {
                continue;
            };
            if let Some(target_change) = change_name {
                if summary.change_name != target_change {
                    continue;
                }
            }
            if summary.status.is_active() && !live_ids.contains(&summary.run_id) {
                summary.status = AgentRunStatus::Interrupted;
                summary.stop_reason = Some(
                    "This run was interrupted when BeadSpec+ closed. It does not resume automatically."
                        .into(),
                );
                let _ = self.save_summary(&summary);
            }
            runs.push(summary);
        }
        runs.sort_by(|a, b| {
            b.started_at_ms
                .partial_cmp(&a.started_at_ms)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        runs.truncate(MAX_LISTED_RUNS);
        Ok(runs)
    }

    /// Loads a persisted run summary and its bounded event log.
    pub fn get_run_log(
        &self,
        run_id: &str,
        live_ids: &std::collections::HashSet<String>,
    ) -> Result<AgentRunLog, String> {
        let dir = self
            .find_run_dir(run_id)
            .ok_or_else(|| format!("Agent run “{run_id}” was not found."))?;
        let bytes = fs::read(dir.join("run.json"))
            .map_err(|error| format!("Could not read run summary: {error}"))?;
        let mut run: AgentRunSummary = serde_json::from_slice(&bytes)
            .map_err(|error| format!("Saved run summary is damaged: {error}"))?;

        if run.status.is_active() && !live_ids.contains(&run.run_id) {
            run.status = AgentRunStatus::Interrupted;
            run.stop_reason = Some(
                "This run was interrupted when BeadSpec+ closed. It does not resume automatically."
                    .into(),
            );
            let _ = self.save_summary(&run);
        }

        let log_path = dir.join("log.jsonl");
        let mut events = Vec::new();
        let mut truncated = false;
        if log_path.is_file() {
            let size = fs::metadata(&log_path).map(|m| m.len()).unwrap_or(0);
            truncated = size >= MAX_LOG_BYTES;
            let file = fs::File::open(&log_path)
                .map_err(|error| format!("Could not open run log: {error}"))?;
            let reader = BufReader::new(file);
            for line in reader.lines().map_while(Result::ok) {
                if line.trim().is_empty() {
                    continue;
                }
                if let Ok(envelope) = serde_json::from_str::<AgentRunEnvelope>(&line) {
                    events.push(envelope);
                }
            }
        }
        Ok(AgentRunLog {
            run,
            events,
            truncated,
        })
    }
}

pub fn is_safe_run_id(run_id: &str) -> bool {
    !run_id.is_empty()
        && run_id.len() <= 80
        && run_id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

/// Strips ANSI control sequences and redacts emails and common secret token patterns.
pub fn sanitize_text(input: &str) -> String {
    static ANSI_RE: OnceLock<Regex> = OnceLock::new();
    static EMAIL_RE: OnceLock<Regex> = OnceLock::new();
    static SECRET_RE: OnceLock<Regex> = OnceLock::new();

    let ansi = ANSI_RE.get_or_init(|| Regex::new(r"\x1B\[[0-9;?]*[ -/]*[@-~]").unwrap());
    let email = EMAIL_RE
        .get_or_init(|| Regex::new(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}").unwrap());
    let secret = SECRET_RE.get_or_init(|| {
        Regex::new(r"(?i)(?:Bearer\s+[A-Za-z0-9._-]{16,}|(?:sk|ghp|gho|glpat|xoxb|xoxp)-[A-Za-z0-9_-]{12,})").unwrap()
    });

    let stripped = ansi.replace_all(input, "");
    let no_secrets = secret.replace_all(&stripped, "[redacted-secret]");
    let no_emails = email.replace_all(&no_secrets, "[redacted-email]");
    no_emails.into_owned()
}

pub fn sanitize_envelope(envelope: &AgentRunEnvelope) -> AgentRunEnvelope {
    let mut cloned = envelope.clone();
    match &mut cloned.event {
        AgentRunEvent::Message { text, .. } => *text = sanitize_text(text),
        AgentRunEvent::Note { title, body, .. } => {
            *title = sanitize_text(title);
            if let Some(b) = body {
                *b = sanitize_text(b);
            }
        }
        AgentRunEvent::Question {
            prompt,
            why,
            answered,
            ..
        } => {
            *prompt = sanitize_text(prompt);
            if let Some(w) = why {
                *w = sanitize_text(w);
            }
            if let Some(a) = answered {
                *a = sanitize_text(a);
            }
        }
        AgentRunEvent::Decision { title, why, .. } => {
            *title = sanitize_text(title);
            if let Some(w) = why {
                *w = sanitize_text(w);
            }
        }
        AgentRunEvent::Draft { summary, files, .. } => {
            *summary = sanitize_text(summary);
            for file in files {
                file.content = sanitize_text(&file.content);
            }
        }
        AgentRunEvent::ToolRequest { reason, .. } => *reason = sanitize_text(reason),
        AgentRunEvent::Warning { message, .. } | AgentRunEvent::Failed { message, .. } => {
            *message = sanitize_text(message)
        }
        AgentRunEvent::Completed { summary, .. } => *summary = sanitize_text(summary),
        AgentRunEvent::Stopped { reason, .. } => *reason = sanitize_text(reason),
        AgentRunEvent::Started { .. } | AgentRunEvent::Usage { .. } => {}
    }
    cloned
}

fn ensure_private_dir(path: &Path) -> Result<(), String> {
    fs::create_dir_all(path)
        .map_err(|error| format!("Could not create agent runs folder: {error}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o700));
    }
    Ok(())
}

fn write_private_file(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut options = OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options
        .open(path)
        .map_err(|error| format!("Could not open {}: {error}", path.display()))?;
    file.write_all(bytes)
        .map_err(|error| format!("Could not write {}: {error}", path.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn open_private_append(path: &Path) -> Result<fs::File, String> {
    let mut options = OpenOptions::new();
    options.create(true).append(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let file = options
        .open(path)
        .map_err(|error| format!("Could not open run log: {error}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
    Ok(file)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent_runs::protocol::{AgentDriverKind, AgentRunMode, PermissionMode, RunLimits};
    use std::collections::HashSet;

    #[test]
    fn sanitizes_ansi_emails_and_tokens() {
        let raw = "\x1B[31mError\x1B[0m for user@example.com with Bearer abcdefghijklmnopqrstuvwxyz1234 and sk-1234567890abcdef";
        let clean = sanitize_text(raw);
        assert!(!clean.contains("\x1B"));
        assert!(!clean.contains("user@example.com"));
        assert!(!clean.contains("sk-1234567890abcdef"));
        assert!(clean.contains("[redacted-email]"));
        assert!(clean.contains("[redacted-secret]"));
    }

    #[test]
    fn persists_with_private_permissions_and_marks_stale_runs_interrupted() {
        let dir = tempfile::tempdir().unwrap();
        let store = RunStore::new(dir.path().to_path_buf());
        let summary = AgentRunSummary {
            run_id: "run-test-1".into(),
            project_path: "/projects/harbor".into(),
            change_name: "cancel-berth".into(),
            worktree_path: None,
            driver: AgentDriverKind::Fake,
            mode: AgentRunMode::Explore,
            permission_mode: PermissionMode::PlanOnly,
            limits: RunLimits::defaults_for(AgentRunMode::Explore),
            status: AgentRunStatus::Running,
            started_at_ms: 1_000.0,
            ended_at_ms: None,
            turns: 1,
            input_tokens: 100,
            output_tokens: 40,
            cost_usd_estimate: 0.01,
            pending_requests: 0,
            last_message: Some("Working".into()),
            stop_reason: None,
        };
        store.save_summary(&summary).unwrap();
        store
            .append_event(
                "/projects/harbor",
                &AgentRunEnvelope {
                    run_id: "run-test-1".into(),
                    seq: 1,
                    event: AgentRunEvent::Message {
                        id: "m1".into(),
                        role: "assistant".into(),
                        text: "Contact secret@example.com".into(),
                        streaming: false,
                        ts_ms: 1_001.0,
                    },
                },
            )
            .unwrap();

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let run_dir = store.run_dir("/projects/harbor", "run-test-1");
            let mode_run = fs::metadata(run_dir.join("run.json"))
                .unwrap()
                .permissions()
                .mode()
                & 0o777;
            let mode_log = fs::metadata(run_dir.join("log.jsonl"))
                .unwrap()
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode_run, 0o600);
            assert_eq!(mode_log, 0o600);
        }

        // With empty live_ids, stale Running run becomes Interrupted.
        let loaded = store.get_run_log("run-test-1", &HashSet::new()).unwrap();
        assert_eq!(loaded.run.status, AgentRunStatus::Interrupted);
        assert_eq!(loaded.events.len(), 1);
        match &loaded.events[0].event {
            AgentRunEvent::Message { text, .. } => {
                assert_eq!(text, "Contact [redacted-email]");
            }
            other => panic!("unexpected event {other:?}"),
        }
    }
}

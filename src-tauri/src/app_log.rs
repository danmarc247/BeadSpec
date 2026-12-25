//! Rotating application log file and sanitized diagnostics report.
//!
//! Writes bounded log files (`beadspec.log` and `beadspec.log.1`, up to 1 MiB each)
//! inside the app data directory with `0o600` permissions on Unix. Home directory paths,
//! usernames, and credential/token patterns are redacted before writing and again when
//! building a diagnostics report.

use chrono::Utc;
use regex::Regex;
use std::io::Write;
use std::panic::PanicHookInfo;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tauri::Manager;
use tauri_plugin_opener::OpenerExt;

const LOG_FOLDER: &str = "logs";
const LOG_FILE: &str = "beadspec.log";
const PREV_LOG_FILE: &str = "beadspec.log.1";
const MAX_FILE_BYTES: u64 = 1024 * 1024;
const MAX_LINE_BYTES: usize = 8 * 1024;
const DEFAULT_REPORT_LINES: usize = 200;

/// Sanitized diagnostics snapshot returned to the Settings UI.
/// Never includes personal filesystem paths or authentication tokens.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct DiagnosticsReport {
    pub app_version: String,
    pub os: String,
    pub arch: String,
    pub log_lines: Vec<String>,
}

struct LoggerState {
    log: Option<RotatingLog>,
}

static LOGGER: OnceLock<Mutex<LoggerState>> = OnceLock::new();

fn state() -> &'static Mutex<LoggerState> {
    LOGGER.get_or_init(|| Mutex::new(LoggerState { log: None }))
}

struct RotatingLog {
    dir: PathBuf,
    max_bytes: u64,
}

impl RotatingLog {
    fn new(dir: PathBuf, max_bytes: u64) -> Self {
        Self { dir, max_bytes }
    }

    fn current_path(&self) -> PathBuf {
        self.dir.join(LOG_FILE)
    }

    fn prev_path(&self) -> PathBuf {
        self.dir.join(PREV_LOG_FILE)
    }

    fn ensure_dir(&self) -> std::io::Result<()> {
        std::fs::create_dir_all(&self.dir)?;
        set_private_dir(&self.dir);
        Ok(())
    }

    fn append_line(&self, line: &str) -> std::io::Result<()> {
        self.ensure_dir()?;
        let current = self.current_path();
        let entry_len = line.len() as u64 + 1;
        let current_len = std::fs::metadata(&current).map(|m| m.len()).unwrap_or(0);
        if current_len > 0 && current_len.saturating_add(entry_len) > self.max_bytes {
            let prev = self.prev_path();
            let _ = std::fs::remove_file(&prev);
            let _ = std::fs::rename(&current, &prev);
            set_private_file(&prev);
        }
        let mut file = open_append_private(&current)?;
        file.write_all(line.as_bytes())?;
        file.write_all(b"\n")?;
        Ok(())
    }

    fn recent_lines(&self, limit: usize) -> Vec<String> {
        let mut lines = Vec::new();
        for path in [self.prev_path(), self.current_path()] {
            if let Ok(bytes) = std::fs::read(path) {
                let text = String::from_utf8_lossy(&bytes);
                for line in text.lines() {
                    if !line.trim().is_empty() {
                        lines.push(sanitize(line));
                    }
                }
            }
        }
        if lines.len() > limit {
            lines.drain(..lines.len() - limit);
        }
        lines
    }
}

#[cfg(unix)]
fn set_private_dir(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o700));
}

#[cfg(not(unix))]
fn set_private_dir(_path: &Path) {}

#[cfg(unix)]
fn set_private_file(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
}

#[cfg(not(unix))]
fn set_private_file(_path: &Path) {}

#[cfg(unix)]
fn open_append_private(path: &Path) -> std::io::Result<std::fs::File> {
    use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
    let file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .mode(0o600)
        .open(path)?;
    let _ = file.set_permissions(std::fs::Permissions::from_mode(0o600));
    Ok(file)
}

#[cfg(not(unix))]
fn open_append_private(path: &Path) -> std::io::Result<std::fs::File> {
    std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
}

struct Sanitizer {
    unix_home: Regex,
    win_home_backslash: Regex,
    win_home_slash: Regex,
    wsl_home: Regex,
    url_creds: Regex,
    auth_header: Regex,
    known_tokens: Regex,
    jwt: Regex,
    kv_secret: Regex,
}

fn sanitizer() -> &'static Sanitizer {
    static SANITIZER: OnceLock<Sanitizer> = OnceLock::new();
    SANITIZER.get_or_init(|| Sanitizer {
        unix_home: Regex::new(r#"/(home|Users)/[^/\s"'`<>:;,)\[\]\\]+"#).unwrap(),
        win_home_backslash: Regex::new(r#"(?i)([A-Za-z]:\\Users)\\[^\\\s"'`<>:;,)\[\]]+"#).unwrap(),
        win_home_slash: Regex::new(r#"(?i)([A-Za-z]:/Users)/[^/\s"'`<>:;,)\[\]\\]+"#).unwrap(),
        wsl_home: Regex::new(r#"(?i)(\\home)\\[^\\\s"'`<>:;,)\[\]]+"#).unwrap(),
        url_creds: Regex::new(r#"(?i)(https?://|ssh://)([^\s/@"'`<>]+:[^\s/@"'`<>]+)@"#).unwrap(),
        auth_header: Regex::new(r#"(?i)\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}"#).unwrap(),
        known_tokens: Regex::new(
            r"\b(?:gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,}|lin_api_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16})\b",
        )
        .unwrap(),
        jwt: Regex::new(r"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b")
            .unwrap(),
        kv_secret: Regex::new(
            r#"(?i)((?:[A-Za-z0-9_-]*[_-])?(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|bearer[_-]?token|client[_-]?secret|private[_-]?key|password|passwd|secret|token)["']?\s*[:=]\s*)(?:"[^"\r\n]+"|'[^'\r\n]+'|[^\s&;,\]}"']+)"#,
        )
        .unwrap(),
    })
}

/// Remove home directory paths, usernames, and tokens from `text`.
pub fn sanitize(text: &str) -> String {
    let home = crate::paths::home_dir();
    sanitize_with_home(text, home.as_deref())
}

fn sanitize_with_home(text: &str, home: Option<&Path>) -> String {
    let mut out = text.to_owned();
    if let Some(home) = home {
        let raw = home.to_string_lossy();
        let trimmed = raw.trim_end_matches(['/', '\\']);
        if !trimmed.is_empty() && trimmed.len() > 1 {
            out = out.replace(trimmed, "~");
            if trimmed.contains('\\') {
                let forward = trimmed.replace('\\', "/");
                out = out.replace(&forward, "~");
            }
        }
    }
    let rules = sanitizer();
    out = rules
        .url_creds
        .replace_all(&out, "${1}[REDACTED]@")
        .into_owned();
    out = rules
        .auth_header
        .replace_all(&out, "${1} [REDACTED]")
        .into_owned();
    out = rules
        .known_tokens
        .replace_all(&out, "[REDACTED]")
        .into_owned();
    out = rules.jwt.replace_all(&out, "[REDACTED]").into_owned();
    out = rules
        .kv_secret
        .replace_all(&out, "${1}[REDACTED]")
        .into_owned();
    out = rules
        .unix_home
        .replace_all(&out, "/${1}/[REDACTED]")
        .into_owned();
    out = rules
        .win_home_backslash
        .replace_all(&out, "${1}\\[REDACTED]")
        .into_owned();
    out = rules
        .win_home_slash
        .replace_all(&out, "${1}/[REDACTED]")
        .into_owned();
    out = rules
        .wsl_home
        .replace_all(&out, "${1}\\[REDACTED]")
        .into_owned();
    out
}

fn format_line(level: &str, message: &str) -> String {
    let clean = sanitize(message)
        .replace(['\r', '\n'], " ")
        .trim()
        .to_owned();
    let bounded = if clean.len() > MAX_LINE_BYTES {
        let mut end = MAX_LINE_BYTES;
        while !clean.is_char_boundary(end) {
            end -= 1;
        }
        format!("{}...[truncated]", &clean[..end])
    } else {
        clean
    };
    format!("{} [{level}] {bounded}", Utc::now().to_rfc3339())
}

fn record(level: &str, message: &str, to_stderr: bool) {
    let line = format_line(level, message);
    if to_stderr {
        eprintln!("{line}");
    }
    let guard = state().lock().unwrap_or_else(|e| e.into_inner());
    if let Some(log) = &guard.log {
        let _ = log.append_line(&line);
    }
}

/// Configure the rotating log file under `data_dir/logs` and install the panic hook.
pub fn init(data_dir: Option<&Path>) {
    if let Some(dir) = data_dir {
        let log = RotatingLog::new(dir.join(LOG_FOLDER), MAX_FILE_BYTES);
        let _ = log.ensure_dir();
        let mut guard = state().lock().unwrap_or_else(|e| e.into_inner());
        guard.log = Some(log);
    }
    install_panic_hook();
}

/// Install a process-wide panic hook that writes sanitized panic details to the log file
/// before chaining to the previous hook.
pub fn install_panic_hook() {
    static INSTALLED: OnceLock<()> = OnceLock::new();
    INSTALLED.get_or_init(|| {
        let previous = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |info| {
            let summary = format_panic_info(info);
            record("PANIC", &summary, false);
            previous(info);
        }));
    });
}

fn format_panic_info(info: &PanicHookInfo<'_>) -> String {
    let payload = if let Some(s) = info.payload().downcast_ref::<&str>() {
        *s
    } else if let Some(s) = info.payload().downcast_ref::<String>() {
        s.as_str()
    } else {
        "non-string panic payload"
    };
    let location = info
        .location()
        .map(|loc| format!(" at {}:{}:{}", loc.file(), loc.line(), loc.column()))
        .unwrap_or_default();
    format!("panic{location}: {payload}")
}

pub fn info(message: &str) {
    record("INFO", message, true);
}

pub fn warn(message: &str) {
    record("WARN", message, true);
}

pub fn error(message: &str) {
    record("ERROR", message, true);
}

fn configured_log_dir() -> Option<PathBuf> {
    let guard = state().lock().unwrap_or_else(|e| e.into_inner());
    guard.log.as_ref().map(|log| log.dir.clone())
}

fn build_report(log: Option<&RotatingLog>) -> DiagnosticsReport {
    DiagnosticsReport {
        app_version: env!("CARGO_PKG_VERSION").to_owned(),
        os: std::env::consts::OS.to_owned(),
        arch: std::env::consts::ARCH.to_owned(),
        log_lines: log
            .map(|log| log.recent_lines(DEFAULT_REPORT_LINES))
            .unwrap_or_default(),
    }
}

/// Return app version, OS/arch, and recent sanitized log lines without tokens or personal paths.
#[tauri::command]
pub async fn get_diagnostics_report(app: tauri::AppHandle) -> Result<DiagnosticsReport, String> {
    let dir =
        configured_log_dir().or_else(|| app.path().app_data_dir().ok().map(|d| d.join(LOG_FOLDER)));
    tokio::task::spawn_blocking(move || {
        let log = dir.map(|d| RotatingLog::new(d, MAX_FILE_BYTES));
        build_report(log.as_ref())
    })
    .await
    .map_err(|e| format!("Failed to read diagnostics report: {e}"))
}

/// Open the folder containing rotating BeadSpec+ log files in the system file manager.
#[tauri::command]
pub async fn open_log_folder(app: tauri::AppHandle) -> Result<(), String> {
    let dir = configured_log_dir()
        .or_else(|| app.path().app_data_dir().ok().map(|d| d.join(LOG_FOLDER)))
        .ok_or_else(|| "Log folder is unavailable.".to_owned())?;
    let log = RotatingLog::new(dir.clone(), MAX_FILE_BYTES);
    log.ensure_dir()
        .map_err(|error| format!("Cannot create log folder: {error}"))?;
    app.opener()
        .open_path(dir.to_string_lossy().as_ref(), None::<&str>)
        .map_err(|error| format!("Cannot open log folder: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_home_paths_and_tokens() {
        let home = Path::new("/home/alice");
        let raw = concat!(
            "Failed reading /home/alice/code/secret.txt and /Users/bob/app ",
            "and C:\\Users\\carol\\AppData and C:/Users/dave/proj ",
            "and \\\\wsl.localhost\\Ubuntu\\home\\eve\\work ",
            "with Authorization: Bearer supersecrettoken123 ",
            "Basic dXNlcjpwYXNzMTIz ",
            "https://alice:hunter2@git.example.com/repo ",
            "ghp_1234567890abcdef1234567890abcdef1234 ",
            "glpat-abcdef1234567890abcd ",
            "lin_api_1234567890abcdef1234567890 ",
            "xoxb-1234567890-abcdefghij ",
            "sk-1234567890abcdefghijklmnop ",
            "AKIA1234567890ABCDEF ",
            "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturevalue123 ",
            "GH_TOKEN=my_real_secret api_key=\"another-secret\" password=letmein"
        );
        let clean = sanitize_with_home(raw, Some(home));
        for forbidden in [
            "alice",
            "bob",
            "carol",
            "dave",
            "eve",
            "supersecrettoken123",
            "dXNlcjpwYXNzMTIz",
            "hunter2",
            "ghp_1234567890",
            "glpat-abcdef",
            "lin_api_123456",
            "xoxb-123456",
            "sk-1234567890",
            "AKIA123456",
            "eyJhbGciOiJIUzI1NiJ9",
            "my_real_secret",
            "another-secret",
            "letmein",
        ] {
            assert!(!clean.contains(forbidden), "leaked {forbidden} in: {clean}");
        }
        assert!(clean.contains("~/code/secret.txt"), "{clean}");
        assert!(clean.contains("/Users/[REDACTED]/app"), "{clean}");
        assert!(clean.contains("C:\\Users\\[REDACTED]\\AppData"), "{clean}");
        assert!(clean.contains("C:/Users/[REDACTED]/proj"), "{clean}");
        assert!(clean.contains("Bearer [REDACTED]"), "{clean}");
        assert!(
            clean.contains("https://[REDACTED]@git.example.com/repo"),
            "{clean}"
        );
    }

    #[test]
    fn rotates_bounded_files_and_returns_recent_sanitized_lines() {
        let dir = tempfile::tempdir().unwrap();
        let log = RotatingLog::new(dir.path().join("logs"), 120);
        for i in 0..20 {
            log.append_line(&format!("line-{i:02} payload-padding-0123456789"))
                .unwrap();
        }
        assert!(log.current_path().is_file());
        assert!(log.prev_path().is_file());
        assert!(std::fs::metadata(log.current_path()).unwrap().len() <= 120);
        assert!(std::fs::metadata(log.prev_path()).unwrap().len() <= 120);

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let file_mode = std::fs::metadata(log.current_path())
                .unwrap()
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(file_mode, 0o600);
            let dir_mode = std::fs::metadata(&log.dir).unwrap().permissions().mode() & 0o777;
            assert_eq!(dir_mode, 0o700);
        }

        // Defensively sanitizes even if an external write placed a path or token in the log.
        log.append_line("raw /Users/alice/file token=topsecret")
            .unwrap();
        let report = build_report(Some(&log));
        assert_eq!(report.app_version, env!("CARGO_PKG_VERSION"));
        assert_eq!(report.os, std::env::consts::OS);
        assert_eq!(report.arch, std::env::consts::ARCH);
        let last = report.log_lines.last().unwrap();
        assert!(!last.contains("alice"), "{last}");
        assert!(!last.contains("topsecret"), "{last}");
        assert!(last.contains("token=[REDACTED]"), "{last}");
    }

    #[test]
    fn recent_lines_respects_limit_and_chronological_order() {
        let dir = tempfile::tempdir().unwrap();
        let log = RotatingLog::new(dir.path().join("logs"), 80);
        for i in 1..=10 {
            log.append_line(&format!("entry-{i:02} 0123456789abcdef"))
                .unwrap();
        }
        let recent = log.recent_lines(3);
        assert_eq!(recent.len(), 3);
        assert!(recent[0].starts_with("entry-08"), "{recent:?}");
        assert!(recent[1].starts_with("entry-09"), "{recent:?}");
        assert!(recent[2].starts_with("entry-10"), "{recent:?}");
    }
}

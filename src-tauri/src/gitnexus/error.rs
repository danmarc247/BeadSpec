//! One error type for every GitNexus call, so the UI can offer the right fix.

#[derive(Debug, Clone, Copy, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum GitnexusErrorKind {
    NotInstalled,
    NotARepository,
    NotIndexed,
    /// An index exists but cannot be read; only a forced rebuild repairs it.
    Unreadable,
    /// GitNexus runs on this computer only, not on an SSH host.
    Remote,
    /// The symbol or flow is not in the index.
    NotFound,
    /// This project is already being indexed.
    Busy,
    Timeout,
    /// This GitNexus lacks a command or option BeadSpec uses.
    Unsupported,
    /// Indexing needed more memory than there is.
    OutOfMemory,
    Other,
}

#[derive(
    Debug,
    Clone,
    serde::Serialize,
    serde::Deserialize,
    specta::Type,
    PartialEq,
    Eq,
    thiserror::Error,
)]
#[error("{message}")]
pub struct GitnexusError {
    pub kind: GitnexusErrorKind,
    pub message: String,
}

/// The first version with `analyze --index-only`, which leaves the user's own files alone.
pub const MIN_VERSION: &str = "1.6.5";

/// Longest raw CLI text shown to the user.
const MAX_MESSAGE_CHARS: usize = 300;

impl GitnexusError {
    pub fn new(kind: GitnexusErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
        }
    }

    pub fn other(message: impl Into<String>) -> Self {
        Self::new(GitnexusErrorKind::Other, message)
    }

    pub fn not_installed() -> Self {
        Self::new(
            GitnexusErrorKind::NotInstalled,
            "GitNexus is not installed.",
        )
    }

    pub fn not_indexed() -> Self {
        Self::new(
            GitnexusErrorKind::NotIndexed,
            "This project has no GitNexus index.",
        )
    }

    pub fn unreadable() -> Self {
        Self::new(
            GitnexusErrorKind::Unreadable,
            "The GitNexus index cannot be read. Rebuild it to continue.",
        )
    }

    /// Classify what a failed command printed: the `error` field of its JSON,
    /// or its stderr when it printed no JSON.
    pub fn from_cli(text: &str) -> Self {
        let lower = text.to_ascii_lowercase();
        let has = |needles: &[&str]| needles.iter().any(|needle| lower.contains(needle));
        if has(&[
            "ladybugdb unavailable",
            "ladybugdb not ready",
            "ladybugdb not found at",
            "shadow pages",
            "corrupted wal",
            "wal corruption",
            "invalid wal record",
            "database file with a different version",
        ]) {
            return Self::unreadable();
        }
        if has(&["no indexed repositories", "not-indexed"])
            || (has(&["repository \""]) && has(&["not found. available"]))
        {
            return Self::not_indexed();
        }
        if has(&["' not found"]) {
            return Self::new(GitnexusErrorKind::NotFound, readable_message(text));
        }
        if has(&["env: node:", "env: 'node'", "env: ‘node’"]) {
            return Self::other("GitNexus needs Node.js, which was not found on your PATH.");
        }
        if has(&["unknown option", "unknown command"]) {
            return Self::new(
                GitnexusErrorKind::Unsupported,
                format!(
                    "This GitNexus version does not accept a command BeadSpec uses ({}). BeadSpec needs GitNexus {MIN_VERSION} or newer.",
                    readable_message(text)
                ),
            );
        }
        if has(&["heap out of memory", "array buffer allocation failed"]) {
            return Self::new(
                GitnexusErrorKind::OutOfMemory,
                "GitNexus ran out of memory.",
            );
        }
        if has(&["enospc", "no space left on device"]) {
            return Self::other("There is not enough free disk space.");
        }
        let message = readable_message(text);
        Self::other(if message.is_empty() {
            "GitNexus failed without an error message.".to_string()
        } else {
            message
        })
    }
}

/// Drop the banner, log lines and stack trace that surround the real message.
fn readable_message(text: &str) -> String {
    let text = strip_ansi(text);
    let lines: Vec<&str> = text
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !is_noise(line))
        .collect();
    let error_line = lines.iter().find_map(|line| {
        line.strip_prefix("Error: ")
            .or(line.strip_prefix("error: "))
    });
    let message = error_line.map_or_else(|| lines.join(" "), ToOwned::to_owned);
    if message.chars().count() > MAX_MESSAGE_CHARS {
        let cut: String = message.chars().take(MAX_MESSAGE_CHARS).collect();
        return format!("{cut}…");
    }
    message
}

fn is_noise(line: &str) -> bool {
    let banner = line.starts_with("GitNexus ") && line.ends_with(')') && !line.contains(':');
    banner
        || line.starts_with("{\"level\":")
        || line.starts_with("at ")
        || line.starts_with("file://")
        || line.starts_with("Node.js v")
        || line.chars().all(|c| c == '^')
}

/// Remove terminal control sequences such as `ESC [2K`.
fn strip_ansi(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\u{1b}' {
            out.push(c);
        } else if chars.next_if_eq(&'[').is_some() {
            for c in chars.by_ref() {
                if ('@'..='~').contains(&c) {
                    break;
                }
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recorded_failures_get_the_right_kind() {
        use GitnexusErrorKind::*;
        let cases = [
            (
                include_str!("../../tests/fixtures/gitnexus/stderr-no-index.txt"),
                NotIndexed,
            ),
            (
                include_str!("../../tests/fixtures/gitnexus/stderr-other-repo.txt"),
                NotIndexed,
            ),
            (
                include_str!("../../tests/fixtures/gitnexus/stderr-shadow-pages-broken.txt"),
                Unreadable,
            ),
            (
                include_str!("../../tests/fixtures/gitnexus/stderr-unknown-option-impact.txt"),
                Unsupported,
            ),
            (
                "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory",
                OutOfMemory,
            ),
            ("Error: ENOSPC: no space left on device, write", Other),
            ("Target 'NoSuchSymbolXYZ' not found", NotFound),
            ("Symbol 'NoSuchSymbolXYZ' not found", NotFound),
            ("env: node: No such file or directory", Other),
            ("", Other),
        ];
        for (text, kind) in cases {
            assert_eq!(GitnexusError::from_cli(text).kind, kind, "{text}");
        }
    }

    #[test]
    fn messages_leave_out_banner_logs_and_stack() {
        let stderr = "\u{1b}[2K\n  GitNexus Context (1.6.12)\n{\"level\":50,\"msg\":\"x\"}\nfile:///a.js:1\n    ^\nError: Disk is full\n    at open (file:///a.js:1:2)\n\nNode.js v26.15.1\n";
        assert_eq!(GitnexusError::from_cli(stderr).message, "Disk is full");
        let unknown = GitnexusError::from_cli("error: unknown option '--target'\n").message;
        assert!(
            unknown.contains("unknown option '--target'"),
            "keeps the option name: {unknown}"
        );
    }

    #[test]
    fn long_messages_are_cut_on_a_character_boundary() {
        let message = GitnexusError::from_cli(&"é".repeat(1000)).message;
        assert_eq!(message.chars().count(), MAX_MESSAGE_CHARS + 1);
    }
}

//! One error type for every CASS call, so the UI can offer the right next step.
use serde_json::Value;

#[derive(Debug, Clone, Copy, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CassErrorKind {
    NotInstalled,
    /// CASS has not read any session yet.
    NoIndex,
    /// CASS or BeadSpec+ is building the index.
    Busy,
    Timeout,
    /// This CASS lacks an option BeadSpec+ uses, or answers in an unknown form.
    Unsupported,
    /// The index has to be repaired or built again.
    Maintenance,
    /// The search text cannot be used.
    Query,
    /// The session is no longer there.
    NotFound,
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
pub struct CassError {
    pub kind: CassErrorKind,
    pub message: String,
    /// What CASS itself recommends.
    pub hint: Option<String>,
}

const MAX_CHARS: usize = 300;

impl CassError {
    pub fn new(kind: CassErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
            hint: None,
        }
    }

    pub fn other(message: impl Into<String>) -> Self {
        Self::new(CassErrorKind::Other, message)
    }

    pub fn not_installed() -> Self {
        Self::new(
            CassErrorKind::NotInstalled,
            "CASS was not found where this project is.",
        )
    }

    pub fn unknown_answer() -> Self {
        Self::new(
            CassErrorKind::Unsupported,
            "CASS answered in a form that BeadSpec+ cannot read.",
        )
    }

    /// Read what a failed call printed. CASS documents one JSON object with `error` on stderr.
    /// The kind in it is more exact than the exit code, so it is looked at first.
    pub(super) fn from_cli(stdout: &str, stderr: &str, code: Option<i32>) -> Self {
        let envelope = [stderr, stdout].into_iter().find_map(envelope);
        let text = |name: &str| {
            let value = envelope.as_ref()?.get(name)?.as_str()?;
            Some(shorten(value)).filter(|text| !text.is_empty())
        };
        let kind = text("kind");
        let message = text("message").or_else(|| last_line(stderr));
        let kind = kind_of(kind.as_deref(), message.as_deref(), code);
        Self {
            kind,
            message: message.unwrap_or_else(|| "CASS failed without an error message.".into()),
            hint: text("hint"),
        }
    }
}

fn kind_of(kind: Option<&str>, message: Option<&str>, code: Option<i32>) -> CassErrorKind {
    let by_name = match kind.unwrap_or_default().replace('_', "-").as_str() {
        "missing-index" | "missing-db" => Some(CassErrorKind::NoIndex),
        "lock-busy" => Some(CassErrorKind::Busy),
        "timeout" => Some(CassErrorKind::Timeout),
        "maintenance-required" => Some(CassErrorKind::Maintenance),
        "not-found" => Some(CassErrorKind::NotFound),
        _ => None,
    };
    if let Some(kind) = by_name {
        return kind;
    }
    match code {
        // Every option comes from BeadSpec+, so a refused one means another version of CASS.
        Some(2) => {
            let message = message.unwrap_or_default().to_ascii_lowercase();
            let is_option = message.contains("--")
                || message.contains("argument")
                || message.contains("subcommand");
            if is_option {
                CassErrorKind::Unsupported
            } else {
                CassErrorKind::Query
            }
        }
        Some(3) => CassErrorKind::NoIndex,
        Some(5) => CassErrorKind::Maintenance,
        Some(7) => CassErrorKind::Busy,
        Some(6 | 13) => CassErrorKind::NotFound,
        _ => CassErrorKind::Other,
    }
}

/// The `error` object in an output that can have log lines around it.
fn envelope(output: &str) -> Option<Value> {
    let error = |text: &str| {
        let mut value: Value = serde_json::from_str(text.trim()).ok()?;
        Some(value.get_mut("error")?.take()).filter(Value::is_object)
    };
    error(output)
        .or_else(|| output.lines().find_map(error))
        .or_else(|| error(output.get(output.find('{')?..=output.rfind('}')?)?))
}

fn last_line(output: &str) -> Option<String> {
    let mut lines = output
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty());
    let named = lines
        .clone()
        .find_map(|line| line.strip_prefix("error: ").map(str::trim));
    named.or_else(|| lines.next_back()).map(shorten)
}

pub(super) fn shorten(text: &str) -> String {
    let text = text.trim();
    if text.chars().count() <= MAX_CHARS {
        return text.to_owned();
    }
    let cut: String = text.chars().take(MAX_CHARS).collect();
    format!("{cut}…")
}

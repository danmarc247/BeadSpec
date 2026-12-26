//! Unified external-tool runtime: environment target normalization (Local / WSL / SSH),
//! per-binary capability & flag probing cache, and resilient JSON/text output normalization.
//!
//! External CLIs (`bd`, `openspec`, `gc`, `gitnexus`, `ruflo`, `cass`) ship frequent minor
//! releases that rename flags or mix warning banners onto stdout. Routing target parsing,
//! capability detection, and structured error mapping through this module keeps each tool
//! integration small and resilient without adding new `Command::new` spawn sites.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, RwLock};
use std::time::{Duration, Instant};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

/// Normalized execution target derived from any BeadSpec project or workspace address.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ToolTarget {
    Local { root: PathBuf },
    Wsl { distro: String, linux_path: String },
    Ssh { host: String, remote_path: String },
}

impl ToolTarget {
    /// Parse a local filesystem path, WSL UNC / `wsl://` path, or `ssh://host/path` address.
    pub fn from_address(address: &str) -> Self {
        let trimmed = address.trim();
        if let Some(rest) = trimmed.strip_prefix("ssh://") {
            let mut parts = rest.splitn(2, '/');
            let host = parts.next().unwrap_or_default().to_string();
            let remote = parts
                .next()
                .map(|p| format!("/{}", p.trim_start_matches('/')))
                .unwrap_or_else(|| "/".to_string());
            return Self::Ssh {
                host,
                remote_path: remote,
            };
        }
        if let Some(rest) = trimmed.strip_prefix("wsl://") {
            let mut parts = rest.splitn(2, '/');
            let distro = parts.next().unwrap_or_default().to_string();
            let linux_path = parts
                .next()
                .map(|p| format!("/{}", p.trim_start_matches('/')))
                .unwrap_or_else(|| "/".to_string());
            return Self::Wsl { distro, linux_path };
        }
        if let Some((distro, linux_path)) = parse_wsl_unc(trimmed) {
            return Self::Wsl { distro, linux_path };
        }
        Self::Local {
            root: PathBuf::from(trimmed),
        }
    }

    /// Stable cache key distinguishing local, WSL distro, and SSH host environments.
    pub fn environment_key(&self) -> String {
        match self {
            Self::Local { .. } => "local".to_string(),
            Self::Wsl { distro, .. } => format!("wsl:{distro}"),
            Self::Ssh { host, .. } => format!("ssh:{host}"),
        }
    }

    pub fn is_remote(&self) -> bool {
        !matches!(self, Self::Local { .. })
    }

    pub fn local_path(&self) -> Option<&Path> {
        match self {
            Self::Local { root } => Some(root.as_path()),
            _ => None,
        }
    }
}

fn parse_wsl_unc(raw: &str) -> Option<(String, String)> {
    let normalized = raw.replace('/', "\\");
    let rest = normalized
        .strip_prefix(r"\\?\UNC\wsl.localhost\")
        .or_else(|| normalized.strip_prefix(r"\\?\UNC\wsl$\"))
        .or_else(|| normalized.strip_prefix(r"\\wsl.localhost\"))
        .or_else(|| normalized.strip_prefix(r"\\wsl$\"))?;
    let mut parts = rest.splitn(2, '\\');
    let distro = parts.next()?.trim();
    if distro.is_empty() {
        return None;
    }
    let tail = parts.next().unwrap_or_default().replace('\\', "/");
    let linux_path = if tail.is_empty() {
        "/".to_string()
    } else {
        format!("/{}", tail.trim_start_matches('/'))
    };
    Some((distro.to_string(), linux_path))
}

/// Probed version and supported flags/subcommands for a single CLI binary in one environment.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ToolCapabilities {
    pub tool_id: String,
    pub binary_key: String,
    pub version: Option<String>,
    pub supported_flags: HashSet<String>,
    pub supported_subcommands: HashSet<String>,
}

impl ToolCapabilities {
    /// Extract `--long-flag` tokens and listed subcommands from `--help` text.
    pub fn from_help_text(
        tool_id: impl Into<String>,
        binary_key: impl Into<String>,
        version: Option<String>,
        help_text: &str,
    ) -> Self {
        let mut supported_flags = HashSet::new();
        let mut supported_subcommands = HashSet::new();

        for token in help_text
            .split(|c: char| c.is_whitespace() || matches!(c, ',' | '[' | ']' | '(' | ')' | '|'))
        {
            if let Some(flag_body) = token.strip_prefix("--") {
                let flag_name = flag_body.split('=').next().unwrap_or_default();
                if !flag_name.is_empty()
                    && flag_name
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
                {
                    supported_flags.insert(format!("--{flag_name}"));
                }
            }
        }

        let mut in_commands_section = false;
        for line in help_text.lines() {
            let trimmed = line.trim();
            let lower = trimmed.to_ascii_lowercase();
            if lower.starts_with("commands:")
                || lower.starts_with("available commands:")
                || lower.starts_with("subcommands:")
            {
                in_commands_section = true;
                continue;
            }
            if trimmed.is_empty()
                || (!line.starts_with(' ') && !line.starts_with('\t') && trimmed.ends_with(':'))
            {
                if !trimmed.is_empty() {
                    in_commands_section = false;
                }
                continue;
            }
            if in_commands_section {
                if let Some(cmd) = trimmed.split_whitespace().next() {
                    if cmd
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
                    {
                        supported_subcommands.insert(cmd.to_string());
                    }
                }
            }
        }

        Self {
            tool_id: tool_id.into(),
            binary_key: binary_key.into(),
            version,
            supported_flags,
            supported_subcommands,
        }
    }

    pub fn supports_flag(&self, flag: &str) -> bool {
        self.supported_flags.contains(flag)
    }

    pub fn supports_subcommand(&self, subcommand: &str) -> bool {
        self.supported_subcommands.contains(subcommand)
    }
}

#[derive(Debug, Clone)]
struct CachedEntry {
    capabilities: ToolCapabilities,
    recorded_at: Instant,
}

/// Thread-safe, TTL-bounded cache for probed CLI capabilities across environments.
pub struct CapabilityCache {
    ttl: Duration,
    entries: RwLock<HashMap<String, CachedEntry>>,
}

impl CapabilityCache {
    pub fn new(ttl: Duration) -> Self {
        Self {
            ttl,
            entries: RwLock::new(HashMap::new()),
        }
    }

    fn key(env_key: &str, tool_id: &str, binary_key: &str) -> String {
        format!("{env_key}|{tool_id}|{binary_key}")
    }

    pub fn get(&self, env_key: &str, tool_id: &str, binary_key: &str) -> Option<ToolCapabilities> {
        let key = Self::key(env_key, tool_id, binary_key);
        let guard = self.entries.read().ok()?;
        let entry = guard.get(&key)?;
        if entry.recorded_at.elapsed() <= self.ttl {
            Some(entry.capabilities.clone())
        } else {
            None
        }
    }

    pub fn put(&self, env_key: &str, capabilities: ToolCapabilities) {
        let key = Self::key(env_key, &capabilities.tool_id, &capabilities.binary_key);
        if let Ok(mut guard) = self.entries.write() {
            guard.insert(
                key,
                CachedEntry {
                    capabilities,
                    recorded_at: Instant::now(),
                },
            );
        }
    }

    pub fn invalidate_environment(&self, env_key: &str) {
        let prefix = format!("{env_key}|");
        if let Ok(mut guard) = self.entries.write() {
            guard.retain(|k, _| !k.starts_with(&prefix));
        }
    }

    pub fn clear(&self) {
        if let Ok(mut guard) = self.entries.write() {
            guard.clear();
        }
    }
}

/// Process-wide capability cache shared across tool probes and runners (10-minute TTL).
pub static GLOBAL_CAPABILITY_CACHE: LazyLock<CapabilityCache> =
    LazyLock::new(|| CapabilityCache::new(Duration::from_secs(600)));

/// Normalized failure classes across all external CLIs so UI error states stay consistent.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ToolError {
    #[error("{tool} is not installed or could not be found in PATH")]
    NotFound { tool: String },
    #[error("{tool} does not support flag `{flag}` in this version")]
    UnsupportedFlag { tool: String, flag: String },
    #[error("{tool} timed out after {seconds}s")]
    TimedOut { tool: String, seconds: u64 },
    #[error("{tool} failed on {target}: {detail}")]
    Transport {
        tool: String,
        target: String,
        detail: String,
    },
    #[error("{tool} exited with status {code}: {stderr}")]
    ExitStatus {
        tool: String,
        code: i32,
        stderr: String,
    },
    #[error("could not parse {tool} output: {detail}")]
    Parse { tool: String, detail: String },
}

/// Classify raw CLI stderr text into a structured `ToolError` when a flag was rejected
/// by an older or newer upstream binary.
pub fn detect_unsupported_flag(tool: &str, stderr: &str) -> Option<ToolError> {
    let lower = stderr.to_ascii_lowercase();
    let looks_like_flag_error = lower.contains("unknown flag")
        || lower.contains("unexpected argument")
        || lower.contains("unrecognized option")
        || lower.contains("unknown option")
        || lower.contains("flag provided but not defined");
    if !looks_like_flag_error {
        return None;
    }
    let flag = stderr
        .split(|c: char| c.is_whitespace() || matches!(c, '\'' | '"' | '`' | ':' | ','))
        .find(|tok| tok.starts_with("--") && tok.len() > 2)
        .unwrap_or("--unknown")
        .to_string();
    Some(ToolError::UnsupportedFlag {
        tool: tool.to_string(),
        flag,
    })
}

/// Resilient JSON parser for CLI stdout that tolerates leading warning banners or trailing logs.
/// Attempts direct deserialization first, then locates the outermost `{...}` or `[...]` payload.
pub fn parse_cli_json<T: DeserializeOwned>(tool: &str, stdout: &str) -> Result<T, ToolError> {
    let trimmed = stdout.trim();
    if let Ok(parsed) = serde_json::from_str::<T>(trimmed) {
        return Ok(parsed);
    }

    for (open, close) in [('{', '}'), ('[', ']')] {
        if let (Some(start), Some(end)) = (trimmed.find(open), trimmed.rfind(close)) {
            if start < end {
                if let Ok(parsed) = serde_json::from_str::<T>(&trimmed[start..=end]) {
                    return Ok(parsed);
                }
            }
        }
    }

    let preview: String = trimmed.chars().take(160).collect();
    Err(ToolError::Parse {
        tool: tool.to_string(),
        detail: format!("no valid JSON payload found (stdout starts with: {preview:?})"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_local_wsl_and_ssh_targets() {
        assert_eq!(
            ToolTarget::from_address("/home/user/repo"),
            ToolTarget::Local {
                root: PathBuf::from("/home/user/repo")
            }
        );
        assert_eq!(
            ToolTarget::from_address("ssh://build-box/srv/project"),
            ToolTarget::Ssh {
                host: "build-box".into(),
                remote_path: "/srv/project".into()
            }
        );
        assert_eq!(
            ToolTarget::from_address("wsl://Ubuntu/home/dev/app"),
            ToolTarget::Wsl {
                distro: "Ubuntu".into(),
                linux_path: "/home/dev/app".into()
            }
        );
        assert_eq!(
            ToolTarget::from_address(r"\\wsl.localhost\Ubuntu-24.04\home\dev\app"),
            ToolTarget::Wsl {
                distro: "Ubuntu-24.04".into(),
                linux_path: "/home/dev/app".into()
            }
        );
        assert_eq!(
            ToolTarget::from_address(r"\\?\UNC\wsl$\Debian\work"),
            ToolTarget::Wsl {
                distro: "Debian".into(),
                linux_path: "/work".into()
            }
        );
    }

    #[test]
    fn probes_flags_and_subcommands_from_help_and_caches_per_environment() {
        let help = "\
Usage: bd [OPTIONS] <COMMAND>

Commands:
  list      List issues
  ready     Show ready issues
  orphans   Find merged orphans

Options:
      --json           Output JSON
      --actor=<NAME>   Actor name
      --no-daemon      Disable daemon
";
        let caps =
            ToolCapabilities::from_help_text("bd", "/usr/bin/bd", Some("1.4.2".into()), help);
        assert!(caps.supports_flag("--json"));
        assert!(caps.supports_flag("--actor"));
        assert!(caps.supports_flag("--no-daemon"));
        assert!(!caps.supports_flag("--nonexistent"));
        assert!(caps.supports_subcommand("list"));
        assert!(caps.supports_subcommand("orphans"));

        let cache = CapabilityCache::new(Duration::from_secs(60));
        cache.put("local", caps.clone());
        assert_eq!(cache.get("local", "bd", "/usr/bin/bd"), Some(caps));
        assert_eq!(cache.get("ssh:box", "bd", "/usr/bin/bd"), None);
        cache.invalidate_environment("local");
        assert_eq!(cache.get("local", "bd", "/usr/bin/bd"), None);
    }

    #[test]
    fn parses_json_despite_cli_warning_banners_and_detects_flag_errors() {
        #[derive(Debug, PartialEq, Deserialize)]
        struct Item {
            id: String,
        }

        let noisy = "warning: deprecated config key\n{\"id\":\"BEAD-1\"}\ndone in 12ms\n";
        let parsed: Item = parse_cli_json("bd", noisy).expect("extracts json");
        assert_eq!(
            parsed,
            Item {
                id: "BEAD-1".into()
            }
        );

        let err = detect_unsupported_flag("openspec", "error: unknown flag '--strict-mode'")
            .expect("detects unsupported flag");
        assert_eq!(
            err,
            ToolError::UnsupportedFlag {
                tool: "openspec".into(),
                flag: "--strict-mode".into(),
            }
        );
    }
}

//! SemVer parsing, comparison, and tool status classification.

use std::cmp::Ordering;
use std::fmt;

use super::ToolStatusKind;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SemVer {
    pub major: u64,
    pub minor: u64,
    pub patch: u64,
    pub pre: Option<String>,
}

impl fmt::Display for SemVer {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}.{}.{}", self.major, self.minor, self.patch)?;
        if let Some(pre) = &self.pre {
            write!(f, "-{pre}")?;
        }
        Ok(())
    }
}

impl Ord for SemVer {
    fn cmp(&self, other: &Self) -> Ordering {
        (self.major, self.minor, self.patch)
            .cmp(&(other.major, other.minor, other.patch))
            .then_with(|| match (&self.pre, &other.pre) {
                (None, None) => Ordering::Equal,
                (None, Some(_)) => Ordering::Greater,
                (Some(_), None) => Ordering::Less,
                (Some(a), Some(b)) => cmp_prerelease(a, b),
            })
    }
}

impl PartialOrd for SemVer {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

fn cmp_prerelease(a: &str, b: &str) -> Ordering {
    for (seg_a, seg_b) in a.split('.').zip(b.split('.')) {
        let ord = match (seg_a.parse::<u64>(), seg_b.parse::<u64>()) {
            (Ok(na), Ok(nb)) => na.cmp(&nb),
            (Ok(_), Err(_)) => Ordering::Less,
            (Err(_), Ok(_)) => Ordering::Greater,
            (Err(_), Err(_)) => seg_a.cmp(seg_b),
        };
        if ord != Ordering::Equal {
            return ord;
        }
    }
    a.split('.').count().cmp(&b.split('.').count())
}

/// Extract the first semantic version (`X.Y.Z` or `X.Y.Z-pre`) from CLI output,
/// GitHub release tags, npm metadata, or JSON (`{"version": "..."}`).
pub fn parse_version(raw: &str) -> Option<SemVer> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    if trimmed.starts_with('{') {
        if let Ok(value) = serde_json::from_str::<serde_json::Value>(trimmed) {
            for key in ["version", "tag_name"] {
                if let Some(s) = value.get(key).and_then(|v| v.as_str()) {
                    return parse_version_text(s);
                }
            }
            // Another field may hold the version of something else.
            return None;
        }
    }

    parse_version_text(trimmed)
}

fn parse_version_text(text: &str) -> Option<SemVer> {
    for line in text.lines() {
        for word in line.split_whitespace() {
            // Skip runtime banners such as `node-v22.11.0` when parsing npm CLIs.
            let lower = word.to_ascii_lowercase();
            if lower.starts_with("node-v")
                || lower.starts_with("go1.")
                || lower.starts_with("rustc")
            {
                continue;
            }

            // Support `@scope/pkg/1.2.3` tokens by checking trailing slash segments too.
            for segment in word.split('/') {
                if let Some(v) = parse_single_token(segment) {
                    return Some(v);
                }
            }
        }
    }
    None
}

fn parse_single_token(token: &str) -> Option<SemVer> {
    let cleaned = token
        .trim_matches(|c: char| matches!(c, '(' | ')' | '[' | ']' | ',' | ';' | '"' | '\''))
        .trim_start_matches(['v', 'V']);

    if cleaned.is_empty() {
        return None;
    }

    // Strip optional `+build` metadata.
    let without_build = cleaned.split('+').next().unwrap_or(cleaned);
    let (core, pre) = match without_build.split_once('-') {
        Some((core, pre)) if !pre.is_empty() => (core, Some(pre.to_string())),
        Some((core, _)) => (core, None),
        None => (without_build, None),
    };

    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next()?.parse::<u64>().ok()?;
    if parts.next().is_some() {
        return None;
    }

    // Validate prerelease characters so random hyphenated words are not misparsed.
    if let Some(ref pre_str) = pre {
        if !pre_str
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-'))
        {
            return None;
        }
    }

    Some(SemVer {
        major,
        minor,
        patch,
        pre,
    })
}

/// Classify a tool's status from installed flag, installed version, latest version,
/// and optional minimum supported version.
pub fn classify_status(
    installed: bool,
    installed_version: Option<&str>,
    latest_version: Option<&str>,
    min_supported: Option<&str>,
) -> ToolStatusKind {
    if !installed {
        return ToolStatusKind::Missing;
    }

    let current = installed_version.and_then(parse_version);
    let minimum = min_supported.and_then(parse_version);
    let latest = latest_version.and_then(parse_version);

    if let (Some(cur), Some(min)) = (&current, &minimum) {
        if cur < min {
            return ToolStatusKind::OutdatedUnsupported;
        }
    }

    match (current, latest) {
        (Some(current), Some(latest)) if current < latest => ToolStatusKind::UpdateAvailable,
        (Some(_), Some(_)) => ToolStatusKind::UpToDate,
        _ => ToolStatusKind::Installed,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_common_cli_and_json_version_formats() {
        assert_eq!(
            parse_version("bd version 1.4.2 (abc1234)")
                .unwrap()
                .to_string(),
            "1.4.2"
        );
        assert_eq!(parse_version("v1.3.0\n").unwrap().to_string(), "1.3.0");
        assert_eq!(
            parse_version("@fission-ai/openspec/0.14.1 linux-x64 node-v22.11.0")
                .unwrap()
                .to_string(),
            "0.14.1"
        );
        assert_eq!(
            parse_version(r#"{"version":"1.5.3","commit":"deadbeef"}"#)
                .unwrap()
                .to_string(),
            "1.5.3"
        );
        assert_eq!(
            parse_version("gc version 1.6.0-rc.2+build.9")
                .unwrap()
                .to_string(),
            "1.6.0-rc.2"
        );
        assert_eq!(
            parse_version("gitnexus 0.4.0").unwrap().to_string(),
            "0.4.0"
        );
    }

    #[test]
    fn rejects_noise_and_non_semver_strings() {
        assert!(parse_version("").is_none());
        assert!(parse_version("command not found").is_none());
        assert!(parse_version("node-v22.0.0").is_none());
        assert!(parse_version("1.2").is_none());
        assert!(parse_version("1.2.3.4").is_none());
        assert!(parse_version("2026-12-23").is_none());
        assert!(parse_version(r#"{ "version": "dev", "dolt": "2.6.0" }"#).is_none());
    }

    #[test]
    fn semver_ordering_respects_prerelease_and_numeric_segments() {
        let rc1 = parse_version("1.4.0-rc.1").unwrap();
        let rc2 = parse_version("1.4.0-rc.2").unwrap();
        let rc10 = parse_version("1.4.0-rc.10").unwrap();
        let rel = parse_version("1.4.0").unwrap();
        let next = parse_version("1.4.1").unwrap();

        assert!(rc1 < rc2);
        assert!(rc2 < rc10);
        assert!(rc10 < rel);
        assert!(rel < next);
    }

    #[test]
    fn classifies_all_status_states() {
        assert_eq!(
            classify_status(false, None, Some("1.4.2"), Some("1.3.0")),
            ToolStatusKind::Missing
        );
        assert_eq!(
            classify_status(true, Some("1.2.9"), Some("1.4.2"), Some("1.3.0")),
            ToolStatusKind::OutdatedUnsupported
        );
        assert_eq!(
            classify_status(true, Some("1.3.5"), Some("1.4.2"), Some("1.3.0")),
            ToolStatusKind::UpdateAvailable
        );
        assert_eq!(
            classify_status(true, Some("1.4.2"), Some("1.4.2"), Some("1.3.0")),
            ToolStatusKind::UpToDate
        );
        assert_eq!(
            classify_status(true, Some("1.5.0"), Some("1.4.2"), Some("1.3.0")),
            ToolStatusKind::UpToDate
        );
        // Without a newest version to compare with, "up to date" would be a guess.
        assert_eq!(
            classify_status(true, Some("1.2.0"), None, Some("1.3.0")),
            ToolStatusKind::OutdatedUnsupported
        );
        assert_eq!(
            classify_status(true, Some("1.4.0"), None, Some("1.3.0")),
            ToolStatusKind::Installed
        );
        assert_eq!(
            classify_status(true, None, Some("1.4.2"), Some("1.3.0")),
            ToolStatusKind::Installed
        );
    }
}

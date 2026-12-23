//! Which outside issue the `external_ref` of a bead means.
use super::connection::Place;
use super::{TrackerConnection, TrackerError, TrackerKind};
use reqwest::Url;
use serde::Serialize;
use specta::Type;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum OutsideLink {
    None,
    /// An issue of the connected project, with the key it has in `OutsideIssue`.
    Issue {
        key: String,
    },
    /// Something that is not an issue of the connected project.
    Elsewhere,
}

/// Reads references for one connection.
pub struct References(Place);

impl TrackerConnection {
    pub fn references(&self) -> Result<References, TrackerError> {
        self.check().map(References)
    }
}

impl References {
    pub fn link(&self, reference: Option<&str>) -> OutsideLink {
        let Some(reference) = reference.map(str::trim).filter(|text| !text.is_empty()) else {
            return OutsideLink::None;
        };
        let key = match Url::parse(reference) {
            Ok(url) if url.has_host() => self.key_in_url(&url),
            // "linear:HAR-42" is an address too, but one without a host.
            _ => self.key_in_text(reference),
        };
        key.map_or(OutsideLink::Elsewhere, |key| OutsideLink::Issue { key })
    }

    fn is_numbered(&self) -> bool {
        matches!(self.0.kind, TrackerKind::Github | TrackerKind::Gitlab)
    }

    /// `HAR-42` with the key of this project, whatever the case.
    fn named_key(&self, text: &str) -> Option<String> {
        let (project, issue) = text.rsplit_once('-')?;
        project
            .eq_ignore_ascii_case(&self.0.project)
            .then(|| number(issue))
            .flatten()
            .map(|issue| format!("{}-{issue}", self.0.project))
    }

    fn key_in_url(&self, url: &Url) -> Option<String> {
        let place = &self.0;
        if !place.is_web_host(url) {
            return None;
        }
        let parts: Vec<&str> = url
            .path_segments()?
            .filter(|part| !part.is_empty())
            .collect();
        let after = |name: &str| {
            parts
                .iter()
                .position(|part| *part == name)
                .and_then(|i| parts.get(i + 1))
        };
        match place.kind {
            TrackerKind::Linear => self.named_key(after("issue")?),
            TrackerKind::Jira => self.named_key(after("browse")?),
            TrackerKind::Github | TrackerKind::Gitlab => {
                let at = parts
                    .iter()
                    .rposition(|part| matches!(*part, "issues" | "work_items"))?;
                let before = parts[..at]
                    .strip_suffix(&["-"])
                    .unwrap_or(&parts[..at])
                    .join("/");
                // The address of the server can have a folder of its own.
                let base = place.base.path().trim_matches('/');
                let base = if place.kind == TrackerKind::Gitlab {
                    base
                } else {
                    ""
                };
                let is_project = if place.is_local() {
                    before.eq_ignore_ascii_case(&place.project)
                        || before
                            .to_lowercase()
                            .ends_with(&format!("/{}", place.project.to_lowercase()))
                } else {
                    let project = before
                        .strip_prefix(base)
                        .unwrap_or(&before)
                        .trim_start_matches('/');
                    project.eq_ignore_ascii_case(&place.project)
                };
                is_project
                    .then(|| number(parts.get(at + 1)?))
                    .flatten()
                    .map(|issue| format!("#{issue}"))
            }
        }
    }

    fn key_in_text(&self, text: &str) -> Option<String> {
        let place = &self.0;
        if !self.is_numbered() {
            let name = place.kind.name();
            let rest = text
                .get(..name.len())
                .filter(|start| start.eq_ignore_ascii_case(name))
                .and_then(|_| text[name.len()..].strip_prefix([':', '-']));
            return self.named_key(rest.unwrap_or(text));
        }
        let prefixes = match place.kind {
            TrackerKind::Github => ["gh-", "github-", "github:"],
            _ => ["gl-", "gitlab-", "gitlab:"],
        };
        let short = prefixes.iter().find_map(|prefix| text.strip_prefix(prefix));
        let issue = match (short, text.split_once('#')) {
            (Some(issue), _) => issue,
            (None, Some((project, issue)))
                if project.is_empty() || project.eq_ignore_ascii_case(&place.project) =>
            {
                issue
            }
            // A bare number says nothing about where it belongs.
            _ => return None,
        };
        number(issue).map(|issue| format!("#{issue}"))
    }
}

fn number(text: &str) -> Option<u64> {
    (!text.is_empty() && text.chars().all(|c| c.is_ascii_digit()))
        .then(|| text.parse().ok())
        .flatten()
}

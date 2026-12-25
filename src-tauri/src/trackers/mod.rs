//! Reads issues from Linear, Jira, GitHub or GitLab, to show next to the beads they belong to.
//!
//! This module can only read. It never starts `bd`, whose sync can drop metadata and labels
//! of beads, and it has no request that changes something in a tracker. It contacts a tracker
//! only when the user asks for it, and only at the address in the settings.
mod client;
mod connection;
mod credentials;
mod github;
mod gitlab;
mod jira;
mod linear;
mod reference;
pub mod sync;
#[cfg(test)]
mod tests;

pub use client::Limits;
pub use connection::{TrackerConnection, TrackerKind};
pub use credentials::{CredentialSource, Token, TrackerCredentials};
pub use reference::OutsideLink;
pub use sync::{TrackerSyncDirection, TrackerSyncPreview, TrackerSyncResult};

use chrono::{DateTime, Utc};
use client::Client;
use serde::Serialize;
use specta::Type;
use std::collections::{hash_map::Entry, BTreeSet, HashMap, HashSet};

/// What all trackers can say about progress.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum OutsideState {
    Open,
    InProgress,
    Closed,
}

/// An issue as the tracker shows it. All texts come from outside and are not trusted.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct OutsideIssue {
    /// `HAR-42` in Linear and Jira, `#112` in GitHub and GitLab.
    pub key: String,
    pub title: String,
    pub state: OutsideState,
    /// The name of the state in the tracker, such as "In Review".
    pub state_name: String,
    /// On the scale of Beads, 0 to 4. None if the tracker has none for this issue.
    pub priority: Option<i32>,
    pub assignee: Option<String>,
    pub labels: Vec<String>,
    /// RFC 3339, or empty.
    pub updated_at: String,
    /// Web page of the issue. None unless it is on the host of the tracker.
    pub url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct TrackerReading {
    pub issues: Vec<OutsideIssue>,
    /// Keys of pull requests. GitHub counts them together with the issues, so a bead can name one.
    pub pull_requests: Vec<String>,
    /// When the reading ended, RFC 3339.
    pub read_at: String,
    /// The tracker has more issues than were read. The least recently changed are missing.
    pub capped: bool,
    /// Number of requests, all of which only read.
    pub requests: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum TrackerErrorKind {
    /// Something in the settings cannot be right. No request was sent.
    Invalid,
    NoToken,
    WrongToken,
    NoAccess,
    NotFound,
    Offline,
    /// The computer does not trust the certificate of the server.
    Certificate,
    TimedOut,
    RateLimited,
    /// The tracker has a problem of its own.
    Unavailable,
    TooLarge,
    /// The answer is not what this tracker sends.
    Unexpected,
    /// Nobody wants the answer any more.
    Stopped,
}

/// `message` is a sentence for the user. Neither field ever holds text from the tracker,
/// because an answer can repeat the credential that was sent.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct TrackerError {
    pub kind: TrackerErrorKind,
    pub message: String,
    pub detail: Option<String>,
    /// When the tracker allows requests again, if it said so.
    pub retry_after_seconds: Option<u32>,
}

impl TrackerError {
    fn new(kind: TrackerErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
            detail: None,
            retry_after_seconds: None,
        }
    }

    fn invalid(message: impl Into<String>) -> Self {
        Self::new(TrackerErrorKind::Invalid, message)
    }

    fn with_detail(mut self, detail: impl Into<String>) -> Self {
        self.detail = Some(detail.into());
        self
    }
}

/// One page of issues.
struct Page {
    issues: Vec<OutsideIssue>,
    pull_requests: Vec<String>,
    /// Where the next page starts. None on the last page.
    next: Option<String>,
}

/// Reads the issues of a project, the most recently changed first.
pub async fn read_issues(
    connection: &TrackerConnection,
    token: &Token,
    limits: &Limits,
) -> Result<TrackerReading, TrackerError> {
    let place = connection.check()?;
    place.check_account()?;
    let mut client = Client::new(&place, token, limits)?;
    let team = match place.kind {
        TrackerKind::Linear => linear::find_team(&mut client, &place).await?,
        _ => String::new(),
    };

    let mut issues: Vec<OutsideIssue> = Vec::new();
    let mut pull_requests = BTreeSet::new();
    let mut places: HashMap<String, usize> = HashMap::new();
    let mut cursors = HashSet::new();
    let mut cursor: Option<String> = None;
    let mut is_last_look = false;
    let capped = loop {
        let at = cursor.as_deref();
        let page = match place.kind {
            TrackerKind::Linear => linear::page(&mut client, &place, &team, at).await?,
            TrackerKind::Jira => jira::page(&mut client, &place, at).await?,
            TrackerKind::Github => github::page(&mut client, &place, at).await?,
            TrackerKind::Gitlab => gitlab::page(&mut client, &place, at).await?,
        };
        pull_requests.extend(page.pull_requests);
        for issue in page.issues {
            // An issue that changes while the pages are read can be on two of them.
            match places.entry(issue.key.clone()) {
                Entry::Occupied(known) => issues[*known.get()] = issue,
                Entry::Vacant(new) => {
                    new.insert(issues.len());
                    issues.push(issue);
                }
            }
        }
        if is_last_look {
            break false;
        }
        let Some(next) = page.next else {
            if cursors.is_empty() {
                break false;
            }
            // An issue that changed in the meantime moved to the first page, maybe from one
            // that was not read yet. Without this it would seem to be missing.
            is_last_look = true;
            cursor = None;
            continue;
        };
        if !cursors.insert(next.clone()) {
            return Err(client.unexpected("the same page came twice"));
        }
        if issues.len() >= limits.max_issues || cursors.len() >= limits.max_pages {
            break true;
        }
        cursor = Some(next);
    };
    let capped = capped || issues.len() > limits.max_issues;
    issues.truncate(limits.max_issues);

    Ok(TrackerReading {
        issues,
        pull_requests: pull_requests.into_iter().collect(),
        read_at: rfc3339(Utc::now()),
        capped,
        requests: client.requests(),
    })
}

/// A text of the tracker, at most as long as the app can use.
fn short_text(value: &serde_json::Value) -> String {
    const MAX_CHARS: usize = 500;
    value
        .as_str()
        .unwrap_or_default()
        .chars()
        .take(MAX_CHARS)
        .collect()
}

fn short_texts<'a>(values: impl Iterator<Item = &'a serde_json::Value>) -> Vec<String> {
    const MAX_LABELS: usize = 50;
    values
        .map(short_text)
        .filter(|text| !text.is_empty())
        .take(MAX_LABELS)
        .collect()
}

fn some_text(value: &serde_json::Value) -> Option<String> {
    Some(short_text(value)).filter(|text| !text.is_empty())
}

fn rfc3339(time: DateTime<Utc>) -> String {
    time.format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()
}

/// Every web view can read RFC 3339. Jira writes the offset without a colon.
fn time(value: &serde_json::Value) -> String {
    let text = value.as_str().unwrap_or_default();
    DateTime::parse_from_rfc3339(text)
        .or_else(|_| DateTime::parse_from_str(text, "%Y-%m-%dT%H:%M:%S%.f%z"))
        .map(|time| rfc3339(time.with_timezone(&Utc)))
        .unwrap_or_default()
}

/// GitHub and GitLab only know open and closed. bd adds the rest with `status::` labels.
fn state_from_labels(is_closed: bool, labels: &[String]) -> OutsideState {
    if is_closed {
        OutsideState::Closed
    } else if labels.iter().any(|label| label == "status::in_progress") {
        OutsideState::InProgress
    } else {
        OutsideState::Open
    }
}

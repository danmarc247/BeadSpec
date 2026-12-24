//! Where the issues are, and whether that can be right.
use super::TrackerError;
use reqwest::Url;
use serde::{Deserialize, Serialize};
use specta::Type;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum TrackerKind {
    Linear,
    Jira,
    Github,
    Gitlab,
}

impl TrackerKind {
    pub fn name(self) -> &'static str {
        match self {
            Self::Linear => "Linear",
            Self::Jira => "Jira",
            Self::Github => "GitHub",
            Self::Gitlab => "GitLab",
        }
    }

    /// The variable that bd reads for this tracker too.
    pub fn token_variable(self) -> &'static str {
        match self {
            Self::Linear => "LINEAR_API_KEY",
            Self::Jira => "JIRA_API_TOKEN",
            Self::Github => "GITHUB_TOKEN",
            Self::Gitlab => "GITLAB_TOKEN",
        }
    }

    fn default_address(self) -> Option<&'static str> {
        match self {
            Self::Linear => Some("https://api.linear.app"),
            Self::Jira => None,
            Self::Github => Some("https://api.github.com"),
            Self::Gitlab => Some("https://gitlab.com"),
        }
    }
}

/// The settings of one project. A token is never part of them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct TrackerConnection {
    pub kind: TrackerKind,
    /// Empty for the usual address of the service.
    pub address: String,
    /// The key of a Linear team or Jira project, or the path of a GitHub or GitLab project.
    pub project: String,
    /// Jira Cloud only: the email address of the account. Empty for Jira Data Center.
    pub account: String,
}

/// Settings that passed all checks.
#[derive(Debug, Clone)]
pub(super) struct Place {
    pub kind: TrackerKind,
    /// Ends with a slash, so that paths can be added.
    pub base: Url,
    pub project: String,
    pub account: Option<String>,
}

fn is_loopback(url: &Url) -> bool {
    let host = url.host_str().unwrap_or_default();
    host == "localhost"
        || host
            .trim_matches(['[', ']'])
            .parse::<std::net::IpAddr>()
            .is_ok_and(|ip| ip.is_loopback())
}

/// GitHub Enterprise Cloud with data residency: `harbor.ghe.com`, with its API on
/// `api.harbor.ghe.com`.
const GITHUB_RESIDENCY: &str = ".ghe.com";

fn is_jira_cloud(host: &str) -> bool {
    host.ends_with(".atlassian.net")
}

fn is_key(text: &str) -> bool {
    text.len() <= 50
        && text.starts_with(|c: char| c.is_ascii_uppercase())
        && text
            .chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')
}

fn is_path(text: &str, parts: std::ops::RangeInclusive<usize>) -> bool {
    let is_name = |name: &str| {
        !name.is_empty()
            && name != "."
            && name != ".."
            && name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    };
    text.len() <= 400 && parts.contains(&text.split('/').count()) && text.split('/').all(is_name)
}

impl TrackerConnection {
    pub(super) fn check(&self) -> Result<Place, TrackerError> {
        let kind = self.kind;
        let base = self.check_address()?;
        let project = self.project.trim().trim_matches('/');
        let (project, is_valid, hint) = match kind {
            TrackerKind::Linear => {
                let key = project.to_uppercase();
                let is_valid = is_key(&key);
                (key, is_valid, "Enter the key of the Linear team. It is the first part of an issue name: HAR in HAR-42.")
            }
            TrackerKind::Jira => {
                let key = project.to_uppercase();
                let is_valid = is_key(&key);
                (key, is_valid, "Enter the key of the Jira project. It is the first part of an issue name: HRB in HRB-101.")
            }
            TrackerKind::Github => (
                project.to_owned(),
                is_path(project, 2..=2),
                "Enter the GitHub project as owner/name.",
            ),
            TrackerKind::Gitlab => (
                project.to_owned(),
                is_path(project, 2..=21),
                "Enter the GitLab project as group/name.",
            ),
        };
        if !is_valid {
            return Err(TrackerError::invalid(hint));
        }
        let account = self.account.trim();
        if account.contains(|c: char| c.is_control() || c == ':') {
            return Err(TrackerError::invalid("The email address is not valid."));
        }
        Ok(Place {
            kind,
            base,
            project,
            account: (kind == TrackerKind::Jira && !account.is_empty()).then(|| account.to_owned()),
        })
    }

    fn check_address(&self) -> Result<Url, TrackerError> {
        let kind = self.kind;
        let text = match self.address.trim() {
            "" => kind.default_address().ok_or_else(|| {
                TrackerError::invalid(
                    "Enter the address of your Jira, such as https://example.atlassian.net.",
                )
            })?,
            text => text,
        };
        let not_valid = || TrackerError::invalid("Enter the full address, starting with https://.");
        let mut url = Url::parse(text).map_err(|_| not_valid())?;
        if url.host_str().is_none() {
            return Err(not_valid());
        }
        if !url.username().is_empty() || url.password().is_some() {
            return Err(TrackerError::invalid(
                "Leave the user name and password out of the address.",
            ));
        }
        if url.query().is_some() || url.fragment().is_some() {
            return Err(TrackerError::invalid(
                "Enter the address without the part after ? or #.",
            ));
        }
        // The token would be readable on the way.
        let is_local = is_loopback(&url);
        if url.scheme() != "https" && !(url.scheme() == "http" && is_local) {
            return Err(TrackerError::invalid(
                "The address must start with https://.",
            ));
        }
        if !url.path().ends_with('/') {
            let path = format!("{}/", url.path());
            url.set_path(&path);
        }
        let host = url.host_str().unwrap_or_default().to_owned();
        let is_cloud_host = match kind {
            TrackerKind::Jira => is_jira_cloud(&host),
            TrackerKind::Github => host.ends_with(GITHUB_RESIDENCY),
            TrackerKind::Gitlab => host == "gitlab.com",
            TrackerKind::Linear => false,
        };
        if is_cloud_host {
            // These have no folders, so the rest is the page that was open in the browser.
            url.set_path("/");
        }
        match kind {
            TrackerKind::Linear if host != "api.linear.app" && !is_local => {
                return Err(TrackerError::invalid(
                    "Linear has only one address. Leave the address empty.",
                ));
            }
            // People know the web address, not the one for programs.
            TrackerKind::Github if matches!(host.as_str(), "github.com" | "www.github.com") => {
                url.set_host(Some("api.github.com"))
                    .map_err(|_| not_valid())?;
                url.set_path("/");
            }
            TrackerKind::Github if host.ends_with(GITHUB_RESIDENCY) => {
                if !host.starts_with("api.") {
                    url.set_host(Some(&format!("api.{host}")))
                        .map_err(|_| not_valid())?;
                }
            }
            TrackerKind::Github if url.path() == "/" && !is_local && !host.starts_with("api.") => {
                url.set_path("/api/v3/");
            }
            TrackerKind::Github if !matches!(url.path(), "/" | "/api/v3/") => {
                return Err(TrackerError::invalid(
                    "Enter only the address of the server, without the part after the name.",
                ));
            }
            TrackerKind::Gitlab => {
                if let Some(folder) = url.path().strip_suffix("api/v4/").map(str::to_owned) {
                    url.set_path(&folder);
                }
            }
            TrackerKind::Jira if host == "api.atlassian.com" => {
                return Err(TrackerError::invalid(
                    "Enter the address of your Jira in the browser, such as https://example.atlassian.net. API tokens with scopes, which need another address, do not work in BeadSpec+.",
                ));
            }
            _ => {}
        }
        Ok(url)
    }

    /// The host that gets the token, for people to check.
    pub fn host(&self) -> Result<String, TrackerError> {
        Ok(self.check()?.host())
    }

    /// The same settings the way they are used: with an address, and keys in capitals.
    pub fn normalized(&self) -> Result<Self, TrackerError> {
        let place = self.check()?;
        Ok(Self {
            kind: place.kind,
            address: place.base.as_str().trim_end_matches('/').to_owned(),
            project: place.project,
            account: place.account.unwrap_or_default(),
        })
    }
}

impl Place {
    pub fn host(&self) -> String {
        let host = self.base.host_str().unwrap_or_default();
        match self.base.port() {
            Some(port) => format!("{host}:{port}"),
            None => host.to_owned(),
        }
    }

    /// Jira Cloud takes a token only together with the account. Without this check it would be
    /// asked like a Jira Data Center.
    pub fn check_account(&self) -> Result<(), TrackerError> {
        let host = self.base.host_str().unwrap_or_default();
        if self.kind == TrackerKind::Jira && self.account.is_none() && is_jira_cloud(host) {
            return Err(TrackerError::invalid(
                "Enter the email address of your Atlassian account. Jira Cloud needs it together with the token.",
            ));
        }
        Ok(())
    }

    pub fn is_local(&self) -> bool {
        is_loopback(&self.base)
    }

    /// Whether a web address is on the pages of this tracker.
    pub fn is_web_host(&self, url: &Url) -> bool {
        if self.is_local() {
            return url.origin() == self.base.origin();
        }
        let api = self.base.host_str().unwrap_or_default();
        let web = match self.kind {
            TrackerKind::Linear | TrackerKind::Github => api.strip_prefix("api.").unwrap_or(api),
            TrackerKind::Jira | TrackerKind::Gitlab => api,
        };
        url.scheme() == "https"
            && url.host_str() == Some(web)
            && url.port_or_known_default() == self.base.port_or_known_default()
    }

    /// The key of an issue that the tracker listed for this project, such as `HAR-42`. Jira still
    /// finds a renamed project by its old key, but lists its issues with the new one. The number
    /// stays the same, and Jira knows the issue by both keys.
    pub fn issue_key(&self, value: &serde_json::Value) -> Option<String> {
        let (_, number) = value.as_str()?.rsplit_once('-')?;
        Some(format!("{}-{}", self.project, number.parse::<u64>().ok()?))
    }

    /// The address of an issue page, unless it leads somewhere else.
    pub fn web_url(&self, value: &serde_json::Value) -> Option<String> {
        let text = value.as_str().filter(|text| text.len() <= 2000)?;
        let url = Url::parse(text).ok()?;
        let is_plain = url.username().is_empty() && url.password().is_none();
        (is_plain && self.is_web_host(&url)).then(|| url.to_string())
    }
}

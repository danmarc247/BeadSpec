//! Searches past sessions of coding agents with CASS, a program of its own that the user
//! installs. BeadSpec+ brings no part of it: its licence excludes some companies.
//!
//! Nothing here runs until the user has switched the search on. Texts of sessions are private,
//! so they are neither logged nor kept.
mod answers;
mod error;
mod runner;
#[cfg(all(test, unix))]
mod tests;

pub use answers::{CassIndexState, CassStatus, SessionHit, SessionHits, SessionMessage};
pub use error::{CassError, CassErrorKind};
pub(crate) use runner::Cass;

use answers::Index;
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

const SHORT: Duration = Duration::from_secs(15);
const SEARCH: Duration = Duration::from_secs(30);
/// CASS gives up a little earlier than BeadSpec+ and then says so in its answer.
const SEARCH_BUDGET: &str = "20000";
const BUILD: Duration = Duration::from_secs(2 * 60 * 60);
const MAX_QUERY_CHARS: usize = 500;
const MAX_HITS: u32 = 100;

#[derive(Debug, Clone, serde::Deserialize, specta::Type)]
pub struct SessionQuery {
    pub text: String,
    pub agent: Option<String>,
    /// Only sessions of the last days.
    pub days: Option<u32>,
    /// Only sessions that ran in the project folder.
    pub this_project: bool,
    pub limit: u32,
    /// `next_cursor` of the page before.
    pub cursor: Option<String>,
}

/// Where a hit is in its session.
#[derive(Debug, Clone, serde::Deserialize, specta::Type)]
pub struct SessionPlace {
    pub source_path: String,
    pub source_id: Option<String>,
    pub conversation_id: Option<String>,
    pub message_index: u32,
}

/// When BeadSpec+ started to build the index of a computer.
static BUILDS: LazyLock<Mutex<HashMap<String, Instant>>> = LazyLock::new(Default::default);

fn builds() -> std::sync::MutexGuard<'static, HashMap<String, Instant>> {
    BUILDS.lock().unwrap_or_else(|error| error.into_inner())
}

/// A text for the command line. CASS would read one with a dash in front as an option.
fn value(what: &str, text: &str) -> Result<(), CassError> {
    if text.is_empty() || text.starts_with('-') || text.chars().any(char::is_control) {
        return Err(CassError::other(format!("The {what} is not valid.")));
    }
    Ok(())
}

impl Cass {
    /// Reads what CASS noted about itself. This looks at no session.
    pub(crate) async fn status(&self) -> Result<CassStatus, CassError> {
        let version = self.run(&["--version"], SHORT).await?;
        if version.code != Some(0) {
            return Err(version.error());
        }
        let (index, agents) = tokio::join!(self.index(), async {
            let output = self.run(&["capabilities", "--json"], SHORT).await.ok()?;
            Some(answers::agents(&output.stdout))
        });
        let index = index?;
        let building = builds().get(&self.computer()).map(Instant::elapsed);
        Ok(CassStatus {
            version: answers::version(&version.stdout),
            index: index.state,
            indexed_at: index.indexed_at,
            agents: agents.unwrap_or_default(),
            advice: index.advice,
            building_for: building.map(|time| u32::try_from(time.as_secs()).unwrap_or(u32::MAX)),
        })
    }

    async fn index(&self) -> Result<Index, CassError> {
        let output = match self.run(&["status", "--json"], SHORT).await {
            Ok(output) => output,
            // Too slow to say, for example while another program builds the index.
            Err(error) if error.kind == CassErrorKind::Timeout => {
                return Ok(Index::unknown(None));
            }
            Err(error) => return Err(error),
        };
        // An unhealthy index ends with its own code and still prints the whole status.
        if let Some(index) = answers::index(&output.stdout) {
            return Ok(index);
        }
        if output.code == Some(0) {
            return Ok(Index::unknown(None));
        }
        let error = output.error();
        Ok(if error.kind == CassErrorKind::NoIndex {
            Index::missing()
        } else {
            Index::unknown(error.hint.or(Some(error.message)))
        })
    }

    /// Searches the index as it is. Without `--no-maintenance` CASS would start to update it.
    pub(crate) async fn search(&self, query: &SessionQuery) -> Result<SessionHits, CassError> {
        let refused = |message: &str| CassError::new(CassErrorKind::Query, message);
        let text = query.text.split_whitespace().collect::<Vec<_>>().join(" ");
        if text.is_empty() {
            return Err(refused("Enter the words to look for."));
        }
        if text.starts_with('-') {
            return Err(refused("The search cannot start with a dash."));
        }
        if text.chars().count() > MAX_QUERY_CHARS {
            return Err(refused("The search is longer than 500 characters."));
        }
        if text.chars().any(char::is_control) {
            return Err(refused(
                "The search contains characters that cannot be used.",
            ));
        }
        let limit = query.limit.clamp(1, MAX_HITS).to_string();
        let mut args = vec![
            "search",
            &text,
            "--robot",
            "--robot-meta",
            "--mode",
            "lexical",
            "--no-maintenance",
            "--timeout",
            SEARCH_BUDGET,
            "--max-content-length",
            "4000",
            "--limit",
            &limit,
        ];
        let folder = self.folder();
        if query.this_project {
            args.extend(["--workspace", &folder]);
        }
        if let Some(agent) = &query.agent {
            if !answers::is_agent(agent) {
                return Err(CassError::other("The name of the agent is not valid."));
            }
            args.extend(["--agent", agent]);
        }
        let days = query.days.map(|days| days.max(1).to_string());
        if let Some(days) = &days {
            args.extend(["--days", days]);
        }
        if let Some(cursor) = &query.cursor {
            value("next page", cursor)?;
            args.extend(["--cursor", cursor]);
        }
        let output = self.run(&args, SEARCH).await?;
        if output.code != Some(0) {
            return Err(output.error());
        }
        answers::hits(&output.stdout)
    }

    /// The messages around a hit.
    pub(crate) async fn read(
        &self,
        place: &SessionPlace,
    ) -> Result<Vec<SessionMessage>, CassError> {
        value("path of the session", &place.source_path)?;
        let index = place.message_index.to_string();
        let mut args = vec![
            "expand",
            &place.source_path,
            "--message-index",
            &index,
            "-C",
            "5",
            "--json",
        ];
        if let Some(source) = &place.source_id {
            value("source of the session", source)?;
            args.extend(["--source", source]);
        }
        if let Some(conversation) = &place.conversation_id {
            value("number of the session", conversation)?;
            args.extend(["--conversation-id", conversation]);
        }
        let output = self.run(&args, SEARCH).await?;
        if output.code != Some(0) {
            return Err(output.error());
        }
        answers::messages(&output.stdout, place.message_index)
    }

    /// Reads all sessions on the computer into the index of CASS. The first time can take long.
    pub(crate) async fn build_index(&self) -> Result<(), CassError> {
        let _build = Build::claim(self.computer())?;
        let output = self.run(&["index", "--full", "--json"], BUILD).await?;
        if output.code == Some(0) {
            Ok(())
        } else {
            Err(output.error())
        }
    }
}

/// A claimed build. No other one can start on the same computer until it is dropped.
struct Build(String);

impl Build {
    fn claim(computer: String) -> Result<Self, CassError> {
        let mut builds = builds();
        if builds.contains_key(&computer) {
            return Err(CassError::new(
                CassErrorKind::Busy,
                "The index is already being built.",
            ));
        }
        builds.insert(computer.clone(), Instant::now());
        Ok(Self(computer))
    }
}

impl Drop for Build {
    fn drop(&mut self) {
        builds().remove(&self.0);
    }
}

//! The newest version of a tool, read where the installed copy would get it.
//!
//! Homebrew and winget can be days behind the maker, and an update that is not there yet
//! must not be offered. The only thing sent is the request for the version. Answers are kept
//! in a file, so that the automatic check asks at most once a day for each tool.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::version::{parse_version, SemVer};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(8);
const USER_AGENT: &str = concat!("BeadSpec/", env!("CARGO_PKG_VERSION"));
pub(super) const DAY_MS: i64 = 24 * 60 * 60 * 1000;
const FILE_NAME: &str = "tool-versions.json";

/// A public list of versions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Source {
    Npm(&'static str),
    /// Homebrew's own packages. Those from a tap are not in its list.
    Formula(&'static str),
    Cask(&'static str),
    /// The newest release of a repository, whose tags start with `prefix`.
    Github {
        repo: &'static str,
        prefix: &'static str,
    },
    Winget(&'static str),
    /// The newest version of Node.js with long-term support.
    NodeLts,
    Scoop {
        bucket: &'static str,
        app: &'static str,
    },
}

/// Where the lists are. Tests use a server on this computer.
#[derive(Debug, Clone)]
pub struct Endpoints {
    pub npm: String,
    pub brew: String,
    pub github_api: String,
    pub github_raw: String,
    pub node: String,
}

impl Default for Endpoints {
    fn default() -> Self {
        Self {
            npm: "https://registry.npmjs.org".into(),
            brew: "https://formulae.brew.sh/api".into(),
            github_api: "https://api.github.com".into(),
            github_raw: "https://raw.githubusercontent.com".into(),
            node: "https://nodejs.org/dist".into(),
        }
    }
}

impl Source {
    /// The key in the file, which stays the same when an address changes.
    pub fn key(self) -> String {
        match self {
            Self::Npm(package) => format!("npm:{package}"),
            Self::Formula(name) => format!("brew:{name}"),
            Self::Cask(name) => format!("cask:{name}"),
            Self::Github { repo, .. } => format!("github:{repo}"),
            Self::Winget(id) => format!("winget:{id}"),
            Self::NodeLts => "node:lts".into(),
            Self::Scoop { bucket, app } => format!("scoop:{bucket}/{app}"),
        }
    }

    fn url(self, at: &Endpoints) -> String {
        match self {
            Self::Npm(package) => format!("{}/{package}/latest", at.npm),
            Self::Formula(name) => format!("{}/formula/{name}.json", at.brew),
            Self::Cask(name) => format!("{}/cask/{name}.json", at.brew),
            Self::Github { repo, .. } => format!("{}/repos/{repo}/releases/latest", at.github_api),
            Self::Winget(id) => format!(
                "{}/repos/microsoft/winget-pkgs/contents/manifests/{}/{}",
                at.github_api,
                id[..1].to_ascii_lowercase(),
                id.replace('.', "/")
            ),
            Self::NodeLts => format!("{}/index.json", at.node),
            Self::Scoop { bucket, app } => format!(
                "{}/ScoopInstaller/{bucket}/master/bucket/{app}.json",
                at.github_raw
            ),
        }
    }

    fn read(self, body: &Value) -> Option<SemVer> {
        let text = |value: &Value| value.as_str().map(str::to_owned);
        match self {
            Self::Npm(_) | Self::Scoop { .. } => parse_version(&text(&body["version"])?),
            Self::Formula(_) => parse_version(&text(&body["versions"]["stable"])?),
            // After a comma there can be a build number.
            Self::Cask(_) => parse_version(text(&body["version"])?.split(',').next()?),
            Self::Github { prefix, .. } => {
                let tag = text(&body["tag_name"])?;
                parse_version(tag.strip_prefix(prefix).unwrap_or(&tag))
            }
            // The newest version is the first one. `lts` is a name, or false.
            Self::NodeLts => body
                .as_array()?
                .iter()
                .find(|entry| entry["lts"].is_string())
                .and_then(|entry| parse_version(entry["version"].as_str()?)),
            // One folder for each version.
            Self::Winget(_) => body
                .as_array()?
                .iter()
                .filter(|entry| entry["type"] == "dir")
                .filter_map(|entry| parse_version(entry["name"].as_str()?))
                .max(),
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LatestLookup {
    /// The newest version that is known.
    pub version: Option<String>,
    /// Why it is not known, or why the last check could not read it again.
    pub problem: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum LatestCheck {
    /// Only what is known already. Contacts nobody.
    Known,
    /// Asks for what was not asked for in the last day.
    Daily,
    /// Asks for everything.
    Now,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Answer {
    /// `None` when the list has no version of the tool.
    version: Option<String>,
    problem: Option<String>,
    at: i64,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Stored {
    answers: BTreeMap<String, Answer>,
    /// The version before the last update that BeadSpec+ made, by computer and tool.
    previous: BTreeMap<String, String>,
    release: Option<super::release::Release>,
}

/// The answers of the last days, kept in the app's data folder.
pub struct VersionBook {
    file: Option<PathBuf>,
    endpoints: Endpoints,
    stored: Mutex<Stored>,
}

/// The newest versions that are known.
pub struct Known {
    pub versions: HashMap<Source, LatestLookup>,
    /// When the oldest answer was read. `None` while an answer is missing.
    pub checked_at: Option<i64>,
}

enum Reply {
    Answer(Answer),
    /// No contact, or the site refused. The last answer stays, and the next try does not have
    /// to wait for a day.
    Failed(String),
}

impl VersionBook {
    pub fn new(data_dir: Option<PathBuf>, endpoints: Endpoints) -> Self {
        let file = data_dir.map(|dir| dir.join(FILE_NAME));
        let stored = file
            .as_ref()
            .and_then(|file| std::fs::read(file).ok())
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        Self {
            file,
            endpoints,
            stored: Mutex::new(stored),
        }
    }

    fn change<T>(&self, change: impl FnOnce(&mut Stored) -> T) -> T {
        let mut stored = self
            .stored
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        let result = change(&mut stored);
        if let (Some(file), Ok(text)) = (&self.file, serde_json::to_vec_pretty(&*stored)) {
            // Without the file the next start only asks again.
            let part = file.with_extension("json.part");
            if std::fs::write(&part, text).is_ok() {
                let _ = std::fs::rename(&part, file);
            }
        }
        result
    }

    pub fn previous(&self, computer: &str, tool: &str) -> Option<String> {
        let stored = self
            .stored
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        stored.previous.get(&format!("{computer}|{tool}")).cloned()
    }

    pub fn set_previous(&self, computer: &str, tool: &str, version: Option<String>) {
        let key = format!("{computer}|{tool}");
        self.change(|stored| match version {
            Some(version) => stored.previous.insert(key, version),
            None => stored.previous.remove(&key),
        });
    }

    pub(super) fn endpoints(&self) -> &Endpoints {
        &self.endpoints
    }

    pub(super) fn release(&self) -> Option<super::release::Release> {
        let stored = self
            .stored
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        stored.release.clone()
    }

    pub(super) fn set_release(&self, release: super::release::Release) {
        self.change(|stored| stored.release = Some(release));
    }

    pub async fn look_up(&self, sources: HashSet<Source>, check: LatestCheck) -> Known {
        self.look_up_at(sources, check, chrono::Utc::now().timestamp_millis())
            .await
    }

    async fn look_up_at(&self, sources: HashSet<Source>, check: LatestCheck, now: i64) -> Known {
        let due: Vec<Source> = {
            let stored = self
                .stored
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            let fresh = |source: &Source| {
                stored
                    .answers
                    .get(&source.key())
                    // A clock that was set back must not stop the check for good.
                    .is_some_and(|answer| (0..DAY_MS).contains(&(now - answer.at)))
            };
            match check {
                LatestCheck::Known => vec![],
                LatestCheck::Daily => sources.iter().filter(|s| !fresh(s)).copied().collect(),
                LatestCheck::Now => sources.iter().copied().collect(),
            }
        };
        let mut failed = HashMap::new();
        if !due.is_empty() {
            let replies = self.ask(due, now).await;
            self.change(|stored| {
                for (source, reply) in replies {
                    match reply {
                        Reply::Answer(answer) => {
                            stored.answers.insert(source.key(), answer);
                        }
                        Reply::Failed(problem) => {
                            failed.insert(source, problem);
                        }
                    }
                }
            });
        }

        let stored = self
            .stored
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        let answers: Vec<_> = sources
            .iter()
            .map(|source| stored.answers.get(&source.key()))
            .collect();
        let times: Option<Vec<i64>> = answers.iter().map(|answer| Some((*answer)?.at)).collect();
        let versions = sources.iter().zip(answers).filter_map(|(source, answer)| {
            // The automatic check stays silent. Whoever asked is told that it did not work.
            let failure = failed.remove(source).filter(|_| check == LatestCheck::Now);
            if answer.is_none() && failure.is_none() {
                return None;
            }
            let lookup = LatestLookup {
                version: answer.and_then(|answer| answer.version.clone()),
                problem: failure.or_else(|| answer?.problem.clone()),
            };
            Some((*source, lookup))
        });
        Known {
            versions: versions.collect(),
            checked_at: times.and_then(|times| times.into_iter().min()),
        }
    }

    async fn ask(&self, sources: Vec<Source>, now: i64) -> Vec<(Source, Reply)> {
        let client = match client() {
            Ok(client) => client,
            Err(problem) => {
                let reply = |source| (source, Reply::Failed(problem.clone()));
                return sources.into_iter().map(reply).collect();
            }
        };
        let mut running = tokio::task::JoinSet::new();
        for source in sources {
            let request = client.get(source.url(&self.endpoints));
            running.spawn(async move { (source, fetch(source, request, now).await) });
        }
        running.join_all().await
    }
}

pub(super) fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(REQUEST_TIMEOUT)
        .user_agent(USER_AGENT)
        .build()
        .map_err(|error| format!("The version could not be requested: {error}"))
}

/// The JSON at an address. The first error passes: there was no contact, the site refused or is
/// out of order. The second one is its answer.
pub(super) async fn fetch_json(
    request: reqwest::RequestBuilder,
) -> Result<Result<Value, String>, String> {
    let response = request
        .header(reqwest::header::ACCEPT, "application/json")
        .send()
        .await
        .map_err(|error| {
            if error.is_timeout() {
                "The download site did not answer in time".to_owned()
            } else {
                "No connection to the download site".to_owned()
            }
        })?;
    let status = response.status();
    if status == reqwest::StatusCode::FORBIDDEN || status == reqwest::StatusCode::TOO_MANY_REQUESTS
    {
        return Err("The download site allows no more checks for now. Try again in an hour".into());
    }
    if !status.is_success() {
        let problem = format!("The download site answered with error {}", status.as_u16());
        let is_missing =
            status == reqwest::StatusCode::NOT_FOUND || status == reqwest::StatusCode::GONE;
        return if is_missing {
            Ok(Err(problem))
        } else {
            Err(problem)
        };
    }
    // A network that asks for a sign-in answers with a page of its own.
    let body = response.json().await;
    body.map(Ok)
        .map_err(|_| "The answer of the download site could not be read".into())
}

async fn fetch(source: Source, request: reqwest::RequestBuilder, now: i64) -> Reply {
    let result = match fetch_json(request).await {
        Err(problem) => return Reply::Failed(problem),
        Ok(result) => result.and_then(|body| {
            source
                .read(&body)
                .ok_or_else(|| "The newest version number could not be read".into())
        }),
    };
    let (version, problem) = match result {
        Ok(version) => (Some(version.to_string()), None),
        Err(problem) => (None, Some(problem)),
    };
    Reply::Answer(Answer {
        version,
        problem,
        at: now,
    })
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use std::sync::Arc;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    /// A server that answers with fixed texts and keeps the paths it was asked for. A text of
    /// three characters is the number of an error.
    pub(in crate::tools) struct MockLists {
        pub endpoints: Endpoints,
        requests: Arc<Mutex<Vec<String>>>,
        server: tokio::task::JoinHandle<()>,
    }

    impl MockLists {
        pub async fn start(answers: &[(&str, &str)]) -> Self {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let base = format!("http://{}", listener.local_addr().unwrap());
            let answers: Arc<HashMap<String, String>> = Arc::new(
                answers
                    .iter()
                    .map(|(path, body)| ((*path).to_owned(), (*body).to_owned()))
                    .collect(),
            );
            let requests = Arc::new(Mutex::new(vec![]));
            let seen = requests.clone();
            let server = tokio::spawn(async move {
                while let Ok((mut stream, _)) = listener.accept().await {
                    let (answers, seen) = (answers.clone(), seen.clone());
                    tokio::spawn(async move {
                        let mut head = Vec::new();
                        while !head.ends_with(b"\r\n\r\n") {
                            match stream.read_u8().await {
                                Ok(byte) => head.push(byte),
                                Err(_) => return,
                            }
                        }
                        let head = String::from_utf8_lossy(&head).into_owned();
                        let path = head.split_whitespace().nth(1).unwrap_or("/").to_owned();
                        let (status, body) = match answers.get(&path).map(String::as_str) {
                            None => ("404", "{}"),
                            Some(error) if error.len() == 3 => (error, "{}"),
                            Some(body) => ("200", body),
                        };
                        seen.lock().unwrap().push(path);
                        let reply = format!(
                            "HTTP/1.1 {status} Text\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len()
                        );
                        let _ = stream.write_all(reply.as_bytes()).await;
                    });
                }
            });
            Self {
                endpoints: Endpoints {
                    npm: format!("{base}/npm"),
                    brew: format!("{base}/brew"),
                    github_api: format!("{base}/api"),
                    github_raw: format!("{base}/raw"),
                    node: format!("{base}/node"),
                },
                requests,
                server,
            }
        }

        pub fn requests(&self) -> Vec<String> {
            self.requests.lock().unwrap().clone()
        }
    }

    impl Drop for MockLists {
        fn drop(&mut self) {
            self.server.abort();
        }
    }

    /// Shortened answers of the real lists from 2026-12-23.
    const ANSWERS: [(&str, &str); 7] = [
        (
            "/node/index.json",
            r#"[{"version":"v27.1.0","lts":false},{"version":"v26.15.1","lts":"Newest"},{"version":"v24.12.0","lts":"Krypton"}]"#,
        ),
        (
            "/npm/@openai/codex/latest",
            r#"{"name":"@openai/codex","version":"0.180.0"}"#,
        ),
        (
            "/brew/formula/dolt.json",
            r#"{"name":"dolt","versions":{"stable":"2.9.0","head":"HEAD"}}"#,
        ),
        (
            "/brew/cask/antigravity-cli.json",
            r#"{"token":"antigravity-cli","version":"1.6.3,6436761342181376"}"#,
        ),
        (
            "/api/repos/ParadevAI/Paradev/releases/latest",
            r#"{"tag_name":"desktop-v2.0.23"}"#,
        ),
        (
            "/api/repos/microsoft/winget-pkgs/contents/manifests/g/GitHub/cli",
            r#"[{"name":"2.108.0","type":"dir"},{"name":"2.9.0","type":"dir"},{"name":"Preview","type":"dir"},{"name":"9.9.9","type":"file"}]"#,
        ),
        (
            "/raw/ScoopInstaller/Main/master/bucket/gh.json",
            r#"{"version":"2.108.0"}"#,
        ),
    ];
    const CODEX: Source = Source::Npm("@openai/codex");

    fn version_of(known: &Known, source: Source) -> Option<String> {
        known.versions.get(&source)?.version.clone()
    }

    fn problem_of(known: &Known, source: Source) -> Option<String> {
        known.versions.get(&source)?.problem.clone()
    }

    #[tokio::test]
    async fn each_list_is_read_in_its_own_form() {
        let lists = MockLists::start(&ANSWERS).await;
        let book = VersionBook::new(None, lists.endpoints.clone());
        let expected = [
            (CODEX, "0.180.0"),
            (Source::Formula("dolt"), "2.9.0"),
            (Source::Cask("antigravity-cli"), "1.6.3"),
            (
                Source::Github {
                    repo: "ParadevAI/Paradev",
                    prefix: "desktop-v",
                },
                "2.0.23",
            ),
            (Source::Winget("GitHub.cli"), "2.108.0"),
            (Source::NodeLts, "26.15.1"),
            (
                Source::Scoop {
                    bucket: "Main",
                    app: "gh",
                },
                "2.108.0",
            ),
        ];
        let sources = expected.iter().map(|(source, _)| *source).collect();
        let known = book.look_up(sources, LatestCheck::Now).await;
        for (source, version) in expected {
            assert_eq!(
                version_of(&known, source).as_deref(),
                Some(version),
                "{source:?}"
            );
        }
        let missing = Source::Npm("ruflo");
        let known = book.look_up([missing].into(), LatestCheck::Now).await;
        assert_eq!(version_of(&known, missing), None);
        assert!(problem_of(&known, missing).unwrap().contains("404"));
    }

    #[tokio::test]
    async fn the_automatic_check_asks_once_a_day_even_after_a_restart() {
        let lists = MockLists::start(&ANSWERS).await;
        let folder = tempfile::tempdir().unwrap();
        let book = || VersionBook::new(Some(folder.path().into()), lists.endpoints.clone());
        let ask = |check, now| async move { book().look_up_at([CODEX].into(), check, now).await };

        assert!(ask(LatestCheck::Known, 1).await.versions.is_empty());
        assert_eq!(lists.requests().len(), 0);
        for (check, now, requests) in [
            (LatestCheck::Daily, 1_000, 1),
            (LatestCheck::Daily, DAY_MS, 1),
            (LatestCheck::Known, 9 * DAY_MS, 1),
            (LatestCheck::Daily, 1_000 + DAY_MS, 2),
            (LatestCheck::Now, 2_000 + DAY_MS, 3),
            // The clock was set back.
            (LatestCheck::Daily, 500, 4),
        ] {
            let known = ask(check, now).await;
            assert_eq!(version_of(&known, CODEX).as_deref(), Some("0.180.0"));
            assert_eq!(lists.requests().len(), requests, "{check:?} at {now}");
        }
        assert_eq!(ask(LatestCheck::Known, 600).await.checked_at, Some(500));
    }

    /// GitHub allows 60 requests in an hour for one address, and an office can share one.
    #[tokio::test]
    async fn a_site_that_refuses_to_answer_does_not_replace_the_last_version() {
        const DOLT: Source = Source::Formula("dolt");
        const HOUR: i64 = DAY_MS / 24;
        for refusal in ["403", "429", "500", "<html>Sign in to this network</html>"] {
            let lists = MockLists::start(&ANSWERS).await;
            let folder = tempfile::tempdir().unwrap();
            let book = |lists: &MockLists| {
                VersionBook::new(Some(folder.path().into()), lists.endpoints.clone())
            };
            let first = book(&lists);
            first.look_up_at([CODEX].into(), LatestCheck::Now, 0).await;

            let refusing =
                MockLists::start(&[("/npm/@openai/codex/latest", refusal), ANSWERS[2]]).await;
            let book = book(&refusing);
            // The next hour tries again.
            for (requests, now) in [(1, 5 * DAY_MS), (2, 5 * DAY_MS + HOUR)] {
                let known = book
                    .look_up_at([CODEX].into(), LatestCheck::Daily, now)
                    .await;
                assert_eq!(version_of(&known, CODEX).as_deref(), Some("0.180.0"));
                assert_eq!(known.checked_at, Some(0), "{refusal}");
                assert_eq!(refusing.requests().len(), requests, "{refusal}");
            }
            // The user hears about it, and the version stays.
            let known = book
                .look_up_at([CODEX].into(), LatestCheck::Now, 6 * DAY_MS)
                .await;
            assert_eq!(version_of(&known, CODEX).as_deref(), Some("0.180.0"));
            assert!(problem_of(&known, CODEX).is_some());

            // Without an earlier version there is still something to ask for.
            let new = VersionBook::new(None, refusing.endpoints.clone());
            for check in [LatestCheck::Daily, LatestCheck::Known] {
                let known = new.look_up_at([CODEX, DOLT].into(), check, 0).await;
                assert_eq!(version_of(&known, DOLT).as_deref(), Some("2.9.0"));
                assert_eq!(known.checked_at, None, "{refusal}");
            }
        }
    }

    #[tokio::test]
    async fn without_a_connection_the_last_answer_stays_and_only_a_request_reports_it() {
        let lists = MockLists::start(&ANSWERS).await;
        let folder = tempfile::tempdir().unwrap();
        let book = VersionBook::new(Some(folder.path().into()), lists.endpoints.clone());
        book.look_up_at([CODEX].into(), LatestCheck::Now, 0).await;

        // A port that was just closed.
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let closed = format!("http://{}", listener.local_addr().unwrap());
        drop(listener);
        let offline = Endpoints {
            npm: closed.clone(),
            brew: closed.clone(),
            github_api: closed.clone(),
            github_raw: closed.clone(),
            node: closed,
        };
        let book = VersionBook::new(Some(folder.path().into()), offline);
        let known = book
            .look_up_at([CODEX].into(), LatestCheck::Daily, 5 * DAY_MS)
            .await;
        assert_eq!(version_of(&known, CODEX).as_deref(), Some("0.180.0"));
        assert_eq!(problem_of(&known, CODEX), None);
        let known = book
            .look_up_at([CODEX].into(), LatestCheck::Now, 5 * DAY_MS)
            .await;
        assert_eq!(version_of(&known, CODEX).as_deref(), Some("0.180.0"));
        assert!(problem_of(&known, CODEX).is_some());
    }
}

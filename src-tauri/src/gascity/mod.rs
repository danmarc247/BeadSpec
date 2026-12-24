//! Access to Gas City (`gc`), a tool that runs teams of coding agents.
//! City changes require explicit user action.
//!
//! Rules this module keeps:
//! - Reading a city that is not running starts database servers that never exit
//!   on their own. That only happens when the caller passes `load_details`.
//! - `gc --city` is only used with folders that contain `city.toml`. gc accepts
//!   a rig there too, then writes into it or reports no sessions.
//! - Values that could not be read are `None`, never zero.
mod agents;
mod api;
pub mod chat;
pub mod contexts;
mod control;
mod costs;
mod detect;
pub mod diagnostics;
pub mod dispatch;
pub mod external_chat;
pub mod formulas;
mod host;
pub mod machine;
pub mod model;
mod needs_you;
pub mod operations;
pub mod packs;
pub(crate) mod providers;
pub mod publish;
mod read;
pub mod registry;
mod schedule;
mod sessions;
pub mod settings;
mod stream;
mod waiting;
mod workers;

pub use host::LocalTools;

use crate::bd::runner::ManagedOutput;
use api::{Api, ApiCity};
use chrono::Utc;
use detect::CityFiles;
use host::{GcFailure, Host, GC_TIMEOUT};
use model::*;
use read::{count, flag, list, number, text, Reader, MAX_EVENTS, MAX_HIGHLIGHTS, MAX_ROWS};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tokio::sync::Mutex;
use workers::{stuck_workers, WorkerInput, WorkerSignals};

/// Several commands run for one view. They share one look at the supervisor.
const SUPERVISOR_CACHE: Duration = Duration::from_secs(5);
const EVENT_LOG_TAIL: u64 = 2 * 1024 * 1024;

#[derive(Debug, Clone)]
struct Supervisor {
    /// Set when the API answers.
    api: Option<Api>,
    running: Option<bool>,
    version: Option<String>,
    cities: Vec<ApiCity>,
}

pub struct GasCity {
    tools: LocalTools,
    client: reqwest::Client,
    supervisor: Mutex<Option<(Instant, Supervisor)>>,
    gc: Mutex<Option<(Vec<PathBuf>, GcInstall)>>,
    steps: Mutex<needs_you::KnownSteps>,
}

impl Default for GasCity {
    fn default() -> Self {
        Self::new(LocalTools::default())
    }
}

/// A city resolved from the address the UI passed in.
struct City {
    host: Host,
    files: CityFiles,
    state: CityState,
    api: Option<(Api, String)>,
    gc: Option<PathBuf>,
    problems: Vec<String>,
}

/// One answer, or why there is none.
enum Answer {
    Api(Value),
    Cli(Value),
    /// Reading it would start database servers, and the user has not agreed.
    NeedsDetails,
    Failed(String),
}

/// Collects answers for one view and what is missing from them.
struct Gather {
    source: CitySource,
    partial: bool,
    needs_details: bool,
    problems: Vec<String>,
}

impl Gather {
    fn new(city: &City) -> Self {
        Self {
            source: CitySource::Files,
            partial: false,
            needs_details: false,
            problems: city.problems.clone(),
        }
    }

    fn take(&mut self, answer: Answer) -> Option<Value> {
        let (value, source) = match answer {
            Answer::Api(value) => (value, CitySource::Api),
            Answer::Cli(value) => (value, CitySource::Cli),
            Answer::NeedsDetails => {
                self.needs_details = true;
                return None;
            }
            Answer::Failed(problem) => {
                self.fail(problem);
                return None;
            }
        };
        if self.source != CitySource::Api {
            self.source = source;
        }
        if flag(&value, "partial") {
            self.partial = true;
            let reasons = [
                list(&value, "partial_errors"),
                list(&value, "partial_reasons"),
            ];
            self.problems.extend(
                reasons
                    .concat()
                    .iter()
                    .filter_map(Value::as_str)
                    .map(str::to_owned),
            );
        }
        Some(value)
    }

    fn fail(&mut self, problem: String) {
        self.partial = true;
        self.problems.push(problem);
    }

    fn finish(mut self, city: &City) -> SectionInfo {
        let mut seen = HashSet::new();
        self.problems.retain(|problem| seen.insert(problem.clone()));
        self.problems.truncate(8);
        SectionInfo {
            city_name: city.files.name.clone(),
            city_path: city.address(),
            state: city.state,
            source: self.source,
            partial: self.partial,
            problems: self.problems,
            needs_details: self.needs_details,
        }
    }
}

impl City {
    fn reader(&self) -> Reader<'_> {
        Reader {
            city: &self.files,
            host: &self.host,
        }
    }

    fn address(&self) -> String {
        self.host.address(&self.files.path)
    }

    async fn api(&self, path: &[&str], query: &[(&str, &str)]) -> Answer {
        match &self.api {
            Some((api, name)) => match api.city(name, path, query).await {
                Ok(value) => Answer::Api(value),
                Err(problem) => Answer::Failed(problem),
            },
            None => Answer::Failed(String::new()),
        }
    }

    /// A gc command that neither starts a process nor changes a file.
    async fn quiet(&self, args: &[&str]) -> Answer {
        if !self.files.exists {
            return Answer::Failed(format!("{} has no city.toml", self.files.path));
        }
        match self
            .host
            .gc_json(self.gc.as_deref(), Some(&self.files.path), args)
            .await
        {
            Ok(value) => Answer::Cli(value),
            Err(failure) => Answer::Failed(failure.message),
        }
    }

    /// Like `quiet`, for commands of gc that answer with text.
    async fn gc_text(&self, args: &[&str]) -> Result<ManagedOutput, GcFailure> {
        let path = self.files.path.as_str();
        if !self.files.exists {
            let message = format!("{path} has no city.toml");
            return Err(GcFailure { message });
        }
        let args = [&["--city", path], args].concat();
        let gc = self.gc.as_deref();
        self.host.gc_output(gc, Some(path), &args, GC_TIMEOUT).await
    }

    /// Asks again whether the city runs, because `state` can be some seconds old.
    async fn still_runs(&self) -> bool {
        let Some((api, name)) = &self.api else {
            return false;
        };
        api.get(&["v0", "cities"], &[]).await.is_ok_and(|cities| {
            api::parse_cities(&cities)
                .iter()
                .any(|city| city.running && city.name == *name)
        })
    }

    /// The API when it answers, else gc. When the city is not known to run, gc
    /// would start database servers, so it needs the user's consent.
    async fn live(
        &self,
        path: &[&str],
        query: &[(&str, &str)],
        args: &[&str],
        load_details: bool,
    ) -> Answer {
        if !self.files.exists {
            return Answer::Failed(format!("{} has no city.toml", self.files.path));
        }
        if self.api.is_none() {
            return if load_details {
                self.quiet(args).await
            } else {
                Answer::NeedsDetails
            };
        }
        match self.api(path, query).await {
            // A city that just stopped fails here too, and gc would start its
            // databases again.
            Answer::Failed(problem) if !self.still_runs().await => Answer::Failed(problem),
            Answer::Failed(problem) => match self.quiet(args).await {
                Answer::Cli(value) => Answer::Cli(value),
                _ => Answer::Failed(problem),
            },
            answer => answer,
        }
    }
}

fn bounded<T>(mut rows: Vec<T>, answer_total: Option<u32>, limit: usize) -> (Vec<T>, u32, bool) {
    let total = count(rows.len()).max(answer_total.unwrap_or(0));
    rows.truncate(limit);
    let truncated = total > count(rows.len());
    (rows, total, truncated)
}

impl GasCity {
    pub fn new(tools: LocalTools) -> Self {
        Self {
            tools,
            client: api::client(),
            supervisor: Mutex::new(None),
            gc: Mutex::new(None),
            steps: Mutex::default(),
        }
    }

    /// Finds the real `gc`. Graphviz installs an unrelated tool of that name.
    async fn install(&self) -> GcInstall {
        let candidates = self.tools.candidates();
        let mut cached = self.gc.lock().await;
        if let Some((known, install)) = cached.as_ref() {
            if *known == candidates {
                return install.clone();
            }
        }
        let host = Host::Local(self.tools.clone());
        let mut install = GcInstall::default();
        for path in &candidates {
            let answer = host.gc_json(Some(path), None, &["version", "--json"]).await;
            match answer.ok().and_then(|value| text(&value, "version")) {
                Some(version) => {
                    install = GcInstall {
                        found: true,
                        path: Some(path.to_string_lossy().into_owned()),
                        version: Some(version),
                        note: None,
                    };
                    break;
                }
                None => {
                    install.note = Some(format!(
                        "{} did not answer as Gas City. Graphviz has a tool with the same name.",
                        path.display()
                    ));
                }
            }
        }
        // A gc that did not answer may only have been slow, or be replaced soon.
        if install.found {
            *cached = Some((candidates, install.clone()));
        }
        install
    }

    async fn supervisor(&self, gc: &GcInstall) -> Supervisor {
        let mut cached = self.supervisor.lock().await;
        if let Some((at, supervisor)) = cached.as_ref() {
            if at.elapsed() < SUPERVISOR_CACHE {
                return supervisor.clone();
            }
        }
        let supervisor = self.ask_supervisor(gc).await;
        *cached = Some((Instant::now(), supervisor.clone()));
        supervisor
    }

    /// Forgets which cities run, after something may have changed that.
    pub(crate) async fn look_again(&self) {
        *self.supervisor.lock().await = None;
    }

    async fn running_on(&self, host: &Host) -> (GcInstall, Supervisor) {
        if host.is_remote() {
            return remote_supervisor(host).await;
        }
        let gc = self.install().await;
        let supervisor = self.supervisor(&gc).await;
        (gc, supervisor)
    }

    async fn ask_supervisor(&self, gc: &GcInstall) -> Supervisor {
        if let Some(base) = api::base_url(&self.tools) {
            let api = Api::new(self.client.clone(), base);
            let health = api.get(&["health"], &[]).await.ok();
            if let Some(version) = health.as_ref().and_then(api::parse_health) {
                if let Ok(cities) = api.get(&["v0", "cities"], &[]).await {
                    return Supervisor {
                        api: Some(api),
                        running: Some(true),
                        version,
                        cities: api::parse_cities(&cities),
                    };
                }
            }
        }
        let status = match &gc.path {
            Some(path) => Host::Local(self.tools.clone())
                .gc_json(
                    Some(Path::new(path)),
                    None,
                    &["supervisor", "status", "--json"],
                )
                .await
                .ok(),
            None => None,
        };
        Supervisor {
            api: None,
            running: status
                .as_ref()
                .and_then(|status| status.get("running"))
                .and_then(Value::as_bool),
            version: None,
            cities: Vec::new(),
        }
    }

    async fn api_city(&self, supervisor: &Supervisor, host: &Host, path: &str) -> Option<ApiCity> {
        let paths: Vec<_> = supervisor.cities.iter().map(|c| c.path.clone()).collect();
        let real = host.canonical(&paths).await.unwrap_or_default();
        supervisor
            .cities
            .iter()
            .enumerate()
            .find(|(at, city)| {
                city.path == path || real.get(*at).and_then(Option::as_deref) == Some(path)
            })
            .map(|(_, city)| city.clone())
    }

    async fn state(
        &self,
        supervisor: &Supervisor,
        host: &Host,
        files: &CityFiles,
    ) -> (CityState, Option<ApiCity>) {
        if !files.exists {
            return (CityState::Missing, None);
        }
        if supervisor.api.is_none() {
            return match supervisor.running {
                Some(true) if files.registered => (CityState::ApiUnreachable, None),
                Some(true) => (CityState::Stopped, None),
                _ => (CityState::SupervisorOff, None),
            };
        }
        match self.api_city(supervisor, host, &files.path).await {
            Some(city) if city.running => (CityState::Running, Some(city)),
            Some(city) if city.error.is_none() => (CityState::Starting, Some(city)),
            city => (CityState::Stopped, city),
        }
    }

    /// `gc` on this computer.
    pub(crate) async fn program(&self) -> Option<String> {
        self.install().await.path
    }

    /// The folder of a city on its computer, and what is known about whether it runs.
    pub(crate) async fn command_place(&self, address: &str) -> Result<(String, CityState), String> {
        let city = self.open(address).await?;
        // Without city.toml, gc writes into a folder that only looks like a city.
        if !city.files.exists {
            return Err(format!("{} has no city.toml", city.files.path));
        }
        Ok((city.files.path, city.state))
    }

    async fn open(&self, address: &str) -> Result<City, String> {
        let (host, path) = Host::resolve(address, &self.tools)?;
        let files = detect::city(&host, &path).await?;
        let mut problems = files.problems.clone();
        if host.is_remote() {
            let state = if files.exists {
                CityState::Remote
            } else {
                CityState::Missing
            };
            return Ok(City {
                host,
                files,
                state,
                api: None,
                gc: None,
                problems,
            });
        }
        let gc = self.install().await;
        let supervisor = self.supervisor(&gc).await;
        let (state, found) = self.state(&supervisor, &host, &files).await;
        problems.extend(found.as_ref().and_then(|city| city.error.clone()));
        let api = found
            .filter(|_| state == CityState::Running)
            .and_then(|city| Some((supervisor.api?, city.name)));
        Ok(City {
            host,
            files,
            state,
            api,
            gc: gc.path.map(PathBuf::from),
            problems,
        })
    }

    /// Which city a project belongs to. Reads files only, so it is cheap enough
    /// to call for every project.
    pub async fn context(&self, project_path: &str) -> Result<GasCityContext, String> {
        let (host, path) = Host::resolve(project_path, &self.tools)?;
        let found = detect::detect(&host, &path).await?;
        Ok(GasCityContext {
            project_path: project_path.to_owned(),
            remote: host.is_remote(),
            role: found.role,
            matches: found.matches,
            problems: found.problems,
        })
    }

    /// Cities on the project's machine: registered ones, plus the project's own
    /// city when it is stopped and therefore unregistered.
    pub async fn cities(&self, project_path: Option<&str>) -> Result<GasCityList, String> {
        let (host, project) = match project_path {
            Some(address) => {
                let (host, path) = Host::resolve(address, &self.tools)?;
                (host, Some(path))
            }
            None => (Host::Local(self.tools.clone()), None),
        };
        let mut registry = detect::registry(&host).await?;
        if let Some(project) = project {
            for found in detect::detect(&host, &project).await?.matches {
                if !found.registered {
                    let (_, path) = Host::resolve(&found.city_path, &self.tools)?;
                    registry.cities.push(detect::city(&host, &path).await?);
                }
            }
        }
        let (gc, supervisor) = self.running_on(&host).await;
        let mut cities = Vec::new();
        for files in &registry.cities {
            let state = match files.exists {
                true if host.is_remote() => CityState::Remote,
                _ => self.state(&supervisor, &host, files).await.0,
            };
            registry.problems.extend(
                files
                    .problems
                    .iter()
                    .map(|problem| format!("{}: {problem}", files.name)),
            );
            cities.push(CitySummary {
                name: files.name.clone(),
                path: host.address(&files.path),
                registered: files.registered,
                state,
                rigs: files.rig_summaries(&host),
            });
        }
        Ok(GasCityList {
            gc,
            supervisor: SupervisorInfo {
                running: supervisor.running,
                version: supervisor.version,
                dashboard_url: supervisor.api.map(|api| api.base.to_string()),
            },
            cities,
            truncated: registry.truncated,
            problems: registry.problems,
        })
    }

    pub async fn overview(
        &self,
        city_path: &str,
        load_details: bool,
    ) -> Result<CityOverview, String> {
        let city = self.open(city_path).await?;
        let mut gather = Gather::new(&city);
        let live = city.api.is_some();
        let only_live = |path: &'static [&'static str],
                         query: &'static [(&'static str, &'static str)]| {
            let city = &city;
            async move {
                match live {
                    true => Some(city.api(path, query).await),
                    false => None,
                }
            }
        };
        let (status, mail, sessions, beads, pending, runs, stalled, workers) = tokio::join!(
            city.live(&["status"], &[], &["status", "--json"], load_details),
            city.live(
                &["mail"],
                &[("limit", "200")],
                &["mail", "inbox", "--json"],
                load_details
            ),
            city.live(
                &["sessions"],
                &[("limit", "500")],
                &["session", "list", "--json"],
                load_details
            ),
            only_live(&["beads"], &[("status", "in_progress"), ("limit", "200")]),
            only_live(&["pending"], &[]),
            only_live(&["runs"], &[("limit", "100")]),
            only_live(
                &["events"],
                &[
                    ("type", "execution.step_stalled"),
                    ("since", "30m"),
                    ("limit", "50")
                ]
            ),
            async {
                match live {
                    true => Some(city.worker_answers().await),
                    false => None,
                }
            },
        );
        let status = gather.take(status).unwrap_or_default();
        let mail = gather.take(mail);
        let sessions = gather.take(sessions);
        let mut optional = |answer: Option<Answer>| answer.and_then(|answer| gather.take(answer));
        let (beads, pending) = (optional(beads), optional(pending).unwrap_or_default());
        let (runs, stalled) = (optional(runs), optional(stalled));
        let (runs, stalled) = (runs.unwrap_or_default(), stalled.unwrap_or_default());
        let in_progress = beads.as_ref().map(|beads| list(beads, "items"));
        let signals = workers.map(|answers| WorkerSignals::new(answers, &mut gather));

        let reader = city.reader();
        let all_sessions = sessions
            .as_ref()
            .map(|sessions| [list(sessions, "items"), list(sessions, "sessions")].concat());
        let sessions = all_sessions
            .as_ref()
            .map(|rows| reader.sessions(rows, list(&pending, "items"), &HashMap::new()));
        let working = reader.working(
            in_progress.unwrap_or_default(),
            sessions.as_deref(),
            read::status_agents(&status),
        );
        let messages = mail.as_ref().map(|mail| {
            let key = if mail.get("items").is_some() {
                "items"
            } else {
                "messages"
            };
            let mut messages = reader.mail(list(mail, key));
            messages.retain(|message| message.for_you && !message.read);
            messages
        });
        let agents = read::agent_counts(&status);
        let work = status.get("work").and_then(|work| {
            Some(WorkCounts {
                ready: number(work, "ready")?,
                in_progress: number(work, "in_progress")?,
                open: number(work, "open")?,
            })
        });

        let needs_you = needs_you(
            sessions.as_deref().unwrap_or_default(),
            messages.as_deref().unwrap_or_default(),
        );
        let workers = signals.map_or_else(Vec::new, |signals| {
            let mail = mail.as_ref().map_or(&[][..], |mail| list(mail, "items"));
            stuck_workers(
                &WorkerInput {
                    reader: &reader,
                    signals: &signals,
                    in_progress,
                    sessions: all_sessions.as_deref().unwrap_or_default(),
                    rows: sessions.as_deref().unwrap_or_default(),
                    mail,
                    suspended: flag(&status, "suspended"),
                },
                Utc::now(),
            )
        });
        let stuck = stuck(StuckInput {
            workers,
            city: &city,
            status: &status,
            agents: agents.as_ref(),
            work: work.as_ref(),
            working: &working,
            runs: &reader.runs(list(&runs, "runs")),
            stalled: list(&stalled, "items")
                .iter()
                .filter_map(|event| text(event, "subject"))
                .collect(),
        });
        let (needs_you, needs_you_total, _) = bounded(needs_you, None, MAX_HIGHLIGHTS);
        let (stuck, stuck_total, _) = bounded(stuck, None, MAX_HIGHLIGHTS);
        let (working, working_total, _) = bounded(working, None, MAX_HIGHLIGHTS);
        Ok(CityOverview {
            version: text(&status, "version"),
            uptime_seconds: number(&status, "uptime_sec"),
            suspended: flag(&status, "suspended"),
            agents,
            work,
            unread_mail: messages.map(|messages| count(messages.len())),
            rig_count: count(city.files.rigs.len()),
            working,
            working_total,
            needs_you,
            needs_you_total,
            stuck,
            stuck_total,
            info: gather.finish(&city),
        })
    }

    pub async fn agents(&self, city_path: &str, load_details: bool) -> Result<CityAgents, String> {
        let city = self.open(city_path).await?;
        let mut gather = Gather::new(&city);
        let reader = city.reader();
        let (status, sessions) = tokio::join!(
            city.live(&["status"], &[], &["status", "--json"], load_details),
            city.live(
                &["sessions"],
                &[("limit", "500")],
                &["session", "list", "--json"],
                load_details
            ),
        );
        let status = gather.take(status).unwrap_or_default();
        let sessions = gather.take(sessions);
        let no_sessions = sessions.is_none();
        let sessions = sessions.unwrap_or_default();
        let mut setup = Vec::new();
        let (details, pending, titles) = if city.api.is_some() {
            let (agents, pending, beads, config) = tokio::join!(
                city.api(&["agents"], &[]),
                city.api(&["pending"], &[]),
                city.api(&["beads"], &[("status", "in_progress"), ("limit", "200")]),
                city.api(&["config"], &[]),
            );
            if let Some(config) = gather.take(config) {
                setup = read::configured_agents(list(&config, "agents"));
            }
            let titles = gather
                .take(beads)
                .map(|beads| {
                    list(&beads, "items")
                        .iter()
                        .filter_map(|bead| reader.bead_from(bead))
                        .map(|bead| (bead.id.clone(), bead))
                        .collect()
                })
                .unwrap_or_default();
            (
                gather.take(agents).unwrap_or_default(),
                gather.take(pending).unwrap_or_default(),
                titles,
            )
        } else {
            let agents = city.quiet(&["agent", "list", "--json"]).await;
            let agents = gather.take(agents).unwrap_or_default();
            setup = read::configured_agents(list(&agents, "agents"));
            (agents, Value::Null, HashMap::new())
        };
        let detail_key = if details.get("items").is_some() {
            "items"
        } else {
            "agents"
        };
        let rows = list(&sessions, "items")
            .iter()
            .chain(list(&sessions, "sessions"))
            .cloned()
            .collect::<Vec<_>>();
        let mut listed = read::status_agents(&status).to_vec();
        let extra = read::unlisted_agents(&listed, setup, &rows);
        listed.extend(extra.into_iter().map(|mut agent| {
            if !no_sessions {
                agent["running"] = false.into();
            }
            agent
        }));
        let sessions = reader.sessions(&rows, list(&pending, "items"), &titles);
        let (agents, mut other_sessions) =
            reader.agents(&listed, list(&details, detail_key), sessions, city.state);
        let (agents, total, mut truncated) = bounded(agents, None, MAX_ROWS);
        truncated |= other_sessions.len() > MAX_ROWS;
        other_sessions.truncate(MAX_ROWS);
        Ok(CityAgents {
            agents,
            other_sessions,
            total,
            truncated,
            info: gather.finish(&city),
        })
    }

    pub async fn rigs(&self, city_path: &str, load_details: bool) -> Result<CityRigs, String> {
        let city = self.open(city_path).await?;
        let mut gather = Gather::new(&city);
        let (status, registry) = tokio::join!(
            city.live(&["status"], &[], &["status", "--json"], load_details),
            detect::registry(&city.host),
        );
        let status = gather.take(status);
        let counts = status.as_ref().map(read::agents_by_rig);
        // A rig without agents and a rig that was left out look the same then.
        let partial = status
            .as_ref()
            .is_some_and(|status| flag(status, "partial"));
        let suspended: HashMap<String, bool> = status
            .iter()
            .flat_map(|status| [list(status, "rig_details"), list(status, "rigs")].concat())
            .filter_map(|rig| Some((text(&rig, "name")?, flag(&rig, "suspended"))))
            .collect();
        let others: Vec<CityFiles> = registry
            .unwrap_or_default()
            .cities
            .into_iter()
            .filter(|other| other.path != city.files.path)
            .collect();
        let own = RigRow {
            name: city.files.name.clone(),
            path: Some(city.address()),
            prefix: city.files.prefix.clone(),
            default_branch: None,
            hq: true,
            suspended: None,
            exists: city.files.exists,
            has_beads: city.files.exists,
            agents_running: None,
            agents_total: None,
            also_in: Vec::new(),
        };
        let rigs = city.files.rigs.iter().map(|rig| {
            let agents = counts
                .as_ref()
                .and_then(|counts| match counts.get(&rig.name) {
                    None if partial => None,
                    counts => Some(counts.copied().unwrap_or_default()),
                });
            RigRow {
                name: rig.name.clone(),
                path: rig.path.as_deref().map(|path| city.host.address(path)),
                prefix: rig.prefix.clone(),
                default_branch: rig.default_branch.clone(),
                hq: false,
                suspended: suspended
                    .get(&rig.name)
                    .copied()
                    .or(rig.suspended.then_some(true)),
                exists: rig.exists,
                has_beads: rig.has_beads,
                agents_running: agents.map(|(running, _)| running),
                agents_total: agents.map(|(_, total)| total),
                also_in: others
                    .iter()
                    .filter(|other| {
                        rig.path.is_some() && other.rigs.iter().any(|r| r.path == rig.path)
                    })
                    .map(|other| other.name.clone())
                    .collect(),
            }
        });
        let (rigs, total, truncated) =
            bounded(std::iter::once(own).chain(rigs).collect(), None, MAX_ROWS);
        Ok(CityRigs {
            rigs,
            total,
            truncated,
            info: gather.finish(&city),
        })
    }

    pub async fn convoys(
        &self,
        city_path: &str,
        load_details: bool,
    ) -> Result<CityConvoys, String> {
        let city = self.open(city_path).await?;
        let mut gather = Gather::new(&city);
        let convoys = city
            .live(
                &["convoys"],
                &[("limit", "200")],
                &["convoy", "list", "--json"],
                load_details,
            )
            .await;
        // The list has no progress. One cached issue list is cheaper than a
        // slow detail call for every convoy.
        let statuses = match &convoys {
            Answer::Api(value) if !list(value, "items").is_empty() => {
                let beads = city
                    .api(&["beads"], &[("all", "true"), ("limit", "1000")])
                    .await;
                gather.take(beads).map(|beads| {
                    list(&beads, "items")
                        .iter()
                        .filter_map(|bead| Some((text(bead, "id")?, text(bead, "status")?)))
                        .collect::<HashMap<_, _>>()
                })
            }
            _ => None,
        };
        let convoys = gather.take(convoys).unwrap_or_default();
        let rows = [list(&convoys, "items"), list(&convoys, "convoys")].concat();
        let rows = city.reader().convoys(&rows, statuses.as_ref());
        let (convoys, total, truncated) = bounded(rows, number(&convoys, "total"), MAX_ROWS);
        Ok(CityConvoys {
            convoys,
            total,
            truncated,
            info: gather.finish(&city),
        })
    }

    pub async fn convoy(
        &self,
        city_path: &str,
        id: &str,
        load_details: bool,
    ) -> Result<ConvoyDetail, String> {
        let valid = |c: char| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.');
        if id.is_empty() || id.starts_with('-') || !id.chars().all(valid) {
            return Err("Invalid convoy ID".into());
        }
        let city = self.open(city_path).await?;
        let mut gather = Gather::new(&city);
        let answer = city
            .live(
                &["convoy", id],
                &[],
                &["convoy", "status", id, "--json"],
                load_details,
            )
            .await;
        let detail = gather.take(answer).unwrap_or_default();
        let reader = city.reader();
        let progress = detail.get("progress").cloned().unwrap_or_default();
        let (members, _, truncated) = bounded(reader.members(&detail), None, MAX_ROWS);
        let convoy = detail.get("convoy").unwrap_or(&Value::Null);
        // The service keeps these as metadata and a label, gc as fields of its own.
        let setting = |own: &str, metadata: &str| {
            let fields = convoy.get("fields").and_then(|fields| text(fields, own));
            fields.or_else(|| text(convoy.get("metadata")?, metadata))
        };
        let has_label = |name: &str| list(convoy, "labels").iter().any(|label| label == name);
        Ok(ConvoyDetail {
            owner: setting("owner", "convoy.owner"),
            target: setting("target", "target"),
            merge: setting("merge", "convoy.merge"),
            notify: setting("notify", "convoy.notify"),
            owned: flag(convoy, "owned") || has_label("owned"),
            bead: detail
                .get("convoy")
                .and_then(|convoy| reader.bead_from(convoy))
                .unwrap_or_else(|| reader.bead(id)),
            closed: number(&progress, "closed"),
            total: number(&progress, "total"),
            members,
            truncated,
            info: gather.finish(&city),
        })
    }

    /// gc writes only a number as JSON, so the issues come from its table.
    pub async fn stranded(&self, city_path: &str) -> Result<CityStranded, String> {
        let city = self.open(city_path).await?;
        city.writable()?;
        let mut gather = Gather::new(&city);
        let rows = match city.gc_text(&["convoy", "stranded"]).await {
            Ok(output) if output.exit_code == Some(0) => {
                gather.source = CitySource::Cli;
                read::stranded(&city.reader(), &String::from_utf8_lossy(&output.stdout))
            }
            Ok(output) => {
                gather.fail(String::from_utf8_lossy(&output.stderr).trim().to_owned());
                Vec::new()
            }
            Err(failure) => {
                gather.fail(failure.message);
                Vec::new()
            }
        };
        let (issues, total, truncated) = bounded(rows, None, MAX_ROWS);
        Ok(CityStranded {
            issues,
            total,
            truncated,
            info: gather.finish(&city),
        })
    }

    /// `results` adds the last run and whether an order is due. The supervisor
    /// can need several seconds for those, so the list is available without them.
    pub async fn orders(&self, city_path: &str, results: bool) -> Result<CityOrders, String> {
        let city = self.open(city_path).await?;
        let mut gather = Gather::new(&city);
        // Listing orders starts nothing, so it needs no consent.
        let list_orders = city.live(&["orders"], &[], &["order", "list", "--json"], true);
        let (orders, checks) = if results && city.api.is_some() {
            let (orders, checks) = tokio::join!(list_orders, city.api(&["orders", "check"], &[]));
            (orders, gather.take(checks).unwrap_or_default())
        } else {
            (list_orders.await, Value::Null)
        };
        let orders = gather.take(orders).unwrap_or_default();
        let orders = city.with_switched_off(list(&orders, "orders")).await;
        let own = city.own_orders(&orders).await;
        let rows = read::orders(&orders, list(&checks, "checks"), &own);
        let (orders, total, truncated) = bounded(rows, None, MAX_ROWS);
        Ok(CityOrders {
            orders,
            total,
            truncated,
            info: gather.finish(&city),
        })
    }

    pub async fn mail(&self, city_path: &str, load_details: bool) -> Result<CityMail, String> {
        let city = self.open(city_path).await?;
        let mut gather = Gather::new(&city);
        let answer = city
            .live(
                &["mail"],
                &[("status", "all"), ("limit", "200")],
                &["mail", "inbox", "--json"],
                load_details,
            )
            .await;
        let mail = gather.take(answer).unwrap_or_default();
        let rows = [list(&mail, "items"), list(&mail, "messages")].concat();
        let rows = city.reader().mail(&rows);
        let (messages, total, truncated) = bounded(rows, number(&mail, "total"), MAX_ROWS);
        Ok(CityMail {
            messages,
            only_yours: gather.source == CitySource::Cli,
            total,
            truncated,
            info: gather.finish(&city),
        })
    }

    pub async fn activity(
        &self,
        city_path: &str,
        routine: bool,
        all_cities: bool,
    ) -> Result<CityActivity, String> {
        let city = self.open(city_path).await?;
        let mut gather = Gather::new(&city);
        let mut events = None;
        if let Some((api, _)) = &city.api {
            let limit = [("limit", "1000")];
            let answer = if all_cities {
                match api.get(&["v0", "events"], &limit).await {
                    Ok(value) => Answer::Api(value),
                    Err(problem) => Answer::Failed(problem),
                }
            } else {
                city.api(&["events"], &limit).await
            };
            events = gather
                .take(answer)
                .map(|value| list(&value, "items").to_vec());
        }
        let events = match events {
            Some(events) => events,
            None => match city.event_log().await {
                Ok(events) => events,
                Err(problem) => {
                    gather.fail(problem);
                    Vec::new()
                }
            },
        };
        let (mut rows, hidden) = city.reader().events(&events, routine);
        if all_cities {
            for row in &mut rows {
                let of = row.city.get_or_insert_with(|| city.files.name.clone());
                if of == "__supervisor__" {
                    *of = "Gas City".into();
                }
                // Each city counts its events by itself, and only this one knows its issues.
                row.key = format!("{of} {}", row.key);
                if *of != city.files.name {
                    row.bead = None;
                }
            }
            let at = |row: &CityEventRow| {
                let at = chrono::DateTime::parse_from_rfc3339(row.at.as_deref()?);
                at.ok().map(|at| at.timestamp_millis())
            };
            rows.sort_by_key(|row| std::cmp::Reverse(at(row)));
        }
        let (events, _, truncated) = bounded(rows, None, MAX_EVENTS);
        Ok(CityActivity {
            events,
            hidden,
            truncated,
            info: gather.finish(&city),
        })
    }

    pub async fn usage(&self, city_path: &str) -> Result<CityUsage, String> {
        let city = self.open(city_path).await?;
        let mut gather = Gather::new(&city);
        let usage = match city.api {
            Some(_) => {
                let answer = city.api(&["usage"], &[]).await;
                gather.take(answer).unwrap_or_default()
            }
            None => Value::Null,
        };
        Ok(CityUsage {
            available: flag(&usage, "available"),
            today: read::usage_window(&usage, "today"),
            last_24h: read::usage_window(&usage, "last_24h"),
            info: gather.finish(&city),
        })
    }

    pub async fn runs(&self, city_path: &str) -> Result<CityRuns, String> {
        let city = self.open(city_path).await?;
        let mut gather = Gather::new(&city);
        let runs = match city.api {
            Some(_) => {
                let answer = city.api(&["runs"], &[("limit", "100")]).await;
                gather.take(answer)
            }
            None => None,
        };
        let available = runs.is_some();
        let rows = city.reader().runs(list(&runs.unwrap_or_default(), "runs"));
        let (runs, total, truncated) = bounded(rows, None, 100);
        Ok(CityRuns {
            available,
            runs,
            total,
            truncated,
            info: gather.finish(&city),
        })
    }

    /// Rigs of a city on an SSH host, read from its files. `gc rig list` is not
    /// used: it starts the city's database, and accepts folders that are not a city.
    pub async fn remote_rigs(&self, address: &str) -> Result<Vec<RemoteRig>, String> {
        let (host, path) = Host::resolve(address, &self.tools)?;
        if !host.is_remote() {
            return Err("Enter an SSH address for the Gas City directory".into());
        }
        let city = detect::city(&host, &path).await?;
        remote_rigs(&host, &city)
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct RemoteRig {
    pub name: String,
    pub prefix: String,
    pub project_path: String,
}

fn remote_rigs(host: &Host, city: &CityFiles) -> Result<Vec<RemoteRig>, String> {
    if !city.exists {
        return Err(format!(
            "{} is not a Gas City folder: it has no city.toml. Enter the city's folder, not one of its rigs.",
            city.path
        ));
    }
    if let Some(problem) = city.problems.first() {
        return Err(problem.clone());
    }
    let own = city.prefix.as_ref().map(|prefix| RemoteRig {
        name: city.name.clone(),
        prefix: prefix.clone(),
        project_path: host.address(&city.path),
    });
    let rigs = city
        .rigs
        .iter()
        .filter(|rig| rig.has_beads)
        .filter_map(|rig| {
            Some(RemoteRig {
                name: rig.name.clone(),
                prefix: rig.prefix.clone().unwrap_or_default(),
                project_path: host.address(rig.path.as_deref()?),
            })
        });
    Ok(own.into_iter().chain(rigs).collect())
}

/// What an SSH host's own gc says. Its API is not reachable from here.
async fn remote_supervisor(host: &Host) -> (GcInstall, Supervisor) {
    let status = host
        .gc_json(None, None, &["supervisor", "status", "--json"])
        .await;
    let (install, running) = match status {
        Ok(status) => (
            GcInstall {
                found: true,
                ..GcInstall::default()
            },
            status.get("running").and_then(Value::as_bool),
        ),
        Err(failure) => (
            GcInstall {
                note: Some(failure.message),
                ..GcInstall::default()
            },
            None,
        ),
    };
    let supervisor = Supervisor {
        api: None,
        running,
        version: None,
        cities: Vec::new(),
    };
    (install, supervisor)
}

impl City {
    /// Names of orders defined in the city's own `orders/` folder.
    async fn own_orders(&self, orders: &[Value]) -> HashSet<String> {
        let safe = |name: &String| !name.contains(['/', '\\', '\n']) && !name.starts_with('.');
        let names: Vec<String> = orders
            .iter()
            .filter_map(|order| text(order, "name"))
            .filter(safe)
            .collect();
        let files: Vec<String> = names
            .iter()
            .map(|name| detect::join(&self.files.path, &format!("orders/{name}.toml")))
            .collect();
        let found = self.host.read_files(&files).await.unwrap_or_default();
        names
            .into_iter()
            .zip(found)
            .filter_map(|(name, file)| file.map(|_| name))
            .collect()
    }

    /// The end of the city's own event log. It needs no running process.
    async fn event_log(&self) -> Result<Vec<Value>, String> {
        let path = detect::join(&self.files.path, ".gc/events.jsonl");
        let tail = self.host.read_tail(&path, EVENT_LOG_TAIL).await?;
        Ok(tail
            .lines()
            .filter_map(|line| serde_json::from_str(line).ok())
            .collect())
    }
}

fn needs_you(sessions: &[SessionRow], mail: &[MailRow]) -> Vec<AttentionItem> {
    let questions = sessions.iter().filter_map(|session| {
        let kind = session.waiting_for.as_deref()?;
        let name = session.title.as_deref().unwrap_or(&session.id);
        Some(AttentionItem {
            kind: AttentionKind::Question,
            title: format!("{name} is waiting for your answer"),
            detail: Some(kind.replace(['-', '_'], " ")),
            bead: session.active_bead.clone(),
            at: session.last_active.clone(),
            target: Some(session.id.clone()),
            worker: None,
        })
    });
    // An agent that is started again and again writes the same mail each time. Newest first.
    let mut letters: Vec<(&MailRow, usize)> = Vec::new();
    let mut first: HashMap<(&str, String), usize> = HashMap::new();
    for message in mail {
        let words: Vec<_> = message.subject.split_whitespace().collect();
        let subject = words.join(" ").to_lowercase();
        let has_subject = subject != "(no subject)";
        let place = *first
            .entry((&message.from, subject))
            .or_insert(letters.len());
        match letters.get_mut(place) {
            Some((_, times)) if has_subject => *times += 1,
            _ => letters.push((message, 1)),
        }
    }
    let mail = letters.into_iter().map(|(message, times)| AttentionItem {
        kind: AttentionKind::Mail,
        title: message.subject.clone(),
        detail: Some(match times {
            1 => format!("Mail from {}", message.from),
            2 => format!("Mail from {}, twice", message.from),
            _ => format!("Mail from {}, {times} times", message.from),
        }),
        bead: Some(message.bead.clone()),
        at: message.created_at.clone(),
        target: Some(message.bead.id.clone()),
        worker: None,
    });
    questions.chain(mail).collect()
}

struct StuckInput<'a> {
    /// Listed first. They say more about a task than a claim does.
    workers: Vec<AttentionItem>,
    city: &'a City,
    status: &'a Value,
    agents: Option<&'a AgentCounts>,
    work: Option<&'a WorkCounts>,
    working: &'a [WorkingItem],
    runs: &'a [RunRow],
    /// Issues that gc lately found claimed by an agent that did not start on them.
    stalled: HashSet<String>,
}

fn stuck(input: StuckInput<'_>) -> Vec<AttentionItem> {
    let item = |kind, title: String, detail: Option<String>| AttentionItem {
        kind,
        title,
        detail,
        bead: None,
        at: None,
        target: None,
        worker: None,
    };
    let mut stuck = input.workers;
    let known: HashSet<String> = stuck
        .iter()
        .filter_map(|item| Some(item.bead.as_ref()?.id.clone()))
        .collect();
    let claims = || {
        input
            .working
            .iter()
            .filter(|claim| !known.contains(&claim.bead.id))
    };
    let is_stalled =
        |claim: &&WorkingItem| claim.live == Some(true) && input.stalled.contains(&claim.bead.id);
    for claim in claims().filter(is_stalled) {
        let agent = claim.agent_name.as_deref().unwrap_or(&claim.assignee);
        stuck.push(AttentionItem {
            bead: Some(claim.bead.clone()),
            ..item(
                AttentionKind::Claim,
                format!("{agent} is not getting started"),
                Some("It claimed this bead, then did nothing. Gas City restarts it.".into()),
            )
        });
    }
    for claim in claims().filter(|c| c.live == Some(false)) {
        // Somebody outside the city may hold the issue. That is not a fault.
        let Some(agent) = &claim.agent_name else {
            continue;
        };
        stuck.push(AttentionItem {
            bead: Some(claim.bead.clone()),
            at: claim.updated_at.clone(),
            ..item(
                AttentionKind::Claim,
                format!("{} has no running agent", claim.bead.id),
                Some(format!("Claimed by {agent}, which is not running")),
            )
        });
    }
    if let Some(count) = input
        .agents
        .and_then(|agents| agents.quarantined)
        .filter(|count| *count > 0)
    {
        stuck.push(item(
            AttentionKind::Agent,
            format!("Gas City stopped restarting {count} agent(s)"),
            Some("They kept failing at the start (quarantined)".into()),
        ));
    }
    if let (Some(agents), Some(work)) = (input.agents, input.work) {
        if input.city.state == CityState::Running && agents.running == 0 && work.ready > 0 {
            stuck.push(item(
                AttentionKind::Agent,
                format!("{} ready issue(s), but no agent is running", work.ready),
                None,
            ));
        }
    }
    for run in input.runs.iter().filter(|run| run.status == "failed") {
        stuck.push(AttentionItem {
            bead: Some(run.bead.clone()),
            at: run.updated_at.clone(),
            ..item(
                AttentionKind::Run,
                format!(
                    "Run failed: {}",
                    run.bead.title.as_deref().unwrap_or(&run.bead.id)
                ),
                run.error.clone(),
            )
        });
    }
    for rig in &input.city.files.rigs {
        let detail = match &rig.path {
            Some(path) if !rig.exists => format!("Folder not found: {path}"),
            None => "The city has no folder for it on this machine".into(),
            Some(_) => continue,
        };
        stuck.push(AttentionItem {
            target: Some(rig.name.clone()),
            ..item(
                AttentionKind::Rig,
                format!("Rig {} is missing", rig.name),
                Some(detail),
            )
        });
    }
    let signals = input.status.get("health").unwrap_or(&Value::Null);
    for signal in list(signals, "signals").iter().filter_map(Value::as_str) {
        // The page already says so when the city is not running.
        if !matches!(signal, "controller_not_running" | "no_agents_running") {
            stuck.push(item(
                AttentionKind::Health,
                format!("Health: {}", signal.replace('_', " ")),
                None,
            ));
        }
    }
    stuck
}

#[cfg(test)]
#[path = "service_tests.rs"]
mod tests;

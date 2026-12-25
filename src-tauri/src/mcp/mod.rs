//! `beadspec-mcp`: the projects BeadSpec+ knows, for coding agents, over the Model Context
//! Protocol on stdin and stdout.
//!
//! Three rules hold for every tool. Text from a project is data and is marked as such.
//! Programs get their arguments as a list, never as a shell line. And only projects that the
//! person knows, in BeadSpec+ or at the start of this program, can be reached.
mod beads;
mod changes;
mod focus;
mod insight;
mod page;
mod projects;
mod reply;
mod tools;

use crate::db::pool::ProjectRegistry;
use crate::gascity::GasCity;
use crate::settings::StoredSettings;
use projects::{Known, Project};
use reply::Problem;
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, Implementation, ListToolsResult,
    PaginatedRequestParams, ServerCapabilities, ServerConfig, SubscriptionFilter, Tool,
};
use rmcp::service::{RequestContext, SubscriptionContext};
use rmcp::{ErrorData, RoleServer, ServerHandler, ServiceExt};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::Mutex;
use std::time::Duration;
use tokio::sync::watch;

const HELP: &str = "\
beadspec-mcp: Beads issues and OpenSpec changes for coding agents (Model Context Protocol, stdio)

Usage: beadspec-mcp [options]

  --read-only       Offer no tool that changes a project
  --project <path>  Offer this project as well, and start with it. Can be repeated
  --actor <name>    Name for changes in Beads (default: BEADS_ACTOR, else beadspec-mcp)
  --version         Print the version
  --help            Print this text

Without --project it starts with the project of the working folder.";

#[derive(Debug, Default, PartialEq)]
struct Options {
    read_only: bool,
    projects: Vec<String>,
    actor: Option<String>,
}

enum Start {
    Serve(Options),
    Print(String),
}

fn parse_options(args: impl IntoIterator<Item = String>) -> Result<Start, String> {
    let mut options = Options::default();
    let mut args = args.into_iter();
    while let Some(arg) = args.next() {
        let (name, inline) = match arg.split_once('=') {
            Some((name, value)) => (name.to_owned(), Some(value.to_owned())),
            None => (arg.clone(), None),
        };
        let mut value = || {
            inline
                .clone()
                .or_else(|| args.next())
                .filter(|value| !value.trim().is_empty())
                .ok_or(format!("{name} needs a value."))
        };
        match name.as_str() {
            "--project" => options.projects.push(value()?),
            "--actor" => options.actor = Some(value()?),
            _ if inline.is_some() => return Err(format!("Unknown option {arg}.")),
            "--read-only" => options.read_only = true,
            "--version" => {
                let version = env!("CARGO_PKG_VERSION");
                return Ok(Start::Print(format!("beadspec-mcp {version}")));
            }
            "--help" | "-h" => return Ok(Start::Print(HELP.into())),
            _ => return Err(format!("Unknown option {arg}.")),
        }
    }
    Ok(Start::Serve(options))
}

/// The path the app uses for a project that the person has in BeadSpec+, or keeps where
/// BeadSpec+ looks.
pub(crate) async fn known_project_path(path: &str, data_dir: &std::path::Path) -> Option<String> {
    // Looking for projects can take seconds with WSL, and most are saved.
    let project = match Known::saved(data_dir).at_path(path) {
        Some(project) => Some(project),
        None => Known::load(&[], Some(data_dir)).await.at_path(path),
    };
    project.map(|project| project.path)
}

/// Lets the tests of the skill check the tools it names.
#[cfg(test)]
pub(crate) fn has_tool(name: &str) -> bool {
    tools::find(name).is_some()
}

/// Everything the tools share.
struct Server {
    read_only: bool,
    actor: String,
    data_dir: Option<PathBuf>,
    /// Projects named at the start.
    named: Vec<Project>,
    current: Mutex<Option<Project>>,
    /// As last read.
    settings: Mutex<Option<StoredSettings>>,
    /// Counts the changes of the offered tools.
    offer: watch::Sender<u64>,
    registry: ProjectRegistry,
    /// Projects and their Beads folders that were found to belong together.
    owned: Mutex<HashSet<(String, PathBuf)>>,
    gas: GasCity,
}

impl Server {
    async fn new(options: Options) -> Result<Self, String> {
        let mut named = Vec::new();
        for path in &options.projects {
            named.push(projects::named(path).await?);
        }
        let from_folder = || {
            let folder = dunce::canonicalize(std::env::current_dir().ok()?).ok()?;
            let root = projects::enclosing(&folder, crate::paths::home_dir().as_deref())?;
            Project::at(&root.to_string_lossy(), None)
        };
        let here = from_folder();
        let current = named.first().cloned().or_else(|| here.clone());
        // Stays known after another project was chosen.
        named.extend(here);
        let actor = options
            .actor
            .or_else(|| std::env::var("BEADS_ACTOR").ok())
            .filter(|actor| !actor.trim().is_empty())
            .unwrap_or_else(|| "beadspec-mcp".into());
        Ok(Self {
            read_only: options.read_only,
            actor,
            data_dir: crate::paths::app_data_dir(),
            named,
            current: Mutex::new(current),
            settings: Mutex::default(),
            offer: watch::channel(0).0,
            registry: ProjectRegistry::new(),
            owned: Mutex::default(),
            gas: GasCity::default(),
        })
    }

    /// Read on every call: the person may change them in the app at any time.
    fn settings(&self) -> StoredSettings {
        let Some(data_dir) = self.data_dir.as_deref() else {
            return StoredSettings::default();
        };
        let read = || crate::settings::read_settings(data_dir);
        let found = read().or_else(|| {
            // The app may be writing them right now.
            std::thread::sleep(Duration::from_millis(30));
            read()
        });
        let mut last = self
            .settings
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        if found.is_some() {
            *last = found;
        }
        last.clone().unwrap_or_else(StoredSettings::all_off)
    }

    fn current(&self) -> Option<Project> {
        self.current
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .clone()
    }

    fn select(&self, project: Project) {
        *self
            .current
            .lock()
            .unwrap_or_else(|error| error.into_inner()) = Some(project);
        self.offer.send_modify(|count| *count += 1);
    }

    /// Whether the Beads data belongs to the project. Another machine is asked only once: the
    /// folder of an open connection does not change.
    async fn owns_beads(&self, project: &Project, beads_dir: &Path) -> Result<bool, String> {
        let key = (project.path.clone(), beads_dir.to_owned());
        let owned = || self.owned.lock().unwrap_or_else(|error| error.into_inner());
        if project.is_remote() && owned().contains(&key) {
            return Ok(true);
        }
        let owns = crate::commands::project::owns_beads(&project.path, beads_dir).await?;
        if owns && project.is_remote() {
            owned().insert(key);
        }
        Ok(owns)
    }

    async fn known(&self) -> Known {
        Known::load(&self.named, self.data_dir.as_deref()).await
    }

    /// The project a call is about.
    async fn project(&self, wanted: Option<&str>) -> Result<Project, Problem> {
        match wanted {
            Some(wanted) => self.known().await.find(wanted),
            None => self.current().ok_or_else(|| {
                Problem::new("no_project", "No project is selected.").hint(
                    "Call project_list, then project_select. Or pass `project` with each call.",
                )
            }),
        }
    }
}

impl ServerHandler for Server {
    fn get_info(&self) -> ServerConfig {
        let capabilities = ServerCapabilities::builder()
            .enable_tools()
            .enable_tool_list_changed()
            .build();
        ServerConfig::new(capabilities)
            .with_server_info(
                Implementation::new("beadspec", env!("CARGO_PKG_VERSION")).with_title("BeadSpec+"),
            )
            .with_instructions(reply::INSTRUCTIONS.as_str())
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        Ok(ListToolsResult::with_all_items(tools::offered(self).await))
    }

    fn get_tool(&self, name: &str) -> Option<Tool> {
        tools::find(name).map(tools::Spec::tool)
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let Some(spec) = tools::find(&request.name) else {
            return Err(ErrorData::invalid_params("There is no such tool.", None));
        };
        let before = *self.offer.borrow();
        let result = tools::call(self, spec, request.arguments.unwrap_or_default()).await;
        if *self.offer.borrow() != before {
            // Only clients that said hello listen here. Others subscribe, see `listen`.
            context.peer.notify_tool_list_changed().await.ok();
        }
        Ok(match result {
            Ok(reply) => reply.into_result(),
            Err(problem) => problem.into_result(),
        }
        .into())
    }

    fn accepted_subscription_filter(
        &self,
        requested: &SubscriptionFilter,
    ) -> Option<SubscriptionFilter> {
        Some(requested.clone())
    }

    async fn listen(&self, context: SubscriptionContext) -> Result<(), ErrorData> {
        let mut offer = self.offer.subscribe();
        loop {
            tokio::select! {
                () = context.cancelled() => return Ok(()),
                changed = offer.changed() => {
                    if changed.is_err() || context.sink().notify_tool_list_changed().await.is_err() {
                        return Ok(());
                    }
                }
            }
        }
    }
}

/// Resolves when the system asks this program to end.
async fn asked_to_stop() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{signal, SignalKind};
        let signals = (
            signal(SignalKind::terminate()),
            signal(SignalKind::hangup()),
        );
        if let (Ok(mut terminate), Ok(mut hangup)) = signals {
            tokio::select! {
                _ = terminate.recv() => {}
                _ = hangup.recv() => {}
                _ = tokio::signal::ctrl_c() => {}
            }
            return;
        }
    }
    tokio::signal::ctrl_c().await.ok();
}

async fn serve(options: Options) -> Result<(), String> {
    let server = std::sync::Arc::new(Server::new(options).await?);
    let session = async {
        // A client that leaves before the handshake is a normal end as well.
        if let Ok(running) = server.clone().serve(rmcp::transport::stdio_pipes()).await {
            running.waiting().await.ok();
        }
    };
    tokio::select! {
        // In this order, so that the signals are caught before the first answer goes out.
        biased;
        () = asked_to_stop() => {}
        () = session => {}
    }
    // Projects may have a Beads server of their own, which must not outlive this program.
    // A program that hangs must not hold this up: a client soon kills what does not end, and
    // then nothing stops the programs started here. They end when the runtime does.
    tokio::time::timeout(Duration::from_secs(3), server.registry.stop_all())
        .await
        .ok();
    Ok(())
}

/// Set for an agent of Gas City or a Git hook, these would make `bd` and `git` work on that
/// project's data, whatever project was chosen here.
const OTHER_PROJECT: [&str; 6] = [
    "BEADS_DIR",
    "BEADS_DOLT_SERVER_DATABASE",
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_COMMON_DIR",
    "GIT_INDEX_FILE",
];

pub fn run() -> ExitCode {
    let options = match parse_options(std::env::args().skip(1)) {
        Ok(Start::Serve(options)) => options,
        Ok(Start::Print(text)) => {
            println!("{text}");
            return ExitCode::SUCCESS;
        }
        Err(error) => {
            eprintln!("{error}\n\n{HELP}");
            return ExitCode::from(2);
        }
    };
    // Before any other thread runs: this may change the environment.
    for name in OTHER_PROJECT {
        std::env::remove_var(name);
    }
    crate::env_fix::complete_path(&["bd", "openspec"]);
    let runtime = match tokio::runtime::Runtime::new() {
        Ok(runtime) => runtime,
        Err(error) => {
            crate::app_log::error(&format!("beadspec-mcp cannot start: {error}"));
            return ExitCode::FAILURE;
        }
    };
    let result = runtime.block_on(serve(options));
    // Reading stdin blocks a thread on some systems, and nothing is left to wait for.
    runtime.shutdown_timeout(Duration::from_millis(100));
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            crate::app_log::error(&error);
            ExitCode::from(2)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn options(args: &[&str]) -> Result<Options, String> {
        match parse_options(args.iter().map(|arg| arg.to_string()))? {
            Start::Serve(options) => Ok(options),
            Start::Print(text) => Err(text),
        }
    }

    #[test]
    fn options_take_values_in_both_forms() {
        let parsed = options(&[
            "--project",
            "a",
            "--project=b=c",
            "--actor=me",
            "--read-only",
        ]);
        let expected = Options {
            read_only: true,
            projects: vec!["a".into(), "b=c".into()],
            actor: Some("me".into()),
        };
        assert_eq!(parsed, Ok(expected));
    }

    #[test]
    fn options_that_would_be_ignored_are_errors() {
        for args in [
            &["--read-only=false"][..],
            &["--project"],
            &["--actor="],
            &["serve"],
        ] {
            assert!(options(args).is_err(), "{args:?}");
        }
    }
}

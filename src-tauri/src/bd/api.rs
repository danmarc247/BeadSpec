//! Workspace-owned Beads transport. Never retries a dispatched mutation.
#[path = "api/graph.rs"]
mod graph;
#[path = "api/input.rs"]
mod input;
#[path = "api/journal.rs"]
mod journal;
#[path = "api/policy.rs"]
mod policy;
#[path = "api/proxy.rs"]
mod proxy;
#[path = "api/store.rs"]
mod store;

use super::own_writes::OwnWrites;
use super::runner::{apply_no_window, find_bd};
use crate::ssh::SshWorkspace;
use crate::wsl::{normalize_linux_path, WslWorkspace};
pub(crate) use journal::JournalCursor;
use policy::{commit_policy_requires_cli, is_proxied_dolt_mode, supported_version};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use specta::Type;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, OnceLock, Weak};
use std::time::Duration;
pub(crate) use store::Follower;
use store::{effect_of, Effect, SnapshotStore};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::{Mutex, RwLock};

use crate::process::tethered_script;
use crate::tool_privacy::WithoutStatistics;

/// Long enough for every command that reads, or that changes a few issues.
const SHORT: Duration = Duration::from_secs(30);

pub const HISTORY_COVERAGE: &str = "Recent activity may exclude events from before live updates were enabled or outside retained history.";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Transport {
    Http,
    Cli,
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LiveUpdateMode {
    Streaming,
    Polling,
    Disabled,
    Reconnecting,
}
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ProjectBackendStatus {
    pub project_path: String,
    pub read_transport: Transport,
    pub write_transport: Transport,
    pub live_update_mode: LiveUpdateMode,
    pub journal_enabled: bool,
    /// Joined with `bd connect` to a server that Beads reads for us. It has no live updates,
    /// no history of an issue and only some of the checks.
    pub shared_server: bool,
    pub historical_coverage: String,
    pub reason: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct JournalRecord {
    pub seq: i64,
    pub ts: String,
    pub op: String,
    #[serde(default)]
    pub issue_id: String,
    #[serde(default)]
    pub actor: Option<String>,
    #[serde(default)]
    pub issue: Option<Value>,
    #[serde(default)]
    pub dep: Option<Value>,
    #[serde(default)]
    pub comment: Option<Value>,
}
#[derive(Debug, Clone, Deserialize)]
pub struct EventsPage {
    pub records: Vec<JournalRecord>,
    pub head: i64,
}
#[derive(Debug, Clone, thiserror::Error)]
pub enum FeedError {
    #[error("Live updates are disabled for this project")]
    Disabled,
    #[error("Journal history was truncated (floor {floor}, head {head})")]
    Truncated { floor: i64, head: i64 },
    #[error("Journal connection limit reached")]
    Saturated,
    #[error("{0}")]
    Other(String),
}

#[derive(Clone, Debug)]
enum WorkspaceTarget {
    Local,
    Ssh(SshWorkspace),
    Wsl(WslWorkspace),
}

impl WorkspaceTarget {
    fn parse(project_path: &str) -> Result<Self, String> {
        if let Some(ssh) = SshWorkspace::parse(project_path)? {
            return Ok(Self::Ssh(ssh));
        }
        if let Some(wsl) = WslWorkspace::parse(project_path)? {
            return Ok(Self::Wsl(wsl));
        }
        Ok(Self::Local)
    }

    fn is_ssh(&self) -> bool {
        matches!(self, Self::Ssh(_))
    }

    fn is_wsl(&self) -> bool {
        matches!(self, Self::Wsl(_))
    }

    fn is_linux_remote(&self) -> bool {
        matches!(self, Self::Ssh(_) | Self::Wsl(_))
    }
}

struct HttpSession {
    base: String,
    child: Child,
    /// Keeping stdin open tethers a `bd serve` child on macOS, Linux and in WSL, so dropping or
    /// closing the session signals a graceful shutdown even if the app crashes.
    _tether: Option<tokio::process::ChildStdin>,
    /// The same for a `bd serve` on Windows.
    #[cfg(windows)]
    _leash: Option<crate::process::Leash>,
    capabilities: HashSet<String>,
    /// The Dolt proxy that ran before this server. It belongs to someone else.
    proxy_before: Option<i64>,
}
struct Inner {
    target: WorkspaceTarget,
    binary: PathBuf,
    beads_dir: PathBuf,
    workspace: String,
    context: Value,
    actor: String,
    client: reqwest::Client,
    token: Option<String>,
    cli_gate: Arc<Mutex<()>>,
    session: Mutex<Option<HttpSession>>,
    lifecycle: Mutex<()>,
    enable_gate: Mutex<()>,
    http_fallback: AtomicBool,
    closed: AtomicBool,
    status: RwLock<ProjectBackendStatus>,
    store: Arc<SnapshotStore>,
}
#[derive(Clone)]
pub struct BeadsDataSource {
    pub project_path: String,
    inner: Arc<Inner>,
}

fn workspace_gate(path: &Path) -> Arc<Mutex<()>> {
    static GATES: OnceLock<std::sync::Mutex<HashMap<PathBuf, Weak<Mutex<()>>>>> = OnceLock::new();
    let mut gates = GATES
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    if let Some(gate) = gates.get(path).and_then(Weak::upgrade) {
        return gate;
    }
    let gate = Arc::new(Mutex::new(()));
    gates.insert(path.to_owned(), Arc::downgrade(&gate));
    gate
}

async fn native(
    binary: &Path,
    project: &str,
    args: &[&str],
    attached: bool,
    input: Option<&str>,
    timeout: Duration,
) -> Result<String, String> {
    let mut command = Command::new(binary);
    apply_no_window(&mut command);
    command.without_statistics();
    if attached {
        // Beads 1.4 refuses to open an HTTP client with its local journal enabled.
        command.env("BD_EVENTS_JOURNAL", "false");
    }
    command
        .current_dir(project)
        .args(["-C", project])
        .args(args)
        .env("BD_NON_INTERACTIVE", "1");
    // Native bd returns entire issue collections, so retain its full output.
    let output =
        super::runner::run_piped(&mut command, timeout, usize::MAX, input.map(str::as_bytes))
            .await
            .map_err(|error| match error {
                super::runner::SpawnError::Timeout { .. } => {
                    "bd command timed out; its outcome may be uncertain".to_owned()
                }
                super::runner::SpawnError::Io(error) => format!("Cannot start bd: {error}"),
            })?;
    if !output.status.success() {
        return Err(format!(
            "bd command failed: {}\n{}",
            String::from_utf8_lossy(&output.stderr).trim(),
            String::from_utf8_lossy(&output.stdout).trim()
        ));
    }
    String::from_utf8(output.stdout).map_err(|e| format!("bd returned invalid UTF-8: {e}"))
}
/// `input` is what bd reads from its standard input.
async fn run_bd(
    target: &WorkspaceTarget,
    binary: &Path,
    project: &str,
    args: &[&str],
    attached: bool,
    input: Option<&str>,
    timeout: Duration,
) -> Result<String, String> {
    match target {
        WorkspaceTarget::Ssh(remote) => {
            let mut command = vec!["env", "BD_NON_INTERACTIVE=1"];
            if attached {
                command.push("BD_EVENTS_JOURNAL=false");
            }
            command.push("bd");
            command.extend_from_slice(args);
            remote.text_with_input(&command, input, timeout).await
        }
        WorkspaceTarget::Wsl(wsl) => {
            let mut env = vec![("BD_NON_INTERACTIVE", "1")];
            if attached {
                env.push(("BD_EVENTS_JOURNAL", "false"));
            }
            let mut command = vec!["bd"];
            command.extend_from_slice(args);
            wsl.text_with_input(&command, &env, input, timeout).await
        }
        WorkspaceTarget::Local => native(binary, project, args, attached, input, timeout).await,
    }
}

fn parse_json(text: &str) -> Result<Value, String> {
    serde_json::from_str(text).map_err(|e| format!("Invalid Beads JSON: {e}"))
}
fn rows(value: Value) -> Result<Vec<Value>, String> {
    match value {
        Value::Array(array) => Ok(array),
        Value::Object(mut map) => {
            for key in ["items", "issues", "edges", "dependencies", "results"] {
                if matches!(map.get(key), Some(Value::Array(_))) {
                    if let Some(Value::Array(array)) = map.remove(key) {
                        return Ok(array);
                    }
                }
            }
            Err("Beads response did not contain a row collection".into())
        }
        _ => Err("Beads response did not contain a row collection".into()),
    }
}
fn field<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or("")
}

/// Whether the project was joined with `bd connect` to a `bd serve` elsewhere.
fn is_joined(context: &Value) -> bool {
    field(context, "backend") == "http"
}

fn uses_owned_server(context: &Value) -> bool {
    !is_joined(context) && field(context, "dolt_mode") != "embedded"
}

impl BeadsDataSource {
    pub async fn connect(
        project_path: &str,
        bd_override: &str,
        actor: &str,
    ) -> Result<Self, String> {
        tokio::time::timeout(
            Duration::from_secs(30),
            Self::connect_impl(project_path, bd_override, actor),
        )
        .await
        .map_err(|_| "Beads connection did not become ready within 30 seconds".to_string())?
    }
    async fn connect_impl(
        project_path: &str,
        bd_override: &str,
        actor: &str,
    ) -> Result<Self, String> {
        let target = WorkspaceTarget::parse(project_path)?;
        let (project_path, binary) = match &target {
            WorkspaceTarget::Ssh(remote) => (remote.to_string(), PathBuf::from("bd")),
            WorkspaceTarget::Wsl(wsl) => (wsl.to_string(), PathBuf::from("bd")),
            WorkspaceTarget::Local => {
                let path = dunce::canonicalize(project_path)
                    .map_err(|e| format!("Invalid project directory: {e}"))?;
                let binary =
                    find_bd(bd_override).ok_or("bd CLI not found — install Beads 1.3 or newer")?;
                (path.to_string_lossy().into_owned(), binary)
            }
        };
        let version = run_bd(
            &target,
            &binary,
            &project_path,
            &["version"],
            false,
            None,
            SHORT,
        )
        .await?;
        if !supported_version(&version) {
            return Err(format!(
                "BeadSpec+ requires Beads 1.3 or newer; found {}",
                version.trim()
            ));
        }
        let context = parse_json(
            &run_bd(
                &target,
                &binary,
                &project_path,
                &["context", "--json"],
                false,
                None,
                SHORT,
            )
            .await?,
        )?;
        let beads_path = field(&context, "beads_dir");
        let (beads_dir, gate_key) = match &target {
            WorkspaceTarget::Ssh(remote) => (
                PathBuf::from(beads_path),
                PathBuf::from(remote.with_path(beads_path)?.to_string()),
            ),
            WorkspaceTarget::Wsl(wsl) => (
                PathBuf::from(beads_path),
                PathBuf::from(wsl.with_path(beads_path)?.to_string()),
            ),
            WorkspaceTarget::Local => {
                let path = dunce::canonicalize(beads_path)
                    .map_err(|e| format!("Cannot resolve Beads workspace: {e}"))?;
                (path.clone(), path)
            }
        };
        let attached = is_joined(&context);
        let wants_http = !target.is_ssh() && uses_owned_server(&context);
        if attached || target.is_ssh() {
            run_bd(
                &target,
                &binary,
                &project_path,
                &["ready", "--limit", "1", "--json"],
                attached,
                None,
                SHORT,
            )
            .await?;
        }
        let is_ssh = target.is_ssh();
        let is_wsl = target.is_wsl();
        let database = field(&context, "database");
        let workspace = format!("{}#{database}", gate_key.display());
        let store = SnapshotStore::for_workspace(gate_key.clone(), database);
        let client = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(5))
            .build()
            .map_err(|e| e.to_string())?;
        let token =
            match std::env::var_os("BEADS_SERVE_TOKEN_FILE").filter(|_| wants_http && !is_wsl) {
                Some(path) => Some(
                    std::fs::read_to_string(path)
                        .map_err(|_| "Cannot read Beads authentication token file")?
                        .trim()
                        .to_owned(),
                ),
                None => None,
            };
        let source = Self {
            project_path: project_path.clone(),
            inner: Arc::new(Inner {
                target,
                binary,
                beads_dir: beads_dir.clone(),
                workspace,
                context,
                actor: actor.into(),
                client,
                token,
                cli_gate: workspace_gate(&gate_key),
                session: Mutex::new(None),
                lifecycle: Mutex::new(()),
                enable_gate: Mutex::new(()),
                http_fallback: AtomicBool::new(false),
                closed: AtomicBool::new(false),
                status: RwLock::new(ProjectBackendStatus {
                    project_path,
                    read_transport: if wants_http {
                        Transport::Http
                    } else {
                        Transport::Cli
                    },
                    write_transport: Transport::Cli,
                    live_update_mode: LiveUpdateMode::Disabled,
                    journal_enabled: false,
                    shared_server: attached,
                    historical_coverage: HISTORY_COVERAGE.into(),
                    reason: if wants_http {
                        None
                    } else if attached {
                        Some("bd reads and writes the issues on the server that this project was joined to with bd connect".into())
                    } else if is_ssh {
                        Some("Beads commands run in the project over SSH".into())
                    } else if is_wsl {
                        Some("Beads commands run inside WSL".into())
                    } else {
                        Some("Embedded projects use native Beads commands".into())
                    },
                }),
                store,
            }),
        };
        if wants_http {
            if let Err(error) = source.start_server().await {
                if is_wsl {
                    // WSL localhost forwarding may be disabled (.wslconfig); fall back cleanly to WSL CLI mode.
                    source.inner.http_fallback.store(true, Ordering::Release);
                    let mut status = source.inner.status.write().await;
                    status.read_transport = Transport::Cli;
                    status.reason = Some(format!(
                        "Beads commands run inside WSL (HTTP loopback unavailable: {error})"
                    ));
                } else {
                    return Err(error);
                }
            }
        }
        let http = source.is_http();
        source.refresh_policy().await;
        let journal = source.config_value("events-journal", None).await;
        // Journal configuration is YAML-owned; probe events for HTTP rather than infer capability.
        if http {
            match source.events_page(i64::MAX, 1).await {
                Ok(_) => {
                    let mut status = source.inner.status.write().await;
                    status.journal_enabled = true;
                    status.live_update_mode = LiveUpdateMode::Reconnecting;
                }
                Err(FeedError::Disabled) => {}
                Err(error) => {
                    source.inner.status.write().await.reason = Some(error.to_string());
                }
            }
        } else if !attached && journal.as_deref() == Some("true") {
            let mut status = source.inner.status.write().await;
            status.journal_enabled = true;
            status.live_update_mode = LiveUpdateMode::Polling;
        }
        Ok(source)
    }

    pub fn is_http(&self) -> bool {
        !self.inner.target.is_ssh()
            && !self.inner.http_fallback.load(Ordering::Acquire)
            && uses_owned_server(&self.inner.context)
    }
    /// Whether the issues are on a server that the project was joined to with `bd connect`.
    pub(crate) fn is_joined(&self) -> bool {
        is_joined(&self.inner.context)
    }
    pub(crate) fn database_name(&self) -> &str {
        field(&self.inner.context, "database")
    }
    /// The computer, folder and database of the issues. The same for all worktrees of a
    /// repository, and after a restart.
    pub fn workspace(&self) -> &str {
        &self.inner.workspace
    }
    /// What the app changed itself, for all worktrees of the workspace.
    pub fn own_writes(&self) -> &OwnWrites {
        &self.inner.store.own_writes
    }
    pub(crate) fn beads_dir(&self) -> &Path {
        &self.inner.beads_dir
    }
    /// The version of bd that this project is used with.
    pub(crate) fn bd_version(&self) -> &str {
        field(&self.inner.context, "bd_version")
    }
    pub(crate) fn is_wsl(&self) -> bool {
        self.inner.target.is_wsl()
    }
    pub(crate) fn is_ssh(&self) -> bool {
        self.inner.target.is_ssh()
    }
    pub fn actor(&self) -> &str {
        &self.inner.actor
    }
    pub async fn status(&self) -> ProjectBackendStatus {
        self.inner.status.read().await.clone()
    }
    pub async fn set_sync_mode(&self, mode: LiveUpdateMode, reason: Option<String>) {
        let mut status = self.inner.status.write().await;
        status.live_update_mode = mode;
        if reason.is_some() || status.write_transport != Transport::Cli {
            status.reason = reason;
        }
    }
    pub async fn set_journal_enabled(&self, enabled: bool) {
        self.inner.status.write().await.journal_enabled = enabled;
    }
    pub async fn refresh_journal_status(&self) -> Result<bool, String> {
        let enabled = if self.is_http() {
            match self.events_page(i64::MAX, 1).await {
                Ok(_) => true,
                Err(FeedError::Disabled) => false,
                Err(error) => return Err(error.to_string()),
            }
        } else if self.is_joined() {
            false
        } else {
            self.config_value("events-journal", None).await.as_deref() == Some("true")
        };
        self.set_journal_enabled(enabled).await;
        Ok(enabled)
    }
    pub async fn has_capability(&self, capability: &str) -> bool {
        self.inner
            .session
            .lock()
            .await
            .as_ref()
            .map(|s| s.capabilities.contains(capability))
            .unwrap_or(false)
    }
    pub async fn run_cli(&self, args: &[&str]) -> Result<String, String> {
        self.run_cli_with(args, None, SHORT).await
    }
    /// Avoid the write-side startup work of opening an embedded store. Use
    /// only for pure reads: ready, for instance, may wake expired deferrals.
    async fn run_query(&self, args: &[&str]) -> Result<String, String> {
        if self.is_embedded() {
            let mut query = args.to_vec();
            query.push("--readonly");
            self.run_cli(&query).await
        } else {
            self.run_cli(args).await
        }
    }

    /// `input` is what bd reads from its standard input.
    pub async fn run_cli_with(
        &self,
        args: &[&str],
        input: Option<&str>,
        timeout: Duration,
    ) -> Result<String, String> {
        let _turn = self.turn(args).await?;
        let own = self.inner.store.own_writes.begin(args);
        let (actor_args, input) = input::prepare(&self.inner.target, self.actor(), args, input)?;
        let output = run_bd(
            &self.inner.target,
            &self.inner.binary,
            &self.project_path,
            &actor_args,
            self.is_joined(),
            input,
            timeout,
        )
        .await?;
        if let Some(own) = own {
            own.done(&output);
        }
        Ok(output)
    }
    /// Held while a bd command runs. Only one works on the files of a database at a time.
    async fn turn(&self, args: &[&str]) -> Result<impl Sized + '_, String> {
        if self.inner.closed.load(Ordering::Acquire) {
            return Err("Project is disconnected".into());
        }
        let write = self.inner.store.writing(effect_of(args));
        let gate = if self.is_http() {
            None
        } else {
            Some(self.inner.cli_gate.lock().await)
        };
        Ok((write, gate))
    }

    async fn config_value(&self, key: &str, known: Option<&Value>) -> Option<String> {
        if let Some(value) = known
            .and_then(Value::as_array)
            .and_then(|entries| entries.iter().find(|entry| field(entry, "key") == key))
            .and_then(|entry| entry.get("value"))
        {
            return Some(
                value
                    .as_str()
                    .map(str::to_owned)
                    .unwrap_or_else(|| value.to_string()),
            );
        }
        let text = self.run_cli(&["config", "get", key, "--json"]).await.ok()?;
        let value = parse_json(&text).ok()?;
        let value = value.get("value").unwrap_or(&value);
        Some(
            value
                .as_str()
                .map(str::to_owned)
                .unwrap_or_else(|| value.to_string()),
        )
    }
    async fn refresh_policy(&self) -> bool {
        if !self.is_http() {
            return true;
        }
        let config = self
            .run_cli(&["config", "show", "--json"])
            .await
            .ok()
            .and_then(|text| parse_json(&text).ok());
        let commit = self.config_value("dolt.auto-commit", config.as_ref()).await;
        let export = self.config_value("export.auto", config.as_ref()).await;
        let push = self.config_value("dolt.auto-push", config.as_ref()).await;
        let backup = self.config_value("backup.enabled", None).await;
        let local_only = self.config_value("dolt.local-only", config.as_ref()).await;
        let mode = field(&self.inner.context, "dolt_mode");
        let policy = match (commit, export, push, backup, local_only) {
            (Some(commit), Some(export), Some(push), Some(backup), Some(local_only)) => {
                commit_policy_requires_cli(mode, &commit)
                    || (!is_proxied_dolt_mode(mode)
                        && (export == "true"
                            || backup == "true"
                            || (push == "true" && local_only != "true")))
            }
            _ => true,
        };
        let mut status = self.inner.status.write().await;
        status.write_transport = if policy {
            Transport::Cli
        } else {
            Transport::Http
        };
        if policy {
            status.reason = Some(
                "Native writes preserve workspace hooks and command-side maintenance policies"
                    .into(),
            );
        }
        policy
    }
    async fn relevant_hook(&self, args: &[&str]) -> bool {
        if self.inner.target.is_wsl() {
            // Linux executable bits are not reliably reflected over 9P on Windows;
            // route WSL writes through `bd` inside WSL so workspace hooks execute properly.
            return true;
        }
        let hook = match args.first().copied().unwrap_or("") {
            "create" => "on_create",
            "close" => "on_close",
            "delete" | "config" => return false,
            _ => "on_update",
        };
        if self.config_value("no-hooks", None).await.as_deref() == Some("true") {
            return false;
        }
        let names = if args.first() == Some(&"create")
            && args
                .iter()
                .any(|arg| arg.starts_with("--deps") || arg.starts_with("--parent"))
        {
            vec![hook, "on_update"]
        } else {
            vec![hook]
        };
        names.into_iter().any(|hook| {
            let path = self.inner.beads_dir.join("hooks").join(hook);
            match std::fs::metadata(path) {
                Ok(metadata) if metadata.is_file() => {
                    #[cfg(unix)]
                    {
                        use std::os::unix::fs::PermissionsExt;
                        metadata.permissions().mode() & 0o111 != 0
                    }
                    #[cfg(not(unix))]
                    {
                        true
                    }
                }
                _ => false,
            }
        })
    }

    fn stamped(&self, request: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
        let request = match &self.inner.token {
            Some(token) => request.bearer_auth(token),
            None => request,
        };
        let id = field(&self.inner.context, "project_id");
        if id.is_empty() {
            request
        } else {
            request.header("Bd-Project-Id", id)
        }
    }
    async fn base(&self) -> Result<String, String> {
        if self.inner.closed.load(Ordering::Acquire) {
            return Err("Project is disconnected".into());
        }
        {
            let mut session = self.inner.session.lock().await;
            let alive = if let Some(server) = session.as_mut() {
                server
                    .child
                    .try_wait()
                    .map_err(|e| e.to_string())?
                    .is_none()
            } else {
                false
            };
            if alive {
                if let Some(server) = session.as_ref() {
                    return Ok(server.base.clone());
                }
            }
        }
        // Serialize reaping + detached Dolt proxy cleanup with server startup/stop
        // so an exited session cannot clean up a newly spawned server's `proxy.pid`.
        let _lifecycle = self.inner.lifecycle.lock().await;
        if self.inner.closed.load(Ordering::Acquire) {
            return Err("Project is disconnected".into());
        }
        let reaped = {
            let mut session = self.inner.session.lock().await;
            let exited = if let Some(server) = session.as_mut() {
                if server
                    .child
                    .try_wait()
                    .map_err(|e| e.to_string())?
                    .is_some()
                {
                    session.take()
                } else {
                    None
                }
            } else {
                None
            };
            if let Some(server) = session.as_ref() {
                return Ok(server.base.clone());
            }
            exited
        };
        if let Some(server) = reaped {
            if let Some(beads_dir) = self.local_beads_dir() {
                proxy::end_after(beads_dir, server.proxy_before).await;
            }
        }
        self.set_sync_mode(
            LiveUpdateMode::Reconnecting,
            Some("Restarting the owned Beads HTTP server".into()),
        )
        .await;
        self.start_server_locked().await?;
        self.inner
            .session
            .lock()
            .await
            .as_ref()
            .map(|s| s.base.clone())
            .ok_or("Beads HTTP server is not running".into())
    }
    async fn request(
        &self,
        method: &str,
        path: &str,
        query: &[(&str, String)],
        body: Option<&Value>,
    ) -> Result<reqwest::Response, String> {
        let base = self.base().await?;
        let method = reqwest::Method::from_bytes(method.as_bytes()).map_err(|e| e.to_string())?;
        let mut request = self
            .stamped(
                self.inner
                    .client
                    .request(method, format!("{base}/v0/beads{path}"))
                    .query(query),
            )
            .timeout(Duration::from_secs(30));
        if let Some(body) = body {
            request = request.json(body);
        }
        request
            .send()
            .await
            .map_err(|e| format!("Beads request failed; mutation outcome may be uncertain: {e}"))
    }
    async fn success_text(response: reqwest::Response) -> Result<String, String> {
        let status = response.status();
        let text = response.text().await.map_err(|e| e.to_string())?;
        if status.is_success() {
            Ok(text)
        } else {
            Err(problem_message(status.as_u16(), &parse_json(&text)?))
        }
    }
    async fn json_response(response: reqwest::Response) -> Result<Value, String> {
        parse_json(&Self::success_text(response).await?)
    }
    async fn get_json(&self, path: &str, query: &[(&str, String)]) -> Result<Value, String> {
        Self::json_response(self.request("GET", path, query, None).await?).await
    }

    pub async fn get_issue(&self, id: &str) -> Result<Value, String> {
        self.read_issue(id, true).await
    }

    /// The detail panel loads history separately and only needs the identity of neighbours.
    pub(crate) async fn detail_issue(&self, id: &str) -> Result<Value, String> {
        self.read_issue(id, false).await
    }

    async fn read_issue(&self, id: &str, full: bool) -> Result<Value, String> {
        if !self.is_http() || !self.has_capability("issues.get").await {
            let option = if full {
                "--include-comments"
            } else {
                "--brief-deps"
            };
            let args = ["show", id, "--json", option, "--include-dependents"];
            let text = if full {
                self.run_cli(&args).await?
            } else {
                self.run_query(&args).await?
            };
            return match parse_json(&text)? {
                Value::Array(array) => array.into_iter().next().ok_or("Issue not found".into()),
                value => Ok(value),
            };
        }
        let option = if full {
            "include_comments"
        } else {
            "brief_deps"
        };
        let mut value = self
            .get_json(
                &format!("/issues/{}", encode_segment(id)),
                &[
                    (option, "true".into()),
                    ("include_dependents", "true".into()),
                ],
            )
            .await?;
        Ok(value.get_mut("issue").map(Value::take).unwrap_or(value))
    }
    pub async fn dependencies(&self, ids: &[String]) -> Result<Vec<Value>, String> {
        let mut result = Vec::new();
        if self.is_http() && self.has_capability("dependencies.list").await {
            for chunk in ids.chunks(100) {
                let query: Vec<_> = chunk.iter().map(|id| ("issue_id", id.clone())).collect();
                result.extend(rows(self.get_json("/dependencies", &query).await?)?);
            }
        } else {
            for chunk in ids.chunks(100) {
                let mut args = vec!["dep", "list"];
                args.extend(chunk.iter().map(String::as_str));
                // Beads 1.3's single-ID form projects related issue rows and omits
                // missing/external targets. Two anchors select its raw edge batch form.
                if chunk.len() == 1 {
                    args.push(chunk[0].as_str());
                }
                args.push("--json");
                result.extend(rows(parse_json(&self.run_cli(&args).await?)?)?);
            }
        }
        let mut seen = HashSet::new();
        result.retain(|edge| {
            seen.insert((
                field(edge, "issue_id").to_owned(),
                field(edge, "depends_on_id").to_owned(),
                field(edge, "type").to_owned(),
            ))
        });
        Ok(result)
    }
    pub async fn ready(&self, epic: Option<&str>) -> Result<Vec<Value>, String> {
        if self.is_http() && self.has_capability("ready.list").await {
            let mut query = vec![("limit", "0".into())];
            if let Some(epic) = epic {
                query.push(("parent", epic.into()));
            }
            return rows(self.get_json("/ready", &query).await?);
        }
        let mut args = vec!["ready", "--json", "--limit", "0"];
        if let Some(epic) = epic {
            args.extend(["--parent", epic]);
        }
        rows(parse_json(&self.run_cli(&args).await?)?)
    }
    /// Ready and blocked rows with Beads' own reasons. `--explain` only exists in the
    /// CLI, so HTTP projects use it too. Where it is unavailable (older Beads, attached
    /// projects), the plain ready list still decides what is ready, without reasons.
    pub async fn ready_explained(&self) -> Result<(Vec<Value>, Vec<Value>), String> {
        let explained = self
            .run_cli(&["ready", "--explain", "--json", "--limit", "0"])
            .await
            .and_then(|text| parse_json(&text));
        if let Ok(value) = explained {
            if let Some(ready) = value.get("ready") {
                let list = |rows: Option<&Value>| {
                    rows.and_then(Value::as_array).cloned().unwrap_or_default()
                };
                return Ok((list(Some(ready)), list(value.get("blocked"))));
            }
        }
        Ok((self.ready(None).await?, Vec::new()))
    }
    /// Open issues that `id` has to wait for before it can be closed.
    pub(crate) async fn open_blockers(&self, id: &str) -> Result<Vec<String>, String> {
        let edges = self.dependencies(&[id.to_owned()]).await?;
        let mut blockers = Vec::new();
        for edge in edges {
            if field(&edge, "issue_id") != id || field(&edge, "type") != "blocks" {
                continue;
            }
            let target = field(&edge, "depends_on_id");
            if let Ok(issue) = self.get_issue(target).await {
                if field(&issue, "status") != "closed" {
                    blockers.push(target.to_owned());
                }
            }
        }
        Ok(blockers)
    }
    async fn blocked_close_message(&self, id: &str) -> Option<String> {
        let blockers = self.open_blockers(id).await.ok()?;
        (!blockers.is_empty()).then(|| format!("blocked by open issues [{}]", blockers.join(", ")))
    }

    pub async fn write(
        &self,
        args: &[&str],
        capability: &str,
        method: &str,
        path: &str,
        mut body: Value,
    ) -> Result<String, String> {
        if !self.is_http()
            || !self.has_capability(capability).await
            || self.refresh_policy().await
            || self.relevant_hook(args).await
        {
            self.inner.status.write().await.write_transport = Transport::Cli;
            let result = self.run_cli(args).await;
            if let (Err(error), ["close", id, ..]) = (&result, args) {
                if error.contains("cannot close blocked issue") {
                    if let Some(message) = self.blocked_close_message(id).await {
                        return Err(message);
                    }
                }
            }
            return result;
        }
        if let Some(object) = body.as_object_mut() {
            if capability == "issues.addComment" {
                object.entry("author").or_insert(json!(self.actor()));
            } else {
                object.entry("actor").or_insert(json!(self.actor()));
            }
        }
        let _write = self.inner.store.writing(Effect::Journaled);
        let own = self.inner.store.own_writes.begin(args);
        // No retry/fallback past this dispatch boundary: a lost response may have committed.
        let response = self.request(method, path, &[], Some(&body)).await?;
        let status = response.status();
        let value: Value = response.json().await.map_err(|error| {
            format!(
                "Beads mutation response could not be decoded; refresh before retrying: {error}"
            )
        })?;
        if !status.is_success() {
            // A policy refusal committed nothing. Read the current raw graph for the
            // existing blocker UI; this is a read only follow-up, never a write retry.
            if capability == "issues.close"
                && field(&value, "code") == "not_closable"
                && value.get("open_children").is_none()
            {
                if let Some(id) = args.get(1) {
                    if let Some(message) = self.blocked_close_message(id).await {
                        return Err(message);
                    }
                }
            }
            return Err(problem_message(status.as_u16(), &value));
        }
        if capability == "issues.create" {
            let id = field(value.get("issue").unwrap_or(&value), "id");
            if id.is_empty() {
                return Err(
                    "Beads created an issue but returned no ID; refresh before retrying".into(),
                );
            }
            let created = format!("Created issue: {id}");
            if let Some(own) = own {
                own.done(&created);
            }
            return Ok(created);
        }
        if let Some(own) = own {
            own.done("");
        }
        Ok(value.to_string())
    }

    pub async fn events_page(&self, since: i64, limit: u32) -> Result<EventsPage, FeedError> {
        let response = self
            .request(
                "GET",
                "/events",
                &[("since", since.to_string()), ("limit", limit.to_string())],
                None,
            )
            .await
            .map_err(FeedError::Other)?;
        let status = response.status().as_u16();
        let value: Value = response
            .json()
            .await
            .map_err(|e| FeedError::Other(e.to_string()))?;
        if status >= 400 {
            return Err(feed_problem(status, &value));
        }
        serde_json::from_value(value).map_err(|e| FeedError::Other(e.to_string()))
    }
    pub async fn open_event_stream(&self, since: i64) -> Result<reqwest::Response, FeedError> {
        let base = self.base().await.map_err(FeedError::Other)?;
        // Bound the handshake only: a healthy SSE response body is intentionally long lived.
        let send = self
            .stamped(
                self.inner
                    .client
                    .get(format!("{base}/v0/beads/events:watch"))
                    .query(&[("since", since.to_string())]),
            )
            .send();
        let response = tokio::time::timeout(Duration::from_secs(10), send)
            .await
            .map_err(|_| FeedError::Other("Journal stream handshake timed out".into()))?
            .map_err(|error| FeedError::Other(error.to_string()))?;
        if response.status().is_success() {
            return Ok(response);
        }
        let status = response.status().as_u16();
        let value: Value = tokio::time::timeout(Duration::from_secs(10), response.json())
            .await
            .map_err(|_| FeedError::Other("Journal error response timed out".into()))?
            .map_err(|error| FeedError::Other(error.to_string()))?;
        Err(feed_problem(status, &value))
    }

    async fn start_server(&self) -> Result<(), String> {
        let _lifecycle = self.inner.lifecycle.lock().await;
        self.start_server_locked().await
    }
    async fn start_server_locked(&self) -> Result<(), String> {
        if self.inner.closed.load(Ordering::Acquire) {
            return Err("Project is disconnected".into());
        }
        if self.inner.session.lock().await.is_some() {
            return Ok(());
        }
        let local_beads_dir = self.local_beads_dir();
        let proxy_before = match local_beads_dir {
            Some(beads_dir) => proxy::running(beads_dir).await,
            None => None,
        };
        let (mut child, tether) = match &self.inner.target {
            WorkspaceTarget::Wsl(wsl) => {
                let (child, tether) = wsl.spawn_tethered_bd_serve().await?;
                (child, Some(tether))
            }
            _ => {
                let serve = ["-C", &self.project_path, "serve", "--addr", "127.0.0.1:0"];
                let mut command;
                if cfg!(unix) {
                    command = Command::new("/bin/sh");
                    command
                        .args(["-c", &tethered_script("\"$@\""), "sh"])
                        .arg(&self.inner.binary)
                        .stdin(Stdio::piped());
                } else {
                    command = Command::new(&self.inner.binary);
                    command.stdin(Stdio::null());
                }
                apply_no_window(&mut command);
                let mut child = command
                    .without_statistics()
                    .current_dir(&self.project_path)
                    .args(serve)
                    .env("BD_NON_INTERACTIVE", "1")
                    .stdout(Stdio::piped())
                    .stderr(Stdio::piped())
                    .kill_on_drop(true)
                    .spawn()
                    .map_err(|e| format!("Cannot start Beads HTTP server: {e}"))?;
                let tether = child.stdin.take();
                (child, tether)
            }
        };
        #[cfg(windows)]
        let leash = crate::process::Leash::on(&child)
            .map_err(|error| {
                crate::app_log::warn(&format!("bd serve could outlive BeadSpec+: {error}"))
            })
            .ok();
        // Give WSL startup a tighter budget than connect()'s 30s timeout so that
        // disabled WSL localhost forwarding falls back cleanly to WSL CLI mode.
        let startup_timeout = if self.inner.target.is_wsl() {
            Duration::from_secs(12)
        } else {
            Duration::from_secs(30)
        };
        let ready = tokio::time::timeout(startup_timeout, async {
            let stderr = child.stderr.take().expect("stderr piped");
            let diagnostics = Arc::new(Mutex::new(String::new()));
            let diagnostic_copy = diagnostics.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    let mut output = diagnostic_copy.lock().await;
                    if output.len() < 8192 {
                        output.push_str(&line);
                        output.push('\n');
                    }
                }
            });
            let mut lines = BufReader::new(child.stdout.take().expect("stdout piped")).lines();
            let base = loop {
                match lines.next_line().await.map_err(|e| e.to_string())? {
                    Some(line) => {
                        if let Some(base) = line.strip_prefix("bd serve: listening on ") {
                            let url = reqwest::Url::parse(base)
                                .map_err(|_| "Invalid Beads server address")?;
                            if url.scheme() != "http"
                                || url.host_str() != Some("127.0.0.1")
                                || url.port().is_none()
                            {
                                return Err(
                                    "Beads server did not bind the requested loopback address"
                                        .into(),
                                );
                            }
                            break base.trim_end_matches('/').to_string();
                        }
                    }
                    None => {
                        let _ = child.wait().await;
                        return Err(format!(
                            "Beads server exited during startup: {}",
                            diagnostics.lock().await
                        ));
                    }
                }
            };
            tokio::spawn(async move { while let Ok(Some(_)) = lines.next_line().await {} });
            loop {
                if child.try_wait().map_err(|e| e.to_string())?.is_some() {
                    return Err(format!("Beads server exited: {}", diagnostics.lock().await));
                }
                let request = self
                    .stamped(self.inner.client.get(format!("{base}/v0/beads/context")))
                    .timeout(Duration::from_secs(2));
                let last_error = match request.send().await {
                    Ok(response) => match Self::json_response(response).await {
                        Ok(context) => {
                            verify_context(
                                &self.inner.context,
                                &context,
                                self.inner.target.is_linux_remote(),
                            )?;
                            let readiness = self
                                .stamped(
                                    self.inner
                                        .client
                                        .get(format!("{base}/v0/beads/ready?limit=1")),
                                )
                                .timeout(Duration::from_secs(2))
                                .send()
                                .await;
                            if matches!(&readiness, Ok(response) if response.status().is_success())
                            {
                                let capabilities = context
                                    .get("capabilities")
                                    .and_then(Value::as_array)
                                    .ok_or("Beads context omitted capabilities")?
                                    .iter()
                                    .filter_map(Value::as_str)
                                    .map(str::to_owned)
                                    .collect();
                                if self.inner.closed.load(Ordering::Acquire) {
                                    return Err("Project is disconnected".into());
                                }
                                return Ok((base, capabilities));
                            }
                            "Beads data readiness check failed".to_string()
                        }
                        Err(error) => error,
                    },
                    Err(error) => error.to_string(),
                };
                tokio::time::sleep(Duration::from_millis(100)).await;
                if !last_error.is_empty() {
                    self.inner.status.write().await.reason = Some(last_error.clone());
                }
            }
        })
        .await;
        match ready {
            Ok(Ok((base, capabilities))) => {
                *self.inner.session.lock().await = Some(HttpSession {
                    base,
                    child,
                    _tether: tether,
                    #[cfg(windows)]
                    _leash: leash,
                    capabilities,
                    proxy_before,
                });
                Ok(())
            }
            Ok(Err(error)) => {
                shutdown_server_child(child, tether, local_beads_dir, proxy_before).await;
                Err(error)
            }
            Err(_) => {
                shutdown_server_child(child, tether, local_beads_dir, proxy_before).await;
                Err(format!(
                    "Beads HTTP server did not become ready within {} seconds",
                    startup_timeout.as_secs()
                ))
            }
        }
    }
    fn local_beads_dir(&self) -> Option<&Path> {
        (!self.inner.target.is_linux_remote()).then_some(self.inner.beads_dir.as_path())
    }
    pub async fn stop(&self) {
        if !self.inner.closed.swap(true, Ordering::AcqRel) {
            self.inner.store.close();
        }
        let _lifecycle = self.inner.lifecycle.lock().await;
        self.stop_server_locked().await;
    }
    async fn stop_server_locked(&self) {
        let local_beads_dir = self.local_beads_dir();
        if let Some(mut session) = self.inner.session.lock().await.take() {
            shutdown_server_child(
                session.child,
                session._tether.take(),
                local_beads_dir,
                session.proxy_before,
            )
            .await;
        }
    }
    pub async fn enable_journal(&self) -> Result<ProjectBackendStatus, String> {
        if self.is_joined() {
            return Err("Beads has no live updates for a project joined with bd connect".into());
        }
        let _enable = self.inner.enable_gate.lock().await;
        self.run_cli(&["config", "set", "events-journal", "true"])
            .await?;
        let lifecycle = self.inner.lifecycle.lock().await;
        if self.inner.closed.load(Ordering::Acquire) {
            return Err("Project is disconnected".into());
        }
        if self.is_http() {
            self.stop_server_locked().await;
            if let Err(error) = self.start_server_locked().await {
                self.set_sync_mode(LiveUpdateMode::Reconnecting, Some(error.clone()))
                    .await;
                return Err(error);
            }
        }
        drop(lifecycle);
        if !self.refresh_journal_status().await? {
            return Err(
                "Live updates remain disabled; check environment overrides for events-journal"
                    .into(),
            );
        }
        let mut status = self.inner.status.write().await;
        status.live_update_mode = if self.is_http() {
            LiveUpdateMode::Reconnecting
        } else {
            LiveUpdateMode::Polling
        };
        Ok(status.clone())
    }
}

/// Shut down an owned `bd serve` child process.
/// When a stdin tether is present (everywhere but on Windows itself), close stdin first and allow a brief
/// grace window so the Linux wrapper receives EOF and terminates `bd serve`
/// cleanly before we fall back to forceful termination.
async fn shutdown_server_child(
    mut child: Child,
    tether: Option<tokio::process::ChildStdin>,
    local_beads_dir: Option<&Path>,
    proxy_before: Option<i64>,
) {
    if let Some(tether) = tether {
        drop(tether);
        if tokio::time::timeout(Duration::from_secs(3), child.wait())
            .await
            .is_ok()
        {
            if let Some(beads_dir) = local_beads_dir {
                proxy::end_after(beads_dir, proxy_before).await;
            }
            return;
        }
    }
    let _ = child.kill().await;
    let _ = child.wait().await;
    if let Some(beads_dir) = local_beads_dir {
        proxy::end_after(beads_dir, proxy_before).await;
    }
}

pub(crate) fn encode_segment(segment: &str) -> String {
    let mut url = reqwest::Url::parse("http://127.0.0.1/").expect("valid URL");
    url.path_segments_mut()
        .expect("hierarchical URL")
        .push(segment);
    url.path().trim_start_matches('/').to_string()
}
fn verify_context(expected: &Value, received: &Value, is_linux_remote: bool) -> Result<(), String> {
    if field(received, "api_version") != "v0" || !supported_version(field(received, "bd_version")) {
        return Err("Unsupported Beads HTTP API version".into());
    }
    for key in ["project_id", "database", "backend", "dolt_mode"] {
        if field(expected, key) != field(received, key) {
            return Err(format!("Beads server workspace identity mismatch ({key})"));
        }
    }
    if let Some(path) = received.get("beads_dir").and_then(Value::as_str) {
        let same = if is_linux_remote {
            normalize_linux_path(path).ok()
                == normalize_linux_path(field(expected, "beads_dir")).ok()
        } else {
            dunce::canonicalize(path).ok() == dunce::canonicalize(field(expected, "beads_dir")).ok()
        };
        if !same {
            return Err("Beads server workspace directory mismatch".into());
        }
    }
    Ok(())
}
fn problem_message(status: u16, problem: &Value) -> String {
    let mut blockers = Vec::new();
    for key in [
        "blockers",
        "blocking_ids",
        "blocking_issue_ids",
        "open_blockers",
        "open_children",
    ] {
        if let Some(ids) = problem.get(key).and_then(Value::as_array) {
            blockers.extend(
                ids.iter()
                    .filter_map(|id| id.as_str().or_else(|| id.get("id").and_then(Value::as_str)))
                    .map(str::to_owned),
            );
        }
    }
    if !blockers.is_empty() {
        return format!("blocked by open issues [{}]", blockers.join(", "));
    }
    format!(
        "Beads HTTP {status}: {}",
        problem
            .get("detail")
            .or_else(|| problem.get("reason"))
            .or_else(|| problem.get("title"))
            .and_then(Value::as_str)
            .unwrap_or("request refused")
    )
}
fn feed_problem(status: u16, problem: &Value) -> FeedError {
    if status == 409
        && (field(problem, "code") == "events_journal_disabled"
            || field(problem, "reason") == "events_journal_disabled")
    {
        return FeedError::Disabled;
    }
    if status == 410 {
        return FeedError::Truncated {
            floor: problem.get("floor").and_then(Value::as_i64).unwrap_or(0),
            head: problem.get("head").and_then(Value::as_i64).unwrap_or(0),
        };
    }
    if status == 503 {
        return FeedError::Saturated;
    }
    FeedError::Other(problem_message(status, problem))
}

// They need a program that stands in for bd.
#[cfg(all(test, unix))]
#[path = "api/tests.rs"]
mod transport_tests;

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[tokio::test]
    async fn task_detail_reads_only_its_own_edges_and_preserves_both_directions() {
        let directory = tempfile::tempdir().unwrap();
        let binary = directory.path().join("bd");
        crate::test_programs::write_program(
            &binary,
            r#"#!/bin/sh
shift 4
printf '%s\n' "$*" >> calls
case "$*" in
  'show B-task --json --brief-deps --include-dependents --readonly')
    printf '%s\n' '[{"id":"B-task","title":"Task","dependents":[{"id":"B-child","dependency_type":"blocks"},{"id":"B-child","dependency_type":"related"},{"id":"B-closed","status":"closed","dependency_type":"parent-child"}]}]' ;;
  'dep list B-task B-task --json')
    printf '%s\n' '[{"issue_id":"B-task","depends_on_id":"other:missing","type":"related"},{"issue_id":"B-task","depends_on_id":"B-epic","type":"parent-child"}]' ;;
  *) printf 'Unexpected project-wide or unscoped read: %s\n' "$*" >&2; exit 1 ;;
esac
"#,
        );
        let project_path = directory.path().to_string_lossy().into_owned();
        let source = BeadsDataSource {
            project_path: project_path.clone(),
            inner: Arc::new(Inner {
                workspace: String::new(),
                target: WorkspaceTarget::Local,
                binary,
                beads_dir: directory.path().to_owned(),
                context: json!({"dolt_mode":"embedded"}),
                actor: "test".into(),
                client: reqwest::Client::builder().no_proxy().build().unwrap(),
                token: None,
                cli_gate: workspace_gate(directory.path()),
                session: Mutex::new(None),
                lifecycle: Mutex::new(()),
                enable_gate: Mutex::new(()),
                http_fallback: AtomicBool::new(false),
                closed: AtomicBool::new(false),
                status: RwLock::new(ProjectBackendStatus {
                    project_path,
                    read_transport: Transport::Cli,
                    write_transport: Transport::Cli,
                    live_update_mode: LiveUpdateMode::Disabled,
                    journal_enabled: false,
                    shared_server: false,
                    historical_coverage: HISTORY_COVERAGE.into(),
                    reason: None,
                }),
                store: Default::default(),
            }),
        };
        let detail = crate::commands::read::load_task_detail(&source, "B-task")
            .await
            .unwrap();
        assert_eq!(detail.dependencies, ["other:missing", "B-epic"]);
        assert_eq!(detail.dependents, ["B-child", "B-closed"]);
        assert_eq!(
            std::fs::read_to_string(directory.path().join("calls"))
                .unwrap()
                .lines()
                .count(),
            2
        );
    }
    #[test]
    fn redirected_embedded_workspaces_share_one_cli_gate() {
        let directory = tempfile::tempdir().unwrap();
        let first = workspace_gate(directory.path());
        let second = workspace_gate(directory.path());
        assert!(Arc::ptr_eq(&first, &second));
        let other = tempfile::tempdir().unwrap();
        assert!(!Arc::ptr_eq(&first, &workspace_gate(other.path())));
    }
    #[test]
    fn rejects_different_workspace() {
        let expected =
            json!({"project_id":"one","database":"db","backend":"dolt","dolt_mode":"server"});
        let received = json!({"api_version":"v0","bd_version":"1.3.0","project_id":"two","database":"db","backend":"dolt","dolt_mode":"server"});
        assert!(verify_context(&expected, &received, false)
            .unwrap_err()
            .contains("project_id"));
    }
    #[test]
    fn accepts_opaque_project_identity_without_host_paths() {
        let expected =
            json!({"project_id":"uuid","database":"db","backend":"dolt","dolt_mode":"server"});
        let received = json!({"api_version":"v0","bd_version":"1.3.0","project_id":"uuid","database":"db","backend":"dolt","dolt_mode":"server"});
        assert!(verify_context(&expected, &received, false).is_ok());
    }
    #[test]
    fn verifies_wsl_linux_beads_dir_without_local_canonicalize() {
        let expected = json!({"project_id":"uuid","database":"db","backend":"dolt","dolt_mode":"server","beads_dir":"/home/alice/proj/.beads/"});
        let matching = json!({"api_version":"v0","bd_version":"1.4.1","project_id":"uuid","database":"db","backend":"dolt","dolt_mode":"server","beads_dir":"/home/alice//proj/.beads"});
        let different = json!({"api_version":"v0","bd_version":"1.4.1","project_id":"uuid","database":"db","backend":"dolt","dolt_mode":"server","beads_dir":"/home/alice/other/.beads"});
        assert!(verify_context(&expected, &matching, true).is_ok());
        assert!(verify_context(&expected, &different, true).is_err());
    }
    #[test]
    fn recognizes_feed_recovery_errors() {
        assert!(matches!(
            feed_problem(409, &json!({"code":"events_journal_disabled"})),
            FeedError::Disabled
        ));
        assert!(matches!(
            feed_problem(410, &json!({"floor":12,"head":40})),
            FeedError::Truncated {
                floor: 12,
                head: 40
            }
        ));
        assert!(matches!(
            feed_problem(503, &json!({})),
            FeedError::Saturated
        ));
    }
    #[test]
    fn preserves_blocker_error_contract() {
        assert_eq!(
            problem_message(409, &json!({"blockers":["B-1","B-2"]})),
            "blocked by open issues [B-1, B-2]"
        );
    }
    #[test]
    fn encodes_issue_id_as_one_path_segment() {
        assert_eq!(encode_segment("a/b?x"), "a%2Fb%3Fx");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn shutdown_server_child_waits_for_tethered_eof_cleanup_before_killing() {
        let dir = tempfile::tempdir().unwrap();
        let marker = dir.path().join("cleaned-up");
        let mut child = Command::new("/bin/sh")
            .args([
                "-c",
                &format!("cat >/dev/null; sleep 0.05; touch '{}'", marker.display()),
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        let tether = child.stdin.take();
        shutdown_server_child(child, tether, None, None).await;
        assert!(
            marker.exists(),
            "tethered child was killed before stdin EOF cleanup could finish"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn shutdown_server_child_terminates_port_verified_detached_dolt_proxy() {
        let dir = tempfile::tempdir().unwrap();
        let dolt_dir = dir.path().join("dolt");
        std::fs::create_dir_all(&dolt_dir).unwrap();

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let mut proxy_child = Command::new("sleep")
            .arg("60")
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        let proxy_pid = proxy_child.id().unwrap();
        std::fs::write(
            dolt_dir.join("proxy.pid"),
            format!(r#"{{"pid": {proxy_pid}, "port": {port}}}"#),
        )
        .unwrap();

        let server_child = Command::new("sleep")
            .arg("60")
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        shutdown_server_child(server_child, None, Some(dir.path()), None).await;

        let exited = tokio::time::timeout(Duration::from_secs(30), proxy_child.wait())
            .await
            .expect("port-verified proxy process should terminate after SIGTERM")
            .unwrap();
        assert!(!exited.success());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn base_serializes_proxy_cleanup_before_restarting_server() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};

        let dir = tempfile::tempdir().unwrap();
        let beads_dir = dir.path().join(".beads");
        let dolt_dir = beads_dir.join("dolt");
        std::fs::create_dir_all(&dolt_dir).unwrap();

        let old_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let old_port = old_listener.local_addr().unwrap().port();
        let mut old_proxy = Command::new("sleep")
            .arg("60")
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        std::fs::write(
            dolt_dir.join("proxy.pid"),
            format!(
                r#"{{"pid": {}, "port": {old_port}}}"#,
                old_proxy.id().unwrap()
            ),
        )
        .unwrap();

        let new_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let new_port = new_listener.local_addr().unwrap().port();
        let mut new_proxy = Command::new("sleep")
            .arg("60")
            .kill_on_drop(true)
            .spawn()
            .unwrap();

        let http_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let http_port = http_listener.local_addr().unwrap().port();
        let canonical_beads_dir = beads_dir.canonicalize().unwrap();
        let beads_json = serde_json::to_string(&canonical_beads_dir).unwrap();
        let server_task = tokio::spawn(async move {
            for _ in 0..4 {
                let Ok((mut stream, _)) = http_listener.accept().await else {
                    break;
                };
                let mut buf = [0u8; 1024];
                let n = stream.read(&mut buf).await.unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]);
                let body = if req.contains("/v0/beads/context") {
                    format!(
                        r#"{{"api_version":"v0","bd_version":"1.4.1","project_id":"p1","database":"db","backend":"dolt","dolt_mode":"server","beads_dir":{beads_json},"capabilities":[]}}"#
                    )
                } else {
                    "[]".to_string()
                };
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = stream.write_all(resp.as_bytes()).await;
            }
        });

        let fake_bd = dir.path().join("fake-bd.sh");
        let new_proxy_pid = new_proxy.id().unwrap();
        let script = format!(
            "#!/bin/sh\n\
             printf '{{\"pid\": {new_proxy_pid}, \"port\": {new_port}}}\\n' > '{}/proxy.pid'\n\
             printf 'bd serve: listening on http://127.0.0.1:{http_port}\\n'\n\
             sleep 60\n",
            dolt_dir.display()
        );
        crate::test_programs::write_program(&fake_bd, script);

        let mut exited_child = Command::new("/bin/sh")
            .args(["-c", "exit 1"])
            .spawn()
            .unwrap();
        let _ = exited_child.wait().await;

        let project_path = dir.path().to_string_lossy().into_owned();
        let source = BeadsDataSource {
            project_path: project_path.clone(),
            inner: Arc::new(Inner {
                workspace: String::new(),
                target: WorkspaceTarget::Local,
                binary: fake_bd,
                beads_dir,
                context: json!({
                    "project_id": "p1",
                    "database": "db",
                    "backend": "dolt",
                    "dolt_mode": "server",
                    "beads_dir": canonical_beads_dir
                }),
                actor: "test".into(),
                client: reqwest::Client::builder().no_proxy().build().unwrap(),
                token: None,
                cli_gate: workspace_gate(dir.path()),
                session: Mutex::new(Some(HttpSession {
                    base: "http://127.0.0.1:1".into(),
                    child: exited_child,
                    _tether: None,
                    #[cfg(windows)]
                    _leash: None,
                    capabilities: HashSet::new(),
                    proxy_before: None,
                })),
                lifecycle: Mutex::new(()),
                enable_gate: Mutex::new(()),
                http_fallback: AtomicBool::new(false),
                closed: AtomicBool::new(false),
                status: RwLock::new(ProjectBackendStatus {
                    project_path,
                    read_transport: Transport::Http,
                    write_transport: Transport::Cli,
                    live_update_mode: LiveUpdateMode::Reconnecting,
                    journal_enabled: false,
                    shared_server: false,
                    historical_coverage: HISTORY_COVERAGE.into(),
                    reason: None,
                }),
                store: Default::default(),
            }),
        };

        let expected_base = format!("http://127.0.0.1:{http_port}");
        let (first, second) = tokio::join!(source.base(), source.base());
        assert_eq!(first.unwrap(), expected_base);
        assert_eq!(second.unwrap(), expected_base);

        let old_exited = tokio::time::timeout(Duration::from_secs(30), old_proxy.wait())
            .await
            .expect("detached proxy from exited server should be terminated")
            .unwrap();
        assert!(!old_exited.success());
        assert!(
            new_proxy.try_wait().unwrap().is_none(),
            "restarting server's new proxy must not be killed by stale reap cleanup"
        );

        source.stop().await;
        let _ = new_proxy.kill().await;
        let _ = new_proxy.wait().await;
        server_task.abort();
    }

    #[test]
    fn rows_moves_arrays_from_direct_and_wrapped_responses() {
        assert_eq!(
            rows(json!([{"id": "1"}])).unwrap(),
            vec![json!({"id": "1"})]
        );
        assert_eq!(
            rows(json!({"items": null, "issues": [{"id": "2"}]})).unwrap(),
            vec![json!({"id": "2"})]
        );
        assert!(rows(json!({"other": []})).is_err());
        assert!(rows(json!("not-an-array")).is_err());
    }
}

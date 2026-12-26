//! Opt-in Web View companion HTTP/SSE server with multi-project observation
//! and full React SPA serving over loopback.
//!
//! Security invariants:
//! - OFF by default; never starts during normal app startup or automated tests.
//! - Binds strictly to `127.0.0.1` (refuses `0.0.0.0`, `::`, or any non-loopback address).
//! - Requires a per-session random bearer token in `Authorization: Bearer <token>` or
//!   `X-BeadSpec-Token: <token>` for all `/api/*` endpoints (never read from URL query strings).
//! - Rejects cross-origin `Origin` headers on `/api/invoke/*` and mutating requests with HTTP 403.

mod api;
mod city;
mod costs;
mod editor;
mod git;
pub(crate) use editor::Editor;
mod http;
mod observer;
#[cfg(test)]
mod tests;

use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::net::TcpListener;
use tokio::sync::{broadcast, oneshot, Mutex, RwLock, Semaphore};
use tokio::task::JoinSet;
use tokio::time::Instant;

use crate::db::pool::ProjectRegistry;

pub(crate) const MAX_CONCURRENT_CONNECTIONS: usize = 128;
pub(crate) const SSE_CHANNEL_CAPACITY: usize = 256;
pub(crate) const OBSERVER_POLL_INTERVAL: Duration = Duration::from_secs(5);
const MAX_PORT_FALLBACK_ATTEMPTS: u16 = 10;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct WebCompanionStatus {
    pub running: bool,
    pub bind_addr: Option<String>,
    pub port: Option<u16>,
    pub url: Option<String>,
    pub url_with_fragment: Option<String>,
    pub token: Option<String>,
    pub tailscale_command: Option<String>,
    pub ssh_tunnel_command: Option<String>,
    pub ssh_config_snippet: Option<String>,
    pub cli_command: Option<String>,
    pub observed_projects: Vec<String>,
}

impl WebCompanionStatus {
    pub fn stopped(observed_projects: Vec<String>) -> Self {
        let cli_command = Some(format_cli_command(None, &observed_projects));
        Self {
            running: false,
            bind_addr: None,
            port: None,
            url: None,
            url_with_fragment: None,
            token: None,
            tailscale_command: None,
            ssh_tunnel_command: None,
            ssh_config_snippet: None,
            cli_command,
            observed_projects,
        }
    }

    pub(crate) fn running_on(
        addr: SocketAddr,
        token: String,
        observed_projects: Vec<String>,
        spa_available: bool,
    ) -> Self {
        let port = addr.port();
        let bind_addr = addr.to_string();
        let base_url = format!("{}:{port}", "http://127.0.0.1");
        let entry = if spa_available { "" } else { "/observer" };
        let url_with_fragment = Some(format!("{base_url}{entry}#token={token}"));
        let cli_command = Some(format_cli_command(Some(port), &observed_projects));
        Self {
            running: true,
            bind_addr: Some(bind_addr),
            port: Some(port),
            url: Some(base_url.clone()),
            url_with_fragment,
            token: Some(token),
            tailscale_command: Some(format!("tailscale serve --bg {base_url}")),
            ssh_tunnel_command: Some(format!("ssh -N -L {port}:127.0.0.1:{port} <host>")),
            ssh_config_snippet: Some(format!("LocalForward 127.0.0.1:{port} 127.0.0.1:{port}")),
            cli_command,
            observed_projects,
        }
    }
}

/// Bind on `127.0.0.1:<port>`. When `port != 0` and the preferred port is already in use,
/// automatically try the next free port in `port..port+10` (inspired by SpecTater).
async fn bind_loopback(addr: SocketAddr, may_move: bool) -> Result<TcpListener, String> {
    let start_port = addr.port();
    let attempts = if start_port == 0 || !may_move {
        1
    } else {
        MAX_PORT_FALLBACK_ATTEMPTS
    };
    let mut last_err = String::new();
    for offset in 0..attempts {
        let Some(candidate_port) = start_port.checked_add(offset) else {
            break;
        };
        let candidate = SocketAddr::new(addr.ip(), candidate_port);
        match TcpListener::bind(candidate).await {
            Ok(listener) => return Ok(listener),
            Err(err) => {
                last_err = err.to_string();
            }
        }
    }
    if attempts == 1 {
        return Err(format!("Could not listen on {addr}: {last_err}"));
    }
    Err(format!(
        "Could not bind companion server on {}..={}: {last_err}",
        start_port,
        start_port.saturating_add(attempts.saturating_sub(1))
    ))
}

fn format_cli_command(port: Option<u16>, projects: &[String]) -> String {
    let mut parts = vec!["beadspec".to_string(), "--server".to_string()];
    if let Some(p) = port {
        parts.push("--port".to_string());
        parts.push(p.to_string());
    }
    for project in projects {
        parts.push("--project".to_string());
        if project.contains(' ') {
            parts.push(format!("\"{project}\""));
        } else {
            parts.push(project.clone());
        }
    }
    parts.join(" ")
}

/// Auto-discover a built React SPA `dist/` directory (containing `index.html`) when the caller
/// didn't specify an explicit `--dist` directory. Returns `None` if unavailable so `/` falls back
/// cleanly to the built-in zero-dependency observer HTML.
pub(crate) fn discover_static_dist() -> Option<PathBuf> {
    if let Ok(explicit) = std::env::var("BEADSPEC_WEB_DIST") {
        let path = PathBuf::from(explicit);
        if path.join("index.html").is_file() {
            return Some(path);
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            for candidate in [exe_dir.join("dist"), exe_dir.join("../dist")] {
                if candidate.join("index.html").is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct ObservedProjectSummary {
    pub project_path: String,
    pub name: String,
    pub connected: bool,
    pub has_beads: bool,
    pub has_openspec: bool,
    pub has_gas_city: bool,
    pub has_gitnexus: bool,
    pub open_count: u32,
    pub in_progress_count: u32,
    pub blocked_count: u32,
    pub closed_count: u32,
    pub ready_count: u32,
    pub total_count: u32,
    pub revision: u32,
    pub error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct MultiProjectOverview {
    pub projects: Vec<ObservedProjectSummary>,
    pub total_open: u32,
    pub total_in_progress: u32,
    pub total_blocked: u32,
    pub total_closed: u32,
    pub total_issues: u32,
    pub generated_at: String,
}

struct RunningServer {
    addr: SocketAddr,
    token: String,
    spa_available: bool,
    shutdown_tx: Option<oneshot::Sender<()>>,
    events_tx: broadcast::Sender<String>,
    task: tokio::task::JoinHandle<()>,
}

/// When somebody last used the server.
#[derive(Clone)]
pub(crate) struct LastUse(Arc<StdMutex<Instant>>);

impl LastUse {
    fn now() -> Self {
        Self(Arc::new(StdMutex::new(Instant::now())))
    }

    pub(crate) fn touch(&self) {
        *self.0.lock().unwrap_or_else(|error| error.into_inner()) = Instant::now();
    }

    fn at(&self) -> Instant {
        *self.0.lock().unwrap_or_else(|error| error.into_inner())
    }
}

/// Shared state accessible to HTTP handlers and background observers.
#[derive(Clone)]
pub(crate) struct ServerContext {
    host_projects: HostProjects,
    pub(crate) addr: SocketAddr,
    pub(crate) token: Arc<String>,
    pub(crate) editor: Option<Arc<Editor>>,
    pub(crate) static_dir: Option<Arc<PathBuf>>,
    pub(crate) events_tx: broadcast::Sender<String>,
    pub(crate) registry: Arc<ProjectRegistry>,
    pub(crate) observed_projects: Arc<RwLock<Vec<String>>>,
    pub(crate) replies: Arc<crate::commands::needs_you::ReplyCache>,
    pub(crate) last_use: LastUse,
}

/// Managed Tauri state (and standalone CLI server handle) for the opt-in companion server.
pub struct WebCompanion {
    inner: Mutex<Option<RunningServer>>,
    registry: Arc<ProjectRegistry>,
    observed_projects: Arc<RwLock<Vec<String>>>,
    host_projects: HostProjects,
    last_use: LastUse,
}

// Only native additions (CLI, discovery and desktop) grant metadata reads.
// HTTP observer changes must never populate this map, even across restarts.
type HostProjects = Arc<RwLock<std::collections::HashMap<String, crate::paths::FileIdentity>>>;

impl Default for WebCompanion {
    fn default() -> Self {
        Self::with_registry(Arc::new(ProjectRegistry::new()))
    }
}

impl WebCompanion {
    pub fn with_registry(registry: Arc<ProjectRegistry>) -> Self {
        Self {
            inner: Mutex::new(None),
            registry,
            host_projects: Arc::default(),
            observed_projects: Arc::new(RwLock::new(Vec::new())),
            last_use: LastUse::now(),
        }
    }

    pub async fn status(&self) -> WebCompanionStatus {
        let observed = self.observed_projects.read().await.clone();
        let guard = self.inner.lock().await;
        match guard.as_ref() {
            Some(server) => WebCompanionStatus::running_on(
                server.addr,
                server.token.clone(),
                observed,
                server.spa_available,
            ),
            None => WebCompanionStatus::stopped(observed),
        }
    }

    pub async fn list_observed_projects(&self) -> Vec<String> {
        self.observed_projects.read().await.clone()
    }

    pub async fn add_observed_project(&self, project_path: &str) -> Result<Vec<String>, String> {
        let updated =
            observer::add_observed_project_inner(&self.observed_projects, project_path).await?;
        let path = crate::db::pool::canonical_path(project_path.trim())?;
        if std::path::Path::new(&path).is_absolute() {
            if let Some(identity) = crate::paths::file_identity(path.as_ref()) {
                self.host_projects.write().await.insert(path, identity);
            }
        }
        self.publish_event(
            "projects-updated",
            &serde_json::json!({ "project_count": updated.len(), "action": "added" }).to_string(),
        )
        .await;
        Ok(updated)
    }

    pub async fn remove_observed_project(&self, project_path: &str) -> Result<Vec<String>, String> {
        let updated =
            observer::remove_observed_project_inner(&self.observed_projects, project_path).await;
        self.host_projects
            .write()
            .await
            .retain(|path, _| updated.contains(path));
        self.publish_event(
            "projects-updated",
            &serde_json::json!({ "project_count": updated.len(), "action": "removed" }).to_string(),
        )
        .await;
        Ok(updated)
    }

    pub async fn get_multi_project_overview(&self) -> MultiProjectOverview {
        observer::collect_multi_project_overview(&self.registry, &self.observed_projects).await
    }

    pub async fn start(
        &self,
        bind_host: Option<&str>,
        port: Option<u16>,
        static_dir: Option<PathBuf>,
    ) -> Result<WebCompanionStatus, String> {
        self.start_with(bind_host, port, static_dir, None).await
    }

    /// With a `kept_token` the address stays the same as well: a busy port is an error then,
    /// because a saved link would lead to another program.
    pub async fn start_with(
        &self,
        bind_host: Option<&str>,
        port: Option<u16>,
        static_dir: Option<PathBuf>,
        kept_token: Option<String>,
    ) -> Result<WebCompanionStatus, String> {
        self.start_with_editor(bind_host, port, static_dir, kept_token, None)
            .await
    }

    pub(crate) async fn start_with_editor(
        &self,
        bind_host: Option<&str>,
        port: Option<u16>,
        static_dir: Option<PathBuf>,
        kept_token: Option<String>,
        editor: Option<Editor>,
    ) -> Result<WebCompanionStatus, String> {
        if editor
            .as_ref()
            .is_some_and(|grant| kept_token.as_deref() == Some(grant.token.as_str()))
        {
            return Err("The editor and reader must use different tokens".into());
        }
        let host = bind_host.unwrap_or("127.0.0.1");
        let requested_port = port.unwrap_or(0);
        let addr = validate_loopback_bind(host, requested_port)?;

        let mut guard = self.inner.lock().await;
        if let Some(existing) = guard.as_ref() {
            let observed = self.observed_projects.read().await.clone();
            return Ok(WebCompanionStatus::running_on(
                existing.addr,
                existing.token.clone(),
                observed,
                existing.spa_available,
            ));
        }

        let effective_static = static_dir.or_else(discover_static_dist);
        let canonical_static = match effective_static {
            Some(dir) => {
                let canon = tokio::fs::canonicalize(&dir).await.map_err(|err| {
                    format!(
                        "Static UI directory '{}' is unavailable: {err}",
                        dir.display()
                    )
                })?;
                if !canon.is_dir() {
                    return Err(format!(
                        "Static UI path '{}' is not a directory",
                        dir.display()
                    ));
                }
                Some(Arc::new(canon))
            }
            None => None,
        };
        let spa_available = canonical_static
            .as_ref()
            .is_some_and(|dir| dir.join("index.html").is_file());

        // A saved link has a fixed port.
        let listener = bind_loopback(addr, kept_token.is_none() && editor.is_none()).await?;
        let bound_addr = listener
            .local_addr()
            .map_err(|err| format!("Could not read bound address: {err}"))?;

        let token = match kept_token {
            Some(token) => token,
            None => generate_session_token()?,
        };
        let (shutdown_tx, mut shutdown_rx) = oneshot::channel::<()>();
        let (events_tx, _) = broadcast::channel::<String>(SSE_CHANNEL_CAPACITY);

        let ctx = ServerContext {
            addr: bound_addr,
            token: Arc::new(token.clone()),
            editor: editor.map(Arc::new),
            static_dir: canonical_static,
            events_tx: events_tx.clone(),
            registry: self.registry.clone(),
            observed_projects: self.observed_projects.clone(),
            host_projects: self.host_projects.clone(),
            replies: Arc::default(),
            last_use: self.last_use.clone(),
        };
        self.last_use.touch();
        let semaphore = Arc::new(Semaphore::new(MAX_CONCURRENT_CONNECTIONS));

        let task = tokio::spawn(async move {
            let mut poll_interval = tokio::time::interval(OBSERVER_POLL_INTERVAL);
            poll_interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
            let mut last_signature = String::new();
            let mut connections = JoinSet::new();

            loop {
                tokio::select! {
                    _ = &mut shutdown_rx => {
                        break;
                    }
                    Some(_) = connections.join_next() => {}
                    _ = poll_interval.tick() => {
                        if ctx.events_tx.receiver_count() > 0 {
                            let overview = observer::collect_multi_project_overview(&ctx.registry, &ctx.observed_projects).await;
                            let signature = observer::overview_signature(&overview);
                            if !last_signature.is_empty() && signature != last_signature {
                                let payload = serde_json::json!({
                                    "project_count": overview.projects.len(),
                                    "total_open": overview.total_open,
                                    "total_in_progress": overview.total_in_progress,
                                    "total_blocked": overview.total_blocked,
                                    "generated_at": overview.generated_at,
                                })
                                .to_string();
                                let _ = ctx.events_tx.send(format!("event: projects-updated\ndata: {payload}\n\n"));
                            }
                            last_signature = signature;
                        }
                    }
                    accepted = listener.accept() => {
                        match accepted {
                            Ok((stream, _peer)) => {
                                let _ = stream.set_nodelay(true);
                                let Ok(permit) = semaphore.clone().try_acquire_owned() else {
                                    let mut stream = stream;
                                    let _ = http::write_response(
                                        &mut stream,
                                        503,
                                        "Service Unavailable",
                                        "application/json; charset=utf-8",
                                        b"{\"error\":\"Too many concurrent connections\"}",
                                        None,
                                        false,
                                    ).await;
                                    continue;
                                };
                                let conn_ctx = ctx.clone();
                                connections.spawn(async move {
                                    let _permit = permit;
                                    http::handle_connection(stream, conn_ctx).await;
                                });
                            }
                            Err(_) => {
                                tokio::time::sleep(Duration::from_millis(25)).await;
                            }
                        }
                    }
                }
            }
            connections.shutdown().await;
        });

        let observed = self.observed_projects.read().await.clone();
        let status =
            WebCompanionStatus::running_on(bound_addr, token.clone(), observed, spa_available);
        *guard = Some(RunningServer {
            addr: bound_addr,
            token,
            spa_available,
            shutdown_tx: Some(shutdown_tx),
            events_tx,
            task,
        });
        Ok(status)
    }

    pub async fn stop(&self) -> WebCompanionStatus {
        let running = self.inner.lock().await.take();
        if let Some(mut server) = running {
            if let Some(tx) = server.shutdown_tx.take() {
                let _ = tx.send(());
            }
            if tokio::time::timeout(Duration::from_secs(2), &mut server.task)
                .await
                .is_err()
            {
                // Also ends the connections, which belong to the task.
                server.task.abort();
                // Until then the port is still open.
                let _ = (&mut server.task).await;
            }
        }
        let observed = self.observed_projects.read().await.clone();
        WebCompanionStatus::stopped(observed)
    }

    /// Returns when nobody has used the server for `limit`. An open event stream is use.
    pub async fn wait_until_idle(&self, limit: Duration) {
        loop {
            let is_watched = self
                .inner
                .lock()
                .await
                .as_ref()
                .is_some_and(|server| server.events_tx.receiver_count() > 0);
            if is_watched {
                self.last_use.touch();
            }
            let end = self.last_use.at() + limit;
            if end <= Instant::now() {
                return;
            }
            tokio::time::sleep_until(end).await;
        }
    }

    pub async fn publish_event(&self, event: &str, payload_json: &str) {
        let guard = self.inner.lock().await;
        if let Some(server) = guard.as_ref() {
            let frame = format!("event: {event}\ndata: {payload_json}\n\n");
            let _ = server.events_tx.send(frame);
        }
    }
}

/// Validates that the bind host is strictly `127.0.0.1` (IPv4 loopback).
pub fn validate_loopback_bind(host: &str, port: u16) -> Result<SocketAddr, String> {
    if host != "127.0.0.1" {
        return Err(format!(
            "Refused bind address '{host}': Web View companion may only bind to 127.0.0.1"
        ));
    }
    Ok(SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), port))
}

/// A new 256-bit bearer token as 64 hex characters, from the random source of the system.
pub fn generate_session_token() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes)
        .map_err(|error| format!("The system gave no random numbers for the token: {error}"))?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

//! Opt-in Web View companion HTTP/SSE server with multi-project observation.
//!
//! Security invariants:
//! - OFF by default; never starts during normal app startup or automated tests.
//! - Binds strictly to `127.0.0.1` (refuses `0.0.0.0`, `::`, or any non-loopback address).
//! - Requires a per-session random bearer token in `Authorization: Bearer <token>` or
//!   `X-BeadSpec-Token: <token>` for all `/api/*` endpoints (never read from URL query strings).
//! - Rejects cross-origin `Origin` headers on `/api/invoke/*` and mutating requests with HTTP 403.

use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{broadcast, oneshot, Mutex, RwLock, Semaphore};

use crate::commands::read::{TaskFilters, TasksResponse};
use crate::db::pool::{canonical_path, ProjectRegistry};

const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_BODY_BYTES: usize = 1024 * 1024;
const READ_TIMEOUT: Duration = Duration::from_secs(10);
const KEEP_ALIVE_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_KEEP_ALIVE_REQUESTS: usize = 100;
const MAX_CONCURRENT_CONNECTIONS: usize = 128;
const SSE_CHANNEL_CAPACITY: usize = 256;
const OBSERVER_POLL_INTERVAL: Duration = Duration::from_secs(5);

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

    fn running_on(addr: SocketAddr, token: String, observed_projects: Vec<String>) -> Self {
        let port = addr.port();
        let bind_addr = addr.to_string();
        let base_url = format!("{}:{port}", "http://127.0.0.1");
        let url_with_fragment = Some(format!("{base_url}/observer#token={token}"));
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

const MAX_PORT_FALLBACK_ATTEMPTS: u16 = 10;

/// Bind on `127.0.0.1:<port>`. When `port != 0` and the preferred port is already in use,
/// automatically try the next free port in `port..port+10` (inspired by SpecTater).
async fn bind_loopback_with_fallback(addr: SocketAddr) -> Result<TcpListener, String> {
    let start_port = addr.port();
    let attempts = if start_port == 0 {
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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct ObservedProjectSummary {
    pub project_path: String,
    pub name: String,
    pub connected: bool,
    pub has_beads: bool,
    pub has_openspec: bool,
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
    shutdown_tx: Option<oneshot::Sender<()>>,
    events_tx: broadcast::Sender<String>,
    task: tokio::task::JoinHandle<()>,
}

/// Shared state accessible to HTTP handlers and background observers.
#[derive(Clone)]
struct ServerContext {
    token: Arc<String>,
    static_dir: Option<Arc<PathBuf>>,
    events_tx: broadcast::Sender<String>,
    registry: Arc<ProjectRegistry>,
    observed_projects: Arc<RwLock<Vec<String>>>,
}

/// Managed Tauri state (and standalone CLI server handle) for the opt-in companion server.
pub struct WebCompanion {
    inner: Mutex<Option<RunningServer>>,
    registry: Arc<ProjectRegistry>,
    observed_projects: Arc<RwLock<Vec<String>>>,
}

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
            observed_projects: Arc::new(RwLock::new(Vec::new())),
        }
    }

    pub async fn status(&self) -> WebCompanionStatus {
        let observed = self.observed_projects.read().await.clone();
        let guard = self.inner.lock().await;
        match guard.as_ref() {
            Some(server) => {
                WebCompanionStatus::running_on(server.addr, server.token.clone(), observed)
            }
            None => WebCompanionStatus::stopped(observed),
        }
    }

    pub async fn list_observed_projects(&self) -> Vec<String> {
        self.observed_projects.read().await.clone()
    }

    pub async fn add_observed_project(&self, project_path: &str) -> Result<Vec<String>, String> {
        let updated = add_observed_project_inner(&self.observed_projects, project_path).await?;
        self.publish_event(
            "projects-updated",
            &serde_json::json!({ "project_count": updated.len(), "action": "added" }).to_string(),
        )
        .await;
        Ok(updated)
    }

    pub async fn remove_observed_project(&self, project_path: &str) -> Result<Vec<String>, String> {
        let updated = remove_observed_project_inner(&self.observed_projects, project_path).await;
        self.publish_event(
            "projects-updated",
            &serde_json::json!({ "project_count": updated.len(), "action": "removed" }).to_string(),
        )
        .await;
        Ok(updated)
    }

    pub async fn get_multi_project_overview(&self) -> MultiProjectOverview {
        collect_multi_project_overview(&self.registry, &self.observed_projects).await
    }

    pub async fn start(
        &self,
        bind_host: Option<&str>,
        port: Option<u16>,
        static_dir: Option<PathBuf>,
    ) -> Result<WebCompanionStatus, String> {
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
            ));
        }

        let canonical_static = match static_dir {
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

        let listener = bind_loopback_with_fallback(addr).await?;
        let bound_addr = listener
            .local_addr()
            .map_err(|err| format!("Could not read bound address: {err}"))?;

        let token = generate_session_token();
        let (shutdown_tx, mut shutdown_rx) = oneshot::channel::<()>();
        let (events_tx, _) = broadcast::channel::<String>(SSE_CHANNEL_CAPACITY);

        let ctx = ServerContext {
            token: Arc::new(token.clone()),
            static_dir: canonical_static,
            events_tx: events_tx.clone(),
            registry: self.registry.clone(),
            observed_projects: self.observed_projects.clone(),
        };
        let semaphore = Arc::new(Semaphore::new(MAX_CONCURRENT_CONNECTIONS));

        let task = tokio::spawn(async move {
            let mut poll_interval = tokio::time::interval(OBSERVER_POLL_INTERVAL);
            poll_interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
            let mut last_signature = String::new();

            loop {
                tokio::select! {
                    _ = &mut shutdown_rx => {
                        break;
                    }
                    _ = poll_interval.tick() => {
                        if ctx.events_tx.receiver_count() > 0 {
                            let overview = collect_multi_project_overview(&ctx.registry, &ctx.observed_projects).await;
                            let signature = overview_signature(&overview);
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
                                    // Shed load cleanly if MAX_CONCURRENT_CONNECTIONS is reached.
                                    let mut stream = stream;
                                    let _ = write_response(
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
                                tokio::spawn(async move {
                                    let _permit = permit;
                                    handle_connection(stream, conn_ctx).await;
                                });
                            }
                            Err(_) => {
                                tokio::time::sleep(Duration::from_millis(25)).await;
                            }
                        }
                    }
                }
            }
        });

        let observed = self.observed_projects.read().await.clone();
        let status = WebCompanionStatus::running_on(bound_addr, token.clone(), observed);
        *guard = Some(RunningServer {
            addr: bound_addr,
            token,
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
            let _ = tokio::time::timeout(Duration::from_secs(2), server.task).await;
        }
        let observed = self.observed_projects.read().await.clone();
        WebCompanionStatus::stopped(observed)
    }

    pub async fn publish_event(&self, event: &str, payload_json: &str) {
        let guard = self.inner.lock().await;
        if let Some(server) = guard.as_ref() {
            let frame = format!("event: {event}\ndata: {payload_json}\n\n");
            let _ = server.events_tx.send(frame);
        }
    }
}

async fn add_observed_project_inner(
    observed_projects: &RwLock<Vec<String>>,
    project_path: &str,
) -> Result<Vec<String>, String> {
    let trimmed = project_path.trim();
    if trimmed.is_empty() {
        return Err("Project path cannot be empty".into());
    }
    let canonical = canonical_path(trimmed)?;
    // For local paths, verify it is an existing directory.
    if !canonical.starts_with("ssh://") && !canonical.starts_with("wsl://") {
        let meta = tokio::fs::metadata(&canonical)
            .await
            .map_err(|err| format!("Project folder '{trimmed}' is not accessible: {err}"))?;
        if !meta.is_dir() {
            return Err(format!("'{trimmed}' is not a directory"));
        }
    }
    let mut list = observed_projects.write().await;
    if !list.iter().any(|existing| existing == &canonical) {
        list.push(canonical);
    }
    Ok(list.clone())
}

async fn remove_observed_project_inner(
    observed_projects: &RwLock<Vec<String>>,
    project_path: &str,
) -> Vec<String> {
    let trimmed = project_path.trim();
    let canonical = canonical_path(trimmed).unwrap_or_else(|_| trimmed.to_string());
    let mut list = observed_projects.write().await;
    list.retain(|existing| existing != &canonical && existing != trimmed);
    list.clone()
}

fn project_display_name(path: &str) -> String {
    Path::new(path)
        .file_name()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or(path)
        .to_string()
}

fn overview_signature(overview: &MultiProjectOverview) -> String {
    use std::fmt::Write as _;
    let mut out = String::with_capacity(overview.projects.len() * 48);
    for p in &overview.projects {
        let _ = write!(
            &mut out,
            "{}:{}:{}:{}:{}:{}:{}|",
            p.project_path,
            p.revision,
            p.open_count,
            p.in_progress_count,
            p.blocked_count,
            p.closed_count,
            p.connected
        );
    }
    out
}

async fn summarize_single_project(
    registry: Arc<ProjectRegistry>,
    project_path: String,
) -> ObservedProjectSummary {
    let name = project_display_name(&project_path);
    let local_path = PathBuf::from(&project_path);
    let is_remote = project_path.starts_with("ssh://") || project_path.starts_with("wsl://");
    let has_beads = is_remote || local_path.join(".beads").is_dir();
    let has_openspec = !is_remote && local_path.join("openspec").is_dir();

    if !has_beads {
        let _ = registry.register_without_beads(&project_path).await;
        return ObservedProjectSummary {
            project_path,
            name,
            connected: true,
            has_beads: false,
            has_openspec,
            open_count: 0,
            in_progress_count: 0,
            blocked_count: 0,
            closed_count: 0,
            ready_count: 0,
            total_count: 0,
            revision: 0,
            error: None,
        };
    }

    let source = match registry.get(&project_path).await {
        Ok(source) => source,
        Err(_) => match registry.get_or_connect(&project_path, "", "").await {
            Ok(source) => source,
            Err(err) => {
                return ObservedProjectSummary {
                    project_path,
                    name,
                    connected: false,
                    has_beads,
                    has_openspec,
                    open_count: 0,
                    in_progress_count: 0,
                    blocked_count: 0,
                    closed_count: 0,
                    ready_count: 0,
                    total_count: 0,
                    revision: 0,
                    error: Some(err),
                };
            }
        },
    };

    match source.snapshot().await {
        Ok(snapshot) => {
            let mut open_count = 0u32;
            let mut in_progress_count = 0u32;
            let mut blocked_count = 0u32;
            let mut closed_count = 0u32;
            let mut ready_count = 0u32;
            let mut total_count = 0u32;

            for row in snapshot.rows() {
                total_count = total_count.saturating_add(1);
                match row.task.status.as_str() {
                    "open" => {
                        open_count = open_count.saturating_add(1);
                        if row.links.iter().all(|l| l.kind != "blocks") {
                            ready_count = ready_count.saturating_add(1);
                        }
                    }
                    "in_progress" => in_progress_count = in_progress_count.saturating_add(1),
                    "blocked" => blocked_count = blocked_count.saturating_add(1),
                    "closed" | "tombstone" => closed_count = closed_count.saturating_add(1),
                    _ => open_count = open_count.saturating_add(1),
                }
            }

            ObservedProjectSummary {
                project_path,
                name,
                connected: true,
                has_beads: true,
                has_openspec,
                open_count,
                in_progress_count,
                blocked_count,
                closed_count,
                ready_count,
                total_count,
                revision: snapshot.revision,
                error: None,
            }
        }
        Err(err) => ObservedProjectSummary {
            project_path,
            name,
            connected: false,
            has_beads: true,
            has_openspec,
            open_count: 0,
            in_progress_count: 0,
            blocked_count: 0,
            closed_count: 0,
            ready_count: 0,
            total_count: 0,
            revision: 0,
            error: Some(err),
        },
    }
}

async fn collect_multi_project_overview(
    registry: &Arc<ProjectRegistry>,
    observed_projects: &RwLock<Vec<String>>,
) -> MultiProjectOverview {
    let paths = observed_projects.read().await.clone();
    let mut set = tokio::task::JoinSet::new();
    for (idx, path) in paths.into_iter().enumerate() {
        let reg = registry.clone();
        set.spawn(async move { (idx, summarize_single_project(reg, path).await) });
    }

    let mut indexed: Vec<(usize, ObservedProjectSummary)> = Vec::new();
    while let Some(res) = set.join_next().await {
        if let Ok(item) = res {
            indexed.push(item);
        }
    }
    indexed.sort_by_key(|(idx, _)| *idx);

    let mut total_open = 0u32;
    let mut total_in_progress = 0u32;
    let mut total_blocked = 0u32;
    let mut total_closed = 0u32;
    let mut total_issues = 0u32;

    let projects: Vec<ObservedProjectSummary> = indexed
        .into_iter()
        .map(|(_, summary)| {
            total_open = total_open.saturating_add(summary.open_count);
            total_in_progress = total_in_progress.saturating_add(summary.in_progress_count);
            total_blocked = total_blocked.saturating_add(summary.blocked_count);
            total_closed = total_closed.saturating_add(summary.closed_count);
            total_issues = total_issues.saturating_add(summary.total_count);
            summary
        })
        .collect();

    MultiProjectOverview {
        projects,
        total_open,
        total_in_progress,
        total_blocked,
        total_closed,
        total_issues,
        generated_at: chrono::Utc::now().to_rfc3339(),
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

/// Generates a 256-bit (64 hex chars) per-session bearer token using OS entropy when available,
/// hashed with SHA-256 alongside process/time/counter uniqueness.
pub fn generate_session_token() -> String {
    static COUNTER: AtomicU64 = AtomicU64::new(1);
    let mut hasher = Sha256::new();
    let mut os_bytes = [0u8; 32];
    if fill_os_random(&mut os_bytes) {
        hasher.update(os_bytes);
    }
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    hasher.update(nanos.to_le_bytes());
    hasher.update(std::process::id().to_le_bytes());
    hasher.update(COUNTER.fetch_add(1, Ordering::Relaxed).to_le_bytes());
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(64);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{byte:02x}");
    }
    hex
}

#[cfg(unix)]
fn fill_os_random(buf: &mut [u8]) -> bool {
    use std::io::Read as _;
    std::fs::File::open("/dev/urandom")
        .and_then(|mut file| file.read_exact(buf))
        .is_ok()
}

#[cfg(not(unix))]
fn fill_os_random(buf: &mut [u8]) -> bool {
    let mut state = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos() as u64
        ^ (std::process::id() as u64).rotate_left(17);
    for chunk in buf.chunks_mut(8) {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        let bytes = state.to_le_bytes();
        for (dst, src) in chunk.iter_mut().zip(bytes.iter()) {
            *dst = *src;
        }
    }
    true
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

#[derive(Debug)]
struct HttpRequest {
    method: String,
    target: String,
    version: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

enum ReadRequestError {
    Closed,
    Timeout,
    BadRequest(&'static str),
}

async fn read_http_request(
    stream: &mut TcpStream,
    buf: &mut Vec<u8>,
    timeout: Duration,
) -> Result<HttpRequest, ReadRequestError> {
    let mut chunk = [0u8; 4096];

    let header_end = loop {
        if let Some(pos) = find_subsequence(buf, b"\r\n\r\n") {
            break pos;
        }
        if buf.len() >= MAX_HEADER_BYTES {
            return Err(ReadRequestError::BadRequest("Headers too large"));
        }
        let n = match tokio::time::timeout(timeout, stream.read(&mut chunk)).await {
            Ok(Ok(n)) => n,
            Ok(Err(_)) => return Err(ReadRequestError::Closed),
            Err(_) => return Err(ReadRequestError::Timeout),
        };
        if n == 0 {
            return Err(ReadRequestError::Closed);
        }
        buf.extend_from_slice(&chunk[..n]);
    };

    let header_text = String::from_utf8_lossy(&buf[..header_end]).into_owned();
    let mut lines = header_text.split("\r\n");
    let request_line = lines
        .next()
        .ok_or(ReadRequestError::BadRequest("Empty request"))?;
    let mut parts = request_line.split_whitespace();
    let method = parts
        .next()
        .ok_or(ReadRequestError::BadRequest("Missing method"))?
        .to_string();
    let target = parts
        .next()
        .ok_or(ReadRequestError::BadRequest("Missing target"))?
        .to_string();
    let version = parts.next().unwrap_or("HTTP/1.1").to_string();

    let mut headers = HashMap::new();
    for line in lines {
        if let Some((name, value)) = line.split_once(':') {
            headers.insert(name.trim().to_ascii_lowercase(), value.trim().to_string());
        }
    }

    let content_length = headers
        .get("content-length")
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(0);
    if content_length > MAX_BODY_BYTES {
        return Err(ReadRequestError::BadRequest("Request body too large"));
    }

    let body_start = header_end + 4;
    let total_needed = body_start + content_length;
    while buf.len() < total_needed {
        let n = match tokio::time::timeout(READ_TIMEOUT, stream.read(&mut chunk)).await {
            Ok(Ok(n)) => n,
            Ok(Err(_)) => return Err(ReadRequestError::Closed),
            Err(_) => return Err(ReadRequestError::Timeout),
        };
        if n == 0 {
            return Err(ReadRequestError::Closed);
        }
        buf.extend_from_slice(&chunk[..n]);
    }

    let body = buf[body_start..total_needed].to_vec();
    buf.drain(..total_needed);

    Ok(HttpRequest {
        method,
        target,
        version,
        headers,
        body,
    })
}

fn find_subsequence(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn should_keep_alive(req: &HttpRequest, handled: usize) -> bool {
    if handled + 1 >= MAX_KEEP_ALIVE_REQUESTS {
        return false;
    }
    if let Some(conn) = req.headers.get("connection") {
        let lower = conn.to_ascii_lowercase();
        if lower.contains("close") {
            return false;
        }
        if lower.contains("keep-alive") {
            return true;
        }
    }
    req.version.eq_ignore_ascii_case("HTTP/1.1")
}

fn extract_bearer_token(headers: &HashMap<String, String>) -> Option<&str> {
    if let Some(auth) = headers.get("authorization") {
        if let Some(rest) = auth
            .strip_prefix("Bearer ")
            .or_else(|| auth.strip_prefix("bearer "))
        {
            return Some(rest.trim());
        }
    }
    headers.get("x-beadspec-token").map(String::as_str)
}

fn is_cross_origin(headers: &HashMap<String, String>) -> bool {
    let Some(origin) = headers.get("origin") else {
        return false;
    };
    let Some(host) = headers.get("host") else {
        return true;
    };
    let origin_host = origin
        .strip_prefix("http://")
        .or_else(|| origin.strip_prefix("https://"))
        .unwrap_or("");
    let origin_host = origin_host.split('/').next().unwrap_or("");
    !origin_host.eq_ignore_ascii_case(host)
}

async fn handle_connection(mut stream: TcpStream, ctx: ServerContext) {
    let mut read_buf = Vec::with_capacity(4096);

    for handled in 0..MAX_KEEP_ALIVE_REQUESTS {
        let timeout = if handled == 0 {
            READ_TIMEOUT
        } else {
            KEEP_ALIVE_TIMEOUT
        };
        let req = match read_http_request(&mut stream, &mut read_buf, timeout).await {
            Ok(req) => req,
            Err(ReadRequestError::Closed | ReadRequestError::Timeout) => return,
            Err(ReadRequestError::BadRequest(err)) => {
                let _ = write_json_response(
                    &mut stream,
                    400,
                    "Bad Request",
                    &serde_json::json!({ "error": err }),
                    false,
                )
                .await;
                return;
            }
        };

        let keep_alive = should_keep_alive(&req, handled);
        let path = req.target.split('?').next().unwrap_or("/");

        if req.method == "OPTIONS" {
            if is_cross_origin(&req.headers) {
                let _ = write_json_response(
                    &mut stream,
                    403,
                    "Forbidden",
                    &serde_json::json!({ "error": "Cross-origin requests are not allowed." }),
                    false,
                )
                .await;
                return;
            }
            if write_response(
                &mut stream,
                204,
                "No Content",
                "text/plain",
                b"",
                None,
                keep_alive,
            )
            .await
            .is_err()
                || !keep_alive
            {
                return;
            }
            continue;
        }

        // All /api/* routes require a valid session bearer token in header (never query string).
        if path.starts_with("/api/") {
            let provided = extract_bearer_token(&req.headers).unwrap_or("");
            if !constant_time_eq(provided.as_bytes(), ctx.token.as_bytes()) {
                let _ = write_json_response(
                    &mut stream,
                    401,
                    "Unauthorized",
                    &serde_json::json!({ "error": "Missing or invalid session token." }),
                    keep_alive,
                )
                .await;
                if !keep_alive {
                    return;
                }
                continue;
            }
            if is_cross_origin(&req.headers)
                && (path.starts_with("/api/invoke/") || req.method != "GET")
            {
                let _ = write_json_response(
                    &mut stream,
                    403,
                    "Forbidden",
                    &serde_json::json!({ "error": "Cross-origin requests are not allowed." }),
                    keep_alive,
                )
                .await;
                if !keep_alive {
                    return;
                }
                continue;
            }
        }

        let write_result = match (req.method.as_str(), path) {
            ("GET", "/api/health") => {
                let count = ctx.observed_projects.read().await.len();
                write_json_response(
                    &mut stream,
                    200,
                    "OK",
                    &serde_json::json!({
                        "status": "ok",
                        "service": "beadspec-web-companion",
                        "observed_projects": count,
                    }),
                    keep_alive,
                )
                .await
            }
            ("GET", "/api/projects") => {
                let overview =
                    collect_multi_project_overview(&ctx.registry, &ctx.observed_projects).await;
                write_json_response(
                    &mut stream,
                    200,
                    "OK",
                    &serde_json::json!({ "status": "ok", "data": overview }),
                    keep_alive,
                )
                .await
            }
            ("GET", "/api/events") => {
                handle_sse(&mut stream, ctx.events_tx.subscribe()).await;
                return;
            }
            ("POST", p) if p.starts_with("/api/invoke/") => {
                let cmd = &p["/api/invoke/".len()..];
                handle_invoke(&mut stream, cmd, &req.body, &ctx, keep_alive).await
            }
            ("GET", "/observer") => {
                write_response(
                    &mut stream,
                    200,
                    "OK",
                    "text/html; charset=utf-8",
                    OBSERVER_HTML.as_bytes(),
                    None,
                    keep_alive,
                )
                .await
            }
            ("GET", p) => {
                serve_static(
                    &mut stream,
                    p,
                    ctx.static_dir.as_deref().map(PathBuf::as_path),
                    req.headers.get("if-none-match").map(String::as_str),
                    keep_alive,
                )
                .await
            }
            _ => {
                write_json_response(
                    &mut stream,
                    404,
                    "Not Found",
                    &serde_json::json!({ "error": "Not found" }),
                    keep_alive,
                )
                .await
            }
        };

        if write_result.is_err() || !keep_alive {
            return;
        }
    }
}

async fn handle_sse(stream: &mut TcpStream, mut rx: broadcast::Receiver<String>) {
    let headers = "HTTP/1.1 200 OK\r\n\
Content-Type: text/event-stream\r\n\
Cache-Control: no-store\r\n\
Connection: close\r\n\
X-Content-Type-Options: nosniff\r\n\r\n\
event: ready\ndata: {\"connected\":true}\n\n";
    if stream.write_all(headers.as_bytes()).await.is_err() {
        return;
    }
    let _ = stream.flush().await;

    let mut heartbeat = tokio::time::interval(Duration::from_secs(20));
    loop {
        tokio::select! {
            _ = heartbeat.tick() => {
                if stream.write_all(b": keepalive\n\n").await.is_err() {
                    break;
                }
                let _ = stream.flush().await;
            }
            msg = rx.recv() => {
                match msg {
                    Ok(frame) => {
                        if stream.write_all(frame.as_bytes()).await.is_err() {
                            break;
                        }
                        let _ = stream.flush().await;
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
        }
    }
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct InvokeProjectArgs {
    #[serde(alias = "project_path")]
    project_path: Option<String>,
    #[serde(alias = "status_filter")]
    status_filter: Option<Vec<String>>,
    #[serde(alias = "label_filter")]
    label_filter: Option<Vec<String>>,
    #[serde(alias = "sort_col")]
    sort_col: Option<String>,
    #[serde(alias = "sort_dir")]
    sort_dir: Option<String>,
    #[serde(alias = "slot_starts")]
    slot_starts: Option<Vec<f64>>,
    #[serde(alias = "include_plans")]
    include_plans: Option<bool>,
    filters: Option<TaskFilters>,
}

async fn handle_invoke(
    stream: &mut TcpStream,
    command: &str,
    body: &[u8],
    ctx: &ServerContext,
    keep_alive: bool,
) -> std::io::Result<()> {
    let args: serde_json::Value = if body.is_empty() {
        serde_json::json!({})
    } else {
        match serde_json::from_slice(body) {
            Ok(v) => v,
            Err(_) => {
                return write_json_response(
                    stream,
                    400,
                    "Bad Request",
                    &serde_json::json!({ "status": "error", "error": "Invalid JSON body." }),
                    keep_alive,
                )
                .await;
            }
        }
    };

    let result: Result<serde_json::Value, String> = match command {
        "list_observed_projects" => {
            let list = ctx.observed_projects.read().await.clone();
            serde_json::to_value(list).map_err(|e| e.to_string())
        }
        "add_observed_project" => {
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let path = parsed.project_path.unwrap_or_default();
            match add_observed_project_inner(&ctx.observed_projects, &path).await {
                Ok(list) => {
                    let payload = serde_json::json!({
                        "project_count": list.len(),
                        "action": "added"
                    })
                    .to_string();
                    let _ = ctx
                        .events_tx
                        .send(format!("event: projects-updated\ndata: {payload}\n\n"));
                    serde_json::to_value(list).map_err(|e| e.to_string())
                }
                Err(err) => Err(err),
            }
        }
        "remove_observed_project" => {
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let path = parsed.project_path.unwrap_or_default();
            let list = remove_observed_project_inner(&ctx.observed_projects, &path).await;
            let payload = serde_json::json!({
                "project_count": list.len(),
                "action": "removed"
            })
            .to_string();
            let _ = ctx
                .events_tx
                .send(format!("event: projects-updated\ndata: {payload}\n\n"));
            serde_json::to_value(list).map_err(|e| e.to_string())
        }
        "get_multi_project_overview" => {
            let overview =
                collect_multi_project_overview(&ctx.registry, &ctx.observed_projects).await;
            serde_json::to_value(overview).map_err(|e| e.to_string())
        }
        "list_tasks" => {
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let project_path = parsed.project_path.unwrap_or_default();
            if project_path.trim().is_empty() {
                Err("Missing project_path".into())
            } else {
                let source = match ctx.registry.get(&project_path).await {
                    Ok(source) => Ok(source),
                    Err(_) if ctx.registry.is_open_without_beads(&project_path).await => {
                        return write_json_response(
                            stream,
                            200,
                            "OK",
                            &serde_json::json!({
                                "status": "ok",
                                "data": TasksResponse { tasks: Vec::new(), total_count: 0, revision: 0 }
                            }),
                            keep_alive,
                        )
                        .await;
                    }
                    Err(_) => ctx.registry.get_or_connect(&project_path, "", "").await,
                };
                match source {
                    Ok(source) => match source.snapshot().await {
                        Ok(snapshot) => {
                            let tasks = snapshot.rows().map(|row| row.task.clone()).collect();
                            let mut response = crate::commands::read::filter_tasks(
                                tasks,
                                parsed.filters,
                                parsed.status_filter,
                                parsed.label_filter,
                                parsed.sort_col,
                                parsed.sort_dir,
                            );
                            response.revision = snapshot.revision;
                            serde_json::to_value(response).map_err(|e| e.to_string())
                        }
                        Err(err) => Err(err),
                    },
                    Err(err) => Err(err),
                }
            }
        }
        "get_progress_overview" => {
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let project_path = parsed.project_path.unwrap_or_default();
            if project_path.trim().is_empty() {
                Err("Missing project_path".into())
            } else {
                // Ensure connected if local .beads exists
                if ctx.registry.get(&project_path).await.is_err()
                    && !ctx.registry.is_open_without_beads(&project_path).await
                {
                    let _ = ctx.registry.get_or_connect(&project_path, "", "").await;
                }
                crate::commands::progress::load_progress(
                    project_path,
                    parsed.slot_starts.unwrap_or_default(),
                    parsed.include_plans.unwrap_or(true),
                    &ctx.registry,
                )
                .await
                .and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string()))
            }
        }
        "list_changes" => {
            let parsed: InvokeProjectArgs = serde_json::from_value(args).unwrap_or_default();
            let project_path = parsed.project_path.unwrap_or_default();
            if project_path.trim().is_empty() {
                Err("Missing project_path".into())
            } else {
                crate::commands::openspec::list_changes(project_path)
                    .await
                    .and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string()))
            }
        }
        "list_environments" => {
            let saved_hosts: Vec<String> = args
                .get("savedHosts")
                .or_else(|| args.get("saved_hosts"))
                .and_then(|v| serde_json::from_value(v.clone()).ok())
                .unwrap_or_default();
            let envs = crate::environments::list_environments(if saved_hosts.is_empty() {
                None
            } else {
                Some(saved_hosts)
            })
            .await;
            serde_json::to_value(envs).map_err(|e| e.to_string())
        }
        "check_environment_health" => {
            let id = args
                .get("environmentId")
                .or_else(|| args.get("environment_id"))
                .and_then(serde_json::Value::as_str)
                .unwrap_or("local");
            let health = crate::environments::check_environment_health(id).await;
            serde_json::to_value(health).map_err(|e| e.to_string())
        }
        "list_ssh_hosts" => {
            let hosts = crate::commands::locations::list_ssh_hosts().await;
            serde_json::to_value(hosts).map_err(|e| e.to_string())
        }
        "list_wsl_distributions" => crate::commands::locations::list_wsl_distributions()
            .await
            .and_then(|distros| serde_json::to_value(distros).map_err(|e| e.to_string())),
        "list_cli_commands" => args
            .get("program")
            .cloned()
            .ok_or_else(|| "Missing 'program'".to_string())
            .and_then(|v| {
                serde_json::from_value::<crate::cli::catalogue::CliProgram>(v)
                    .map_err(|e| e.to_string())
            })
            .and_then(|program| {
                serde_json::to_value(crate::cli::catalogue::catalogue(program))
                    .map_err(|e| e.to_string())
            }),
        other => Err(format!(
            "Command '{other}' is not exposed over the Web View companion."
        )),
    };

    match result {
        Ok(data) => {
            write_json_response(
                stream,
                200,
                "OK",
                &serde_json::json!({ "status": "ok", "data": data }),
                keep_alive,
            )
            .await
        }
        Err(error) => {
            write_json_response(
                stream,
                400,
                "Bad Request",
                &serde_json::json!({ "status": "error", "error": error }),
                keep_alive,
            )
            .await
        }
    }
}

async fn serve_static(
    stream: &mut TcpStream,
    path: &str,
    static_dir: Option<&Path>,
    if_none_match: Option<&str>,
    keep_alive: bool,
) -> std::io::Result<()> {
    let Some(root) = static_dir else {
        return write_response(
            stream,
            200,
            "OK",
            "text/html; charset=utf-8",
            OBSERVER_HTML.as_bytes(),
            None,
            keep_alive,
        )
        .await;
    };

    let rel = path.trim_start_matches('/');
    let rel = if rel.is_empty() { "index.html" } else { rel };
    if rel.contains("..") || rel.contains('\\') {
        return write_json_response(
            stream,
            403,
            "Forbidden",
            &serde_json::json!({ "error": "Invalid path" }),
            keep_alive,
        )
        .await;
    }

    let candidate = root.join(rel);
    let target = match tokio::fs::metadata(&candidate).await {
        Ok(meta) if meta.is_file() => candidate,
        _ => root.join("index.html"),
    };

    // Verify canonical path remains inside the already-canonicalized root.
    let Ok(canon_target) = tokio::fs::canonicalize(&target).await else {
        return write_json_response(
            stream,
            404,
            "Not Found",
            &serde_json::json!({ "error": "Asset not found" }),
            keep_alive,
        )
        .await;
    };
    if !canon_target.starts_with(root) {
        return write_json_response(
            stream,
            403,
            "Forbidden",
            &serde_json::json!({ "error": "Path escapes static root" }),
            keep_alive,
        )
        .await;
    }

    let Ok(meta) = tokio::fs::metadata(&canon_target).await else {
        return write_json_response(
            stream,
            404,
            "Not Found",
            &serde_json::json!({ "error": "Asset not found" }),
            keep_alive,
        )
        .await;
    };

    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let etag = format!("W/\"{:x}-{:x}\"", meta.len(), mtime);
    let is_immutable_asset = rel.starts_with("assets/");
    let cache_control = if is_immutable_asset {
        "public, max-age=31536000, immutable"
    } else {
        "no-store"
    };

    if let Some(client_etag) = if_none_match {
        if client_etag.trim() == etag {
            let conn = if keep_alive { "keep-alive" } else { "close" };
            let head = format!(
                "HTTP/1.1 304 Not Modified\r\n\
ETag: {etag}\r\n\
Cache-Control: {cache_control}\r\n\
X-Content-Type-Options: nosniff\r\n\
Connection: {conn}\r\n\r\n"
            );
            stream.write_all(head.as_bytes()).await?;
            return stream.flush().await;
        }
    }

    let Ok(bytes) = tokio::fs::read(&canon_target).await else {
        return write_json_response(
            stream,
            404,
            "Not Found",
            &serde_json::json!({ "error": "Asset not found" }),
            keep_alive,
        )
        .await;
    };

    let mime = content_type_for(&canon_target);
    let extra = format!("ETag: {etag}\r\nCache-Control: {cache_control}\r\n");
    write_response(stream, 200, "OK", mime, &bytes, Some(&extra), keep_alive).await
}

fn content_type_for(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "application/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" | "webmanifest" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "ico" => "image/x-icon",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    }
}

async fn write_json_response(
    stream: &mut TcpStream,
    status_code: u16,
    reason: &str,
    value: &serde_json::Value,
    keep_alive: bool,
) -> std::io::Result<()> {
    let body = serde_json::to_vec(value).unwrap_or_else(|_| b"{}".to_vec());
    write_response(
        stream,
        status_code,
        reason,
        "application/json; charset=utf-8",
        &body,
        None,
        keep_alive,
    )
    .await
}

async fn write_response(
    stream: &mut TcpStream,
    status_code: u16,
    reason: &str,
    content_type: &str,
    body: &[u8],
    extra_headers: Option<&str>,
    keep_alive: bool,
) -> std::io::Result<()> {
    let conn = if keep_alive { "keep-alive" } else { "close" };
    let cache_line = if extra_headers
        .map(|h| h.contains("Cache-Control:"))
        .unwrap_or(false)
    {
        ""
    } else {
        "Cache-Control: no-store\r\n"
    };
    let extra = extra_headers.unwrap_or("");
    let header = format!(
        "HTTP/1.1 {status_code} {reason}\r\n\
Content-Type: {content_type}\r\n\
Content-Length: {}\r\n\
{cache_line}{extra}\
X-Content-Type-Options: nosniff\r\n\
Connection: {conn}\r\n\r\n",
        body.len()
    );
    if body.len() <= 8192 {
        let mut combined = Vec::with_capacity(header.len() + body.len());
        combined.extend_from_slice(header.as_bytes());
        combined.extend_from_slice(body);
        stream.write_all(&combined).await?;
    } else {
        stream.write_all(header.as_bytes()).await?;
        stream.write_all(body).await?;
    }
    stream.flush().await
}

/// Built-in zero-dependency Multi-Project Web Observer UI served at `/observer`
/// and at `/` whenever no external static `dist/` directory is configured.
const OBSERVER_HTML: &str = r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>BeadSpec+ Multi-Project Observer</title>
<style>
  :root { color-scheme: dark; --bg: #000000; --card: #07080a; --border: #20242c; --fg: #f0f2f6; --muted: #8e96a4; --accent: #b8cdf5; --accent-fg: #09111f; --ok: #6dbd8a; --warn: #e2aa55; --err: #ee7f7a; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--fg); line-height: 1.45; }
  header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 20px; border-bottom: 1px solid var(--border); background: var(--card); }
  h1 { margin: 0; font-size: 16px; font-weight: 600; }
  .muted { color: var(--muted); font-size: 12px; }
  .pill { display: inline-flex; align-items: center; gap: 6px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--border); font-size: 11px; }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--muted); }
  .dot.live { background: var(--ok); }
  main { max-width: 1120px; margin: 0 auto; padding: 20px; display: grid; gap: 16px; }
  .bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  input { background: #101319; color: var(--fg); border: 1px solid var(--border); border-radius: 6px; padding: 7px 10px; font-size: 13px; min-width: 240px; flex: 1; }
  button { background: #232836; color: var(--fg); border: 1px solid var(--border); border-radius: 6px; padding: 7px 12px; font-size: 12px; cursor: pointer; }
  button:hover { border-color: var(--accent); }
  button.primary { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); font-weight: 600; }
  .totals { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; }
  .stat { background: var(--card); border: 1px solid var(--border); border-radius: 8px; padding: 12px; }
  .stat .n { font-size: 22px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 14px; display: grid; gap: 10px; }
  .card.selected { border-color: var(--accent); }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .counts { display: flex; flex-wrap: wrap; gap: 8px; font-size: 12px; font-variant-numeric: tabular-nums; }
  .tasks { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 14px; display: grid; gap: 8px; }
  .task { display: flex; justify-content: space-between; gap: 10px; padding: 7px 0; border-top: 1px solid var(--border); font-size: 13px; }
  .err { color: var(--err); font-size: 12px; }
</style>
</head>
<body>
<header>
  <div>
    <h1>BeadSpec+ Multi-Project Observer</h1>
    <div class="muted">Loopback companion · Bearer token stays in sessionStorage</div>
  </div>
  <div class="bar">
    <span class="pill"><span id="sseDot" class="dot"></span><span id="sseLabel">Disconnected</span></span>
    <button id="refreshBtn">Refresh</button>
    <button id="signOutBtn">Change token</button>
  </div>
</header>
<main>
  <section id="authCard" class="card">
    <div><strong>Connect with session bearer token</strong></div>
    <div class="muted">Paste the token printed by <code>beadspec --server</code> or shown in Settings → Environments &amp; Web View.</div>
    <div class="bar">
      <input id="tokenInput" type="password" placeholder="64-character session bearer token" autocomplete="off">
      <button id="connectBtn" class="primary">Connect</button>
    </div>
    <div id="authError" class="err"></div>
  </section>

  <section id="appView" style="display:none;gap:16px;display:none;">
    <div class="bar">
      <input id="addPathInput" type="text" placeholder="Add project folder path to observe (e.g. /path/to/repo)">
      <button id="addProjectBtn" class="primary">Observe project</button>
    </div>
    <div id="actionError" class="err"></div>
    <div id="totals" class="totals"></div>
    <div id="projectsGrid" class="grid"></div>
    <div id="tasksPanel" class="tasks" style="display:none;"></div>
  </section>
</main>
<script>
const STORAGE_KEY = 'beadspec:companion-token';
let token = sessionStorage.getItem(STORAGE_KEY) || '';
let selectedProject = null;
let sseAbort = null;

const $ = (id) => document.getElementById(id);
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

async function apiInvoke(cmd, args = {}) {
  const res = await fetch('/api/invoke/' + cmd, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
    body: JSON.stringify(args),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.status === 'error') throw new Error(body.error || ('HTTP ' + res.status));
  return body.data;
}

async function loadOverview() {
  $('actionError').textContent = '';
  const overview = await apiInvoke('get_multi_project_overview');
  $('totals').innerHTML = [
    ['Projects', overview.projects.length],
    ['Open', overview.total_open],
    ['In progress', overview.total_in_progress],
    ['Blocked', overview.total_blocked],
    ['Closed', overview.total_closed],
  ].map(([label, n]) => '<div class="stat"><div class="muted">' + label + '</div><div class="n">' + n + '</div></div>').join('');

  if (!overview.projects.length) {
    $('projectsGrid').innerHTML = '<div class="card"><div class="muted">No projects observed yet. Add a project path above or launch with <code>--project &lt;path&gt;</code>.</div></div>';
    $('tasksPanel').style.display = 'none';
    return;
  }

  $('projectsGrid').innerHTML = overview.projects.map((p) => {
    const sel = selectedProject === p.project_path ? ' selected' : '';
    const badges = [p.has_beads ? 'Beads' : null, p.has_openspec ? 'OpenSpec' : null].filter(Boolean).join(' · ');
    return '<div class="card' + sel + '">'
      + '<div class="row"><div><strong>' + esc(p.name) + '</strong><div class="muted">' + esc(p.project_path) + '</div></div>'
      + '<button data-remove="' + esc(p.project_path) + '">Remove</button></div>'
      + '<div class="muted">' + esc(badges || 'Folder') + '</div>'
      + (p.error ? '<div class="err">' + esc(p.error) + '</div>'
        : '<div class="counts"><span>Open: ' + p.open_count + '</span><span>Active: ' + p.in_progress_count + '</span><span>Blocked: ' + p.blocked_count + '</span><span>Ready: ' + p.ready_count + '</span><span>Closed: ' + p.closed_count + '</span></div>')
      + '<div class="row"><button data-inspect="' + esc(p.project_path) + '">Inspect tasks</button><span class="muted">rev ' + p.revision + '</span></div>'
      + '</div>';
  }).join('');

  $('projectsGrid').querySelectorAll('[data-remove]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        const path = btn.getAttribute('data-remove');
        await apiInvoke('remove_observed_project', { projectPath: path });
        if (selectedProject === path) selectedProject = null;
        await loadOverview();
      } catch (e) { $('actionError').textContent = e.message; }
    };
  });
  $('projectsGrid').querySelectorAll('[data-inspect]').forEach((btn) => {
    btn.onclick = () => inspectProject(btn.getAttribute('data-inspect'));
  });

  if (selectedProject) await inspectProject(selectedProject);
}

async function inspectProject(projectPath) {
  selectedProject = projectPath;
  const panel = $('tasksPanel');
  panel.style.display = 'grid';
  panel.innerHTML = '<div class="muted">Loading tasks for ' + esc(projectPath) + '...</div>';
  try {
    const res = await apiInvoke('list_tasks', { projectPath });
    const open = (res.tasks || []).filter((t) => t.status !== 'closed' && t.status !== 'tombstone').slice(0, 40);
    panel.innerHTML = '<div class="row"><strong>Tasks · ' + esc(projectPath) + '</strong><span class="muted">' + open.length + ' open shown / ' + res.total_count + ' total</span></div>'
      + (open.length ? open.map((t) => '<div class="task"><span><code>' + esc(t.id) + '</code> ' + esc(t.title) + '</span><span class="pill">' + esc(t.status) + '</span></div>').join('')
        : '<div class="muted">No open tasks.</div>');
  } catch (e) {
    panel.innerHTML = '<div class="err">' + esc(e.message) + '</div>';
  }
}

async function startSse() {
  if (sseAbort) sseAbort.abort();
  sseAbort = new AbortController();
  try {
    const res = await fetch('/api/events', { headers: { 'Authorization': 'Bearer ' + token }, signal: sseAbort.signal });
    if (!res.ok || !res.body) throw new Error('SSE HTTP ' + res.status);
    $('sseDot').className = 'dot live';
    $('sseLabel').textContent = 'Live';
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n\n')) !== -1) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        if (block.includes('event: projects-updated')) {
          loadOverview().catch(() => {});
        }
      }
    }
  } catch (_) {
    $('sseDot').className = 'dot';
    $('sseLabel').textContent = 'Disconnected';
  }
}

async function connectWithToken(nextToken) {
  token = nextToken.trim();
  $('authError').textContent = '';
  try {
    const res = await fetch('/api/health', { headers: { 'Authorization': 'Bearer ' + token } });
    if (!res.ok) throw new Error('Invalid session token (HTTP ' + res.status + ')');
    sessionStorage.setItem(STORAGE_KEY, token);
    $('authCard').style.display = 'none';
    $('appView').style.display = 'grid';
    await loadOverview();
    startSse();
  } catch (e) {
    $('authError').textContent = e.message;
  }
}

$('connectBtn').onclick = () => connectWithToken($('tokenInput').value);
$('refreshBtn').onclick = () => { if (token) loadOverview().catch((e) => { $('actionError').textContent = e.message; }); };
$('signOutBtn').onclick = () => {
  if (sseAbort) sseAbort.abort();
  sessionStorage.removeItem(STORAGE_KEY);
  token = '';
  $('appView').style.display = 'none';
  $('authCard').style.display = 'grid';
};
$('addProjectBtn').onclick = async () => {
  const path = $('addPathInput').value.trim();
  if (!path) return;
  try {
    await apiInvoke('add_observed_project', { projectPath: path });
    $('addPathInput').value = '';
    await loadOverview();
  } catch (e) { $('actionError').textContent = e.message; }
};

if (!token && window.location.hash && window.location.hash.startsWith('#token=')) {
  const hashToken = decodeURIComponent(window.location.hash.slice('#token='.length)).trim();
  if (hashToken) {
    token = hashToken;
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }
}
if (token) connectWithToken(token);
</script>
</body>
</html>
"#;

#[cfg(test)]
mod tests {
    use super::*;

    async fn raw_http(addr: SocketAddr, request: &str) -> String {
        let mut stream = TcpStream::connect(addr).await.unwrap();
        stream.write_all(request.as_bytes()).await.unwrap();
        stream.flush().await.unwrap();
        let mut out = Vec::new();
        let mut buf = [0u8; 4096];
        while let Ok(Ok(n)) =
            tokio::time::timeout(Duration::from_secs(2), stream.read(&mut buf)).await
        {
            if n == 0 {
                break;
            }
            out.extend_from_slice(&buf[..n]);
        }
        String::from_utf8_lossy(&out).into_owned()
    }

    #[test]
    fn refuses_non_loopback_bind_addresses() {
        assert!(validate_loopback_bind("127.0.0.1", 0).is_ok());
        assert!(validate_loopback_bind("127.0.0.1", 43173).is_ok());
        assert!(validate_loopback_bind("0.0.0.0", 43173).is_err());
        assert!(validate_loopback_bind("::", 43173).is_err());
        assert!(validate_loopback_bind("192.168.1.10", 43173).is_err());
        assert!(validate_loopback_bind("localhost", 43173).is_err());
    }

    #[tokio::test]
    async fn enforces_auth_csrf_sse_and_clean_shutdown() {
        let companion = WebCompanion::default();
        assert!(!companion.status().await.running);

        // Non-loopback refused at start().
        assert!(companion
            .start(Some("0.0.0.0"), Some(0), None)
            .await
            .is_err());
        assert!(!companion.status().await.running);

        let started = companion
            .start(Some("127.0.0.1"), Some(0), None)
            .await
            .unwrap();
        assert!(started.running);
        let addr: SocketAddr = started.bind_addr.as_deref().unwrap().parse().unwrap();
        assert_eq!(addr.ip(), IpAddr::V4(Ipv4Addr::LOCALHOST));
        let token = started.token.as_deref().unwrap();
        assert_eq!(token.len(), 64);

        // Missing token -> 401
        let unauth = raw_http(
            addr,
            "GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n",
        )
        .await;
        assert!(unauth.starts_with("HTTP/1.1 401 Unauthorized"), "{unauth}");

        // Wrong token -> 401
        let wrong = raw_http(
            addr,
            "GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer wrong\r\nConnection: close\r\n\r\n",
        )
        .await;
        assert!(wrong.starts_with("HTTP/1.1 401 Unauthorized"), "{wrong}");

        // Cross-origin POST -> 403
        let csrf = raw_http(
            addr,
            &format!(
                "POST /api/invoke/list_environments HTTP/1.1\r\n\
                 Host: 127.0.0.1\r\n\
                 Origin: https://evil.example\r\n\
                 Authorization: Bearer {token}\r\n\
                 Connection: close\r\n\
                 Content-Length: 2\r\n\r\n{{}}"
            ),
        )
        .await;
        assert!(csrf.starts_with("HTTP/1.1 403 Forbidden"), "{csrf}");

        // Valid token on /api/health -> 200
        let health = raw_http(
            addr,
            &format!(
                "GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {token}\r\nConnection: close\r\n\r\n"
            ),
        )
        .await;
        assert!(health.starts_with("HTTP/1.1 200 OK"), "{health}");
        assert!(health.contains("\"status\":\"ok\""));

        // Built-in multi-project observer HTML served at / and /observer
        let observer = raw_http(
            addr,
            "GET /observer HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n",
        )
        .await;
        assert!(observer.starts_with("HTTP/1.1 200 OK"), "{observer}");
        assert!(observer.contains("BeadSpec+ Multi-Project Observer"));

        // Valid token on /api/invoke/list_environments -> 200
        let invoke = raw_http(
            addr,
            &format!(
                "POST /api/invoke/list_environments HTTP/1.1\r\n\
                 Host: 127.0.0.1\r\n\
                 Authorization: Bearer {token}\r\n\
                 Connection: close\r\n\
                 Content-Length: 2\r\n\r\n{{}}"
            ),
        )
        .await;
        assert!(invoke.starts_with("HTTP/1.1 200 OK"), "{invoke}");
        assert!(invoke.contains("\"status\":\"ok\""));
        assert!(invoke.contains("\"local\""));

        // Valid token on /api/events -> 200 SSE stream with initial ready frame
        let mut sse_stream = TcpStream::connect(addr).await.unwrap();
        let sse_req = format!(
            "GET /api/events HTTP/1.1\r\nHost: 127.0.0.1\r\nX-BeadSpec-Token: {token}\r\n\r\n"
        );
        sse_stream.write_all(sse_req.as_bytes()).await.unwrap();
        sse_stream.flush().await.unwrap();
        let mut sse_buf = [0u8; 1024];
        let n = tokio::time::timeout(Duration::from_secs(2), sse_stream.read(&mut sse_buf))
            .await
            .unwrap()
            .unwrap();
        let sse_text = String::from_utf8_lossy(&sse_buf[..n]);
        assert!(sse_text.starts_with("HTTP/1.1 200 OK"), "{sse_text}");
        assert!(sse_text.contains("text/event-stream"), "{sse_text}");
        assert!(sse_text.contains("event: ready"), "{sse_text}");
        drop(sse_stream);

        // Clean shutdown
        let stopped = companion.stop().await;
        assert!(!stopped.running);
        assert!(!companion.status().await.running);
        assert!(TcpStream::connect(addr).await.is_err());
    }

    #[tokio::test]
    async fn supports_http11_keep_alive_etag_and_multi_project_observation() {
        let dir_a = tempfile::tempdir().unwrap();
        let dir_b = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir_b.path().join("openspec")).unwrap();

        let dist = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dist.path().join("assets")).unwrap();
        std::fs::write(dist.path().join("index.html"), "<html>ok</html>").unwrap();
        std::fs::write(
            dist.path().join("assets/app-1234.js"),
            "console.log('cached');",
        )
        .unwrap();

        let companion = WebCompanion::default();
        let started = companion
            .start(Some("127.0.0.1"), Some(0), Some(dist.path().to_path_buf()))
            .await
            .unwrap();
        let addr: SocketAddr = started.bind_addr.as_deref().unwrap().parse().unwrap();
        let token = started.token.as_deref().unwrap();

        // 1. Add two projects via HTTP invoke over a SINGLE keep-alive TCP socket!
        let mut stream = TcpStream::connect(addr).await.unwrap();
        let body_a = serde_json::json!({ "projectPath": dir_a.path() }).to_string();
        let body_b = serde_json::json!({ "projectPath": dir_b.path() }).to_string();
        let req1 = format!(
            "POST /api/invoke/add_observed_project HTTP/1.1\r\n\
             Host: 127.0.0.1\r\n\
             Authorization: Bearer {token}\r\n\
             Connection: keep-alive\r\n\
             Content-Length: {}\r\n\r\n{}",
            body_a.len(),
            body_a
        );
        let req2 = format!(
            "POST /api/invoke/add_observed_project HTTP/1.1\r\n\
             Host: 127.0.0.1\r\n\
             Authorization: Bearer {token}\r\n\
             Connection: close\r\n\
             Content-Length: {}\r\n\r\n{}",
            body_b.len(),
            body_b
        );
        stream.write_all(req1.as_bytes()).await.unwrap();
        stream.write_all(req2.as_bytes()).await.unwrap();
        stream.flush().await.unwrap();
        let mut combined = Vec::new();
        let mut buf = [0u8; 4096];
        while let Ok(Ok(n)) =
            tokio::time::timeout(Duration::from_secs(2), stream.read(&mut buf)).await
        {
            if n == 0 {
                break;
            }
            combined.extend_from_slice(&buf[..n]);
        }
        let combined_text = String::from_utf8_lossy(&combined);
        assert_eq!(
            combined_text.matches("HTTP/1.1 200 OK").count(),
            2,
            "expected two keep-alive responses on one connection: {combined_text}"
        );

        // 2. GET /api/projects returns both observed projects
        let projects_resp = raw_http(
            addr,
            &format!(
                "GET /api/projects HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {token}\r\nConnection: close\r\n\r\n"
            ),
        )
        .await;
        assert!(
            projects_resp.starts_with("HTTP/1.1 200 OK"),
            "{projects_resp}"
        );
        assert!(
            projects_resp.contains("\"has_openspec\":true"),
            "{projects_resp}"
        );
        assert_eq!(companion.list_observed_projects().await.len(), 2);

        // 3. Hashed static asset gets immutable Cache-Control + ETag, and 304 on If-None-Match
        let asset_resp = raw_http(
            addr,
            "GET /assets/app-1234.js HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n",
        )
        .await;
        assert!(asset_resp.starts_with("HTTP/1.1 200 OK"), "{asset_resp}");
        assert!(
            asset_resp.contains("Cache-Control: public, max-age=31536000, immutable"),
            "{asset_resp}"
        );
        let etag = asset_resp
            .lines()
            .find_map(|line| line.strip_prefix("ETag: "))
            .expect("ETag header missing")
            .trim()
            .to_string();

        let not_modified = raw_http(
            addr,
            &format!(
                "GET /assets/app-1234.js HTTP/1.1\r\nHost: 127.0.0.1\r\nIf-None-Match: {etag}\r\nConnection: close\r\n\r\n"
            ),
        )
        .await;
        assert!(
            not_modified.starts_with("HTTP/1.1 304 Not Modified"),
            "{not_modified}"
        );

        companion.stop().await;
    }
}

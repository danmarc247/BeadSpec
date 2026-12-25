//! Opt-in Web View companion HTTP/SSE server.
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
use tokio::sync::{broadcast, oneshot, Mutex};

const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_BODY_BYTES: usize = 1024 * 1024;
const READ_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct WebCompanionStatus {
    pub running: bool,
    pub bind_addr: Option<String>,
    pub port: Option<u16>,
    pub url: Option<String>,
    pub token: Option<String>,
    pub tailscale_command: Option<String>,
    pub ssh_tunnel_command: Option<String>,
}

impl WebCompanionStatus {
    pub fn stopped() -> Self {
        Self {
            running: false,
            bind_addr: None,
            port: None,
            url: None,
            token: None,
            tailscale_command: None,
            ssh_tunnel_command: None,
        }
    }

    fn running_on(addr: SocketAddr, token: String) -> Self {
        let port = addr.port();
        let bind_addr = addr.to_string();
        let base_url = format!("{}:{port}", "http://127.0.0.1");
        Self {
            running: true,
            bind_addr: Some(bind_addr),
            port: Some(port),
            url: Some(base_url.clone()),
            token: Some(token),
            tailscale_command: Some(format!("tailscale serve --bg {base_url}")),
            ssh_tunnel_command: Some(format!("ssh -L {port}:127.0.0.1:{port} <host>")),
        }
    }
}

struct RunningServer {
    addr: SocketAddr,
    token: String,
    shutdown_tx: Option<oneshot::Sender<()>>,
    events_tx: broadcast::Sender<String>,
    task: tokio::task::JoinHandle<()>,
}

/// Managed Tauri state for the opt-in companion server.
#[derive(Default)]
pub struct WebCompanion {
    inner: Mutex<Option<RunningServer>>,
}

impl WebCompanion {
    pub async fn status(&self) -> WebCompanionStatus {
        let guard = self.inner.lock().await;
        match guard.as_ref() {
            Some(server) => WebCompanionStatus::running_on(server.addr, server.token.clone()),
            None => WebCompanionStatus::stopped(),
        }
    }

    pub async fn start(
        &self,
        bind_host: Option<&str>,
        port: Option<u16>,
        static_dir: Option<PathBuf>,
    ) -> Result<WebCompanionStatus, String> {
        let host = bind_host.unwrap_or("127.0.0.1").trim();
        let requested_port = port.unwrap_or(0);
        let socket_addr = validate_loopback_bind(host, requested_port)?;

        let mut guard = self.inner.lock().await;
        if let Some(existing) = guard.as_ref() {
            return Ok(WebCompanionStatus::running_on(
                existing.addr,
                existing.token.clone(),
            ));
        }

        let listener = TcpListener::bind(socket_addr)
            .await
            .map_err(|error| format!("Cannot bind companion server on {socket_addr}: {error}"))?;
        let bound_addr = listener
            .local_addr()
            .map_err(|error| format!("Cannot read companion server address: {error}"))?;
        if bound_addr.ip() != IpAddr::V4(Ipv4Addr::LOCALHOST) {
            return Err("Companion server refused non-loopback address".into());
        }

        let token = generate_session_token();
        let (shutdown_tx, mut shutdown_rx) = oneshot::channel::<()>();
        let (events_tx, _) = broadcast::channel::<String>(64);

        let shared_token = Arc::new(token.clone());
        let shared_static = static_dir.map(Arc::new);
        let events_clone = events_tx.clone();

        let task = tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = &mut shutdown_rx => {
                        break;
                    }
                    accepted = listener.accept() => {
                        let Ok((stream, _peer)) = accepted else {
                            continue;
                        };
                        let token = Arc::clone(&shared_token);
                        let static_dir = shared_static.clone();
                        let events = events_clone.clone();
                        tokio::spawn(async move {
                            handle_connection(
                                stream,
                                bound_addr,
                                &token,
                                static_dir.as_deref().map(PathBuf::as_path),
                                events,
                            )
                            .await;
                        });
                    }
                }
            }
        });

        let status = WebCompanionStatus::running_on(bound_addr, token.clone());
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
        let running = {
            let mut guard = self.inner.lock().await;
            guard.take()
        };
        if let Some(mut server) = running {
            if let Some(tx) = server.shutdown_tx.take() {
                let _ = tx.send(());
            }
            let _ = tokio::time::timeout(Duration::from_secs(2), server.task).await;
        }
        WebCompanionStatus::stopped()
    }

    #[allow(dead_code)]
    pub async fn publish_event(&self, event_name: &str, payload: &serde_json::Value) {
        let guard = self.inner.lock().await;
        if let Some(server) = guard.as_ref() {
            let frame = format!("event: {event_name}\ndata: {payload}\n\n");
            let _ = server.events_tx.send(frame);
        }
    }
}

/// Strictly validates that `host` is `127.0.0.1`. Any other address (`0.0.0.0`, `::`,
/// LAN IPs, hostnames) is refused before opening any socket.
pub fn validate_loopback_bind(host: &str, port: u16) -> Result<SocketAddr, String> {
    let ip: IpAddr = host.parse().map_err(|_| {
        format!("Refused bind address '{host}': companion server must bind strictly to 127.0.0.1")
    })?;
    if ip != IpAddr::V4(Ipv4Addr::LOCALHOST) {
        return Err(format!(
            "Refused bind address '{host}': companion server must bind strictly to 127.0.0.1"
        ));
    }
    Ok(SocketAddr::new(ip, port))
}

fn generate_session_token() -> String {
    static COUNTER: AtomicU64 = AtomicU64::new(1);
    let mut bytes = [0u8; 32];
    if !fill_os_random(&mut bytes) {
        let mut hasher = Sha256::new();
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        hasher.update(now.to_le_bytes());
        hasher.update(std::process::id().to_le_bytes());
        hasher.update(COUNTER.fetch_add(1, Ordering::Relaxed).to_le_bytes());
        let random_state = std::collections::hash_map::RandomState::new();
        use std::hash::{BuildHasher, Hasher};
        let mut h = random_state.build_hasher();
        h.write_u64(now as u64);
        hasher.update(h.finish().to_le_bytes());
        bytes.copy_from_slice(&hasher.finalize());
    }
    let mut out = String::with_capacity(64);
    for byte in bytes {
        use std::fmt::Write;
        let _ = write!(&mut out, "{byte:02x}");
    }
    out
}

#[cfg(unix)]
fn fill_os_random(buf: &mut [u8]) -> bool {
    use std::io::Read;
    std::fs::File::open("/dev/urandom")
        .and_then(|mut f| f.read_exact(buf))
        .is_ok()
}

#[cfg(windows)]
fn fill_os_random(buf: &mut [u8]) -> bool {
    let a = uuid::Uuid::new_v4();
    let b = uuid::Uuid::new_v4();
    buf[..16].copy_from_slice(a.as_bytes());
    buf[16..].copy_from_slice(b.as_bytes());
    true
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

struct HttpRequest {
    method: String,
    path: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

async fn read_request(stream: &mut TcpStream) -> Result<HttpRequest, &'static str> {
    let mut buf = Vec::with_capacity(2048);
    let mut chunk = [0u8; 2048];
    let header_end = loop {
        let n = tokio::time::timeout(READ_TIMEOUT, stream.read(&mut chunk))
            .await
            .map_err(|_| "timeout")?
            .map_err(|_| "io")?;
        if n == 0 {
            return Err("eof");
        }
        buf.extend_from_slice(&chunk[..n]);
        if let Some(pos) = find_header_end(&buf) {
            break pos;
        }
        if buf.len() > MAX_HEADER_BYTES {
            return Err("headers_too_large");
        }
    };

    let header_text = std::str::from_utf8(&buf[..header_end]).map_err(|_| "utf8")?;
    let mut lines = header_text.split("\r\n");
    let request_line = lines.next().ok_or("empty")?;
    let mut parts = request_line.split_whitespace();
    let method = parts.next().ok_or("method")?.to_owned();
    let raw_target = parts.next().ok_or("target")?;
    // Strip query string: tokens are never accepted from URL query parameters.
    let path = raw_target
        .split_once('?')
        .map_or(raw_target, |(p, _)| p)
        .to_owned();

    let mut headers = HashMap::new();
    for line in lines {
        if let Some((name, value)) = line.split_once(':') {
            headers.insert(name.trim().to_ascii_lowercase(), value.trim().to_owned());
        }
    }

    let content_length = headers
        .get("content-length")
        .and_then(|v| v.parse::<usize>().ok())
        .unwrap_or(0);
    if content_length > MAX_BODY_BYTES {
        return Err("body_too_large");
    }

    let body_start = header_end + 4;
    let mut body = buf[body_start..].to_vec();
    while body.len() < content_length {
        let remaining = content_length - body.len();
        let to_read = remaining.min(chunk.len());
        let n = tokio::time::timeout(READ_TIMEOUT, stream.read(&mut chunk[..to_read]))
            .await
            .map_err(|_| "timeout")?
            .map_err(|_| "io")?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..n]);
    }
    body.truncate(content_length);

    Ok(HttpRequest {
        method,
        path,
        headers,
        body,
    })
}

fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4).position(|w| w == b"\r\n\r\n")
}

fn check_token(headers: &HashMap<String, String>, expected: &str) -> bool {
    if let Some(auth) = headers.get("authorization") {
        if let Some(token) = auth
            .strip_prefix("Bearer ")
            .or_else(|| auth.strip_prefix("bearer "))
        {
            return constant_time_eq(token.trim().as_bytes(), expected.as_bytes());
        }
    }
    if let Some(token) = headers.get("x-beadspec-token") {
        return constant_time_eq(token.trim().as_bytes(), expected.as_bytes());
    }
    false
}

fn is_allowed_origin(origin: &str, bound_addr: SocketAddr) -> bool {
    let port = bound_addr.port();
    let Some(rest) = origin.strip_prefix("http://") else {
        return false;
    };
    rest == format!("127.0.0.1:{port}") || rest == format!("localhost:{port}")
}

async fn write_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &[u8]) {
    let header = format!(
        "HTTP/1.1 {status}\r\n\
         Content-Type: {content_type}\r\n\
         Content-Length: {}\r\n\
         X-Content-Type-Options: nosniff\r\n\
         X-Frame-Options: DENY\r\n\
         Cache-Control: no-store\r\n\
         Connection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes()).await;
    let _ = stream.write_all(body).await;
    let _ = stream.flush().await;
}

async fn handle_connection(
    mut stream: TcpStream,
    bound_addr: SocketAddr,
    token: &str,
    static_dir: Option<&Path>,
    events_tx: broadcast::Sender<String>,
) {
    let req = match read_request(&mut stream).await {
        Ok(req) => req,
        Err("headers_too_large" | "body_too_large") => {
            write_response(
                &mut stream,
                "413 Payload Too Large",
                "application/json",
                br#"{"error":"Request too large"}"#,
            )
            .await;
            return;
        }
        Err(_) => return,
    };

    if req.path.starts_with("/api/") {
        if let Some(origin) = req.headers.get("origin") {
            if !is_allowed_origin(origin, bound_addr) {
                write_response(
                    &mut stream,
                    "403 Forbidden",
                    "application/json",
                    br#"{"error":"Cross-origin request rejected"}"#,
                )
                .await;
                return;
            }
        }

        if !check_token(&req.headers, token) {
            write_response(
                &mut stream,
                "401 Unauthorized",
                "application/json",
                br#"{"error":"Unauthorized"}"#,
            )
            .await;
            return;
        }

        if req.method == "GET" && req.path == "/api/health" {
            let body = serde_json::json!({
                "status": "ok",
                "version": env!("CARGO_PKG_VERSION"),
                "bind_addr": bound_addr.to_string(),
            })
            .to_string();
            write_response(&mut stream, "200 OK", "application/json", body.as_bytes()).await;
            return;
        }

        if req.method == "GET" && req.path == "/api/events" {
            handle_sse(&mut stream, events_tx.subscribe()).await;
            return;
        }

        if req.method == "POST" {
            if let Some(command) = req.path.strip_prefix("/api/invoke/") {
                handle_invoke(&mut stream, command, &req.body).await;
                return;
            }
        }

        write_response(
            &mut stream,
            "404 Not Found",
            "application/json",
            br#"{"error":"Not found"}"#,
        )
        .await;
        return;
    }

    if req.method != "GET" && req.method != "HEAD" {
        write_response(
            &mut stream,
            "405 Method Not Allowed",
            "text/plain; charset=utf-8",
            b"Method not allowed",
        )
        .await;
        return;
    }

    if let Some(dir) = static_dir {
        serve_static(&mut stream, dir, &req.path, req.method == "HEAD").await;
    } else {
        let html = b"<!doctype html><html><head><meta charset=\"utf-8\"><title>BeadSpec+ Companion</title></head><body><h1>BeadSpec+ Companion</h1><p>Use the BeadSpec+ web view client with your session token.</p></body></html>";
        write_response(&mut stream, "200 OK", "text/html; charset=utf-8", html).await;
    }
}

async fn handle_sse(stream: &mut TcpStream, mut rx: broadcast::Receiver<String>) {
    let header = "HTTP/1.1 200 OK\r\n\
                  Content-Type: text/event-stream; charset=utf-8\r\n\
                  Cache-Control: no-cache\r\n\
                  X-Content-Type-Options: nosniff\r\n\
                  Connection: keep-alive\r\n\r\n\
                  event: ready\n\
                  data: {\"connected\":true}\n\n";
    if stream.write_all(header.as_bytes()).await.is_err() || stream.flush().await.is_err() {
        return;
    }
    let mut keepalive = tokio::time::interval(Duration::from_secs(15));
    keepalive.tick().await;
    loop {
        tokio::select! {
            msg = rx.recv() => {
                match msg {
                    Ok(frame) => {
                        if stream.write_all(frame.as_bytes()).await.is_err() || stream.flush().await.is_err() {
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
            _ = keepalive.tick() => {
                if stream.write_all(b": keepalive\n\n").await.is_err() || stream.flush().await.is_err() {
                    break;
                }
            }
        }
    }
}

async fn handle_invoke(stream: &mut TcpStream, command: &str, body: &[u8]) {
    let args: serde_json::Value = if body.is_empty() {
        serde_json::json!({})
    } else {
        match serde_json::from_slice(body) {
            Ok(val) => val,
            Err(_) => {
                write_response(
                    stream,
                    "400 Bad Request",
                    "application/json",
                    br#"{"status":"error","error":"Invalid JSON request body"}"#,
                )
                .await;
                return;
            }
        }
    };

    let result: Result<serde_json::Value, (Option<&'static str>, String)> =
        match command {
            "list_environments" => {
                let saved_hosts = args
                    .get("savedHosts")
                    .or_else(|| args.get("saved_hosts"))
                    .and_then(|v| serde_json::from_value::<Vec<String>>(v.clone()).ok());
                crate::environments::list_environments(saved_hosts)
                    .await
                    .map(|v| serde_json::to_value(v).unwrap_or(serde_json::Value::Null))
                    .map_err(|e| (None, e))
            }
            "check_environment_health" => {
                let id = args
                    .get("environmentId")
                    .or_else(|| args.get("environment_id"))
                    .and_then(serde_json::Value::as_str)
                    .unwrap_or("");
                crate::environments::check_environment_health(id)
                    .await
                    .map(|v| serde_json::to_value(v).unwrap_or(serde_json::Value::Null))
                    .map_err(|e| (None, e))
            }
            "list_ssh_hosts" => Ok(serde_json::to_value(crate::locations::ssh_hosts())
                .unwrap_or(serde_json::Value::Null)),
            "list_wsl_distributions" => crate::locations::wsl_distributions()
                .await
                .map(|v| serde_json::to_value(v).unwrap_or(serde_json::Value::Null))
                .map_err(|e| (None, e)),
            _ => Err((
                Some("404 Not Found"),
                format!("Command '{command}' is not enabled on the companion server"),
            )),
        };

    match result {
        Ok(data) => {
            let payload = serde_json::json!({ "status": "ok", "data": data }).to_string();
            write_response(stream, "200 OK", "application/json", payload.as_bytes()).await;
        }
        Err((status, error)) => {
            let payload = serde_json::json!({ "status": "error", "error": error }).to_string();
            write_response(
                stream,
                status.unwrap_or("200 OK"),
                "application/json",
                payload.as_bytes(),
            )
            .await;
        }
    }
}

async fn serve_static(stream: &mut TcpStream, static_dir: &Path, req_path: &str, head_only: bool) {
    let rel = req_path.trim_start_matches('/');
    let candidate = if rel.is_empty() {
        static_dir.join("index.html")
    } else {
        static_dir.join(rel)
    };
    let Ok(canonical_root) = std::fs::canonicalize(static_dir) else {
        write_response(stream, "404 Not Found", "text/plain", b"Not found").await;
        return;
    };
    let target = match std::fs::canonicalize(&candidate) {
        Ok(path) if path.starts_with(&canonical_root) && path.is_file() => path,
        _ => {
            let fallback = canonical_root.join("index.html");
            if fallback.is_file() {
                fallback
            } else {
                write_response(stream, "404 Not Found", "text/plain", b"Not found").await;
                return;
            }
        }
    };
    let Ok(bytes) = tokio::fs::read(&target).await else {
        write_response(stream, "404 Not Found", "text/plain", b"Not found").await;
        return;
    };
    let mime = content_type_for(&target);
    if head_only {
        let header = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            bytes.len()
        );
        let _ = stream.write_all(header.as_bytes()).await;
        let _ = stream.flush().await;
    } else {
        write_response(stream, "200 OK", mime, &bytes).await;
    }
}

fn content_type_for(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()) {
        Some("html") => "text/html; charset=utf-8",
        Some("js" | "mjs") => "application/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json" | "webmanifest") => "application/manifest+json; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("ico") => "image/x-icon",
        _ => "application/octet-stream",
    }
}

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
        let unauth = raw_http(addr, "GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").await;
        assert!(unauth.starts_with("HTTP/1.1 401 Unauthorized"), "{unauth}");

        // Wrong token -> 401
        let wrong = raw_http(
            addr,
            "GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer wrong\r\n\r\n",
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
                 Content-Length: 2\r\n\r\n{{}}"
            ),
        )
        .await;
        assert!(csrf.starts_with("HTTP/1.1 403 Forbidden"), "{csrf}");

        // Valid token on /api/health -> 200
        let health = raw_http(
            addr,
            &format!(
                "GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {token}\r\n\r\n"
            ),
        )
        .await;
        assert!(health.starts_with("HTTP/1.1 200 OK"), "{health}");
        assert!(health.contains("\"status\":\"ok\""));

        // Valid token on /api/invoke/list_environments -> 200
        let invoke = raw_http(
            addr,
            &format!(
                "POST /api/invoke/list_environments HTTP/1.1\r\n\
                 Host: 127.0.0.1\r\n\
                 Authorization: Bearer {token}\r\n\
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
}

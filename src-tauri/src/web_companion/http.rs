//! HTTP/1.1 keep-alive parser, auth/Origin enforcement, static SPA serving, and SSE streaming.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::broadcast;

use super::{api, observer, ServerContext};

const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_BODY_BYTES: usize = 1024 * 1024;
const READ_TIMEOUT: Duration = Duration::from_secs(10);
const KEEP_ALIVE_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_KEEP_ALIVE_REQUESTS: usize = 100;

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
    let origin = origin.trim();
    let Some(rest) = origin
        .strip_prefix("http://")
        .or_else(|| origin.strip_prefix("https://"))
    else {
        return true;
    };
    if rest.contains('/') || rest.contains('?') || rest.contains('#') || rest.contains('@') {
        return true;
    }
    !rest.eq_ignore_ascii_case(host.trim())
}

pub(crate) async fn handle_connection(mut stream: TcpStream, ctx: ServerContext) {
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

        // All /api/* routes reject cross-origin browser requests and require a valid session
        // bearer token in a request header (never in URL query strings).
        // Authenticate each request separately, including on reused connections.
        let mut editor = None;
        if path.starts_with("/api/") {
            if is_cross_origin(&req.headers) {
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
            let provided = extract_bearer_token(&req.headers).unwrap_or("");
            editor = ctx
                .editor
                .as_deref()
                .filter(|grant| constant_time_eq(provided.as_bytes(), grant.token.as_bytes()));
            if editor.is_none() && !constant_time_eq(provided.as_bytes(), ctx.token.as_bytes()) {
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
        }

        ctx.last_use.touch();
        let write_result = match (req.method.as_str(), path) {
            ("GET", "/api/health") => {
                let count = ctx.observed_projects.read().await.len();
                let spa_available = ctx
                    .static_dir
                    .as_ref()
                    .is_some_and(|dir| dir.join("index.html").is_file());
                write_json_response(
                    &mut stream,
                    200,
                    "OK",
                    &serde_json::json!({
                        "status": "ok",
                        "service": "beadspec-web-companion",
                        "observed_projects": count,
                        "spa_available": spa_available,
                    }),
                    keep_alive,
                )
                .await
            }
            ("GET", "/api/projects") => {
                let overview =
                    observer::collect_multi_project_overview(&ctx.registry, &ctx.observed_projects)
                        .await;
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
                ctx.last_use.touch();
                return;
            }
            ("POST", p) if p.starts_with("/api/invoke/") => {
                let cmd = &p["/api/invoke/".len()..];
                api::handle_invoke(&mut stream, cmd, &req.body, &ctx, editor, keep_alive).await
            }
            ("GET", "/observer") => {
                write_response(
                    &mut stream,
                    200,
                    "OK",
                    "text/html; charset=utf-8",
                    observer::OBSERVER_HTML.as_bytes(),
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

    let (mut from_client, mut to_client) = stream.split();
    let mut ignored = [0u8; 256];
    let mut heartbeat = tokio::time::interval(Duration::from_secs(20));
    loop {
        tokio::select! {
            // Nothing more is asked here, so this only tells when the page is closed.
            read = from_client.read(&mut ignored) => {
                if matches!(read, Ok(0) | Err(_)) {
                    break;
                }
            }
            _ = heartbeat.tick() => {
                if to_client.write_all(b": keepalive\n\n").await.is_err() {
                    break;
                }
                let _ = to_client.flush().await;
            }
            msg = rx.recv() => {
                match msg {
                    Ok(frame) => {
                        if to_client.write_all(frame.as_bytes()).await.is_err() {
                            break;
                        }
                        let _ = to_client.flush().await;
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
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
            observer::OBSERVER_HTML.as_bytes(),
            None,
            keep_alive,
        )
        .await;
    };

    let rel = path.trim_start_matches('/');
    let rel = if rel.is_empty() { "index.html" } else { rel };
    let rel_lower = rel.to_ascii_lowercase();
    if rel.contains("..")
        || rel.contains('\\')
        || rel.contains('\0')
        || rel_lower.contains("%2e")
        || rel_lower.contains("%00")
    {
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
X-Frame-Options: DENY\r\n\
Referrer-Policy: no-referrer\r\n\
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
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    }
}

pub(crate) async fn write_json_response(
    stream: &mut TcpStream,
    status_code: u16,
    reason: &str,
    value: &(impl serde::Serialize + Sync),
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

pub(crate) async fn write_response(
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
X-Frame-Options: DENY\r\n\
Referrer-Policy: no-referrer\r\n\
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

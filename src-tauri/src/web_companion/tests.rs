use super::*;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

async fn raw_http(addr: SocketAddr, request: &str) -> String {
    let mut stream = TcpStream::connect(addr).await.unwrap();
    stream.write_all(request.as_bytes()).await.unwrap();
    stream.flush().await.unwrap();
    let mut out = Vec::new();
    let mut buf = [0u8; 4096];
    while let Ok(Ok(n)) = tokio::time::timeout(Duration::from_secs(2), stream.read(&mut buf)).await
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

    // Cross-origin GET /api/projects -> 403
    let csrf_get = raw_http(
        addr,
        &format!(
            "GET /api/projects HTTP/1.1\r\n\
             Host: 127.0.0.1\r\n\
             Origin: https://evil.example\r\n\
             Authorization: Bearer {token}\r\n\
             Connection: close\r\n\r\n"
        ),
    )
    .await;
    assert!(csrf_get.starts_with("HTTP/1.1 403 Forbidden"), "{csrf_get}");

    // Malformed Origin with path/userinfo -> 403
    let bad_origin = raw_http(
        addr,
        &format!(
            "GET /api/health HTTP/1.1\r\n\
             Host: 127.0.0.1\r\n\
             Origin: http://127.0.0.1/path\r\n\
             Authorization: Bearer {token}\r\n\
             Connection: close\r\n\r\n"
        ),
    )
    .await;
    assert!(
        bad_origin.starts_with("HTTP/1.1 403 Forbidden"),
        "{bad_origin}"
    );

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
    assert!(health.contains("X-Frame-Options: DENY"));

    // Built-in multi-project observer HTML served at /observer
    let observer = raw_http(
        addr,
        "GET /observer HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n",
    )
    .await;
    assert!(observer.starts_with("HTTP/1.1 200 OK"), "{observer}");
    assert!(observer.contains("BeadSpec+ Multi-Project Observer"));

    // Expanded SPA commands respond cleanly
    for cmd in [
        "list_environments",
        "list_running_work",
        "list_agent_runs",
        "web_companion_status",
    ] {
        let invoke = raw_http(
            addr,
            &format!(
                "POST /api/invoke/{cmd} HTTP/1.1\r\n\
                 Host: 127.0.0.1\r\n\
                 Authorization: Bearer {token}\r\n\
                 Connection: close\r\n\
                 Content-Length: 2\r\n\r\n{{}}"
            ),
        )
        .await;
        assert!(invoke.starts_with("HTTP/1.1 200 OK"), "{cmd}: {invoke}");
        assert!(invoke.contains("\"status\":\"ok\""), "{cmd}: {invoke}");
    }

    // Valid token on /api/events -> 200 SSE stream with initial ready frame
    let mut sse_stream = TcpStream::connect(addr).await.unwrap();
    let sse_req =
        format!("GET /api/events HTTP/1.1\r\nHost: 127.0.0.1\r\nX-BeadSpec-Token: {token}\r\n\r\n");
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
    // Keep the stream open while stopping. A new process may immediately
    // reuse the port, so check the original task and connection directly.
    let listener = companion
        .inner
        .lock()
        .await
        .as_ref()
        .unwrap()
        .task
        .abort_handle();
    let stopped = companion.stop().await;
    assert!(!stopped.running);
    assert!(!companion.status().await.running);
    assert!(listener.is_finished());
    tokio::time::timeout(
        Duration::from_secs(2),
        sse_stream.read_to_end(&mut Vec::new()),
    )
    .await
    .expect("event stream remained open after shutdown")
    .unwrap();
}

#[tokio::test]
async fn supports_http11_keep_alive_etag_spa_fallback_and_multi_project_observation() {
    let dir_a = tempfile::tempdir().unwrap();
    let dir_b = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir_b.path().join("openspec")).unwrap();

    let dist = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dist.path().join("assets")).unwrap();
    std::fs::write(dist.path().join("index.html"), "<html>spa-ok</html>").unwrap();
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
    assert!(
        started
            .url_with_fragment
            .as_deref()
            .unwrap()
            .contains("/#token=")
            || !started
                .url_with_fragment
                .as_deref()
                .unwrap()
                .contains("/observer")
    );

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
    while let Ok(Ok(n)) = tokio::time::timeout(Duration::from_secs(2), stream.read(&mut buf)).await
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

    // 2. Client route falls back to SPA index.html
    let spa = raw_http(
        addr,
        "GET /work/issues HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n",
    )
    .await;
    assert!(spa.starts_with("HTTP/1.1 200 OK"), "{spa}");
    assert!(spa.contains("<html>spa-ok</html>"), "{spa}");

    // 3. GET /api/projects returns both observed projects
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

    // 4. Hashed static asset gets immutable Cache-Control + ETag, and 304 on If-None-Match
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

async fn invoke(addr: SocketAddr, token: &str, command: &str, body: &str) -> String {
    raw_http(
        addr,
        &format!(
            "POST /api/invoke/{command} HTTP/1.1\r\nHost: 127.0.0.1\r\n\
             Authorization: Bearer {token}\r\nConnection: close\r\n\
             Content-Length: {}\r\n\r\n{body}",
            body.len()
        ),
    )
    .await
}

#[tokio::test]
async fn answers_hold_the_value_itself_and_errors_have_an_error_status() {
    let companion = WebCompanion::default();
    let started = companion.start(None, Some(0), None).await.unwrap();
    let addr: SocketAddr = started.bind_addr.unwrap().parse().unwrap();
    let token = started.token.unwrap();

    let list = invoke(addr, &token, "list_environments", "{}").await;
    assert!(list.contains("\"data\":["), "{list}");
    let health = invoke(
        addr,
        &token,
        "check_environment_health",
        r#"{"environmentId":"local"}"#,
    )
    .await;
    assert!(!health.contains("\"Ok\""), "{health}");
    assert!(health.contains("\"id\":\"local\""), "{health}");
    let unknown = invoke(
        addr,
        &token,
        "check_environment_health",
        r#"{"environmentId":"nowhere"}"#,
    )
    .await;
    assert!(unknown.starts_with("HTTP/1.1 400"), "{unknown}");
    assert!(unknown.contains("\"status\":\"error\""), "{unknown}");
    companion.stop().await;
}

/// A project without Beads has none of these, and the views say so instead of failing.
#[tokio::test]
async fn ready_and_needs_you_answer_for_a_project_without_beads() {
    let folder = tempfile::tempdir().unwrap();
    std::fs::create_dir(folder.path().join("openspec")).unwrap();
    let companion = WebCompanion::default();
    let status = companion.start(None, Some(0), None).await.unwrap();
    let addr: SocketAddr = status.bind_addr.unwrap().parse().unwrap();
    let token = status.token.unwrap();
    let body = serde_json::json!({ "projectPath": folder.path() }).to_string();
    for (command, expected) in [
        ("list_ready_issues", r#""data":[]"#),
        ("get_needs_you", r#""items":[]"#),
        ("list_replies", r#""unchecked":0"#),
        ("get_workspace_context", r#""status":"ok""#),
    ] {
        let answer = invoke(addr, &token, command, &body).await;
        assert!(
            answer.contains("200 OK") && answer.contains(expected),
            "{command}: {answer}"
        );
    }
    let answer = invoke(addr, &token, "list_ready_issues", "{}").await;
    assert!(answer.contains("Missing project_path"), "{answer}");
    companion.stop().await;
}

/// Reads until the other side closes the connection.
async fn is_closed_soon(stream: &mut TcpStream) -> bool {
    let mut buf = [0u8; 1024];
    tokio::time::timeout(Duration::from_secs(3), async {
        while !matches!(stream.read(&mut buf).await, Ok(0) | Err(_)) {}
    })
    .await
    .is_ok()
}

#[tokio::test]
async fn stop_ends_open_connections_and_event_streams() {
    let companion = WebCompanion::default();
    let started = companion.start(None, Some(0), None).await.unwrap();
    let addr: SocketAddr = started.bind_addr.unwrap().parse().unwrap();
    let token = started.token.unwrap();
    let request = |path: &str| {
        format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {token}\r\n\r\n")
    };
    let mut buf = [0u8; 1024];
    let mut events = TcpStream::connect(addr).await.unwrap();
    events
        .write_all(request("/api/events").as_bytes())
        .await
        .unwrap();
    assert!(events.read(&mut buf).await.unwrap() > 0);
    let mut kept = TcpStream::connect(addr).await.unwrap();
    kept.write_all(request("/api/health").as_bytes())
        .await
        .unwrap();
    assert!(kept.read(&mut buf).await.unwrap() > 0);

    companion.stop().await;
    assert!(
        is_closed_soon(&mut events).await,
        "the event stream is open"
    );
    assert!(is_closed_soon(&mut kept).await, "the connection is open");
}

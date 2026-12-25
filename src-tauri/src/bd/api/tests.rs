use super::*;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

async fn mock_source(
    body: Value,
    status_code: u16,
) -> (
    BeadsDataSource,
    tempfile::TempDir,
    tokio::task::JoinHandle<String>,
) {
    let dir = tempfile::tempdir().unwrap();
    let binary = dir.path().join("bd");
    crate::test_programs::write_program(
        &binary,
        r#"#!/bin/sh
case "$6" in
show) echo '[{"key":"dolt.auto-commit","value":"on"},{"key":"export.auto","value":"false"},{"key":"dolt.auto-push","value":"false"},{"key":"dolt.local-only","value":"false"}]' ;;
get) echo '{"value":"false"}' ;;
*) echo unexpected-command >&2; exit 1 ;;
esac
"#,
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let task = tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let mut request = vec![0; 16384];
        let n = stream.read(&mut request).await.unwrap();
        let body = body.to_string();
        let response=format!("HTTP/1.1 {status_code} Test\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len());
        stream.write_all(response.as_bytes()).await.unwrap();
        String::from_utf8_lossy(&request[..n]).to_string()
    });
    let project_path = dir.path().to_string_lossy().into_owned();
    let source = BeadsDataSource {
        project_path: project_path.clone(),
        inner: Arc::new(Inner {
            workspace: String::new(),
            target: WorkspaceTarget::Local,
            binary,
            beads_dir: dir.path().to_owned(),
            context: json!({"dolt_mode":"server","project_id":"upstream-uuid"}),
            actor: "tester".into(),
            client: reqwest::Client::builder()
                .no_proxy()
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .unwrap(),
            token: None,
            cli_gate: Arc::new(Mutex::new(())),
            session: Mutex::new(Some(HttpSession {
                base,
                child: Command::new("sleep")
                    .arg("60")
                    .kill_on_drop(true)
                    .spawn()
                    .unwrap(),
                _tether: None,
                proxy_before: None,
                capabilities: ["issues.create", "issues.list"]
                    .into_iter()
                    .map(str::to_owned)
                    .collect(),
            })),
            lifecycle: Mutex::new(()),
            enable_gate: Mutex::new(()),
            http_fallback: AtomicBool::new(false),
            closed: AtomicBool::new(false),
            status: RwLock::new(ProjectBackendStatus {
                project_path,
                read_transport: Transport::Http,
                write_transport: Transport::Http,
                live_update_mode: LiveUpdateMode::Disabled,
                journal_enabled: false,
                shared_server: false,
                historical_coverage: HISTORY_COVERAGE.into(),
                reason: None,
            }),
            store: Default::default(),
        }),
    };
    (source, dir, task)
}
#[tokio::test]
async fn create_preserves_capture_id_and_stamps_upstream_identity() {
    let (source, _dir, request) = mock_source(json!({"issue":{"id":"T-42"}}), 200).await;
    assert_eq!(
        source
            .write(
                &["create", "Title"],
                "issues.create",
                "POST",
                "/issues",
                json!({"title":"Title"})
            )
            .await
            .unwrap(),
        "Created issue: T-42"
    );
    let request = request.await.unwrap().to_lowercase();
    assert!(request.contains("bd-project-id: upstream-uuid"));
    assert!(request.contains("post /v0/beads/issues"));
    source.stop().await;
}
#[tokio::test]
async fn refused_write_never_falls_back_or_retries() {
    let (source, _dir, request) = mock_source(json!({"code":"busy","detail":"busy"}), 503).await;
    let error = source
        .write(
            &["create", "Title"],
            "issues.create",
            "POST",
            "/issues",
            json!({"title":"Title"}),
        )
        .await
        .unwrap_err();
    assert!(error.contains("503"));
    assert!(request.await.unwrap().starts_with("POST"));
    source.stop().await;
}
#[tokio::test]
async fn full_read_includes_hidden_issue_classes() {
    let (source, _dir, request) = mock_source(
        json!({"items":[{"id":"T-1","status":"closed"}],"has_more":false}),
        200,
    )
    .await;
    assert_eq!(source.list_issues().await.unwrap()[0]["status"], "closed");
    let request = request.await.unwrap();
    for parameter in [
        "all=true",
        "include_templates=true",
        "include_gates=true",
        "include_infra=true",
        "include_ephemeral=true",
        "limit=0",
    ] {
        assert!(request.contains(parameter), "{request}");
    }
    source.stop().await;
}

#[tokio::test]
async fn disconnected_clones_do_not_restart_children() {
    let (source, _dir, request) = mock_source(json!({}), 200).await;
    let clone = source.clone();
    source.stop().await;
    assert!(clone
        .list_issues()
        .await
        .unwrap_err()
        .contains("disconnected"));
    request.abort();
}

#[tokio::test]
async fn disconnect_during_journal_enable_remains_permanent() {
    let (source, dir, request) = mock_source(json!({}), 200).await;
    let binary = dir.path().join("bd");
    crate::test_programs::write_program(
        &binary,
        r#"#!/bin/sh
case "$6" in
set)
    touch enable-started
    while [ ! -f disconnected ]; do sleep 0.02; done
    echo '{"value":true}' ;;
*) echo unexpected-command >&2; exit 1 ;;
esac
"#,
    );
    let enabling = source.clone();
    let enable = tokio::spawn(async move { enabling.enable_journal().await });
    tokio::time::timeout(Duration::from_secs(20), async {
        while !dir.path().join("enable-started").exists() {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    })
    .await
    .unwrap();
    source.stop().await;
    std::fs::write(dir.path().join("disconnected"), "").unwrap();
    assert!(enable.await.unwrap().is_err());
    assert!(
        source.inner.closed.load(Ordering::Acquire),
        "journal enable resurrected a disconnected source"
    );
    assert!(source
        .list_issues()
        .await
        .unwrap_err()
        .contains("disconnected"));
    request.abort();
}

async fn stalled_journal_response(error_headers: bool) {
    let (source, _directory, original_request) = mock_source(json!({}), 200).await;
    original_request.abort();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    source.inner.session.lock().await.as_mut().unwrap().base =
        format!("http://{}", listener.local_addr().unwrap());
    let server = tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let mut request = [0; 1024];
        let _ = stream.read(&mut request).await.unwrap();
        if error_headers {
            stream
                .write_all(b"HTTP/1.1 503 Busy\r\nContent-Length: 100\r\n\r\n")
                .await
                .unwrap();
        }
        tokio::time::sleep(Duration::from_secs(60)).await;
    });
    let result = tokio::time::timeout(Duration::from_secs(12), source.open_event_stream(0)).await;
    let error = result
        .expect("stalled journal request never yielded to reconciliation")
        .unwrap_err()
        .to_string();
    assert!(
        error.contains(if error_headers {
            "error response timed out"
        } else {
            "handshake timed out"
        }),
        "{error}"
    );
    server.abort();
    source.stop().await;
}
#[tokio::test]
async fn journal_header_wait_is_bounded() {
    stalled_journal_response(false).await;
}
#[tokio::test]
async fn journal_error_body_wait_is_bounded() {
    stalled_journal_response(true).await;
}

#[tokio::test]
async fn native_single_anchor_keeps_raw_external_edges() {
    let (mut source, dir, request) = mock_source(json!({}), 200).await;
    Arc::get_mut(&mut source.inner).unwrap().context["dolt_mode"] = json!("embedded");
    std::fs::write(dir.path().join("bd"),r#"#!/bin/sh
if [ "$8" = "--json" ]; then
  echo '[{"id":"neighbor","title":"Related issue projection"}]'
else
  echo '[{"issue_id":"T-1","depends_on_id":"external:missing","type":"blocks"},{"issue_id":"T-1","depends_on_id":"external:missing","type":"blocks"}]'
fi
"#).unwrap();
    let edges = source.dependencies(&["T-1".into()]).await.unwrap();
    assert_eq!(
        edges.len(),
        1,
        "duplicated batch anchor returned duplicate edges"
    );
    assert_eq!(edges[0]["issue_id"], "T-1");
    assert_eq!(edges[0]["depends_on_id"], "external:missing");
    source.stop().await;
    request.abort();
}

async fn embedded_source_with_script(
    script: &str,
) -> (
    BeadsDataSource,
    tempfile::TempDir,
    tokio::task::JoinHandle<String>,
) {
    let (mut source, dir, request) = mock_source(json!({}), 200).await;
    Arc::get_mut(&mut source.inner).unwrap().context["dolt_mode"] = json!("embedded");
    crate::test_programs::write_program(&dir.path().join("bd"), script);
    (source, dir, request)
}

#[tokio::test]
async fn ready_uses_beads_explanations() {
    let fixture = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/fixtures/beads/ready-explain.json"
    );
    let (source, _dir, request) = embedded_source_with_script(&format!(
        "#!/bin/sh\ncase \"$*\" in *'ready --explain --json --limit 0') cat '{fixture}' ;; *) exit 1 ;; esac\n"
    ))
    .await;
    let (ready, blocked) = source.ready_explained().await.unwrap();
    assert_eq!(ready.len(), 5);
    assert_eq!(field(&ready[0], "reason"), "no blocking dependencies");
    assert_eq!(blocked.len(), 4);
    source.stop().await;
    request.abort();
}

#[tokio::test]
async fn ready_falls_back_to_the_plain_list_without_explain() {
    let (source, _dir, request) = embedded_source_with_script(
        r#"#!/bin/sh
case "$*" in
*--explain*) echo 'Error: unknown flag: --explain' >&2; exit 1 ;;
*) echo '[{"id":"T-1","title":"Plain","status":"open"}]' ;;
esac
"#,
    )
    .await;
    let (ready, blocked) = source.ready_explained().await.unwrap();
    assert_eq!(field(&ready[0], "id"), "T-1");
    assert!(blocked.is_empty());
    source.stop().await;
    request.abort();
}

#[tokio::test]
async fn ready_reports_the_failure_when_beads_cannot_answer() {
    let (source, _dir, request) =
        embedded_source_with_script("#!/bin/sh\necho 'database is locked' >&2; exit 1\n").await;
    let error = source.ready_explained().await.unwrap_err();
    assert!(error.contains("database is locked"), "{error}");
    source.stop().await;
    request.abort();
}

#[tokio::test]
async fn a_beads_that_cannot_be_used_says_why() {
    let project = tempfile::tempdir().unwrap();
    let program = project.path().join("bin/bd");
    for (body, reason) in [
        (
            "echo 'bd version 1.2.0 (Homebrew)'",
            "BeadSpec+ requires Beads 1.3 or newer; found bd version 1.2.0 (Homebrew)",
        ),
        (
            "echo 'bd: error while loading shared libraries: libicui18n.so.74' >&2; exit 127",
            "bd command failed: bd: error while loading shared libraries: libicui18n.so.74",
        ),
        (
            "case \"$3\" in version) echo 'bd version 1.4.2' ;; *) echo 'Warning: moved' ;; esac",
            "Invalid Beads JSON",
        ),
    ] {
        crate::test_programs::write_program(&program, format!("#!/bin/sh\n{body}\n"));
        let folder = project.path().to_string_lossy();
        let error = BeadsDataSource::connect(&folder, &program.to_string_lossy(), "tester")
            .await
            .err()
            .unwrap();
        assert!(error.starts_with(reason), "{error}");
    }

    crate::test_programs::write_program(&program, "#!/bin/sh\nexec sleep 60\n");
    let folder = project.path().to_string_lossy();
    let limit = Duration::from_millis(300);
    let error = native(&program, &folder, &["list"], false, None, limit).await;
    assert_eq!(
        error.unwrap_err(),
        "bd command timed out; its outcome may be uncertain"
    );
}

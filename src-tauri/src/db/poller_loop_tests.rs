//! The whole loop, against a `bd` that counts its calls.
use super::*;
use crate::bd::fake::FakeBd;
use crate::commands::spec_review::remote::test_host;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::test::{mock_app, MockRuntime};
use tauri::Listener;

const WAIT: Duration = Duration::from_secs(20);

fn issue(title: &str) -> Value {
    json!({"id": "B-1", "title": title, "status": "open", "priority": 2})
}
fn record(seq: usize, title: &str) -> Value {
    json!({"seq": seq, "ts": "2026-12-26T08:00:00Z", "op": "update", "issue_id": "B-1",
        "issue": issue(title)})
}
fn records(count: usize) -> Vec<Value> {
    (1..=count)
        .map(|seq| record(seq, &format!("Title {seq}")))
        .collect()
}

/// What bd would answer after `count` edits.
fn edit(fake: &FakeBd, count: usize) {
    let last = issue(&format!("Title {count}"));
    edit_with(fake, count, &last);
}
/// The same when the last edit led to `last`.
fn edit_with(fake: &FakeBd, count: usize, last: &Value) {
    fake.answer("list", &json!([last]));
    fake.answer(
        "commit",
        &json!({"branch": "main", "commit": format!("c{count}")}),
    );
    fake.answer("sql", &json!([{"hash": format!("h{count}")}]));
    let known = fake.read("events");
    let mut journal: Vec<Value> = known
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .take(count - 1)
        .collect();
    journal.extend(records(count).split_off(journal.len()));
    journal[count - 1]["issue"] = last.clone();
    // Last, because the poller may read it at any time.
    fake.journal(&journal);
}

fn project(count: usize) -> FakeBd {
    let fake = FakeBd::new();
    fake.answer("count", &json!({"count": 1}));
    edit(&fake, count);
    fake
}

async fn until(what: &str, mut is_so: impl FnMut() -> bool) {
    let end = tokio::time::Instant::now() + WAIT;
    while !is_so() {
        assert!(tokio::time::Instant::now() < end, "never: {what}");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

struct Running {
    app: tauri::App<MockRuntime>,
    source: BeadsDataSource,
    poll: PollHandle,
    changed: Arc<Mutex<usize>>,
}

impl Running {
    /// Starts to follow a project. It is only reconciled in the beginning.
    async fn start(source: BeadsDataSource) -> Self {
        Self::start_with(source, |_| {}).await
    }
    async fn start_with(
        source: BeadsDataSource,
        adapt: impl FnOnce(&mut BeadsSync<MockRuntime>),
    ) -> Self {
        let app = mock_app();
        let changed = Arc::new(Mutex::new(0));
        let count = Arc::clone(&changed);
        app.listen_any("tasks_changed", move |_| *count.lock().unwrap() += 1);
        let mut sync = BeadsSync::new(source.clone(), app.handle().clone());
        sync.reconcile_every = Duration::from_secs(600);
        adapt(&mut sync);
        let poll = sync.start();
        Self {
            app,
            source,
            poll,
            changed,
        }
    }
    fn changes(&self) -> usize {
        *self.changed.lock().unwrap()
    }
    async fn title(&self) -> String {
        let snapshot = self.source.snapshot().await.unwrap();
        snapshot.get("B-1").unwrap().task.title.clone()
    }
    async fn mode(&self) -> LiveUpdateMode {
        self.source.status().await.live_update_mode
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_failed_read_of_the_journal_does_not_replay_it() {
    let fake = project(3);
    let running = Running::start(fake.connect().await).await;
    let probes = || fake.count("events tail --since 2 ");
    until("the journal is polled", || probes() > 0).await;
    assert_eq!(fake.count("events tail --since 0 "), 1);

    fake.fail("events", "connection reset by peer");
    let before = fake.count("events tail");
    until("it fails twice", || fake.count("events tail") > before + 1).await;
    fake.recover("events");
    let before = probes();
    until("it is polled again", || probes() > before + 1).await;
    assert_eq!(fake.count("events tail --since 0 "), 1);
    assert_eq!(running.changes(), 0, "old records are no news");

    let lists = fake.count("list");
    edit(&fake, 4);
    until("the edit is reported", || running.changes() == 1).await;
    assert_eq!(running.title().await, "Title 4");
    assert_eq!(fake.count("list"), lists, "the record was enough");
    running.poll.stop();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_journal_that_started_over_is_read_from_its_beginning() {
    let fake = project(3);
    let running = Running::start(fake.connect().await).await;
    until("the journal is polled", || {
        fake.count("events tail --since 2 ") > 0
    })
    .await;
    edit(&fake, 1);
    // From the beginning once, and then to see whether the first record is still there.
    until("it is read again", || {
        fake.count("events tail --since 0 ") > 2
    })
    .await;
    edit(&fake, 2);
    until("the next edit is reported", || running.changes() == 1).await;
    assert_eq!(running.title().await, "Title 2");
    running.poll.stop();
}

#[tokio::test(flavor = "multi_thread")]
async fn closing_one_of_two_worktrees_leaves_the_other_following() {
    let fake = project(3);
    let [first, second] = [fake.connect().await, fake.connect().await];
    let first = Running::start(first).await;
    let polls = || fake.count("events tail --since 2 ");
    until("the first one polls", || polls() > 0).await;
    let second = Running::start(second).await;
    until("the second one follows", || {
        fake.count("events tail --since 0 ") > 1 && polls() > 3
    })
    .await;

    second.poll.stop();
    let before = polls();
    until("the second one ended", || polls() > before + 3).await;
    fake.forget_calls();
    edit(&fake, 4);
    until("the edit is reported", || first.changes() == 1).await;
    assert_eq!(first.title().await, "Title 4");
    assert_eq!(fake.count("list"), 0);
    first.poll.stop();
}

/// `bd serve` for the tests: answers from the files of the fake bd and counts the requests.
struct FakeServe {
    refused: Arc<AtomicBool>,
    requests: Arc<Mutex<Vec<String>>>,
}

impl FakeServe {
    async fn new(fake: &Arc<FakeBd>) -> Self {
        let mut context: Value = serde_json::from_str(&fake.read("context")).unwrap();
        context["dolt_mode"] = "server".into();
        fake.answer("context", &context);
        context["api_version"] = "v0".into();
        context["bd_version"] = "1.4.1".into();
        context["capabilities"] = json!([]);
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        fake.write(
            "serve",
            &format!(
                "bd serve: listening on http://{}\n",
                listener.local_addr().unwrap()
            ),
        );
        let serve = Self {
            refused: Arc::default(),
            requests: Arc::default(),
        };
        let (fake, refused, requests) = (
            Arc::clone(fake),
            Arc::clone(&serve.refused),
            Arc::clone(&serve.requests),
        );
        tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                tokio::spawn(answer(
                    stream,
                    Arc::clone(&fake),
                    context.clone(),
                    Arc::clone(&refused),
                    Arc::clone(&requests),
                ));
            }
        });
        serve
    }
    fn count(&self, path: &str) -> usize {
        let requests = self.requests.lock().unwrap();
        requests.iter().filter(|line| line.contains(path)).count()
    }
}

async fn answer(
    mut stream: tokio::net::TcpStream,
    fake: Arc<FakeBd>,
    context: Value,
    refused: Arc<AtomicBool>,
    requests: Arc<Mutex<Vec<String>>>,
) -> std::io::Result<()> {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let mut head = vec![0; 16384];
    let size = stream.read(&mut head).await?;
    let head = String::from_utf8_lossy(&head[..size]).into_owned();
    let line = head.lines().next().unwrap_or_default().to_owned();
    requests.lock().unwrap().push(line.clone());
    let number = |key: &str| -> usize {
        let value = line.split(['?', '&', ' ']).find_map(|part| {
            let (name, value) = part.split_once('=')?;
            (name == key).then(|| value.parse().ok())?
        });
        value.unwrap_or(0)
    };
    let since = number("since");
    if line.contains("/events:watch") {
        stream
            .write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\r\n")
            .await?;
        let mut sent = since;
        loop {
            for record in fake.read("events").lines().skip(sent) {
                sent += 1;
                stream
                    .write_all(format!("data: {record}\n\n").as_bytes())
                    .await?;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }
    let (status, body) = if line.contains("/events?") {
        let all = fake.read("events");
        let records: Vec<Value> = all
            .lines()
            .skip(since)
            .take(number("limit"))
            .map(|line| serde_json::from_str(line).unwrap())
            .collect();
        if refused.load(Ordering::SeqCst) {
            (503, json!({"code": "busy", "detail": "busy"}))
        } else {
            (
                200,
                json!({"records": records, "head": all.lines().count()}),
            )
        }
    } else if line.contains("/context") {
        (200, context)
    } else {
        (200, json!([]))
    };
    let body = body.to_string();
    let head = format!(
        "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(format!("{head}{body}").as_bytes()).await
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stream_follows_again_after_one_failed_read_of_the_journal() {
    let fake = Arc::new(project(3));
    let serve = FakeServe::new(&fake).await;
    let running = Running::start(fake.connect().await).await;
    until("the stream is open", || serve.count("/events:watch") == 1).await;
    assert_eq!(running.mode().await, LiveUpdateMode::Streaming);

    // A window asks for changes at the wrong moment.
    serve.refused.store(true, Ordering::SeqCst);
    running.source.check_for_changes().await.unwrap();
    serve.refused.store(false, Ordering::SeqCst);

    edit(&fake, 4);
    until("the edit is reported", || running.changes() == 1).await;
    assert_eq!(running.title().await, "Title 4");
    tokio::time::sleep(Duration::from_secs(1)).await;
    let lists = fake.count("list");
    for count in 5..8 {
        edit(&fake, count);
        until("the edit is reported", || running.changes() == count - 3).await;
        assert_eq!(running.title().await, format!("Title {count}"));
    }
    assert_eq!(fake.count("list"), lists, "the records were enough");
    assert_eq!(serve.count("/events:watch"), 1);
    running.poll.stop();
    running.source.stop().await;
    drop(running.app);
}

/// Issue B-1 is a finished task of a plan. Its project is on a host.
fn finished_plan(fake: &FakeBd, count: usize) {
    let mut issue = issue("1.1 First");
    issue["status"] = "closed".into();
    issue["issue_type"] = "task".into();
    issue["labels"] = json!(["openspec:add-greeting"]);
    issue["description"] = format!("Edit {count}").into();
    fake.answer("ready", &json!([]));
    let plan = std::path::Path::new(&fake.path()).join("openspec/changes/add-greeting");
    std::fs::create_dir_all(&plan).unwrap();
    std::fs::write(plan.join("tasks.md"), "- [ ] 1.1 First\n").unwrap();
    edit_with(fake, count, &issue);
}

fn host(fake: &FakeBd) -> (tempfile::TempDir, String) {
    let bin = tempfile::tempdir().unwrap();
    let bd = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/fake-bd.sh");
    crate::test_programs::write_program(
        &bin.path().join("bd"),
        format!("#!/bin/sh\nexec '{bd}' -C \"$PWD\" \"$@\"\n"),
    );
    test_host::log_scripts(bin.path());
    std::fs::write(bin.path().join("settings.json"), "{}").unwrap();
    let address = test_host::address(bin.path(), std::path::Path::new(&fake.path()));
    (bin, address)
}

#[tokio::test(flavor = "multi_thread")]
async fn task_files_on_a_host_that_hangs_hold_back_no_event() {
    let fake = project(2);
    finished_plan(&fake, 2);
    let (bin, address) = host(&fake);
    std::fs::write(bin.path().join("tasks.hang"), "").unwrap();
    let source = BeadsDataSource::connect(&address, "", "tester")
        .await
        .unwrap();
    let running = Running::start_with(source, |sync| {
        sync.ticks.data_dir = Some(bin.path().to_owned());
    })
    .await;
    until("the journal is polled", || {
        fake.count("events tail --since 1 ") > 0
    })
    .await;
    let reads = || {
        let scripts = test_host::scripts(bin.path());
        scripts.iter().filter(|kind| *kind == "tasks").count()
    };
    finished_plan(&fake, 3);
    until("the plan is read", || reads() == 1).await;
    until("the edit is reported", || running.changes() == 1).await;
    finished_plan(&fake, 4);
    until("the next edit is reported", || running.changes() == 2).await;

    // Closing the project ends the read, and nothing follows it.
    running.poll.stop();
    std::fs::remove_file(bin.path().join("tasks.hang")).unwrap();
    tokio::time::sleep(Duration::from_secs(3)).await;
    assert_eq!(reads(), 1);
}

#[tokio::test]
async fn plans_that_failed_are_tried_again_after_a_growing_time() {
    let fake = project(1);
    finished_plan(&fake, 1);
    let (bin, address) = host(&fake);
    std::fs::write(bin.path().join("tasks.down"), "").unwrap();
    let mut ticks = PlanTicks::new(address, Some(bin.path().to_owned()));
    ticks.retry_after = Duration::from_millis(400);
    let reads = || {
        let scripts = test_host::scripts(bin.path());
        scripts.iter().filter(|kind| *kind == "tasks").count()
    };
    let snapshot = |revision| {
        let issues: Vec<Value> = serde_json::from_str(&fake.read("list")).unwrap();
        let mut snapshot = IssueSnapshot::from_values(&issues);
        snapshot.revision = revision;
        Arc::new(snapshot)
    };
    ticks.note(&snapshot(1), None);
    let mut waits = Vec::new();
    for attempt in 1..=3 {
        let retry_at = ticks.due().retry_at;
        if let Some(at) = retry_at {
            tokio::time::sleep_until(at).await;
        }
        ticks.tick().await;
        waits.push(ticks.due().retry_at.unwrap() - Instant::now());
        // Too early, and no new issues.
        ticks.note(&snapshot(1), None);
        ticks.tick().await;
        assert_eq!(reads(), attempt);
    }
    assert!(waits[1] > waits[0] && waits[2] > waits[1], "{waits:?}");

    std::fs::remove_file(bin.path().join("tasks.down")).unwrap();
    let plan = format!("{}/openspec/changes/add-greeting/tasks.md", fake.path());
    let ticked = || std::fs::read_to_string(&plan).unwrap().contains("[x]");
    tokio::select! {
        () = ticks.run() => {}
        () = until("it is ticked", ticked) => {}
    }
    // The tick is written before the answer arrives.
    ticks.tick().await;
    assert_eq!(reads(), 4);
}

//! Two connections to one project in server mode, as from the app and its MCP server, and
//! projects joined with `bd connect` to a `bd serve` that others use as well.
//! Opt-in, because it needs a real bd and dolt:
//!   BEADSPEC_TEST_BD=$(which bd) cargo test --test shared_server -- --ignored
mod common;
use beadspec_lib::bd::api::{BeadsDataSource, LiveUpdateMode, Transport};
use beadspec_lib::commands::needs_you::questions;
use beadspec_lib::commands::read::{load_task_detail, task_history};
use beadspec_lib::commands::write::write_issue;
use common::{set_token, Mode, Project, TOKEN};

fn proxy(project: &Project) -> sysinfo::Pid {
    let record = std::fs::read(project.dir.path().join(".beads/dolt/proxy.pid")).unwrap();
    let record: serde_json::Value = serde_json::from_slice(&record).unwrap();
    sysinfo::Pid::from_u32(record["pid"].as_u64().unwrap() as u32)
}

fn runs(pid: sysinfo::Pid) -> bool {
    let mut system = sysinfo::System::new().unwrap();
    system.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[pid]), true);
    system
        .process(pid)
        .is_some_and(|process| process.status() != sysinfo::ProcessStatus::Zombie)
}

#[tokio::test]
#[ignore = "needs BEADSPEC_TEST_BD"]
async fn closing_one_connection_leaves_the_other_its_database() {
    let project = Project::new(Mode::ServerHttp);
    let id = project.create("Shared");
    let first = project.connect().await;
    let second = project.connect().await;
    let proxy = proxy(&project);

    // The first one started the proxy that both use.
    first.stop().await;
    tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    assert!(runs(proxy));
    second.get_issue(&id).await.unwrap();

    second.stop().await;
    for _ in 0..50 {
        if !runs(proxy) {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    panic!("the proxy was left running after the last connection");
}

/// What the views read, and every kind of write that is not in tests/issue_changes.rs.
#[tokio::test]
#[ignore = "needs BEADSPEC_TEST_BD"]
async fn a_joined_project_is_read_and_written() {
    let project = Project::new(Mode::Joined);
    let server = &project.shared().project;
    let blocker = server.create("From the server");
    let source = project.connect().await;

    let status = source.status().await;
    assert!(status.shared_server);
    assert_eq!(status.read_transport, Transport::Cli);

    let created = write_issue(&source, &["create", "--title=From the app", "--priority=1"])
        .await
        .unwrap();
    let snapshot = source.snapshot().await.unwrap();
    let issue = snapshot
        .rows()
        .find(|row| row.task.title == "From the app")
        .expect("the new issue is listed")
        .task
        .id
        .clone();
    assert!(created.contains(&issue), "{created}");
    assert_eq!(server.json(&["show", &issue])[0]["priority"], 1);

    let writes: [&[&str]; 3] = [
        &["update", &issue, "--title=Renamed", "--add-label=human"],
        &["dep", "add", &issue, &blocker],
        &["comment", &issue, "--", "- a comment"],
    ];
    for args in writes {
        write_issue(&source, args).await.unwrap();
    }
    let detail = load_task_detail(&source, &issue).await.unwrap();
    assert_eq!(detail.title, "Renamed");
    assert_eq!(detail.labels, ["human"]);
    let (ready, blocked) = source.ready_explained().await.unwrap();
    assert_eq!(
        (&ready[0]["id"], ready.len()),
        (&blocker.as_str().into(), 1)
    );
    assert_eq!(
        (&blocked[0]["id"], blocked.len()),
        (&issue.as_str().into(), 1)
    );

    let waiting = questions(&source).await.unwrap();
    assert_eq!(
        (&waiting[0]["id"], waiting.len()),
        (&issue.as_str().into(), 1)
    );

    // The server gives out no history, but the comments have to be there.
    let history = task_history(&source, &issue).await.unwrap();
    let entries: Vec<_> = history
        .iter()
        .map(|entry| (entry.entry_type.as_str(), entry.body.as_deref()))
        .collect();
    assert_eq!(
        entries,
        [("field_change", None), ("comment", Some("- a comment"))]
    );

    write_issue(&source, &["dep", "remove", &issue, &blocker])
        .await
        .unwrap();
    write_issue(&source, &["delete", &issue, "--force"])
        .await
        .unwrap();
    let rows = server.json(&["list", "--all"]);
    assert_eq!(rows.as_array().unwrap().len(), 1, "{rows}");
    source.stop().await;
}

/// Beads gives joined projects no journal, so the app reads the list again every 30 seconds.
#[tokio::test]
#[ignore = "needs BEADSPEC_TEST_BD"]
async fn a_change_by_someone_else_reaches_a_joined_project() {
    let project = Project::new(Mode::Joined);
    let source = project.connect().await;
    let before = source.check_for_changes().await.unwrap().revision;
    let same = source.check_for_changes().await.unwrap().revision;
    assert_eq!(before, same, "nothing changed");

    let id = project.shared().project.create("New on the server");
    let after = source.check_for_changes().await.unwrap();
    assert_ne!(before, after.revision);
    assert!(after.get(&id).is_some());
    // Only the labels are different, which leaves the date of the last change as it was.
    let server = &project.shared().project;
    server.bd(&["update", &id, "--add-label=dock"]);
    let labelled = source.check_for_changes().await.unwrap();
    assert_ne!(after.revision, labelled.revision);

    let status = source.status().await;
    assert_eq!(status.live_update_mode, LiveUpdateMode::Disabled);
    assert!(!source.refresh_journal_status().await.unwrap());
    let error = source.enable_journal().await.unwrap_err();
    assert!(error.contains("joined"), "{error}");
    source.stop().await;
}

/// The interface recognises these messages: src/lib/connectionProblem.ts.
#[tokio::test]
#[ignore = "needs BEADSPEC_TEST_BD"]
async fn a_joined_project_says_why_it_does_not_open() {
    let mut project = Project::new(Mode::Joined);
    let address = project.shared().address.clone();
    let path = project.dir.path().to_string_lossy().into_owned();
    let bd = std::env::var("BEADSPEC_TEST_BD").unwrap();
    let error = || async {
        let result = BeadsDataSource::connect(&path, &bd, "tester").await;
        result.err().expect("no connection")
    };

    for token in [None, Some("another-token")] {
        set_token(&address, token);
        let error = error().await;
        let expected = format!("bd serve at http://{address} answered 401 unauthenticated");
        assert!(error.contains(&expected), "{error}");
        assert!(!error.contains("another-token"), "{error}");
    }
    set_token(&address, Some(TOKEN));
    let source = project.connect().await;

    // The token is taken away while the project is open. The list is not empty then, but unknown.
    set_token(&address, None);
    let refused = source.check_for_changes().await.err().unwrap();
    assert!(refused.contains("answered 401"), "{refused}");
    set_token(&address, Some(TOKEN));
    source.check_for_changes().await.unwrap();
    source.stop().await;

    let target = project.dir.path().join(".beads/http_target.json");
    let joined = std::fs::read_to_string(&target).unwrap();
    let mut other: serde_json::Value = serde_json::from_str(&joined).unwrap();
    other["expect_project_id"] = "another-project".into();
    std::fs::write(&target, other.to_string()).unwrap();
    let moved = error().await;
    assert!(moved.contains("but this workspace expects"), "{moved}");
    std::fs::write(&target, joined).unwrap();

    project.stop_shared();
    let gone = error().await;
    let expected = format!("cannot reach bd serve at http://{address}");
    assert!(gone.contains(&expected), "{gone}");
}

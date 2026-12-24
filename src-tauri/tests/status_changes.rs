//! Every status the app offers, applied by a real bd to issues in every state. Opt-in: it
//! creates its own disposable projects, so it needs only a bd binary. Point HOME at an empty
//! folder to keep bd away from your own settings.
//!
//! BEADSPEC_TEST_BD=/path/to/bd cargo test --test status_changes -- --ignored
mod common;

use beadspec_lib::bd::api::Transport;
use beadspec_lib::commands::write::set_issue_status;
use common::{Mode, Project};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::task::JoinSet;

const OFFERED: [&str; 4] = ["open", "in_progress", "blocked", "closed"];
const DATE: &str = "--defer=2099-01-01";

/// Name of a starting state, and the bd commands that bring a new issue into it.
const STATES: [(&str, &[&[&str]]); 7] = [
    ("open", &[]),
    ("in_progress", &[&["update", "--status=in_progress"]]),
    ("blocked", &[&["update", "--status=blocked"]]),
    ("deferred", &[&["defer"]]),
    ("deferred until", &[&["update", DATE]]),
    (
        "started while deferred",
        &[&["update", DATE], &["update", "--status=in_progress"]],
    ),
    ("closed", &[&["close"]]),
];

/// Starting state, status to change to, issue id.
type Case = (&'static str, &'static str, String);

/// One fresh issue in each state for each target.
fn cases(project: &Project, targets: &[&'static str]) -> Vec<Case> {
    let mut cases = Vec::new();
    for (state, commands) in STATES {
        let ids: Vec<_> = targets.iter().map(|_| project.create(state)).collect();
        let ids: Vec<&str> = ids.iter().map(String::as_str).collect();
        for command in commands {
            project.bd(&[&command[..1], &ids[..], &command[1..]].concat());
        }
        for (id, target) in ids.iter().zip(targets) {
            cases.push((state, *target, id.to_string()));
        }
    }
    cases
}

/// Changes the issues one by one, or all at once like the bulk toolbar, and then asks bd itself,
/// not the app, for the result.
async fn change(project: &Project, cases: Vec<Case>, bulk: bool) {
    let source = Arc::new(project.connect().await);
    let mut errors = HashMap::new();
    let mut running = JoinSet::new();
    for (_, target, id) in cases.clone() {
        let source = source.clone();
        running.spawn(async move {
            let result = set_issue_status(&source, &id, target, false).await;
            (id, result)
        });
        while !bulk && !running.is_empty() {
            let (id, result) = running.join_next().await.unwrap().unwrap();
            errors.extend(result.err().map(|error| (id, error)));
        }
    }
    while let Some(done) = running.join_next().await {
        let (id, result) = done.unwrap();
        errors.extend(result.err().map(|error| (id, error)));
    }
    let writes = source.status().await.write_transport;
    source.stop().await;

    let mut show = vec!["show"];
    show.extend(cases.iter().map(|(_, _, id)| id.as_str()));
    let issues = project.json(&show);
    let ready = project.json(&["ready", "--limit", "0"]);
    let find = |rows: &Value, id: &str| {
        let row = rows.as_array().unwrap().iter().find(|row| row["id"] == id);
        row.cloned()
    };
    let mut wrong = Vec::new();
    for (state, target, id) in &cases {
        let issue = find(&issues, id).unwrap();
        let is_ready = find(&ready, id).is_some();
        if issue["status"] != *target || is_ready != (*target == "open") || errors.contains_key(id)
        {
            wrong.push(format!(
                "{state} to {target}: {} ready={is_ready} error={:?}",
                issue["status"],
                errors.get(id)
            ));
        }
    }
    assert!(
        wrong.is_empty(),
        "{:?} bulk={bulk}\n{}",
        project.mode,
        wrong.join("\n")
    );
    let expected = match project.mode {
        Mode::ServerHttp => Transport::Http,
        _ => Transport::Cli,
    };
    assert_eq!(writes, expected);
}

/// A dependency keeps an issue out of `bd ready` and from closing, not from being open.
async fn blocked_by_a_dependency(mode: Mode) {
    let project = Project::new(mode);
    let (blocker, issue) = (project.create("blocker"), project.create("issue"));
    project.bd(&["dep", "add", &issue, &blocker]);
    project.bd(&["update", &issue, "--status=in_progress"]);
    let source = project.connect().await;
    let status = || project.json(&["show", &issue])[0]["status"].clone();

    set_issue_status(&source, &issue, "open", false)
        .await
        .unwrap();
    assert_eq!(status(), "open");
    let error = set_issue_status(&source, &issue, "closed", false)
        .await
        .unwrap_err();
    assert_eq!(error, format!("blocked by open issues [{blocker}]"));
    assert_eq!(status(), "open");
    set_issue_status(&source, &issue, "closed", true)
        .await
        .unwrap();
    assert_eq!(status(), "closed");
    source.stop().await;
}

/// An embedded project runs one bd at a time, so every target gets its own copy.
#[tokio::test(flavor = "multi_thread", worker_threads = 8)]
#[ignore = "requires BEADSPEC_TEST_BD"]
async fn embedded() {
    let prepared = Project::new(Mode::Embedded);
    let issues = cases(&prepared, &["open"]);
    let mut running = JoinSet::new();
    for target in OFFERED {
        for bulk in [false, true] {
            let project = prepared.copy();
            let cases = issues
                .iter()
                .map(|(state, _, id)| (*state, target, id.clone()))
                .collect();
            running.spawn(async move { change(&project, cases, bulk).await });
        }
    }
    while let Some(done) = running.join_next().await {
        done.unwrap();
    }
}

async fn server(mode: Mode) {
    let project = Project::new(mode);
    for bulk in [false, true] {
        change(&project, cases(&project, &OFFERED), bulk).await;
    }
}

macro_rules! real_bd {
    ($($name:ident: $check:expr;)*) => {$(
        #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
        #[ignore = "requires BEADSPEC_TEST_BD"]
        async fn $name() {
            $check.await;
        }
    )*};
}
real_bd! {
    server_http: server(Mode::ServerHttp);
    server_cli: server(Mode::ServerCli);
    joined: server(Mode::Joined);
    embedded_dependency: blocked_by_a_dependency(Mode::Embedded);
    server_http_dependency: blocked_by_a_dependency(Mode::ServerHttp);
    server_cli_dependency: blocked_by_a_dependency(Mode::ServerCli);
    joined_dependency: blocked_by_a_dependency(Mode::Joined);
}

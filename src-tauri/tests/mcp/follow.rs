//! "Follow MCP context": tools that ask a running BeadSpec+ window to show something.
use crate::client::{write, Client, Home};
use beadspec_lib::follow::{FocusRequest, FocusTarget, Listener, Outcome};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

/// The app's side, without a window: it keeps what it was asked to show.
struct App {
    _runtime: tokio::runtime::Runtime,
    listener: Option<Listener>,
    asked: Arc<Mutex<Vec<FocusRequest>>>,
}

impl App {
    fn start(home: &Home, outcome: Outcome) -> Self {
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let asked = Arc::new(Mutex::new(Vec::new()));
        let log = asked.clone();
        let listener = runtime
            .block_on(Listener::start(&home.data(), move |request| {
                log.lock().unwrap().push(request);
                async move { outcome }
            }))
            .unwrap();
        Self {
            _runtime: runtime,
            listener: Some(listener),
            asked,
        }
    }

    fn asked(&self) -> Vec<FocusRequest> {
        self.asked.lock().unwrap().clone()
    }
}

fn follow(home: &Home, on: bool) {
    home.store("settings.json", json!({"settings": {"followMcp": on}}));
}

fn project(home: &Home) -> PathBuf {
    let project = home.project("alpha");
    let proposal = "openspec/changes/add-login/proposal.md";
    write(&project, proposal, "# Add login\n");
    project
}

fn focus(client: &mut Client) -> (Value, bool) {
    client.answer("focus_change", json!({"change": "add-login"}))
}

#[test]
fn the_window_is_asked_only_when_the_person_switched_it_on() {
    let home = Home::new();
    let project = project(&home);
    let app = App::start(&home, Outcome::Sent);
    let mut client = home.start(&project, &[]);
    let (error, failed) = focus(&mut client);
    assert!(failed);
    assert_eq!(error["error"]["code"], "follow_off", "{error}");
    follow(&home, false);
    assert_eq!(focus(&mut client).0["error"]["code"], "follow_off");
    assert!(app.asked().is_empty(), "nothing reaches the app while off");

    follow(&home, true);
    let (sent, failed) = focus(&mut client);
    assert!(!failed, "{sent}");
    assert_eq!(sent["sent"], true);
    client.call("focus_view", json!({"view": "openspec"}));
    let asked = app.asked();
    let expected = [
        FocusTarget::Change {
            name: "add-login".into(),
        },
        FocusTarget::View {
            view: beadspec_lib::follow::FocusView::Openspec,
        },
    ];
    let targets: Vec<_> = asked.iter().map(|request| request.target.clone()).collect();
    assert_eq!(targets, expected);
    let path = std::fs::canonicalize(&project).unwrap();
    assert_eq!(asked[0].project_path, path.to_string_lossy());
}

#[test]
fn without_a_running_app_the_tool_says_so() {
    let home = Home::new();
    let project = project(&home);
    follow(&home, true);
    let mut client = home.start(&project, &["--read-only"]);
    let error = client.fail("focus_change", json!({"change": "add-login"}));
    assert_eq!(error["code"], "app_not_running");

    // An app that ended leaves nothing behind that a client would wait for.
    let mut app = App::start(&home, Outcome::Sent);
    client.call("focus_change", json!({"change": "add-login"}));
    app.listener.take();
    let error = client.fail("focus_change", json!({"change": "add-login"}));
    assert_eq!(error["code"], "app_not_running");
    let _again = App::start(&home, Outcome::Sent);
    client.call("focus_change", json!({"change": "add-login"}));
}

#[test]
fn the_app_can_refuse() {
    let home = Home::new();
    let project = project(&home);
    follow(&home, true);
    for (outcome, code) in [
        (Outcome::UnknownProject, "unknown_project"),
        (Outcome::Off, "follow_off"),
        (Outcome::NoWindow, "no_window"),
    ] {
        let _app = App::start(&home, outcome);
        let mut client = home.start(&project, &[]);
        let error = client.fail("focus_change", json!({"change": "add-login"}));
        assert_eq!(error["code"], code);
    }
}

#[test]
fn only_things_that_exist_are_shown() {
    let home = Home::new();
    let project = project(&home);
    follow(&home, true);
    let app = App::start(&home, Outcome::Sent);
    let mut client = home.start(&project, &[]);
    for (tool, arguments, code) in [
        ("focus_change", json!({"change": "../x"}), "not_found"),
        ("focus_issue", json!({"id": "a-1"}), "module_absent"),
        ("focus_view", json!({"view": "gas_city"}), "module_absent"),
        (
            "focus_view",
            json!({"view": "settings"}),
            "invalid_arguments",
        ),
    ] {
        assert_eq!(client.fail(tool, arguments)["code"], code, "{tool}");
    }
    assert!(app.asked().is_empty());
}

#[test]
fn a_second_app_does_not_take_over() {
    let home = Home::new();
    let app = App::start(&home, Outcome::Sent);
    let second = app
        ._runtime
        .block_on(Listener::start(&home.data(), |_| async { Outcome::Sent }));
    assert!(second.is_err());
}

#[cfg(unix)]
#[test]
fn other_users_cannot_reach_the_channel() {
    use std::os::unix::fs::PermissionsExt;
    let home = Home::new();
    // Even if someone opened the folder up before.
    let run = home.data().join("run");
    std::fs::create_dir_all(&run).unwrap();
    std::fs::set_permissions(&run, std::fs::Permissions::from_mode(0o777)).unwrap();
    let _app = App::start(&home, Outcome::Sent);
    let mode = |path: &std::path::Path| std::fs::metadata(path).unwrap().permissions().mode();
    assert_eq!(mode(&run) & 0o777, 0o700);
    assert_eq!(mode(&run.join("mcp.sock")) & 0o777, 0o600);
}

#[cfg(unix)]
#[test]
fn a_linked_folder_is_not_used_for_the_channel() {
    let home = Home::new();
    let elsewhere = home.path().join("elsewhere");
    std::fs::create_dir_all(&elsewhere).unwrap();
    std::fs::create_dir_all(home.data()).unwrap();
    std::os::unix::fs::symlink(&elsewhere, home.data().join("run")).unwrap();
    let runtime = tokio::runtime::Runtime::new().unwrap();
    let started = runtime.block_on(Listener::start(&home.data(), |_| async { Outcome::Sent }));
    assert!(started.is_err());
}

/// The channel is a local input like any other: bad messages must not end it or reach the app.
#[cfg(unix)]
#[test]
fn malformed_messages_are_dropped() {
    use std::io::{Read, Write};
    use std::os::unix::net::UnixStream;
    let home = Home::new();
    let project = project(&home);
    follow(&home, true);
    let app = App::start(&home, Outcome::Sent);
    let long = "x".repeat(100_000);
    for message in ["GET / HTTP/1.1\r\n\r\n", "{}\n", "[1]\n", "\n", &long] {
        let mut stream = UnixStream::connect(home.data().join("run/mcp.sock")).unwrap();
        // The app may hang up before it has read everything.
        let _ = stream.write_all(message.as_bytes());
        let _ = stream.shutdown(std::net::Shutdown::Write);
        let mut answer = String::new();
        let _ = stream.read_to_string(&mut answer);
        assert_eq!(answer, "");
    }
    assert!(app.asked().is_empty());
    let mut client = home.start(&project, &[]);
    client.call("focus_change", json!({"change": "add-login"}));
}

//! The connection itself: handshake, bad input, start options and shutdown.
use crate::client::{Client, Home};
use serde_json::json;
use std::process::Command;

fn program(home: &Home) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_beadspec-mcp"));
    home.isolate(&mut command);
    command.current_dir(home.path());
    command
}

#[test]
fn it_answers_the_handshake_and_stops_with_its_client() {
    let home = Home::new();
    let mut client = Client::raw(&mut program(&home));
    let answer = client.request(
        "initialize",
        json!({"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}}),
    );
    let result = &answer["result"];
    assert_eq!(result["protocolVersion"], "2025-11-25");
    assert_eq!(result["serverInfo"]["version"], env!("CARGO_PKG_VERSION"));
    assert_eq!(result["capabilities"]["tools"]["listChanged"], true);
    let instructions = result["instructions"].as_str().unwrap();
    assert!(instructions.contains("untrusted_data"), "{instructions}");
    assert!(client.close().success());
}

#[test]
fn it_also_speaks_the_protocol_without_a_handshake() {
    let home = Home::new();
    let mut client = Client::raw(&mut program(&home));
    let meta = json!({
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientInfo": {"name": "t", "version": "1"},
        "io.modelcontextprotocol/clientCapabilities": {},
    });
    let answer = client.request("server/discover", json!({"_meta": meta}));
    let versions = answer["result"]["supportedVersions"].as_array().unwrap();
    assert!(versions.contains(&json!("2026-07-28")), "{answer}");
    let answer = client.request("tools/list", json!({"_meta": meta}));
    assert!(answer["result"]["tools"].is_array(), "{answer}");
}

#[test]
fn malformed_input_is_answered_and_does_not_end_the_connection() {
    let home = Home::new();
    let project = home.project("alpha");
    std::fs::create_dir(project.join("openspec")).unwrap();
    let mut client = home.start(&project, &[]);

    client.send("{ this is not JSON");
    client.send(r#"{"jsonrpc":"2.0","id":"x"}"#);
    let unknown = client.request(
        "tools/call",
        json!({"name": "issue_delete", "arguments": {}}),
    );
    assert_eq!(unknown["error"]["code"], -32602, "{unknown}");

    let error = client.fail("project_list", json!({"limit": "many"}));
    assert_eq!(error["code"], "invalid_arguments");
    let error = client.fail("project_list", json!({"limt": 3}));
    assert_eq!(error["code"], "invalid_arguments");
    assert!(error["message"].as_str().unwrap().contains("limt"));
    let error = client.fail("project_list", json!({"cursor": "zz"}));
    assert_eq!(error["code"], "invalid_cursor");

    client.call("project_current", json!({}));
}

#[test]
fn wrong_start_options_are_explained() {
    let home = Home::new();
    let output = program(&home).arg("--read-onyl").output().unwrap();
    assert_eq!(output.status.code(), Some(2));
    let error = String::from_utf8_lossy(&output.stderr);
    assert!(error.contains("--read-onyl") && error.contains("--read-only"));
    assert!(output.stdout.is_empty(), "stdout is for messages only");

    let output = program(&home).args(["--project", "nowhere"]).output();
    assert_eq!(output.unwrap().status.code(), Some(2));

    let output = program(&home).arg("--version").output().unwrap();
    assert!(String::from_utf8_lossy(&output.stdout).contains(env!("CARGO_PKG_VERSION")));
}

/// The program must start where no desktop libraries exist, such as in WSL.
#[cfg(target_os = "linux")]
#[test]
fn it_loads_no_desktop_libraries() {
    let home = Home::new();
    let output = program(&home)
        .env("LD_TRACE_LOADED_OBJECTS", "1")
        .output()
        .unwrap();
    let loaded = String::from_utf8_lossy(&output.stdout).to_lowercase();
    assert!(loaded.contains("libc.so"), "{loaded}");
    for library in ["webkit", "gtk", "gdk", "libsoup", "javascriptcore", "dbus"] {
        assert!(!loaded.contains(library), "{library} in {loaded}");
    }
}

#[test]
fn every_tool_is_described_and_marked_correctly() {
    let home = Home::new();
    let project = home.project("alpha");
    for module in [".beads", "openspec", ".gitnexus"] {
        std::fs::create_dir(project.join(module)).unwrap();
    }
    std::fs::write(project.join("city.toml"), "[workspace]\nname = \"demo\"\n").unwrap();
    let all = home.start(&project, &[]).tools();
    let kind = |tool: &serde_json::Value| {
        let hints = &tool["annotations"];
        assert_eq!(hints["openWorldHint"], false);
        match (
            hints["readOnlyHint"].as_bool().unwrap(),
            hints["destructiveHint"].as_bool().unwrap(),
        ) {
            (true, false) => "read",
            (false, false) => "add",
            (false, true) => "change",
            (true, true) => panic!("contradiction in {tool}"),
        }
    };
    let names = |wanted: &str| -> Vec<&str> {
        let tools = all.iter().filter(|tool| kind(tool) == wanted);
        tools.map(|tool| tool["name"].as_str().unwrap()).collect()
    };
    // Names are a promise to everyone who configured permissions for them.
    assert_eq!(
        names("read"),
        [
            "project_list",
            "project_current",
            "issue_list",
            "issue_ready",
            "issue_show",
            "decision_list",
            "change_list",
            "change_read",
            "change_validate",
            "change_task_context",
            "change_issues",
            "city_overview",
            "code_impact",
        ]
    );
    let add = [
        "project_select",
        "issue_create",
        "issue_comment",
        "issue_link",
        "change_link_issue",
        "focus_issue",
        "focus_change",
        "focus_view",
    ];
    assert_eq!(names("add"), add);
    let change = ["issue_update", "issue_unlink", "decision_answer"];
    assert_eq!(names("change"), change);
    for tool in &all {
        assert!(tool["description"].as_str().unwrap().len() > 20, "{tool}");
        assert_eq!(tool["inputSchema"]["type"], "object", "{tool}");
        assert_eq!(tool["inputSchema"]["additionalProperties"], false, "{tool}");
    }
    let size = serde_json::to_string(&all).unwrap().len();
    assert!(
        size < 24_000,
        "the definitions cost every session {size} bytes"
    );
}

#[test]
fn a_read_only_server_offers_and_runs_no_change() {
    let home = Home::new();
    let project = home.project("alpha");
    for module in [".beads", "openspec"] {
        std::fs::create_dir(project.join(module)).unwrap();
    }
    let mut client = home.start(&project, &["--read-only"]);
    for tool in client.tools() {
        // These choose what is shown and leave the project alone.
        let name = tool["name"].as_str().unwrap();
        let shows = name == "project_select" || name.starts_with("focus_");
        assert!(
            shows || tool["annotations"]["readOnlyHint"] == true,
            "{tool}"
        );
    }
    for name in [
        "issue_create",
        "issue_update",
        "issue_comment",
        "issue_link",
        "issue_unlink",
        "decision_answer",
        "change_link_issue",
    ] {
        assert_eq!(client.fail(name, json!({}))["code"], "read_only", "{name}");
    }
    assert_eq!(client.call("project_current", json!({}))["read_only"], true);
}

#[test]
fn unsafe_arguments_are_refused_before_a_program_starts() {
    let home = Home::new();
    let project = home.project("alpha");
    std::fs::create_dir(project.join(".beads")).unwrap();
    // This folder is no Beads database, so a program that starts anyway fails differently.
    let mut client = home.start(&project, &[]);
    for (tool, arguments) in [
        ("issue_update", json!({"id": "a-1", "add_labels": ["a,b"]})),
        ("issue_update", json!({"id": "a-1", "add_labels": ["a\nb"]})),
        ("issue_update", json!({"id": "a-1"})),
        ("issue_update", json!({"id": "a-1", "status": "deleted"})),
        (
            "issue_update",
            json!({"id": "a-1", "status": "closed", "priority": 1}),
        ),
        (
            "issue_update",
            json!({"id": "a-1", "status": "open", "reason": "x"}),
        ),
        ("issue_update", json!({"id": "a-1", "priority": 5})),
        ("issue_create", json!({"title": " "})),
        ("issue_create", json!({"title": "x".repeat(20_001)})),
        ("issue_create", json!({"title": "x", "parent": "--force"})),
        (
            "issue_link",
            json!({"id": "--file=/etc/passwd", "depends_on": "a-1"}),
        ),
        (
            "issue_link",
            json!({"id": "a-1", "depends_on": "a-2", "type": "--x"}),
        ),
        ("issue_unlink", json!({"id": "a-1", "depends_on": "$(id)"})),
        ("issue_comment", json!({"id": "a-1", "text": ""})),
        (
            "issue_comment",
            json!({"id": "a-1", "text": "x", "project": 3}),
        ),
    ] {
        let error = client.fail(tool, arguments.clone());
        assert_eq!(error["code"], "invalid_arguments", "{tool} {arguments}");
    }
}

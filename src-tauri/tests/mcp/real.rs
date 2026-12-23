//! The tools against a real project with the real bd and openspec programs.
//!
//! `bun run test:integration` creates the project and runs these tests, once with the embedded
//! database and once with a Dolt server. A test changes only issues that it created itself.
use crate::client::{column, text, Client};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::process::Command;

fn project() -> PathBuf {
    let path = std::env::var("BEADSPEC_TEST_PROJECT").expect("run `bun run test:integration`");
    let path = PathBuf::from(path);
    let marker = path.join("../../../.beadspec-test-data.json");
    assert!(
        marker.is_file(),
        "{path:?} is not a disposable test project"
    );
    path
}

fn start(args: &[&str]) -> Client {
    let mut command = Command::new(env!("CARGO_BIN_EXE_beadspec-mcp"));
    Client::start(command.args(args).current_dir(project()))
}

/// What Beads itself has stored.
fn stored(id: &str) -> Value {
    let bd = if cfg!(windows) { "bd.exe" } else { "bd" };
    let output = Command::new(bd)
        .args(["show", id, "--json", "--include-comments"])
        .current_dir(project())
        .output()
        .unwrap();
    let rows: Value = serde_json::from_slice(&output.stdout).unwrap();
    rows[0].clone()
}

fn create(client: &mut Client, arguments: Value) -> String {
    let created = client.call("issue_create", arguments);
    text(&created["untrusted_data"]["id"])
}

fn issues(answer: &Value) -> Vec<String> {
    column(&answer["untrusted_data"]["issues"], "id")
}

#[test]
#[ignore]
fn an_issue_goes_through_its_whole_life() {
    let mut client = start(&["--actor", "protocol-test"]);
    let title = "--force \"quoted\" $(id) `x` %PATH% ü";
    let id = create(
        &mut client,
        json!({
            "title": title, "description": "- first\n- second", "type": "bug",
            "priority": 0, "labels": ["area:mcp", "x:y:z"],
        }),
    );
    let issue = stored(&id);
    assert_eq!(issue["title"], title);
    assert_eq!(issue["description"], "- first\n- second");
    assert_eq!(issue["created_by"], "protocol-test");
    assert_eq!(issue["labels"], json!(["area:mcp", "x:y:z"]));

    let shown = client.call("issue_show", json!({"id": id}));
    let revision = &shown["revision"];
    assert!(
        revision.is_string(),
        "numbers this long lose digits: {shown}"
    );
    let updated = client.call(
        "issue_update",
        json!({
            "id": id, "expected_revision": revision, "status": "in_progress", "priority": 1,
            "assignee": "ada", "add_labels": ["new"], "remove_labels": ["area:mcp"],
        }),
    );
    let data = &updated["untrusted_data"];
    assert_eq!(data["status"], "in_progress");
    assert_eq!(
        (&data["priority"], &data["assignee"]),
        (&json!(1), &json!("ada"))
    );
    assert_eq!(data["labels"], json!(["new", "x:y:z"]));
    assert_ne!(updated["revision"], *revision);

    client.call("issue_comment", json!({"id": id, "text": "--help"}));
    assert_eq!(stored(&id)["comments"][0]["text"], "--help");

    // Beads protects work that someone has started.
    let error = client.fail("issue_update", json!({"id": id, "assignee": ""}));
    assert_eq!(error["code"], "claimed", "{error}");
    client.call("issue_update", json!({"id": id, "status": "open"}));
    client.call("issue_update", json!({"id": id, "assignee": ""}));
    assert!(stored(&id)["assignee"].is_null());

    // A deferred issue comes back at once when it is opened.
    client.call("issue_update", json!({"id": id, "status": "deferred"}));
    client.call("issue_update", json!({"id": id, "status": "open"}));
    client.call(
        "issue_update",
        json!({"id": id, "status": "closed", "reason": "--done"}),
    );
    assert_eq!(stored(&id)["close_reason"], "--done");
    let open = client.call("issue_list", json!({"search": id}));
    assert!(issues(&open).is_empty(), "closed issues are left out");
    let closed = client.call("issue_list", json!({"search": id, "status": ["closed"]}));
    assert_eq!(issues(&closed), [id.as_str()]);
    client.call("issue_update", json!({"id": id, "status": "open"}));
    client.call("issue_update", json!({"id": id, "status": "closed"}));
    assert!(client.close().success());
}

#[test]
#[ignore]
fn a_change_by_someone_else_is_never_overwritten() {
    let (mut mine, mut theirs) = (start(&[]), start(&[]));
    let id = create(&mut mine, json!({"title": "Contested"}));
    let shown = mine.call("issue_show", json!({"id": id}));
    let seen = &shown["revision"];
    theirs.call("issue_update", json!({"id": id, "priority": 0}));

    for change in [
        json!({"priority": 4}),
        json!({"status": "closed"}),
        json!({"add_labels": ["late"]}),
    ] {
        let mut arguments = change;
        arguments["id"] = json!(id);
        arguments["expected_revision"] = seen.clone();
        let error = mine.fail("issue_update", arguments);
        assert_eq!(error["code"], "conflict", "{error}");
    }
    let issue = stored(&id);
    assert_eq!(
        (&issue["priority"], &issue["status"]),
        (&json!(0), &json!("open"))
    );
    assert!(issue["labels"].is_null(), "{issue}");

    let shown = mine.call("issue_show", json!({"id": id}));
    let arguments = json!({
        "id": id, "expected_revision": shown["revision"], "add_labels": ["on time"],
    });
    mine.call("issue_update", arguments);
    mine.call("issue_update", json!({"id": id, "status": "closed"}));
}

#[test]
#[ignore]
fn dependencies_decide_what_is_ready() {
    let mut client = start(&[]);
    let first = create(
        &mut client,
        json!({"title": "First", "labels": ["mcp-ready"]}),
    );
    let second = create(
        &mut client,
        json!({"title": "Second", "labels": ["mcp-ready"]}),
    );
    let link = json!({"id": second, "depends_on": first});
    client.call("issue_link", link.clone());
    let ready = client.call("issue_ready", json!({"labels": ["mcp-ready"]}));
    assert_eq!(issues(&ready), [first.as_str()]);
    let row = &ready["untrusted_data"]["issues"][0];
    assert_eq!(row["unblocks"], json!([second]));
    assert!(row["reason"].is_string(), "{row}");

    let shown = client.call("issue_show", json!({"id": second}));
    let neighbour = &shown["untrusted_data"]["depends_on"][0];
    assert_eq!(
        (&neighbour["id"], &neighbour["title"]),
        (&json!(first), &json!("First"))
    );
    let blocked = client.fail("issue_update", json!({"id": second, "status": "closed"}));
    assert_eq!(blocked["code"], "blocked", "{blocked}");
    let circle = json!({"id": first, "depends_on": second});
    assert_eq!(client.fail("issue_link", circle)["code"], "failed");

    client.call("issue_unlink", link.clone());
    assert_eq!(client.fail("issue_unlink", link)["code"], "not_found");
    for id in [first, second] {
        client.call("issue_update", json!({"id": id, "status": "closed"}));
    }
}

#[test]
#[ignore]
fn a_decision_is_answered_once() {
    let mut client = start(&[]);
    let id = create(
        &mut client,
        json!({"title": "Which color?", "type": "decision", "labels": ["human"], "description": "Red or blue"}),
    );
    let waiting = client.call("decision_list", json!({"limit": 100}));
    assert!(issues(&waiting).contains(&id), "{waiting}");
    let arguments = json!({"id": id, "answer": "- blue"});
    client.call("decision_answer", arguments.clone());
    let issue = stored(&id);
    assert_eq!(issue["status"], "closed");
    assert_eq!(issue["comments"][0]["text"], "Response: - blue");
    let error = client.fail("decision_answer", arguments);
    assert_eq!(error["code"], "not_waiting");
}

#[test]
#[ignore]
fn pages_cover_the_whole_list_once() {
    let mut client = start(&[]);
    let mut arguments = json!({"status": ["open", "in_progress", "closed"], "limit": 4});
    let mut seen = Vec::new();
    let total = loop {
        let page = client.call("issue_list", arguments.clone());
        assert!(issues(&page).len() <= 4);
        seen.extend(issues(&page));
        match page["next_cursor"].as_str() {
            Some(cursor) => arguments["cursor"] = json!(cursor),
            None => break page["total"].as_u64().unwrap() as usize,
        }
    };
    assert!(total > 8, "the sample project has more issues");
    assert_eq!(seen.len(), total);
    let unique: std::collections::HashSet<_> = seen.iter().collect();
    assert_eq!(unique.len(), total);
}

#[test]
#[ignore]
fn missing_issues_are_not_found() {
    let mut client = start(&[]);
    for (tool, arguments) in [
        ("issue_show", json!({"id": "harbor-nope"})),
        ("issue_update", json!({"id": "harbor-nope", "priority": 1})),
        ("issue_comment", json!({"id": "harbor-nope", "text": "x"})),
        (
            "decision_answer",
            json!({"id": "harbor-nope", "answer": "x"}),
        ),
        (
            "issue_link",
            json!({"id": "harbor-nope", "depends_on": "harbor-9k2"}),
        ),
    ] {
        let error = client.fail(tool, arguments);
        assert_eq!(error["code"], "not_found", "{tool}: {error}");
    }
}

#[test]
#[ignore]
fn a_long_text_is_cut_and_readable_in_full() {
    let mut client = start(&[]);
    let long = "A line of the description\n".repeat(700);
    let id = create(&mut client, json!({"title": "Long", "description": long}));
    let shown = client.call("issue_show", json!({"id": id}));
    assert_eq!(shown["cut_fields"], json!(["description"]));
    let mut arguments = json!({"id": id, "field": "description"});
    let mut whole = String::new();
    loop {
        let part = client.call("issue_show", arguments.clone());
        whole.push_str(part["untrusted_data"]["text"].as_str().unwrap());
        match part["next_cursor"].as_str() {
            Some(cursor) => arguments["cursor"] = json!(cursor),
            None => break,
        }
    }
    assert_eq!(whole.trim(), long.trim());
    client.call("issue_update", json!({"id": id, "status": "closed"}));
}

#[test]
#[ignore]
fn changes_are_validated_and_linked_to_issues() {
    let mut client = start(&[]);
    let list = client.call("change_list", json!({}));
    let rows = &list["untrusted_data"]["changes"];
    let berths = rows
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["name"] == "add-berth-reservations")
        .unwrap();
    assert_eq!(berths["epic"], "harbor-9k2");
    assert!(berths["issues"]["total"].as_u64().unwrap() > 0, "{berths}");

    let change = json!({"change": "add-berth-reservations"});
    assert_eq!(
        client.call("change_validate", change.clone())["valid"],
        true
    );
    let invalid = client.call("change_validate", json!({"change": "offline-tablets"}));
    assert_eq!(invalid["valid"], false);
    assert!(invalid["total"].as_u64().unwrap() > 0, "{invalid}");

    let id = create(&mut client, json!({"title": "Part of the change"}));
    let mut link = change.clone();
    link["id"] = json!(id);
    client.call("change_link_issue", link.clone());
    let mut arguments = change;
    arguments["limit"] = json!(100);
    let linked = client.call("change_issues", arguments);
    assert!(issues(&linked).contains(&id), "{linked}");
    link["change"] = json!("no-such-change");
    assert_eq!(client.fail("change_link_issue", link)["code"], "not_found");
    client.call("issue_update", json!({"id": id, "status": "closed"}));
}

/// Command lines of the Beads servers that work on the test project.
fn servers() -> Vec<String> {
    let mut command = if cfg!(windows) {
        let mut command = Command::new("powershell");
        let list = "Get-CimInstance Win32_Process | ForEach-Object { $_.CommandLine }";
        command.args(["-NoProfile", "-NonInteractive", "-Command", list]);
        command
    } else {
        let mut command = Command::new("ps");
        command.args(["-A", "-ww", "-o", "args="]);
        command
    };
    let output = command.output().unwrap();
    assert!(output.status.success(), "{output:?}");
    let project = project();
    let project = project.to_str().unwrap();
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter(|line| line.contains(project) && line.contains(" serve "))
        .map(str::to_owned)
        .collect()
}

/// A client may close the input or kill the program. Neither may leave a server behind, and
/// a server that someone else uses goes on.
#[test]
#[ignore]
fn no_server_outlives_the_program() {
    let with_server = std::env::var("BEADSPEC_TEST_BACKEND").as_deref() == Ok("server");
    let ends = |what: &str| {
        let started = std::time::Instant::now();
        while !servers().is_empty() {
            let left = servers();
            assert!(started.elapsed().as_secs() < 15, "{what} left {left:#?}");
            std::thread::sleep(std::time::Duration::from_millis(200));
        }
    };
    ends("an earlier test");
    let mut other = start(&[]);
    other.call("issue_list", json!({}));
    let alone = servers().len();
    for kill in [false, true] {
        let mut client = start(&[]);
        client.call("issue_list", json!({}));
        assert_eq!(servers().len() > alone, with_server, "{:#?}", servers());
        if kill {
            drop(client);
        } else {
            assert!(client.close().success());
        }
        other.call("issue_list", json!({}));
        other.call("issue_ready", json!({}));
    }
    drop(other);
    ends("a killed program");
}

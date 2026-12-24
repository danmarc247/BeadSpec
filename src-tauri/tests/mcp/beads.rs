//! Safety around `bd`, with a stand-in that logs how it is called and replays answers of the
//! same shape as Beads 1.4.
use crate::client::{git, write, Client, Home};
use crate::test_programs::write_program;
use serde_json::json;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};

/// `bd` finds its data in `beads_dir`, and `show` always gives the issue a-90j.
fn install(home: &Home, beads_dir: &Path, first: &str) {
    let context = json!({"backend": "dolt", "beads_dir": beads_dir, "database": "a", "dolt_mode": "embedded"});
    let issue = json!([{
        "id": "a-90j", "title": "Real", "status": "open", "priority": 2, "issue_type": "task",
        "revision": "-7091117374207824991", "close_reason": "x".repeat(400_000),
        "labels": ["l".repeat(100_000)], "assignee": "w".repeat(100_000),
    }]);
    write(&home.path(), "context.json", &context.to_string());
    write(&home.path(), "issue.json", &issue.to_string());
    let script = format!(
        "#!/bin/sh\ncd '{home}'\necho \"$*\" >> bd.log\n\
         echo \"dir=$BEADS_DIR database=$BEADS_DOLT_SERVER_DATABASE git=$GIT_DIR\" >> env.log\n\
         {first}\nshift 2\n[ \"$1\" = --actor ] && shift 2\ncase \"$1\" in\n\
         version) echo 'bd version 1.4.1';;\ncontext) cat context.json;;\n\
         config) echo '{{\"value\":\"false\"}}';;\nshow) cat issue.json;;\n\
         list|dep) echo '[]';;\n*) echo '{{}}';;\nesac\n",
        home = home.path().display()
    );
    write_program(&home.tools.join("bd"), script);
}

fn project(home: &Home) -> PathBuf {
    let project = home.project("alpha");
    std::fs::create_dir(project.join(".beads")).unwrap();
    project
}

fn log(home: &Home) -> String {
    std::fs::read_to_string(home.path().join("bd.log")).unwrap_or_default()
}

/// Beads completes the start of an id. A cut-off id must not change some other issue.
#[test]
fn a_part_of_an_id_never_reaches_another_issue() {
    let home = Home::new();
    let project = project(&home);
    install(&home, &project.join(".beads"), "");
    let mut client = home.start(&project, &[]);
    for (tool, arguments) in [
        ("issue_show", json!({"id": "a-90"})),
        ("issue_update", json!({"id": "a-90", "priority": 0})),
        ("issue_comment", json!({"id": "90j", "text": "x"})),
        ("issue_link", json!({"id": "a-90", "depends_on": "a-90j"})),
        ("issue_link", json!({"id": "a-90j", "depends_on": "a-90"})),
        ("issue_create", json!({"title": "x", "parent": "a-90"})),
    ] {
        let error = client.fail(tool, arguments.clone());
        assert_eq!(error["code"], "not_found", "{tool} {arguments}: {error}");
    }
    let log = log(&home);
    for change in [" update ", " comment ", " dep add ", " create "] {
        assert!(!log.contains(change), "{log}");
    }
}

/// `.beads/redirect`, a link, or an empty `.beads` below another project leads `bd` elsewhere.
#[test]
fn beads_of_an_unrelated_folder_are_not_used() {
    let home = Home::new();
    let project = project(&home);
    let other = home.path().join("private/.beads");
    std::fs::create_dir_all(&other).unwrap();
    install(&home, &other, "");
    let mut client = home.start(&project, &[]);
    for (tool, arguments) in [
        ("issue_show", json!({"id": "a-90j"})),
        ("issue_create", json!({"title": "x"})),
    ] {
        let error = client.fail(tool, arguments);
        assert_eq!(error["code"], "other_project", "{error}");
    }
    let log = log(&home);
    assert!(
        !log.contains(" create ") && !log.contains(" show "),
        "{log}"
    );
}

#[test]
fn a_worktree_uses_the_beads_of_its_main_checkout() {
    let home = Home::new();
    let main = project(&home);
    git(&main, &["init", "-q"]);
    git(&main, &["commit", "-q", "--allow-empty", "-m", "first"]);
    let worktree = home.path().join("elsewhere");
    git(
        &main,
        &["worktree", "add", "-q", worktree.to_str().unwrap()],
    );
    install(&home, &main.join(".beads"), "");
    let mut client = home.start(&worktree, &[]);
    client.call("issue_update", json!({"id": "a-90j", "priority": 2}));
}

/// Runs the command of `ssh` on this machine.
#[cfg(unix)]
fn install_ssh(home: &Home) {
    let script = "#!/bin/sh\nfor last; do :; done\nexec sh -c \"$last\"\n";
    write_program(&home.tools.join("ssh"), script);
    // Over SSH, `bd` gets no `-C folder`.
    let bd = std::fs::read_to_string(home.tools.join("bd")).unwrap();
    let bd = bd.replace("\nshift 2\n", "\n");
    write_program(&home.tools.join("bd"), bd);
}

#[cfg(unix)]
fn remote_client(home: &Home, project: &Path) -> Client {
    let address = format!("ssh://host{}", project.display());
    home.store(
        "app.json",
        json!({"saved-projects": [{"project_path": address, "name": "remote"}]}),
    );
    let mut client = home.start(&home.path(), &[]);
    client.call("project_select", json!({"project": "remote"}));
    client
}

#[cfg(unix)]
#[test]
fn beads_of_an_unrelated_folder_on_another_machine_are_not_used() {
    let home = Home::new();
    let project = project(&home);
    // The start of the name is the same, but it is another folder.
    let other = home.path().join("code/alpha-private/.beads");
    std::fs::create_dir_all(&other).unwrap();
    install(&home, &other, "");
    install_ssh(&home);
    let mut client = remote_client(&home, &project);
    for (tool, arguments) in [
        ("issue_show", json!({"id": "a-90j"})),
        ("issue_create", json!({"title": "x"})),
    ] {
        let error = client.fail(tool, arguments);
        assert_eq!(error["code"], "other_project", "{error}");
    }
    let log = log(&home);
    assert!(!log.contains("create ") && !log.contains("show "), "{log}");
}

#[cfg(unix)]
#[test]
fn a_remote_project_uses_its_own_beads_and_those_of_its_main_checkout() {
    let home = Home::new();
    let main = project(&home);
    git(&main, &["init", "-q"]);
    git(&main, &["commit", "-q", "--allow-empty", "-m", "first"]);
    let worktree = home.path().join("elsewhere");
    git(
        &main,
        &["worktree", "add", "-q", worktree.to_str().unwrap()],
    );
    let inner = main.join("packages/web");
    std::fs::create_dir_all(&inner).unwrap();
    install(&home, &main.join(".beads"), "");
    install_ssh(&home);
    for folder in [main, worktree, inner] {
        let mut client = remote_client(&home, &folder);
        client.call("issue_show", json!({"id": "a-90j"}));
    }
}

/// Two people can answer at the same moment. Only one answer may count.
#[test]
fn an_answer_is_only_written_to_the_question_that_was_read() {
    let home = Home::new();
    let project = project(&home);
    let waits = r#"case "$*" in *"human list"*) cat issue.json; exit;; esac"#;
    install(&home, &project.join(".beads"), waits);
    let mut client = home.start(&project, &[]);
    let arguments = json!({"id": "a-90j", "answer": "--help"});
    client.call("decision_answer", arguments.clone());
    let calls = log(&home);
    let close =
        calls.find("close a-90j --reason=Responded --force --if-revision=-7091117374207824991");
    let comment = calls.find("comment a-90j -- Response: --help");
    assert!(close.is_some() && close < comment, "{calls}");

    let changed = r#"case "$*" in *"human list"*) cat issue.json; exit;; *" close "*) echo 'precondition failed' >&2; exit 13;; esac"#;
    std::fs::remove_file(home.path().join("bd.log")).unwrap();
    install(&home, &project.join(".beads"), changed);
    let error = client.fail("decision_answer", arguments);
    assert_eq!(error["code"], "conflict", "{error}");
    assert!(!log(&home).contains(" comment "));
}

#[test]
fn an_answer_that_was_not_saved_is_reported() {
    let home = Home::new();
    let project = project(&home);
    let broken = r#"case "$*" in *"human list"*) cat issue.json; exit;; *" comment "*) echo 'disk full' >&2; exit 1;; esac"#;
    install(&home, &project.join(".beads"), broken);
    let mut client = home.start(&project, &[]);
    let error = client.fail("decision_answer", json!({"id": "a-90j", "answer": "blue"}));
    assert_eq!(error["code"], "partly_done", "{error}");
}

/// An agent of Gas City or a Git hook has these set for its own project.
#[test]
fn the_environment_does_not_choose_another_database() {
    let home = Home::new();
    let project = project(&home);
    install(&home, &project.join(".beads"), "");
    let mut command = Command::new(env!("CARGO_BIN_EXE_beadspec-mcp"));
    home.isolate(&mut command);
    command
        .env("BEADS_DIR", "/other/.beads")
        .env("BEADS_DOLT_SERVER_DATABASE", "other")
        .env("GIT_DIR", "/other/.git");
    let mut client = Client::start(command.current_dir(&project));
    client.call("issue_show", json!({"id": "a-90j"}));
    let env = std::fs::read_to_string(home.path().join("env.log")).unwrap();
    assert!(
        env.lines().all(|line| line == "dir= database= git="),
        "{env}"
    );
}

#[test]
fn huge_fields_do_not_flood_the_answer() {
    let home = Home::new();
    let project = project(&home);
    install(&home, &project.join(".beads"), "");
    let mut client = home.start(&project, &[]);
    let shown = client.call("issue_show", json!({"id": "a-90j"}));
    assert!(
        shown.to_string().len() < 10_000,
        "{}",
        shown.to_string().len()
    );
    assert_eq!(shown["cut_fields"], json!(["close_reason"]));
}

#[test]
fn it_ends_soon_after_its_client_even_when_a_tool_hangs() {
    let home = Home::new();
    let project = project(&home);
    install(
        &home,
        &project.join(".beads"),
        "echo $$ > pid; exec sleep 25",
    );
    let mut client = home.start(&project, &[]);
    client.send(r#"{"jsonrpc":"2.0","id":99,"method":"tools/call","params":{"name":"issue_list","arguments":{}}}"#);
    let started = Instant::now();
    let pid = loop {
        let pid = std::fs::read_to_string(home.path().join("pid")).unwrap_or_default();
        if pid.ends_with('\n') {
            break pid.trim().parse::<i32>().unwrap();
        }
        assert!(
            started.elapsed() < Duration::from_secs(20),
            "bd did not start"
        );
        std::thread::sleep(Duration::from_millis(20));
    };
    let closed = Instant::now();
    client.close();
    let took = closed.elapsed();
    std::thread::sleep(Duration::from_millis(200));
    // SAFETY: signal 0 only asks whether the process exists.
    let alive = unsafe { libc::kill(pid, 0) } == 0;
    assert!(!alive, "bd outlives the program");
    assert!(took < Duration::from_secs(10), "took {took:?}");
}

/// What a closed terminal sends.
#[test]
fn a_hangup_is_a_normal_end() {
    use std::os::unix::process::ExitStatusExt;
    let home = Home::new();
    let project = project(&home);
    install(&home, &project.join(".beads"), "");
    let client = home.start(&project, &[]);
    // SAFETY: the process is a child that has not been waited for.
    unsafe { libc::kill(client.id() as i32, libc::SIGHUP) };
    let status = client.wait();
    assert!(status.success(), "{status:?} {:?}", status.signal());
}

#[test]
fn errors_hide_passwords_in_every_form() {
    let home = Home::new();
    let project = project(&home);
    install(
        &home,
        &project.join(".beads"),
        "case \"$*\" in *show*) echo 'dial root:hunter2@tcp(127.0.0.1:3306)/db token=abcdef123456' >&2; exit 1;; esac",
    );
    let mut client = home.start(&project, &[]);
    let error = client
        .fail("issue_show", json!({"id": "a-90j"}))
        .to_string();
    assert!(
        !error.contains("hunter2") && !error.contains("abcdef123456"),
        "{error}"
    );
    assert!(error.contains("127.0.0.1"), "{error}");
}

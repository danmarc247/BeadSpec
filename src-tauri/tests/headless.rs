//! The real program `beadspec-server`, as a service would run it.
#![cfg(unix)]
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::process::{Child, Command, Stdio};

fn program(home: &Path) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_beadspec-server"));
    command
        .current_dir(home)
        .env("HOME", home)
        .env("XDG_DATA_HOME", home.join("data"))
        .env("SHELL", "/bin/sh")
        .env_remove("BEADSPEC_WEB_DIST");
    command
}

fn free_port() -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    listener.local_addr().unwrap().port()
}

/// Starts the program and returns what it printed until it was ready.
fn start(home: &Path, port: u16) -> (Child, String) {
    start_with(home, port, &[])
}

fn start_with(home: &Path, port: u16, extra: &[&str]) -> (Child, String) {
    let mut child = program(home)
        .args(["--port", &port.to_string(), "--token-file", "conf/token"])
        .args(extra)
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut printed = String::new();
    let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
    for line in lines.by_ref().map(Result::unwrap) {
        let is_ready = line.starts_with("Press Ctrl+C");
        printed.push_str(&line);
        printed.push('\n');
        if is_ready {
            break;
        }
    }
    std::thread::spawn(move || lines.for_each(drop));
    (child, printed)
}

fn health(port: u16, token: &str) -> String {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
    write!(stream, "GET /api/health HTTP/1.1\r\nHost: localhost:{port}\r\nAuthorization: Bearer {token}\r\nConnection: close\r\n\r\n").unwrap();
    let mut answer = String::new();
    stream.read_to_string(&mut answer).unwrap();
    answer
}

fn stop(mut child: Child) {
    // What systemd sends. The program ends by itself and reports success.
    let pid = child.id().to_string();
    assert!(Command::new("kill").arg(&pid).status().unwrap().success());
    assert_eq!(child.wait().unwrap().code(), Some(0));
}

fn link(home: &Path, port: u16) -> std::process::Output {
    program(home)
        .args([
            "--link",
            "--port",
            &port.to_string(),
            "--token-file",
            "conf/token",
        ])
        .output()
        .unwrap()
}

#[test]
fn the_link_stays_the_same_and_the_token_stays_private() {
    let home = tempfile::tempdir().unwrap();
    let port = free_port();
    assert!(
        !link(home.path(), port).status.success(),
        "there is no token yet"
    );

    let (child, printed) = start(home.path(), port);
    let file = home.path().join("conf/token");
    let token = std::fs::read_to_string(&file).unwrap().trim().to_owned();
    assert_eq!(token.len(), 64);
    assert_eq!(
        std::fs::metadata(&file).unwrap().permissions().mode() & 0o777,
        0o600
    );
    assert!(!printed.contains(&token), "{printed}");
    let first = String::from_utf8(link(home.path(), port).stdout).unwrap();
    assert_eq!(first, format!("http://localhost:{port}/#token={token}\n"));
    assert!(health(port, &token).contains("200 OK"));
    assert!(health(port, &"0".repeat(64)).contains("401"));
    stop(child);

    let (child, _) = start(home.path(), port);
    assert!(health(port, &token).contains("200 OK"));
    stop(child);
}

#[test]
fn the_editor_uses_a_private_token_and_does_not_upgrade_reader_links() {
    let home = tempfile::tempdir().unwrap();
    let port = free_port();
    let project = home.path().join("project");
    std::fs::create_dir(&project).unwrap();
    let (child, printed) = start_with(
        home.path(),
        port,
        &[
            "--write-project",
            "project",
            "--write-token-file",
            "conf/editor",
        ],
    );
    let private = home.path().join("conf/editor");
    let editor = std::fs::read_to_string(&private).unwrap();
    let reader = std::fs::read_to_string(home.path().join("conf/token")).unwrap();
    let permission = |token: &str| {
        let args = serde_json::json!({"projectPath":project.canonicalize().unwrap()}).to_string();
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(stream, "POST /api/invoke/web_project_permission HTTP/1.1\r\nHost: localhost:{port}\r\nAuthorization: Bearer {}\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{args}", token.trim(), args.len()).unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).unwrap();
        answer
    };
    let reader_result = permission(&reader);
    let editor_result = permission(&editor);
    stop(child);
    assert!(!printed.contains(editor.trim()));
    assert_eq!(
        std::fs::metadata(&private).unwrap().permissions().mode() & 0o777,
        0o600
    );
    assert!(
        reader_result.contains(r#""data":"view_only""#),
        "{reader_result}"
    );
    assert!(
        editor_result.contains(r#""data":"normal""#),
        "{editor_result}"
    );
    let (child, _) = start(home.path(), port);
    let revoked = health(port, editor.trim());
    stop(child);
    assert!(revoked.contains("401"));
}

#[test]
fn it_does_not_move_to_another_port_or_use_a_bad_token_file() {
    let home = tempfile::tempdir().unwrap();
    let taken = TcpListener::bind("127.0.0.1:0").unwrap();
    let run = |port: u16| {
        program(home.path())
            .args(["--port", &port.to_string(), "--token-file", "token"])
            .output()
            .unwrap()
    };
    let output = run(taken.local_addr().unwrap().port());
    assert_eq!(output.status.code(), Some(1));
    assert!(String::from_utf8_lossy(&output.stderr).contains("Could not listen on"));

    let file = home.path().join("token");
    std::fs::set_permissions(&file, PermissionsExt::from_mode(0o644)).unwrap();
    assert!(String::from_utf8_lossy(&run(free_port()).stderr).contains("chmod 600"));
    std::fs::write(&file, "short").unwrap();
    assert!(String::from_utf8_lossy(&run(free_port()).stderr).contains("holds no token"));
}

/// It has to start on a server and in WSL, where no desktop is installed.
#[cfg(target_os = "linux")]
#[test]
fn it_loads_no_desktop_libraries() {
    let home = tempfile::tempdir().unwrap();
    let output = program(home.path())
        .env("LD_TRACE_LOADED_OBJECTS", "1")
        .output()
        .unwrap();
    let loaded = String::from_utf8_lossy(&output.stdout).to_lowercase();
    assert!(loaded.contains("libc.so"), "{loaded}");
    for library in ["webkit", "gtk", "gdk", "libsoup", "javascriptcore", "dbus"] {
        assert!(!loaded.contains(library), "{library} in {loaded}");
    }
}

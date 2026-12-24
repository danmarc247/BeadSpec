//! A small MCP client that starts the real program, and disposable projects for it.
use serde_json::{json, Value};
use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{channel, Receiver};
use std::sync::{Arc, Mutex};
use std::time::Duration;

const PATIENCE: Duration = Duration::from_secs(60);

/// A home folder of its own, so that a test never sees the settings of the person running it.
pub struct Home {
    dir: tempfile::TempDir,
    /// First on the PATH.
    pub tools: PathBuf,
}

impl Home {
    pub fn new() -> Self {
        // Socket paths are short on macOS, and its usual temporary folder is long.
        let dir = if cfg!(target_os = "macos") {
            tempfile::tempdir_in("/tmp").unwrap()
        } else {
            tempfile::tempdir().unwrap()
        };
        let tools = dir.path().join("tools");
        std::fs::create_dir_all(&tools).unwrap();
        Self { dir, tools }
    }

    pub fn path(&self) -> PathBuf {
        dunce::canonicalize(self.dir.path()).unwrap()
    }

    /// The app's data folder, as the program finds it from the environment below.
    pub fn data(&self) -> PathBuf {
        let base = if cfg!(target_os = "macos") {
            self.path().join("Library/Application Support")
        } else {
            self.path().join("data")
        };
        base.join("com.beadsspec.app")
    }

    #[cfg(unix)]
    pub fn write(&self, path: &str, content: &str) -> PathBuf {
        write(&self.path(), path, content)
    }

    pub fn store(&self, name: &str, content: Value) {
        write(&self.data(), name, &content.to_string());
    }

    /// Where the program looks for projects on its own.
    pub fn project(&self, name: &str) -> PathBuf {
        let path = self.path().join("code").join(name);
        std::fs::create_dir_all(&path).unwrap();
        path
    }

    pub fn isolate(&self, command: &mut Command) {
        let path = std::env::var_os("PATH").unwrap_or_default();
        let path = std::iter::once(self.tools.clone()).chain(std::env::split_paths(&path));
        command
            .env("PATH", std::env::join_paths(path).unwrap())
            .env("HOME", self.path())
            .env("USERPROFILE", self.path())
            .env("APPDATA", self.path().join("data"))
            .env("LOCALAPPDATA", self.path().join("local"))
            .env("XDG_DATA_HOME", self.path().join("data"))
            .env("XDG_CONFIG_HOME", self.path().join("config"))
            .env("GC_HOME", self.path().join("gc"))
            .env("GITNEXUS_HOME", self.path().join("gitnexus"))
            .env("SHELL", "")
            .env_remove("BEADS_ACTOR");
    }

    pub fn start(&self, cwd: &Path, args: &[&str]) -> Client {
        let mut command = Command::new(env!("CARGO_BIN_EXE_beadspec-mcp"));
        self.isolate(&mut command);
        Client::start(command.args(args).current_dir(cwd))
    }
}

pub fn write(root: &Path, path: &str, content: &str) -> PathBuf {
    let path = root.join(path);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(&path, content).unwrap();
    path
}

pub fn git(dir: &Path, args: &[&str]) {
    let output = Command::new("git")
        .args(["-c", "user.name=Test", "-c", "user.email=test@example.com"])
        .args(["-c", "commit.gpgsign=false", "-c", "core.hooksPath="])
        .args(args)
        .current_dir(dir)
        .output()
        .expect("git runs");
    let error = String::from_utf8_lossy(&output.stderr);
    assert!(output.status.success(), "git {args:?}: {error}");
}

pub struct Client {
    child: Child,
    stdin: Option<ChildStdin>,
    lines: Receiver<String>,
    stderr: Arc<Mutex<String>>,
    next_id: i64,
    pub notifications: VecDeque<String>,
}

impl Client {
    /// Start the program without a handshake.
    pub fn raw(command: &mut Command) -> Self {
        let mut child = command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .expect("beadspec-mcp starts");
        let (sender, lines) = channel();
        let stdout = BufReader::new(child.stdout.take().unwrap());
        std::thread::spawn(move || {
            for line in stdout.lines().map_while(Result::ok) {
                if sender.send(line).is_err() {
                    return;
                }
            }
        });
        let stderr = Arc::new(Mutex::new(String::new()));
        let log = stderr.clone();
        let mut pipe = child.stderr.take().unwrap();
        std::thread::spawn(move || {
            let mut chunk = [0; 4096];
            while let Ok(read @ 1..) = pipe.read(&mut chunk) {
                log.lock()
                    .unwrap()
                    .push_str(&String::from_utf8_lossy(&chunk[..read]));
            }
        });
        Self {
            stdin: child.stdin.take(),
            child,
            lines,
            stderr,
            next_id: 0,
            notifications: VecDeque::new(),
        }
    }

    pub fn start(command: &mut Command) -> Self {
        let mut client = Self::raw(command);
        let answer = client.request(
            "initialize",
            json!({
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": {"name": "protocol-test", "version": "1"},
            }),
        );
        assert_eq!(answer["result"]["serverInfo"]["name"], "beadspec");
        client.send(&json!({"jsonrpc": "2.0", "method": "notifications/initialized"}).to_string());
        client
    }

    pub fn send(&mut self, line: &str) {
        let stdin = self.stdin.as_mut().expect("the input is open");
        writeln!(stdin, "{line}").unwrap();
        stdin.flush().unwrap();
    }

    /// The next message. Every line on stdout must be one, or a client would fail.
    pub fn receive(&mut self) -> Value {
        let line = self
            .lines
            .recv_timeout(PATIENCE)
            .unwrap_or_else(|error| panic!("no answer ({error}); stderr: {}", self.stderr()));
        serde_json::from_str(&line).unwrap_or_else(|_| panic!("not a message: {line}"))
    }

    pub fn request(&mut self, method: &str, params: Value) -> Value {
        self.next_id += 1;
        let id = self.next_id;
        self.send(
            &json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}).to_string(),
        );
        loop {
            let message = self.receive();
            if message["id"] == id {
                return message;
            }
            if let Some(method) = message["method"].as_str() {
                self.notifications.push_back(method.to_owned());
            }
        }
    }

    pub fn tools(&mut self) -> Vec<Value> {
        let answer = self.request("tools/list", json!({}));
        answer["result"]["tools"]
            .as_array()
            .unwrap_or_else(|| panic!("no tools in {answer}"))
            .clone()
    }

    pub fn tool_names(&mut self) -> Vec<String> {
        let tools = self.tools();
        tools.iter().map(|tool| text(&tool["name"])).collect()
    }

    /// The JSON a tool answers with, and whether it is an error.
    pub fn answer(&mut self, name: &str, arguments: Value) -> (Value, bool) {
        let answer = self.request("tools/call", json!({"name": name, "arguments": arguments}));
        let result = &answer["result"];
        let content = result["content"][0]["text"]
            .as_str()
            .unwrap_or_else(|| panic!("{name} gave no text: {answer}"));
        let value = serde_json::from_str(content).unwrap_or_else(|_| panic!("not JSON: {content}"));
        (value, result["isError"] == true)
    }

    pub fn call(&mut self, name: &str, arguments: Value) -> Value {
        let (value, failed) = self.answer(name, arguments);
        assert!(!failed, "{name} failed: {value}\n{}", self.stderr());
        value
    }

    /// The error a tool reports.
    pub fn fail(&mut self, name: &str, arguments: Value) -> Value {
        let (value, failed) = self.answer(name, arguments);
        assert!(failed, "{name} should fail, but answered {value}");
        value["error"].clone()
    }

    pub fn stderr(&self) -> String {
        self.stderr.lock().unwrap().clone()
    }

    /// Close the input, as a client does at the end, and wait for the program to stop.
    pub fn close(mut self) -> std::process::ExitStatus {
        drop(self.stdin.take());
        self.wait()
    }

    #[cfg(unix)]
    pub fn id(&self) -> u32 {
        self.child.id()
    }

    /// Wait for the program to stop.
    pub fn wait(mut self) -> std::process::ExitStatus {
        let started = std::time::Instant::now();
        loop {
            if let Some(status) = self.child.try_wait().unwrap() {
                return status;
            }
            assert!(
                started.elapsed() < PATIENCE,
                "the program outlives its client"
            );
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}

impl Drop for Client {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

pub fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_owned()
}

/// The values of one field in a list of rows.
pub fn column(rows: &Value, field: &str) -> Vec<String> {
    rows.as_array()
        .unwrap_or_else(|| panic!("not a list: {rows}"))
        .iter()
        .map(|row| text(&row[field]))
        .collect()
}

//! The real program with `--server`, in a folder of its own and with an empty home.
#![cfg(unix)]
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

struct Server {
    child: Child,
    address: String,
    token: String,
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Server {
    fn start(folder: &Path, args: &[&str]) -> Self {
        let mut child = Command::new(env!("CARGO_BIN_EXE_beadspec"))
            .args(["--server", "--port", "0"])
            .args(args)
            .current_dir(folder)
            .env("HOME", folder)
            .env("SHELL", "/bin/sh")
            .env_remove("BEADSPEC_WEB_DIST")
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
        let mut after = |start: &str| {
            lines
                .by_ref()
                .map(Result::unwrap)
                .find_map(|line| Some(line.split_once(start)?.1.trim().to_owned()))
                .unwrap()
        };
        let address = after("listening on http://");
        let token = after("Session token:");
        // The program must be able to go on writing.
        std::thread::spawn(move || lines.for_each(drop));
        Self {
            child,
            address,
            token,
        }
    }

    fn open(&self, path: &str) -> TcpStream {
        let mut stream = TcpStream::connect(&self.address).unwrap();
        write!(
            stream,
            "GET {path} HTTP/1.1\r\nHost: {}\r\nAuthorization: Bearer {}\r\nConnection: close\r\n\r\n",
            self.address, self.token
        )
        .unwrap();
        stream
    }

    fn get(&self, path: &str) -> String {
        let mut answer = String::new();
        self.open(path).read_to_string(&mut answer).unwrap();
        answer
    }

    fn runs(&mut self) -> bool {
        self.child.try_wait().unwrap().is_none()
    }

    fn ends_within(&mut self, limit: Duration) -> bool {
        let start = Instant::now();
        while self.runs() {
            if start.elapsed() > limit {
                return false;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        true
    }
}

fn page(folder: &Path) {
    std::fs::create_dir_all(folder).unwrap();
    std::fs::write(folder.join("index.html"), "<html>page of the folder</html>").unwrap();
}

#[test]
fn a_dist_folder_is_only_served_when_it_is_named() {
    let folder = tempfile::tempdir().unwrap();
    page(&folder.path().join("dist"));

    let server = Server::start(folder.path(), &[]);
    assert!(!server.get("/").contains("page of the folder"));
    drop(server);

    let server = Server::start(folder.path(), &["--dist", "dist"]);
    assert!(server.get("/").contains("page of the folder"));
}

#[test]
fn the_idle_timeout_counts_from_the_last_use() {
    let folder = tempfile::tempdir().unwrap();
    let mut server = Server::start(folder.path(), &["--idle-timeout", "2"]);
    for _ in 0..5 {
        std::thread::sleep(Duration::from_millis(800));
        assert!(server.runs(), "it stopped although it was in use");
        assert!(server.get("/api/health").contains("200 OK"));
    }
    // An open page listens for events, also while it asks for nothing.
    let events = server.open("/api/events");
    std::thread::sleep(Duration::from_secs(4));
    assert!(server.runs(), "it stopped although a page was open");
    drop(events);
    assert!(server.ends_within(Duration::from_secs(10)));
}

//! A disposable project of a real bd, for opt-in tests. See tests/status_changes.rs.
#![allow(dead_code)] // Each test file uses its own part of this.
use beadspec_lib::bd::api::BeadsDataSource;
use serde_json::Value;
use std::path::Path;
use std::process::{Command, Stdio};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Mode {
    Embedded,
    /// Server storage, with the app writing through bd's HTTP API.
    ServerHttp,
    /// Server storage with automatic export, for which the app writes through the bd command.
    ServerCli,
}

pub struct Project {
    pub dir: tempfile::TempDir,
    bd: String,
    pub mode: Mode,
}

impl Project {
    pub fn new(mode: Mode) -> Self {
        let bd = std::env::var("BEADSPEC_TEST_BD").expect("BEADSPEC_TEST_BD: path of a bd binary");
        let dir = tempfile::tempdir().unwrap();
        let project = Self { dir, bd, mode };
        let git = Command::new("git")
            .args(["init", "-q"])
            .current_dir(project.dir.path())
            .status();
        assert!(git.unwrap().success());
        let mut init = vec!["init", "-p", "T", "-q", "--skip-agents", "--skip-hooks"];
        if mode != Mode::Embedded {
            init.push("--server");
        }
        project.bd(&init);
        if mode == Mode::ServerCli {
            project.bd(&["config", "set", "export.auto", "true"]);
        }
        project
    }
    /// A second project with the same issues. Embedded storage only: a server keeps running.
    pub fn copy(&self) -> Self {
        assert_eq!(self.mode, Mode::Embedded);
        let dir = tempfile::tempdir().unwrap();
        copy_folder(self.dir.path(), dir.path());
        Self {
            dir,
            bd: self.bd.clone(),
            mode: self.mode,
        }
    }
    fn command(&self, args: &[&str]) -> Command {
        let mut command = Command::new(&self.bd);
        command
            .current_dir(self.dir.path())
            .args(["--actor", "tester"])
            .args(args)
            .env("BD_NON_INTERACTIVE", "1")
            .stdin(Stdio::null());
        command
    }
    pub fn bd(&self, args: &[&str]) -> String {
        let output = self.command(args).output().unwrap();
        assert!(
            output.status.success(),
            "bd {args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8(output.stdout).unwrap()
    }
    pub fn json(&self, args: &[&str]) -> Value {
        serde_json::from_str(&self.bd(&[args, &["--json"]].concat())).unwrap()
    }
    pub fn create(&self, title: &str) -> String {
        self.json(&["create", title])["id"]
            .as_str()
            .unwrap()
            .to_owned()
    }
    pub async fn connect(&self) -> BeadsDataSource {
        let path = self.dir.path().to_string_lossy();
        let source = BeadsDataSource::connect(&path, &self.bd, "tester")
            .await
            .unwrap();
        assert_eq!(source.is_http(), self.mode != Mode::Embedded);
        source
    }
}

impl Drop for Project {
    fn drop(&mut self) {
        if self.mode != Mode::Embedded {
            let _ = self.command(&["dolt", "stop"]).output();
            self.stop_proxy();
        }
    }
}

impl Project {
    /// bd 1.4 also starts a proxy that never exits and that `bd dolt stop` leaves running.
    fn stop_proxy(&self) -> Option<()> {
        let record = std::fs::read(self.dir.path().join(".beads/dolt/proxy.pid")).ok()?;
        let record: Value = serde_json::from_slice(&record).ok()?;
        let pid = sysinfo::Pid::from_u32(record["pid"].as_u64()? as u32);
        let mut system = sysinfo::System::new().ok()?;
        system.refresh_processes_specifics(
            sysinfo::ProcessesToUpdate::Some(&[pid]),
            true,
            sysinfo::ProcessRefreshKind::nothing().with_cmd(sysinfo::UpdateKind::Always),
        );
        let process = system.process(pid)?;
        let folder = self.dir.path().file_name()?.to_string_lossy().into_owned();
        let ours = |arg: &std::ffi::OsString| arg.to_string_lossy().contains(&folder);
        process.cmd().iter().any(ours).then(|| process.kill())?;
        Some(())
    }
}

fn copy_folder(from: &Path, to: &Path) {
    for entry in std::fs::read_dir(from).unwrap().map(Result::unwrap) {
        let target = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            std::fs::create_dir(&target).unwrap();
            copy_folder(&entry.path(), &target);
        } else {
            std::fs::copy(entry.path(), target).unwrap();
        }
    }
}

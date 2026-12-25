//! The Dolt proxy that `bd serve` starts in server mode. It has no idle timeout and `bd serve`
//! leaves it running, so whoever started it has to end it. Other `bd serve` processes of the
//! same database use the same proxy, and none of them recovers when it goes away.
use serde::Deserialize;
use std::collections::HashSet;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

#[derive(Deserialize)]
struct Record {
    pid: i64,
    port: i64,
}

/// Proxies that a server of this process started and that stayed because others used them.
fn left_running() -> &'static Mutex<HashSet<i64>> {
    static LEFT: OnceLock<Mutex<HashSet<i64>>> = OnceLock::new();
    LEFT.get_or_init(Default::default)
}

async fn record(beads_dir: &Path) -> Option<Record> {
    let raw = tokio::fs::read_to_string(beads_dir.join("dolt").join("proxy.pid")).await;
    serde_json::from_str::<Record>(&raw.ok()?)
        .ok()
        .filter(|record| record.pid > 0 && record.port > 0)
}

/// The proxy that already runs before a server starts. That server only joins it.
pub(super) async fn running(beads_dir: &Path) -> Option<i64> {
    let record = record(beads_dir).await?;
    is_listening(record.port).await.then_some(record.pid)
}

/// A record can outlive its process, and the process ID can belong to another program by then.
async fn is_listening(port: i64) -> bool {
    let Ok(port) = u16::try_from(port) else {
        return false;
    };
    let address = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    matches!(
        tokio::time::timeout(
            Duration::from_millis(500),
            tokio::net::TcpStream::connect(address),
        )
        .await,
        Ok(Ok(_))
    )
}

/// Ends the proxy of a server that has stopped, unless it ran before that server or another
/// server still uses it. `before` is what `running` said before the start.
pub(super) async fn end_after(beads_dir: &Path, before: Option<i64>) {
    let Some(record) = record(beads_dir).await else {
        return;
    };
    let left_by_us = left_running()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .contains(&record.pid);
    if (before == Some(record.pid) && !left_by_us) || !is_listening(record.port).await {
        return;
    }
    // A server that was stopped the hard way needs a moment to disappear.
    for _ in 0..5 {
        if !is_served(beads_dir).await {
            left_running()
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .remove(&record.pid);
            terminate(record.pid).await;
            return;
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    left_running()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(record.pid);
}

/// Whether a `bd serve` runs that uses this database, or that cannot be told apart from one.
async fn is_served(beads_dir: &Path) -> bool {
    let beads_dir = canonical(beads_dir);
    tokio::task::spawn_blocking(move || {
        let Ok(mut system) = System::new() else {
            return true;
        };
        system.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing()
                .without_tasks()
                .with_cmd(UpdateKind::Always)
                .with_cwd(UpdateKind::Always),
        );
        system.processes().values().any(|process| {
            is_server(process.cmd())
                && !is_elsewhere(folder_of(process.cmd(), process.cwd()), &beads_dir)
        })
    })
    .await
    .unwrap_or(true)
}

fn is_server<S: AsRef<OsStr>>(command: &[S]) -> bool {
    let program = |arg: &S| Path::new(arg).file_stem().map(OsStr::to_owned);
    // Homebrew installs the program as `beads`, with `bd` as a link to it.
    let is_bd = |arg: &S| program(arg).is_some_and(|name| name == "bd" || name == "beads");
    // These run a bd on another system, with a database there.
    let runs_elsewhere = |arg: &S| program(arg).is_some_and(|name| name == "wsl" || name == "ssh");
    if command.first().is_some_and(runs_elsewhere) {
        return false;
    }
    command
        .iter()
        .position(is_bd)
        .is_some_and(|at| command[at..].iter().any(|arg| arg.as_ref() == "serve"))
}

/// The folder a `bd` works in: its `-C`, or else where it was started.
fn folder_of<S: AsRef<OsStr>>(command: &[S], cwd: Option<&Path>) -> Option<PathBuf> {
    let given = command
        .windows(2)
        .find(|pair| pair[0].as_ref() == "-C" || pair[0].as_ref() == "--directory")
        .map(|pair| Path::new(&pair[1]));
    match (cwd, given) {
        (Some(cwd), Some(given)) => Some(cwd.join(given)),
        (None, Some(given)) => given.is_absolute().then(|| given.to_owned()),
        (cwd, None) => cwd.map(Path::to_owned),
    }
}

/// True only when the folder is gone or surely has a database of its own. Worktrees, which can have
/// no `.beads` at all, and redirects share one.
fn is_elsewhere(folder: Option<PathBuf>, beads_dir: &Path) -> bool {
    let Some(folder) = folder else { return false };
    if !folder.is_dir() {
        return true;
    }
    let Some(own) = folder
        .ancestors()
        .map(|parent| parent.join(".beads"))
        .find(|own| own.is_dir())
    else {
        return false;
    };
    !own.join("redirect").exists() && canonical(&own) != beads_dir
}

fn canonical(path: &Path) -> PathBuf {
    path.canonicalize().unwrap_or_else(|_| path.to_owned())
}

async fn terminate(pid: i64) {
    #[cfg(unix)]
    if let Ok(pid) = i32::try_from(pid) {
        // SAFETY: `record` lets only positive IDs through, so this signals one process (never 0 or -1).
        unsafe { libc::kill(pid, libc::SIGTERM) };
    }
    #[cfg(windows)]
    {
        use std::process::Stdio;
        let mut command = tokio::process::Command::new("taskkill");
        super::apply_no_window(&mut command);
        let _ = command
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .await;
    }
}

#[cfg(test)]
#[path = "proxy_tests.rs"]
mod tests;

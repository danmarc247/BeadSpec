//! Finds the `gitnexus` binary and runs it.
//!
//! Output goes to temporary files instead of pipes: the CLI writes its JSON
//! with a single `writeSync`, which a pipe cuts at 65,536 bytes with exit 0.
use super::error::{GitnexusError, GitnexusErrorKind};
use crate::process::HideConsole;
use std::ffi::{OsStr, OsString};
use std::fs::File;
use std::io::{Read, Seek};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::process::{Child, Command};

const MAX_OUTPUT_BYTES: u64 = 64 * 1024 * 1024;
/// How long a timed-out process may take to close its database.
const STOP_GRACE: Duration = Duration::from_secs(3);

pub(super) struct Output {
    pub stdout: Vec<u8>,
    pub stderr: String,
    pub success: bool,
}

/// Locate `gitnexus`: the path from Settings first, then PATH. There is no
/// `npx` fallback, because that would download about 1.9 GB unasked.
pub(super) fn find_binary(settings_path: &str, path: Option<&OsStr>) -> Option<PathBuf> {
    let configured = Path::new(settings_path.trim());
    if configured.is_file() {
        return Some(configured.to_path_buf());
    }
    let names: &[&str] = if cfg!(windows) {
        &["gitnexus.cmd", "gitnexus.exe"]
    } else {
        &["gitnexus"]
    };
    std::env::split_paths(path?)
        .flat_map(|dir| names.iter().map(move |name| dir.join(name)))
        .find(|candidate| candidate.is_file())
}

/// Locate `gitnexus` inside a WSL distribution, honoring a Linux override path first.
pub(super) async fn find_binary_in_wsl(
    wsl: &crate::wsl::WslWorkspace,
    settings_path: &str,
) -> Option<PathBuf> {
    let settings_path = settings_path.trim();
    if settings_path.starts_with('/') && !settings_path.chars().any(char::is_control) {
        if let Ok(out) = wsl
            .run_with_options(
                &[
                    "/bin/sh",
                    "-c",
                    "[ -x \"$1\" ]",
                    "gitnexus-check",
                    settings_path,
                ],
                &[],
                Duration::from_secs(5),
                4096,
            )
            .await
        {
            if out.exit_code == Some(0) {
                return Some(PathBuf::from(settings_path));
            }
        }
    }
    let out = wsl
        .run_with_options(
            &["/bin/sh", "-c", "command -v gitnexus"],
            &[],
            Duration::from_secs(5),
            4096,
        )
        .await
        .ok()?;
    if out.exit_code != Some(0) {
        return None;
    }
    let found = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    (!found.is_empty()).then(|| PathBuf::from(found))
}

pub(super) async fn run_for_repo(
    binary: &Path,
    args: &[&str],
    repo: &super::index::Repo,
    limit: Duration,
) -> Result<Output, GitnexusError> {
    if let Some(wsl) = repo.wsl.as_ref() {
        let bin_str = binary.to_string_lossy();
        let mut command = Vec::with_capacity(args.len() + 1);
        command.push(bin_str.as_ref());
        command.extend_from_slice(args);
        let out = wsl
            .run_via_tempfile(
                &command,
                &[("GITNEXUS_NO_UPDATE_NOTIFIER", "1")],
                limit,
                MAX_OUTPUT_BYTES as usize,
            )
            .await
            .map_err(|error| {
                if error.contains("timed out") {
                    GitnexusError::new(
                        GitnexusErrorKind::Timeout,
                        format!(
                            "GitNexus did not finish within {}.",
                            describe_duration(limit)
                        ),
                    )
                } else {
                    GitnexusError::other(format!("Could not run GitNexus in WSL: {error}"))
                }
            })?;
        if out.exit_code == Some(127) {
            let reason = String::from_utf8_lossy(&out.stderr);
            return Err(if crate::bd::runner::lacks_node(&reason) {
                GitnexusError::from_cli(&reason)
            } else {
                GitnexusError::not_installed()
            });
        }
        return Ok(Output {
            stdout: out.stdout,
            stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
            success: out.exit_code == Some(0),
        });
    }
    run(binary, args, &repo.root, limit).await
}

pub(super) async fn run(
    binary: &Path,
    args: &[&str],
    cwd: &Path,
    limit: Duration,
) -> Result<Output, GitnexusError> {
    let mut stdout = tempfile::tempfile().map_err(io_error)?;
    let mut stderr = tempfile::tempfile().map_err(io_error)?;
    let mut command = Command::new(binary);
    command
        .args(args)
        .current_dir(cwd)
        .env("GITNEXUS_NO_UPDATE_NOTIFIER", "1")
        .stdin(Stdio::null())
        .stdout(stdout.try_clone().map_err(io_error)?)
        .stderr(stderr.try_clone().map_err(io_error)?)
        .kill_on_drop(true);
    if let Some(path) = path_with_binary_dir(binary, std::env::var_os("PATH")) {
        command.env("PATH", path);
    }
    #[cfg(unix)]
    command.process_group(0);
    command.hide_console();

    let mut child = command.spawn().map_err(|error| match error.kind() {
        std::io::ErrorKind::NotFound => GitnexusError::not_installed(),
        _ => io_error(error),
    })?;
    let mut tree = ProcessTree::of(&child);
    let status = match tokio::time::timeout(limit, child.wait()).await {
        Ok(status) => status.map_err(io_error)?,
        Err(_) => {
            tree.stop(&mut child).await;
            return Err(GitnexusError::new(
                GitnexusErrorKind::Timeout,
                format!(
                    "GitNexus did not finish within {}.",
                    describe_duration(limit)
                ),
            ));
        }
    };
    tree.finished();
    Ok(Output {
        stdout: read_back(&mut stdout)?,
        stderr: String::from_utf8_lossy(&read_back(&mut stderr)?).into_owned(),
        success: status.success(),
    })
}

fn io_error(error: std::io::Error) -> GitnexusError {
    GitnexusError::other(format!("Could not run GitNexus: {error}"))
}

fn read_back(file: &mut File) -> Result<Vec<u8>, GitnexusError> {
    file.rewind().map_err(io_error)?;
    let mut bytes = Vec::new();
    file.take(MAX_OUTPUT_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(io_error)?;
    if bytes.len() as u64 > MAX_OUTPUT_BYTES {
        return Err(GitnexusError::other(
            "GitNexus returned more than 64 MiB of data.",
        ));
    }
    Ok(bytes)
}

/// npm installs `gitnexus` next to the `node` it needs, so a path set in
/// Settings works even when that folder is not on PATH.
fn path_with_binary_dir(binary: &Path, path: Option<OsString>) -> Option<OsString> {
    let dirs = binary
        .parent()
        .map(Path::to_path_buf)
        .into_iter()
        .chain(std::env::split_paths(&path.unwrap_or_default()).collect::<Vec<_>>());
    std::env::join_paths(dirs).ok()
}

fn describe_duration(limit: Duration) -> String {
    match limit.as_secs() {
        secs if secs >= 120 => format!("{} minutes", secs / 60),
        secs => format!("{secs} seconds"),
    }
}

/// The CLI and the workers it starts. Killing only the CLI leaves the workers
/// running, so the whole tree is ended on timeout or when the call is dropped.
pub(crate) struct ProcessTree {
    pid: Option<u32>,
}

impl ProcessTree {
    pub(crate) fn of(child: &Child) -> Self {
        Self { pid: child.id() }
    }

    pub(crate) fn finished(&mut self) {
        self.pid = None;
    }

    pub(crate) async fn stop(&mut self, child: &mut Child) {
        let Some(pid) = self.pid.take() else { return };
        #[cfg(unix)]
        signal_group(pid, libc::SIGTERM);
        #[cfg(windows)]
        kill_tree(pid);
        let _ = tokio::time::timeout(STOP_GRACE, child.wait()).await;
        // Workers may outlive the CLI, so finish the group either way.
        #[cfg(unix)]
        signal_group(pid, libc::SIGKILL);
        let _ = child.start_kill();
        let _ = tokio::time::timeout(STOP_GRACE, child.wait()).await;
    }
}

impl Drop for ProcessTree {
    fn drop(&mut self) {
        let Some(pid) = self.pid else { return };
        #[cfg(unix)]
        signal_group(pid, libc::SIGKILL);
        #[cfg(windows)]
        kill_tree(pid);
    }
}

#[cfg(unix)]
fn signal_group(pid: u32, signal: i32) {
    if let Ok(group) = i32::try_from(pid) {
        // SAFETY: kill has no memory effects. The child was started as the
        // leader of its own group, so the group id is its process id.
        unsafe { libc::kill(-group, signal) };
    }
}

#[cfg(windows)]
fn kill_tree(pid: u32) {
    let _ = std::process::Command::new("taskkill")
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .hide_console()
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn installed_name() -> &'static str {
        if cfg!(windows) {
            "gitnexus.cmd"
        } else {
            "gitnexus"
        }
    }

    #[test]
    fn settings_path_wins_over_path_and_npx_is_never_used() {
        let dir = tempfile::tempdir().unwrap();
        let on_path = dir.path().join("bin");
        std::fs::create_dir(&on_path).unwrap();
        std::fs::write(on_path.join("npx"), "").unwrap();
        std::fs::write(on_path.join("npx.cmd"), "").unwrap();
        let path = Some(on_path.as_os_str());
        assert_eq!(find_binary("", path), None);

        let found = on_path.join(installed_name());
        std::fs::write(&found, "").unwrap();
        assert_eq!(find_binary("", path), Some(found.clone()));

        let configured = dir.path().join("custom-gitnexus");
        std::fs::write(&configured, "").unwrap();
        assert_eq!(
            find_binary(configured.to_str().unwrap(), path),
            Some(configured.clone())
        );
        assert_eq!(
            find_binary(&format!(" {} ", configured.display()), path),
            Some(configured)
        );
        assert_eq!(find_binary("/missing/gitnexus", path), Some(found));
        assert_eq!(find_binary("", None), None);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn output_larger_than_a_pipe_arrives_whole() {
        let dir = tempfile::tempdir().unwrap();
        let output = run(
            Path::new("/bin/sh"),
            &["-c", "head -c 200000 /dev/zero; echo note >&2; exit 3"],
            dir.path(),
            Duration::from_secs(10),
        )
        .await
        .unwrap();
        assert_eq!(output.stdout.len(), 200_000);
        assert_eq!(output.stderr, "note\n");
        assert!(!output.success);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_timeout_ends_the_workers_too() {
        let dir = tempfile::tempdir().unwrap();
        // The worker ignores SIGTERM, as a busy native thread would.
        let script = "(trap '' TERM; while :; do echo x >> beats; sleep 0.05; done) & wait";
        let result = run(
            Path::new("/bin/sh"),
            &["-c", script],
            dir.path(),
            Duration::from_millis(400),
        )
        .await;
        assert_eq!(result.err().unwrap().kind, GitnexusErrorKind::Timeout);
        let beats = || std::fs::metadata(dir.path().join("beats")).unwrap().len();
        let after_stop = beats();
        tokio::time::sleep(Duration::from_millis(400)).await;
        assert_eq!(beats(), after_stop, "a worker is still running");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn dropping_a_call_ends_the_workers_too() {
        let dir = tempfile::tempdir().unwrap();
        let script = "(while :; do echo x >> beats; sleep 0.05; done) & wait";
        let args = ["-c", script];
        let call = run(
            Path::new("/bin/sh"),
            &args,
            dir.path(),
            Duration::from_secs(60),
        );
        assert!(tokio::time::timeout(Duration::from_millis(400), call)
            .await
            .is_err());
        tokio::time::sleep(Duration::from_millis(100)).await;
        let beats = || std::fs::metadata(dir.path().join("beats")).unwrap().len();
        let after_drop = beats();
        tokio::time::sleep(Duration::from_millis(400)).await;
        assert_eq!(beats(), after_drop, "a worker is still running");
    }
}

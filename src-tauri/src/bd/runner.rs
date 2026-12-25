use std::path::PathBuf;
use std::process::Stdio;
use tokio::process::Command;

use crate::process::{HideConsole, ProcessTree};
use crate::tool_privacy::WithoutStatistics;

pub(crate) fn apply_no_window(command: &mut Command) {
    command.hide_console();
}

/// Locate `bd` — check settings override first, then PATH, then common install locations.
/// Pass an empty string for `settings_path` to skip the override check.
pub fn find_bd(settings_path: &str) -> Option<PathBuf> {
    let settings_path = settings_path.trim();
    if !settings_path.is_empty() {
        let p = PathBuf::from(settings_path);
        if p.is_file() {
            return Some(p);
        }
    }
    let bin = if cfg!(windows) { "bd.exe" } else { "bd" };
    if let Some(found) = std::env::var_os("PATH").and_then(|path_var| {
        std::env::split_paths(&path_var).find_map(|dir| {
            let candidate = dir.join(bin);
            if candidate.is_file() {
                Some(candidate)
            } else {
                None
            }
        })
    }) {
        return Some(found);
    }
    // Common install locations per OS, checked after PATH misses
    let candidates: &[&str] = if cfg!(target_os = "macos") {
        &["/opt/homebrew/bin/bd", "/usr/local/bin/bd"]
    } else if cfg!(target_os = "linux") {
        &["~/.local/bin/bd", "/usr/local/bin/bd"]
    } else {
        &[]
    };
    for raw in candidates {
        let path = if let Some(suffix) = raw.strip_prefix("~/") {
            if let Some(home) = dirs_home() {
                home.join(suffix)
            } else {
                continue;
            }
        } else {
            PathBuf::from(raw)
        };
        if path.is_file() {
            return Some(path);
        }
    }
    if cfg!(windows) {
        for suffix in &[r"AppData\Local\Programs\bd\bd.exe", r"scoop\shims\bd.exe"] {
            if let Some(home) = dirs_home() {
                let p = home.join(suffix);
                if p.is_file() {
                    return Some(p);
                }
            }
        }
    }
    None
}

fn dirs_home() -> Option<PathBuf> {
    crate::paths::home_dir()
}

// ── spawn_managed ─────────────────────────────────────────────────────────────

/// Maximum combined stdout + stderr size before output is truncated (1 MiB).
const MAX_OUTPUT_BYTES: usize = 1_048_576;

/// Output captured from a managed subprocess.
pub struct ManagedOutput {
    pub stdout: Vec<u8>,
    pub stderr: Vec<u8>,
    pub exit_code: Option<i32>,
    pub truncated: bool,
}

/// Errors that can occur when spawning a managed subprocess.
#[derive(Debug, thiserror::Error)]
pub enum SpawnError {
    /// Shown in the app, so it has the name of the program and not its path.
    #[error("{} timed out. It gave no answer within {}.{}", name_of(cmd), wait(*timeout_ms), if stderr.is_empty() { String::new() } else { format!(" {stderr}") })]
    Timeout {
        cmd: String,
        timeout_ms: u64,
        stderr: String,
    },
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
}

fn name_of(cmd: &str) -> &str {
    let file = cmd.rsplit(['/', '\\']).next().unwrap_or(cmd);
    [".exe", ".cmd"]
        .iter()
        .find_map(|end| file.strip_suffix(end))
        .unwrap_or(file)
}

fn wait(ms: u64) -> String {
    match ms / 1000 {
        0 => format!("{ms} milliseconds"),
        1 => "one second".into(),
        seconds => format!("{seconds} seconds"),
    }
}

/// Whether a program from npm was found, but not the Node.js that it needs. It then ends with 127,
/// like a program that is missing. `stderr` comes from `env`, from a start script or from Windows.
pub(crate) fn lacks_node(stderr: &str) -> bool {
    [
        "env: node:",
        "env: 'node'",
        "env: ‘node’",
        "exec: node:",
        r#"'"node"' is not recognized"#,
    ]
    .iter()
    .any(|message| stderr.contains(message))
}

/// Spawn an external command with a hard timeout, explicit kill-on-timeout, and
/// a bounded output cap (1 MiB combined stdout + stderr).
///
/// # Behaviour
/// - The child is created with `kill_on_drop(true)` so it is always reaped even
///   if the future is cancelled.
/// - If `timeout` elapses before the child exits, its entire group is killed
///   followed by a 2-second inner wait. `SpawnError::Timeout` is
///   then returned.
/// - Combined output is capped at `MAX_OUTPUT_BYTES`.  When the cap is exceeded
///   the data is truncated and `ManagedOutput::truncated` is set to `true`.
pub async fn spawn_managed(
    cmd: &str,
    args: &[&str],
    cwd: &std::path::Path,
    timeout: std::time::Duration,
    env: &[(&str, &str)],
) -> Result<ManagedOutput, SpawnError> {
    spawn_managed_with_limit(cmd, args, cwd, timeout, env, MAX_OUTPUT_BYTES).await
}

pub(crate) async fn spawn_managed_with_limit(
    cmd: &str,
    args: &[&str],
    cwd: &std::path::Path,
    timeout: std::time::Duration,
    env: &[(&str, &str)],
    limit: usize,
) -> Result<ManagedOutput, SpawnError> {
    spawn_managed_full(cmd, args, cwd, timeout, env, limit, None).await
}

pub(crate) async fn spawn_managed_full(
    cmd: &str,
    args: &[&str],
    cwd: &std::path::Path,
    timeout: std::time::Duration,
    env: &[(&str, &str)],
    limit: usize,
    stdin_data: Option<&[u8]>,
) -> Result<ManagedOutput, SpawnError> {
    spawn_managed_env(cmd, args, cwd, timeout, env, &[], limit, stdin_data).await
}

pub(crate) async fn spawn_managed_keeping(
    cmd: &str,
    args: &[&str],
    cwd: &std::path::Path,
    timeout: std::time::Duration,
    env: &[(&str, &str)],
    keep_user_env: &[&str],
    limit: usize,
) -> Result<ManagedOutput, SpawnError> {
    spawn_managed_env(cmd, args, cwd, timeout, env, keep_user_env, limit, None).await
}

#[allow(clippy::too_many_arguments)]
async fn spawn_managed_env(
    cmd: &str,
    args: &[&str],
    cwd: &std::path::Path,
    timeout: std::time::Duration,
    env: &[(&str, &str)],
    keep_user_env: &[&str],
    limit: usize,
    stdin_data: Option<&[u8]>,
) -> Result<ManagedOutput, SpawnError> {
    let mut builder = Command::new(cmd);
    builder
        .args(args)
        .current_dir(cwd)
        .without_statistics()
        .envs(env.iter().copied())
        .keep_user_env(keep_user_env);
    let output = run_piped(&mut builder, timeout, limit, stdin_data).await?;
    let mut stdout = output.stdout;
    let mut stderr = output.stderr;
    let truncated = stdout.len() + stderr.len() > limit;
    if truncated {
        crate::app_log::warn(&format!(
            "spawn_managed: output truncated for command {cmd}"
        ));
        stdout.truncate(limit);
        stderr.truncate(limit - stdout.len());
    }
    Ok(ManagedOutput {
        stdout,
        stderr,
        exit_code: output.status.code(),
        truncated,
    })
}

/// The deadline belongs to the command. A helper may inherit an output pipe
/// and keep it open long after the command has returned its exit status.
pub(super) async fn run_piped(
    command: &mut Command,
    timeout: std::time::Duration,
    limit: usize,
    input: Option<&[u8]>,
) -> Result<std::process::Output, SpawnError> {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    async fn collect(
        mut pipe: impl tokio::io::AsyncRead + Unpin,
        bytes: &mut Vec<u8>,
        limit: usize,
    ) -> std::io::Result<()> {
        // Keep one extra byte to detect truncation, then drain without allocating.
        (&mut pipe)
            .take(limit.saturating_add(1) as u64)
            .read_to_end(bytes)
            .await?;
        tokio::io::copy(&mut pipe, &mut tokio::io::sink()).await?;
        Ok(())
    }

    command
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let (mut child, mut tree) = ProcessTree::spawn(command)?;
    let stdin = child.stdin.take();
    let out = child.stdout.take().expect("stdout is piped");
    let err = child.stderr.take().expect("stderr is piped");
    let mut stdout = Vec::new();
    let mut stderr = Vec::new();
    let status = {
        let send = async move {
            if let (Some(mut pipe), Some(bytes)) = (stdin, input) {
                // A command may exit early and explain why on stderr.
                let _ = pipe.write_all(bytes).await;
            }
        };
        let pipes = async {
            let ((), out, err) = tokio::join!(
                send,
                collect(out, &mut stdout, limit),
                collect(err, &mut stderr, limit)
            );
            out.and(err)
        };
        tokio::pin!(pipes);
        let wait = tokio::time::timeout(timeout, child.wait());
        tokio::pin!(wait);
        let (status, drained) = tokio::select! {
            result = &mut wait => (result, false),
            read = &mut pipes => {
                read?;
                (wait.await, true)
            }
        };
        if matches!(status, Ok(Ok(_))) {
            tree.finished();
            // Preserve what we already read even if a descendant never closes the pipe.
            if !drained {
                if let Ok(read) =
                    tokio::time::timeout(std::time::Duration::from_millis(250), pipes).await
                {
                    read?;
                }
            }
        }
        status
    };
    match status {
        Ok(status) => Ok(std::process::Output {
            status: status?,
            stdout,
            stderr,
        }),
        Err(_) => {
            tree.kill(&mut child).await;
            stderr.truncate(limit);
            Err(SpawnError::Timeout {
                cmd: command
                    .as_std()
                    .get_program()
                    .to_string_lossy()
                    .into_owned(),
                timeout_ms: timeout.as_millis() as u64,
                stderr: String::from_utf8_lossy(&stderr).trim().to_owned(),
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn programs_are_found_with_spaces_around_the_path_in_the_settings() {
        let dir = tempfile::tempdir().unwrap();
        let program = dir.path().join("my-program");
        std::fs::write(&program, "").unwrap();
        let entered = format!(" {} ", program.display());
        assert_eq!(find_bd(&entered).as_ref(), Some(&program));
        let ruflo = crate::commands::external::find_ruflo_with_override(&entered);
        assert_eq!(ruflo, Some(program));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn subprocess_output_limit_preserves_stdout_and_reports_truncation() {
        let output = spawn_managed_with_limit(
            "sh",
            &["-c", "printf 12345; printf abcdef >&2"],
            &std::env::temp_dir(),
            Duration::from_secs(2),
            &[],
            6,
        )
        .await
        .unwrap();
        assert_eq!(output.stdout, b"12345");
        assert_eq!(output.stderr, b"a");
        assert!(output.truncated);
        assert_eq!(output.exit_code, Some(0));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn spawn_managed_full_delivers_stdin_without_deadlock() {
        let payload = "hello from stdin\n".repeat(4096);
        let output = spawn_managed_full(
            "cat",
            &[],
            &std::env::temp_dir(),
            Duration::from_secs(5),
            &[],
            1_048_576,
            Some(payload.as_bytes()),
        )
        .await
        .unwrap();
        assert_eq!(output.exit_code, Some(0));
        assert_eq!(output.stdout, payload.as_bytes());
        assert!(!output.truncated);
    }

    #[test]
    fn a_timeout_names_the_program_and_how_long_it_had() {
        for (cmd, stderr, expected) in [
            (
                "/home/linuxbrew/.linuxbrew/bin/gc",
                "",
                "gc timed out. It gave no answer within 40 seconds.",
            ),
            (
                r"C:\Program Files\nodejs\ruflo.cmd",
                "[WARN] still loading",
                "ruflo timed out. It gave no answer within 40 seconds. [WARN] still loading",
            ),
        ] {
            let error = SpawnError::Timeout {
                cmd: cmd.into(),
                timeout_ms: 40_000,
                stderr: stderr.into(),
            };
            assert_eq!(error.to_string(), expected);
        }
    }

    const FIXTURE: [&str; 3] = ["--exact", "bd::runner::tests::pipe_fixture", "--nocapture"];

    // Use this test binary for both generations so Windows and Unix exercise
    // the same real inherited pipes and delayed writes without a shell.
    #[test]
    #[allow(
        clippy::zombie_processes,
        reason = "The fixture must exit before its helper to reproduce inherited pipes"
    )]
    fn pipe_fixture() {
        let Ok(mode) = std::env::var("BEADSPEC_PIPE_FIXTURE") else {
            return;
        };
        if mode == "worker" {
            std::fs::write("ready", "started").unwrap();
            for _ in 0..200 {
                if std::path::Path::new("release").exists() {
                    let _ = std::fs::write("changed", "still running");
                    break;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            return;
        }
        let mut worker = std::process::Command::new(std::env::current_exe().unwrap())
            .args(FIXTURE)
            .env("BEADSPEC_PIPE_FIXTURE", "worker")
            .hide_console()
            .spawn()
            .unwrap();
        println!("command output");
        if mode == "wait" {
            worker.wait().unwrap();
        } else {
            // The helper deliberately outlives the command, keeping its pipes.
            std::process::exit(7);
        }
    }

    #[tokio::test]
    async fn spawn_managed_times_out_and_kills_child() {
        let dir = tempfile::tempdir().unwrap();
        let start = std::time::Instant::now();
        let result = spawn_managed(
            std::env::current_exe().unwrap().to_str().unwrap(),
            &FIXTURE,
            dir.path(),
            Duration::from_secs(3),
            &[("BEADSPEC_PIPE_FIXTURE", "wait")],
        )
        .await;
        assert!(matches!(result, Err(SpawnError::Timeout { .. })));
        assert!(
            start.elapsed() < Duration::from_secs(8),
            "waited for the worker"
        );
        assert!(dir.path().join("ready").exists(), "worker never started");
        std::fs::write(dir.path().join("release"), "").unwrap();
        tokio::time::sleep(Duration::from_millis(400)).await;
        assert!(
            !dir.path().join("changed").exists(),
            "worker survived the timeout"
        );
    }

    #[tokio::test]
    async fn inherited_pipes_do_not_hide_the_real_exit_status() {
        let dir = tempfile::tempdir().unwrap();
        let output = spawn_managed(
            std::env::current_exe().unwrap().to_str().unwrap(),
            &FIXTURE,
            dir.path(),
            Duration::from_secs(5),
            &[("BEADSPEC_PIPE_FIXTURE", "exit")],
        )
        .await
        .unwrap();
        assert_eq!(output.exit_code, Some(7));
        assert!(String::from_utf8_lossy(&output.stdout).contains("command output"));
        std::fs::write(dir.path().join("release"), "").unwrap();
        tokio::time::timeout(Duration::from_secs(5), async {
            while !dir.path().join("changed").exists() {
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
        })
        .await
        .expect("a normal exit must leave background services running");
    }

    #[tokio::test]
    async fn spawn_managed_returns_output_for_normal_command() {
        let tmp = std::env::temp_dir();
        #[cfg(not(target_os = "windows"))]
        let (cmd, args): (&str, &[&str]) = ("sh", &["-c", "echo hello"]);
        #[cfg(target_os = "windows")]
        let (cmd, args): (&str, &[&str]) = ("cmd", &["/c", "echo hello"]);

        let result = spawn_managed(cmd, args, &tmp, Duration::from_secs(5), &[]).await;

        let out = result.expect("command should succeed");
        assert!(
            String::from_utf8_lossy(&out.stdout).contains("hello"),
            "stdout did not contain 'hello': {:?}",
            String::from_utf8_lossy(&out.stdout)
        );
        assert!(!out.truncated, "output should not be truncated");
    }
}

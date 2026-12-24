use std::path::PathBuf;
use std::process::Stdio;
use tokio::process::Command;

use crate::process::HideConsole;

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
/// - If `timeout` elapses before the child exits, `child.kill()` is called
///   explicitly followed by a 2-second inner wait.  `SpawnError::Timeout` is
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
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    let mut builder = Command::new(cmd);
    apply_no_window(&mut builder);
    builder
        .args(args)
        .current_dir(cwd)
        .stdin(if stdin_data.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .hide_console();
    for (k, v) in env {
        builder.env(k, v);
    }
    let mut child = builder.spawn()?;

    let timeout_ms = timeout.as_millis() as u64;

    // Extract pipes before waiting so we retain a handle to the child for killing.
    let mut stdin_pipe = child.stdin.take();
    let mut stdout_pipe = child.stdout.take().expect("stdout is piped");
    let mut stderr_pipe = child.stderr.take().expect("stderr is piped");

    // Read stdout and stderr concurrently while writing stdin (if any) and waiting.
    async fn collect(
        mut pipe: impl tokio::io::AsyncRead + Unpin,
        limit: usize,
    ) -> std::io::Result<Vec<u8>> {
        let mut result = Vec::new();
        (&mut pipe)
            .take(limit as u64 + 1)
            .read_to_end(&mut result)
            .await?;
        tokio::io::copy(&mut pipe, &mut tokio::io::sink()).await?;
        Ok(result)
    }
    let write_stdin = async move {
        if let (Some(mut pipe), Some(bytes)) = (stdin_pipe.take(), stdin_data) {
            // Ignore BrokenPipe: the child may exit early before reading all of stdin.
            let _ = pipe.write_all(bytes).await;
            let _ = pipe.shutdown().await;
            drop(pipe);
        }
    };
    let collect_output = async {
        let ((), stdout, stderr) = tokio::join!(
            write_stdin,
            collect(&mut stdout_pipe, limit),
            collect(&mut stderr_pipe, limit),
        );
        Ok::<(Vec<u8>, Vec<u8>), std::io::Error>((stdout?, stderr?))
    };

    // Race the output collection + wait against the timeout.
    let wait_and_collect = async {
        let (out_result, status) = tokio::join!(collect_output, child.wait());
        let status = status?;
        let (stdout, stderr) = out_result?;
        Ok::<(Vec<u8>, Vec<u8>, std::process::ExitStatus), std::io::Error>((stdout, stderr, status))
    };

    match tokio::time::timeout(timeout, wait_and_collect).await {
        Ok(Ok((mut stdout, mut stderr, status))) => {
            let total = stdout.len() + stderr.len();
            let truncated = total > limit;
            if truncated {
                eprintln!("warn: spawn_managed: output truncated for command {cmd}");
                // Trim stdout first, then stderr to fill remaining budget.
                if stdout.len() > limit {
                    stdout.truncate(limit);
                    stderr.clear();
                } else {
                    let stderr_cap = limit - stdout.len();
                    stderr.truncate(stderr_cap);
                }
            }
            Ok(ManagedOutput {
                stdout,
                stderr,
                exit_code: status.code(),
                truncated,
            })
        }
        Ok(Err(io_err)) => Err(SpawnError::Io(io_err)),
        Err(_elapsed) => {
            let _ = child.kill().await;
            // Drain whatever the process wrote to stderr before being killed.
            let mut stderr_bytes = Vec::new();
            let _ = tokio::time::timeout(
                std::time::Duration::from_millis(500),
                (&mut stderr_pipe)
                    .take(limit as u64)
                    .read_to_end(&mut stderr_bytes),
            )
            .await;
            let _ = tokio::time::timeout(std::time::Duration::from_secs(2), child.wait()).await;
            let stderr = String::from_utf8_lossy(&stderr_bytes).trim().to_string();
            if !stderr.is_empty() {
                eprintln!("warn: spawn_managed timeout for {cmd}: {stderr}");
            }
            Err(SpawnError::Timeout {
                cmd: cmd.to_string(),
                timeout_ms,
                stderr,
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

    fn long_running_cmd() -> (&'static str, Vec<&'static str>) {
        if cfg!(windows) {
            ("ping", vec!["-n", "100", "127.0.0.1"])
        } else {
            ("sh", vec!["-c", "sleep 100"])
        }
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

    // Windows process-group killing is unreliable: child.kill() on cmd.exe does
    // not guarantee the subprocess tree (e.g. ping.exe) exits, so child.wait()
    // can block indefinitely. Skip this test on Windows.
    #[cfg(not(target_os = "windows"))]
    #[tokio::test]
    async fn spawn_managed_times_out_and_kills_child() {
        let (cmd, args_vec) = long_running_cmd();
        let args: Vec<&str> = args_vec.to_vec();
        let start = std::time::Instant::now();
        let tmp = std::env::temp_dir();

        let result = spawn_managed(cmd, &args, &tmp, Duration::from_millis(100), &[]).await;

        let elapsed = start.elapsed();
        assert!(
            matches!(result, Err(SpawnError::Timeout { .. })),
            "expected SpawnError::Timeout, got: {:?}",
            result.err()
        );
        // Should complete well within 200ms of the 100ms timeout (plus 2s kill wait,
        // but kill should be near-instant for sleep).  We allow up to 3 seconds total
        // to avoid flakiness on slow CI, while still catching obvious hangs.
        assert!(
            elapsed < Duration::from_secs(3),
            "timed out but took too long to return ({elapsed:?})"
        );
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

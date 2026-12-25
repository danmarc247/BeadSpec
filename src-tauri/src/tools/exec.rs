//! Runs one confirmed command and ends everything it started on cancel.

use std::ffi::OsStr;
use std::process::Stdio;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::Duration;

use tokio::io::{AsyncRead, AsyncReadExt, AsyncWriteExt};
use tokio::process::Command;
use tokio::sync::watch;

use crate::process::ProcessTree;
use crate::tool_privacy::WithoutStatistics;
use crate::wsl::{quote_posix, wsl_exec_argv};

use super::plan::ExecutablePlan;
use super::probe::{TargetEnvironment, ThisComputer, TARGET_PATH_SCRIPT};

/// GitNexus is a download of more than a gigabyte. The user can cancel sooner.
const ACTION_TIMEOUT: Duration = Duration::from_secs(30 * 60);
/// Longer than the three seconds that `TETHER_SCRIPT` gives a program to stop.
const REMOTE_STOP_GRACE: Duration = Duration::from_secs(8);
/// The end of the output is kept, because that is where errors are.
const OUTPUT_LIMIT: usize = 128 * 1024;

/// Runs `"$@"` in its own session and ends that session when stdin closes.
/// Killing only `ssh` or `wsl.exe` would leave the command running over there.
/// A session of its own also means no terminal, so nothing can wait for a password.
const TETHER_SCRIPT: &str = r#"
exec 3<&0
if command -v setsid >/dev/null 2>&1; then
  setsid "$@" </dev/null 3<&- &
else
  perl -MPOSIX -e 'POSIX::setsid(); exec { $ARGV[0] } @ARGV; exit 127' "$@" </dev/null 3<&- &
fi
job=$!
(
  trap 'kill "$reader"; exit 0' TERM
  cat <&3 >/dev/null &
  reader=$!
  wait "$reader"
  trap '' TERM
  kill -TERM "-$job"
  for second in 1 2 3; do
    kill -0 "-$job" || exit 0
    sleep 1
  done
  kill -KILL "-$job"
) </dev/null >/dev/null 2>&1 &
guard=$!
exec 3<&-
wait "$job"
status=$?
kill "$guard" 2>/dev/null
wait "$guard" 2>/dev/null
exit "$status"
"#;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExecEnd {
    Exited(Option<i32>),
    Cancelled,
    TimedOut,
}

#[derive(Debug, Clone)]
pub struct ExecOutcome {
    pub end: ExecEnd,
    pub output: String,
    pub truncated: bool,
}

static RUNNING: Mutex<Option<watch::Sender<bool>>> = Mutex::new(None);

fn running() -> MutexGuard<'static, Option<watch::Sender<bool>>> {
    RUNNING.lock().unwrap_or_else(|error| error.into_inner())
}

/// Held while a tool is being changed. Two package manager runs at once can
/// damage each other, and one cancel button must mean one command.
pub(super) struct ActionSlot {
    cancelled: watch::Receiver<bool>,
}

impl ActionSlot {
    pub(super) fn take() -> Result<Self, String> {
        let mut running = running();
        if running.is_some() {
            return Err("Another tool is still being changed. Wait until it has finished.".into());
        }
        let (sender, cancelled) = watch::channel(false);
        *running = Some(sender);
        Ok(Self { cancelled })
    }
}

impl Drop for ActionSlot {
    fn drop(&mut self) {
        *running() = None;
    }
}

pub fn is_running() -> bool {
    running().is_some()
}

/// Asks the running command to stop. Returns false when there is none.
pub fn cancel_running() -> bool {
    running()
        .as_ref()
        .is_some_and(|sender| sender.send(true).is_ok())
}

/// For closing the app: a detached installer must not outlive it.
pub async fn stop_running() {
    if !cancel_running() {
        return;
    }
    let deadline = tokio::time::Instant::now() + REMOTE_STOP_GRACE;
    while running().is_some() && tokio::time::Instant::now() < deadline {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

/// A program on this computer that carries out a plan.
struct Launch {
    program: String,
    args: Vec<String>,
    /// The folder to start in, when it matters.
    folder: Option<String>,
    /// Sent to stdin, which then stays open until the command must stop.
    tether: Option<String>,
}

pub(super) async fn execute_plan(
    target: &TargetEnvironment,
    here: &ThisComputer,
    plan: &ExecutablePlan,
    slot: &ActionSlot,
) -> Result<ExecOutcome, String> {
    let launch = launch(target, plan).await?;
    run(launch, &here.path(), slot, ACTION_TIMEOUT).await
}

/// Like `execute_plan`, but in the folder of the project itself.
pub(super) async fn execute_in_project(
    target: &TargetEnvironment,
    here: &ThisComputer,
    folder: &str,
    plan: &ExecutablePlan,
    slot: &ActionSlot,
) -> Result<ExecOutcome, String> {
    let mut launch = launch(target, plan).await?;
    match (target, &mut launch.tether) {
        (TargetEnvironment::Ssh(ssh), Some(tether)) => *tether = in_folder(&ssh.path, tether),
        (TargetEnvironment::Wsl(wsl), Some(tether)) => *tether = in_folder(&wsl.linux_path, tether),
        _ => launch.folder = Some(folder.to_owned()),
    }
    run(launch, &here.path(), slot, ACTION_TIMEOUT).await
}

fn in_folder(folder: &str, script: &str) -> String {
    format!("cd {} || exit 1\n{script}", quote_posix(folder))
}

async fn launch(target: &TargetEnvironment, plan: &ExecutablePlan) -> Result<Launch, String> {
    let (program, args) = match plan {
        ExecutablePlan::Unsupported { reason, .. } => return Err(reason.clone()),
        ExecutablePlan::Argv { program, args } => (program.clone(), args.clone()),
        ExecutablePlan::Bash { script } => {
            ("bash".to_owned(), vec!["-c".into(), (*script).to_owned()])
        }
    };
    Ok(match target {
        // Most of these are `.cmd` files, which Windows only starts through cmd.exe.
        TargetEnvironment::Local
            if cfg!(windows) && matches!(&*program, "npm" | "scoop" | "bun" | "pnpm" | "yarn") =>
        {
            Launch {
                program: "cmd.exe".into(),
                args: ["/C".into(), program].into_iter().chain(args).collect(),
                folder: None,
                tether: None,
            }
        }
        TargetEnvironment::Local => Launch {
            program,
            args,
            folder: None,
            tether: None,
        },
        TargetEnvironment::Wsl(wsl) => {
            if !cfg!(windows) {
                return Err("WSL needs Windows".into());
            }
            Launch {
                program: "wsl.exe".into(),
                args: wsl_exec_argv(&wsl.distro, "/bin/sh", &[])?,
                folder: None,
                tether: Some(tethered("wsl", &wsl.path_script().await, &program, &args)),
            }
        }
        TargetEnvironment::Ssh(ssh) => Launch {
            program: "ssh".into(),
            args: ssh.with_path("/")?.command_args(&["sh"])?,
            folder: None,
            tether: Some(tethered("ssh", "", &program, &args)),
        },
    })
}

/// The braces make the shell read the whole script before it starts.
fn tethered(kind: &str, path_script: &str, program: &str, args: &[String]) -> String {
    let command = std::iter::once(program)
        .chain(args.iter().map(String::as_str))
        .map(quote_posix)
        .collect::<Vec<_>>()
        .join(" ");
    format!("{{\n{path_script}set -- {kind} {command}\n{TARGET_PATH_SCRIPT}{TETHER_SCRIPT}}}\n")
}

/// One command of the catalogue. It is not a change of a tool, so it needs no slot.
pub(crate) struct ChosenCommand<'a> {
    /// The resolved program on this computer, or its name elsewhere.
    pub program: String,
    pub args: Vec<String>,
    pub folder: &'a str,
    pub env: &'a [(&'a str, &'a str)],
    /// Variables kept at the user's own value instead of `tool_privacy::OPT_OUT` (for `gc metrics`).
    pub keep_user_env: &'a [&'a str],
}

pub(crate) async fn run_chosen(
    target: &TargetEnvironment,
    here: &ThisComputer,
    chosen: ChosenCommand<'_>,
    cancelled: &watch::Receiver<bool>,
) -> Result<ExecOutcome, String> {
    let ChosenCommand {
        program,
        args,
        folder,
        env,
        keep_user_env,
    } = chosen;
    if matches!(target, TargetEnvironment::Local) {
        let launch = Launch {
            program,
            args,
            folder: Some(folder.to_owned()),
            tether: None,
        };
        return run_until(
            launch,
            &here.path(),
            env,
            keep_user_env,
            cancelled,
            ACTION_TIMEOUT,
        )
        .await;
    }
    let mut remote: Vec<String> = keep_user_env
        .iter()
        .flat_map(|name| ["-u".to_owned(), (*name).to_owned()])
        .collect();
    remote.extend(env.iter().map(|(key, value)| format!("{key}={value}")));
    remote.push(program);
    remote.extend(args);
    let plan = ExecutablePlan::Argv {
        program: "env".into(),
        args: remote,
    };
    let mut launch = launch(target, &plan).await?;
    launch.tether = launch.tether.map(|script| in_folder(folder, &script));
    run_until(launch, &here.path(), &[], &[], cancelled, ACTION_TIMEOUT).await
}

async fn run(
    launch: Launch,
    path: &OsStr,
    slot: &ActionSlot,
    limit: Duration,
) -> Result<ExecOutcome, String> {
    run_until(launch, path, &[], &[], &slot.cancelled, limit).await
}

async fn run_until(
    launch: Launch,
    path: &OsStr,
    env: &[(&str, &str)],
    keep_user_env: &[&str],
    cancelled: &watch::Receiver<bool>,
    limit: Duration,
) -> Result<ExecOutcome, String> {
    let ended = |end| ExecOutcome {
        end,
        output: String::new(),
        truncated: false,
    };
    if *cancelled.borrow() {
        return Ok(ended(ExecEnd::Cancelled));
    }
    let mut command = Command::new(&launch.program);
    command
        .args(&launch.args)
        .current_dir(
            launch
                .folder
                .as_ref()
                .map_or_else(std::env::temp_dir, Into::into),
        )
        .without_statistics()
        .env("PATH", path)
        .env("WSL_UTF8", "1")
        .envs(env.iter().copied())
        .keep_user_env(keep_user_env)
        .stdin(if launch.tether.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(unix)]
    // SAFETY: setsid is async-signal-safe and touches no memory. The new session
    // is also a new process group, which ProcessTree needs, and has no terminal,
    // so sudo fails instead of waiting for a password nobody sees.
    unsafe {
        command.pre_exec(|| {
            if libc::setsid() == -1 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }
    let (mut child, mut tree) = ProcessTree::spawn_in_own_group(&mut command)
        .map_err(|error| format!("Could not start {}: {error}", launch.program))?;

    let output = Arc::new(Mutex::new(Tail::default()));
    let readers = [
        child
            .stdout
            .take()
            .map(|pipe| tokio::spawn(collect(pipe, output.clone()))),
        child
            .stderr
            .take()
            .map(|pipe| tokio::spawn(collect(pipe, output.clone()))),
    ];
    let mut stdin = child.stdin.take();
    if let (Some(pipe), Some(script)) = (&mut stdin, &launch.tether) {
        // A failed write shows up as a failed command with its own message.
        let _ = pipe.write_all(script.as_bytes()).await;
        let _ = pipe.flush().await;
    }

    let mut cancelled = cancelled.clone();
    let stopped = tokio::select! {
        biased;
        status = child.wait() => {
            let status = status.map_err(|error| format!("Lost track of the command: {error}"))?;
            tree.finished();
            Ok(status.code())
        }
        _ = cancelled.wait_for(|cancelled| *cancelled) => Err(ExecEnd::Cancelled),
        () = tokio::time::sleep(limit) => Err(ExecEnd::TimedOut),
    };
    let end = match stopped {
        Ok(code) => ExecEnd::Exited(code),
        Err(end) => {
            // Closing stdin ends the command on the other side first.
            if stdin.take().is_some() {
                let _ = tokio::time::timeout(REMOTE_STOP_GRACE, child.wait()).await;
            }
            tree.stop(&mut child).await;
            end
        }
    };
    // A program left behind on purpose may hold the pipes open.
    for reader in readers.into_iter().flatten() {
        let _ = tokio::time::timeout(Duration::from_secs(2), reader).await;
    }
    let tail = output.lock().unwrap_or_else(|error| error.into_inner());
    Ok(ExecOutcome {
        end,
        output: clean_output(&String::from_utf8_lossy(&tail.bytes)),
        truncated: tail.truncated,
    })
}

#[derive(Default)]
struct Tail {
    bytes: Vec<u8>,
    truncated: bool,
}

impl Tail {
    fn push(&mut self, chunk: &[u8]) {
        self.bytes.extend_from_slice(chunk);
        if self.bytes.len() > OUTPUT_LIMIT {
            self.bytes.drain(..self.bytes.len() - OUTPUT_LIMIT);
            self.truncated = true;
        }
    }
}

async fn collect(mut pipe: impl AsyncRead + Unpin, tail: Arc<Mutex<Tail>>) {
    let mut chunk = [0; 8192];
    while let Ok(read @ 1..) = pipe.read(&mut chunk).await {
        tail.lock()
            .unwrap_or_else(|error| error.into_inner())
            .push(&chunk[..read]);
    }
}

/// Makes tool output safe to show and to copy into a bug report: no colour
/// codes, and no passwords or tokens from a private package registry.
pub(crate) fn clean_output(raw: &str) -> String {
    static ESCAPES: OnceLock<[regex::Regex; 2]> = OnceLock::new();
    static SECRETS: OnceLock<[regex::Regex; 3]> = OnceLock::new();
    let compile = |pattern: &str| regex::Regex::new(pattern).expect("fixed pattern");
    let escapes = ESCAPES.get_or_init(|| {
        [
            compile(r"\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]"),
            compile(r"[^\n]*\r([^\n])"),
        ]
    });
    let secrets = SECRETS.get_or_init(|| {
        [
            compile(r"(?i)([a-z][a-z0-9+.-]*://)[^\s/@]+@"),
            compile(r#"(?i)((?:_authtoken|_auth|_password|token|password|secret|api_?key)["']?\s*[=:]\s*["']?|\bbearer\s+|\bbasic\s+)[^\s"']{6,}"#),
            compile(r"\b(?:gh[pousr]_|github_pat_|npm_|glpat-|sk-|xox[a-z]-|xapp-)[A-Za-z0-9_-]{10,}"),
        ]
    });
    let text = raw.replace("\r\n", "\n");
    let text = escapes[0].replace_all(&text, "");
    // Progress lines overwrite themselves; keep what would be left on screen.
    let text = escapes[1].replace_all(&text, "$1");
    let text = secrets[0].replace_all(&text, "$1[hidden]@");
    let text = secrets[1].replace_all(&text, "$1[hidden]");
    let text = secrets[2].replace_all(&text, "[hidden]");
    text.chars()
        .filter(|c| matches!(c, '\n' | '\t') || !c.is_control())
        .collect::<String>()
        .trim()
        .to_owned()
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;

    /// The slot is shared by the whole app, so tests that use it take turns.
    pub(in crate::tools) static TURN: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

    #[tokio::test]
    async fn only_one_action_runs_at_a_time() {
        let _turn = TURN.lock().await;
        assert!(!cancel_running());
        let slot = ActionSlot::take().unwrap();
        assert!(ActionSlot::take().is_err());
        assert!(cancel_running() && *slot.cancelled.borrow());
        drop(slot);
        assert!(!*ActionSlot::take().unwrap().cancelled.borrow());
    }

    #[test]
    fn output_has_no_colours_or_secrets() {
        let raw = "\x1b[0;34m==>\x1b[0m Downloading\r\n10%\r50%\r100%\n\
            GET https://dev:hunter22@npm.example.com/x\n\
            //npm.example.com/:_authToken=abcdef123456\n\
            Authorization: Bearer abcdef.ghijkl\n\
            using ghp_abcdefghijklmnop1234\n\
            posting with xoxb-123456789012-abcdef and xapp-1-A0-123456789-abcdef\n";
        let clean = clean_output(raw);
        assert!(clean.starts_with("==> Downloading\n100%\nGET https://[hidden]@npm.example.com/x"));
        for secret in ["hunter22", "abcdef", "ghp_", "xoxb-", "xapp-"] {
            assert!(!clean.contains(secret), "{clean}");
        }
    }

    #[cfg(unix)]
    mod unix {
        use super::*;
        use std::path::Path;
        use std::time::Instant;

        fn path() -> std::ffi::OsString {
            std::env::var_os("PATH").unwrap()
        }

        fn alive(pid_file: &Path) -> bool {
            let pid = std::fs::read_to_string(pid_file).unwrap();
            // SAFETY: signal 0 only asks whether the process exists.
            let exists = unsafe { libc::kill(pid.trim().parse().unwrap(), 0) } == 0;
            // A killed orphan can stay a zombie until init collects it.
            let zombie = std::fs::read_to_string(format!("/proc/{}/stat", pid.trim()))
                .is_ok_and(|stat| stat.contains(") Z "));
            exists && !zombie
        }

        async fn gone(pid_file: &Path) -> bool {
            for _ in 0..100 {
                if !alive(pid_file) {
                    return true;
                }
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            false
        }

        /// A fake package manager with a worker, as npm and brew have.
        fn installer(pid_file: &Path) -> Vec<String> {
            let script =
                "sleep 60 & echo $! > \"$1.part\"; mv \"$1.part\" \"$1\"; echo working; wait";
            ["-c", script, "fake", pid_file.to_str().unwrap()]
                .map(str::to_owned)
                .to_vec()
        }

        fn launches(pid_file: &Path) -> [Launch; 2] {
            let args = installer(pid_file);
            [
                Launch {
                    program: "sh".into(),
                    args: args.clone(),
                    folder: None,
                    tether: None,
                },
                // What runs on an SSH host, without the connection.
                Launch {
                    program: "sh".into(),
                    args: vec![],
                    folder: None,
                    tether: Some(tethered("ssh", "", "sh", &args)),
                },
            ]
        }

        #[tokio::test]
        async fn cancel_ends_the_command_and_its_workers() {
            let _turn = TURN.lock().await;
            for index in 0..2 {
                let folder = tempfile::tempdir().unwrap();
                let pid_file = folder.path().join("pid");
                let launch = launches(&pid_file).into_iter().nth(index).unwrap();
                let slot = ActionSlot::take().unwrap();
                let cancel = async {
                    while !pid_file.exists() {
                        tokio::time::sleep(Duration::from_millis(20)).await;
                    }
                    assert!(alive(&pid_file));
                    assert!(cancel_running());
                };
                let started = Instant::now();
                let path = path();
                let (outcome, ()) =
                    tokio::join!(run(launch, &path, &slot, Duration::from_secs(50)), cancel);
                let outcome = outcome.unwrap();
                assert_eq!(outcome.end, ExecEnd::Cancelled);
                assert!(outcome.output.starts_with("working"));
                assert!(started.elapsed() < Duration::from_secs(20));
                assert!(gone(&pid_file).await, "worker survived in case {index}");
            }
        }

        #[tokio::test]
        async fn a_command_that_takes_too_long_is_ended() {
            let _turn = TURN.lock().await;
            let folder = tempfile::tempdir().unwrap();
            let pid_file = folder.path().join("pid");
            let [local, _] = launches(&pid_file);
            let slot = ActionSlot::take().unwrap();
            let outcome = run(local, &path(), &slot, Duration::from_secs(2))
                .await
                .unwrap();
            assert_eq!(outcome.end, ExecEnd::TimedOut);
            assert!(gone(&pid_file).await);
        }

        #[tokio::test]
        async fn arguments_and_exit_codes_pass_through_unchanged() {
            let _turn = TURN.lock().await;
            let slot = ActionSlot::take().unwrap();
            let nasty = "a b'c $(id) \"; *\\";
            let args = [
                "-c",
                "printf %s \"$1\"; echo problem >&2; exit 7",
                "x",
                nasty,
            ]
            .map(str::to_owned)
            .to_vec();
            for kind in ["ssh", "wsl"] {
                let launch = Launch {
                    program: "sh".into(),
                    args: vec![],
                    folder: None,
                    tether: Some(tethered(kind, "", "sh", &args)),
                };
                let outcome = run(launch, &path(), &slot, Duration::from_secs(20))
                    .await
                    .unwrap();
                assert_eq!(outcome.end, ExecEnd::Exited(Some(7)));
                assert!(outcome.output.contains(nasty), "{}", outcome.output);
                assert!(outcome.output.contains("problem"));
            }
        }

        #[tokio::test]
        async fn a_command_cannot_ask_for_a_password() {
            let _turn = TURN.lock().await;
            let slot = ActionSlot::take().unwrap();
            let launch = Launch {
                program: "sh".into(),
                args: vec!["-c".into(), "read answer </dev/tty".into()],
                folder: None,
                tether: None,
            };
            let outcome = run(launch, &path(), &slot, Duration::from_secs(20))
                .await
                .unwrap();
            assert!(matches!(outcome.end, ExecEnd::Exited(Some(code)) if code != 0));
        }

        #[tokio::test]
        async fn the_end_of_long_output_is_kept() {
            let _turn = TURN.lock().await;
            let slot = ActionSlot::take().unwrap();
            let script = "head -c 300000 /dev/zero | tr '\\0' x; echo; echo the real error";
            let launch = Launch {
                program: "sh".into(),
                args: vec!["-c".into(), script.into()],
                folder: None,
                tether: None,
            };
            let outcome = run(launch, &path(), &slot, Duration::from_secs(20))
                .await
                .unwrap();
            assert!(outcome.truncated);
            assert!(outcome.output.ends_with("the real error"));
        }
    }

    #[tokio::test]
    async fn an_unsupported_plan_starts_nothing() {
        let plan = ExecutablePlan::Unsupported {
            reason: "npm missing".into(),
            command: None,
        };
        let result = launch(&TargetEnvironment::Local, &plan).await;
        assert_eq!(result.err().unwrap(), "npm missing");
    }

    #[tokio::test]
    async fn an_ssh_plan_goes_to_the_shown_host_and_port() {
        let target = TargetEnvironment::resolve(Some("ssh://dev@box:2222/srv/x")).unwrap();
        let plan = ExecutablePlan::Argv {
            program: "npm".into(),
            args: vec!["install".into()],
        };
        let launch = launch(&target, &plan).await.unwrap();
        assert_eq!(launch.program, "ssh");
        let end = &launch.args[launch.args.len() - 5..];
        assert_eq!(
            end,
            [
                "-p",
                "2222",
                "--",
                "dev@box",
                &crate::ssh::remote_command("/", &["sh"]).unwrap()
            ]
        );
        assert!(launch
            .tether
            .unwrap()
            .contains("set -- ssh 'npm' 'install'\n"));
    }
}

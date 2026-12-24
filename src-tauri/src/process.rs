//! How BeadSpec+ starts command-line tools.

mod tree;
pub(crate) use tree::ProcessTree;

/// `CREATE_NO_WINDOW`
#[cfg(windows)]
const NO_WINDOW: u32 = 0x0800_0000;

/// Windows gives a console program its own console window when a windowed app starts it.
/// The window takes the focus, and for `bd serve` it stays open. Call this on every
/// command that may run on Windows; elsewhere it does nothing.
pub(crate) trait HideConsole {
    fn hide_console(&mut self) -> &mut Self;
}

impl HideConsole for std::process::Command {
    fn hide_console(&mut self) -> &mut Self {
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(self, NO_WINDOW);
        self
    }
}

impl HideConsole for tokio::process::Command {
    fn hide_console(&mut self) -> &mut Self {
        #[cfg(windows)]
        self.creation_flags(NO_WINDOW);
        self
    }
}

/// A shell script that runs `command` and ends it when the script's input closes. The system
/// closes that input also when BeadSpec+ is killed, which leaves no chance to stop anything.
pub(crate) fn tethered_script(command: &str) -> String {
    format!(
        "exec 3<&0; \
         {command} </dev/null 3<&- & p=$!; \
         ( trap 'kill \"$c\" 2>/dev/null || true; exit 0' TERM INT; cat <&3 >/dev/null & c=$!; wait \"$c\" 2>/dev/null || true; kill \"$p\" 2>/dev/null || true ) </dev/null >/dev/null 2>&1 & t=$!; \
         exec 3<&-; \
         wait \"$p\"; st=$?; \
         kill \"$t\" 2>/dev/null || true; \
         wait \"$t\" 2>/dev/null || true; \
         exit \"$st\""
    )
}

/// `args` as a command that ends after `limit`, for another computer or a WSL distribution.
/// Stopping `ssh` or `wsl.exe` here does not stop what they started there. The grace period
/// lets the caller report its own timeout first.
pub(crate) fn time_limited(args: &[&str], limit: std::time::Duration) -> Vec<String> {
    const GRACE_SECONDS: u64 = 2;
    // `timeout` also ends the programs that the command started. macOS has none.
    const SCRIPT: &str = "n=$1; shift; \
        if timeout -k 5 5 true 2>/dev/null; then exec timeout -k 5 \"$n\" \"$@\"; fi; \
        exec 3<&0; \"$@\" <&3 3<&- & p=$!; exec 3<&-; \
        ( c=; trap 'kill \"$c\"; exit 0' TERM; \
        sleep \"$n\" & c=$!; wait \"$c\"; kill \"$p\"; \
        sleep 5 & c=$!; wait \"$c\"; kill -9 \"$p\" ) </dev/null >/dev/null 2>&1 & t=$!; \
        wait \"$p\"; s=$?; kill \"$t\" 2>/dev/null; exit \"$s\"";
    let seconds = (limit.as_secs() + GRACE_SECONDS).to_string();
    ["sh", "-c", SCRIPT, "sh", &seconds]
        .iter()
        .chain(args)
        .map(|part| (*part).to_owned())
        .collect()
}

/// Ends one program when this value is dropped or BeadSpec+ ends in any way, even when killed.
/// Programs started by that one go on: `bd serve` starts a database server that the user's
/// own `bd` and other windows share.
#[cfg(windows)]
pub(crate) struct Leash {
    job: std::os::windows::io::OwnedHandle,
}

#[cfg(windows)]
impl Leash {
    pub(crate) fn on(child: &tokio::process::Child) -> std::io::Result<Self> {
        use windows_sys::Win32::System::JobObjects::{
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK,
        };
        Self::attach(
            child,
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK,
        )
    }

    fn attach(child: &tokio::process::Child, flags: u32) -> std::io::Result<Self> {
        use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
        use windows_sys::Win32::System::JobObjects::{
            AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
            SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        };
        let checked = |done: i32| match done {
            0 => Err(std::io::Error::last_os_error()),
            _ => Ok(()),
        };
        let process = child
            .raw_handle()
            .ok_or_else(|| std::io::Error::other("the program has already ended"))?;
        // SAFETY: both arguments may be null. The handle is not inherited by other programs.
        let job = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
        if job.is_null() {
            return Err(std::io::Error::last_os_error());
        }
        // SAFETY: the handle is valid and has no other owner.
        let job = unsafe { OwnedHandle::from_raw_handle(job) };
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = flags;
        // SAFETY: the handles are open, and `limits` has the type and size given.
        unsafe {
            checked(SetInformationJobObject(
                job.as_raw_handle(),
                JobObjectExtendedLimitInformation,
                std::ptr::from_ref(&limits).cast(),
                size_of_val(&limits) as u32,
            ))?;
            checked(AssignProcessToJobObject(job.as_raw_handle(), process))?;
        }
        Ok(Self { job })
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::{HideConsole, Leash};

    #[tokio::test]
    async fn a_leash_ends_the_program() {
        let mut child = tokio::process::Command::new("ping")
            .args(["-n", "60", "127.0.0.1"])
            .stdout(std::process::Stdio::null())
            .hide_console()
            .spawn()
            .unwrap();
        let leash = Leash::on(&child).unwrap();
        assert!(child.try_wait().unwrap().is_none());
        drop(leash);
        tokio::time::timeout(std::time::Duration::from_secs(5), child.wait())
            .await
            .expect("the program goes on")
            .unwrap();
    }

    /// Prints the handle of the console window that the program itself has; 0 for none.
    const PRINT_CONSOLE_WINDOW: &str = "$k = Add-Type -Name K -PassThru -MemberDefinition \
        '[DllImport(\"kernel32.dll\")] public static extern System.IntPtr GetConsoleWindow();'; \
        [Console]::Out.Write($k::GetConsoleWindow().ToInt64())";
    const ARGS: [&str; 4] = [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        PRINT_CONSOLE_WINDOW,
    ];

    #[tokio::test]
    async fn tools_get_no_console_window() {
        let std = std::process::Command::new("powershell")
            .args(ARGS)
            .hide_console()
            .output()
            .unwrap();
        let tokio = tokio::process::Command::new("powershell")
            .args(ARGS)
            .hide_console()
            .output()
            .await
            .unwrap();
        for output in [std, tokio] {
            assert_eq!(String::from_utf8_lossy(&output.stdout), "0", "{output:?}");
        }
    }
}

#[cfg(all(test, unix))]
mod time_limit_tests {
    use super::time_limited;
    use std::io::Write;
    use std::os::unix::fs::PermissionsExt;
    use std::process::{Command, Output, Stdio};
    use std::time::{Duration, Instant};

    /// Runs the command as the other computer would, with or without the program `timeout`.
    fn run(args: &[&str], limit: Duration, has_timeout: bool, input: &str) -> Output {
        let folder = tempfile::tempdir().unwrap();
        let mut path = std::env::var("PATH").unwrap();
        if !has_timeout {
            let fake = folder.path().join("timeout");
            std::fs::write(&fake, "#!/bin/sh\nexit 127\n").unwrap();
            std::fs::set_permissions(&fake, std::fs::Permissions::from_mode(0o755)).unwrap();
            path = format!("{}:{path}", folder.path().display());
        }
        let command = time_limited(args, limit);
        let mut child = Command::new(&command[0])
            .args(&command[1..])
            .env("PATH", path)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let mut stdin = child.stdin.take().unwrap();
        stdin.write_all(input.as_bytes()).unwrap();
        drop(stdin);
        child.wait_with_output().unwrap()
    }

    #[test]
    fn a_command_keeps_its_input_output_and_exit_code() {
        for has_timeout in [true, false] {
            let script = "cat; printf '%s' \"$1\"; echo problem >&2; exit 7";
            let args = ["sh", "-c", script, "sh", "it's $HOME; *\nend"];
            let start = Instant::now();
            let output = run(&args, Duration::from_secs(60), has_timeout, "input ");
            assert_eq!(output.status.code(), Some(7));
            let stdout = String::from_utf8(output.stdout).unwrap();
            assert_eq!(stdout, "input it's $HOME; *\nend");
            assert_eq!(output.stderr, b"problem\n");
            assert!(start.elapsed() < Duration::from_secs(30), "waited");

            let missing = run(
                &["no-such-program-x"],
                Duration::from_secs(60),
                has_timeout,
                "",
            );
            assert_eq!(missing.status.code(), Some(127));
        }
    }

    #[test]
    fn a_command_ends_after_its_time_also_when_nobody_waits_for_it() {
        for has_timeout in [true, false] {
            let start = Instant::now();
            let output = run(&["sleep", "300"], Duration::ZERO, has_timeout, "");
            assert!(!output.status.success());
            assert!(start.elapsed() < Duration::from_secs(60));
        }
    }
}

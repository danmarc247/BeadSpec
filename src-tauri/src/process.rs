//! How BeadSpec starts command-line tools.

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
/// closes that input also when BeadSpec is killed, which leaves no chance to stop anything.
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

/// Ends one program when this value is dropped or BeadSpec ends in any way, even when killed.
/// Programs started by that one go on: `bd serve` starts a database server that the user's
/// own `bd` and other windows share.
#[cfg(windows)]
pub(crate) struct Leash {
    _job: std::os::windows::io::OwnedHandle,
}

#[cfg(windows)]
impl Leash {
    pub(crate) fn on(child: &tokio::process::Child) -> std::io::Result<Self> {
        use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
        use windows_sys::Win32::System::JobObjects::{
            AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
            SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK,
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
        limits.BasicLimitInformation.LimitFlags =
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK;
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
        Ok(Self { _job: job })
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

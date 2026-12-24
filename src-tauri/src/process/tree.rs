//! A command and its descendants. On a normal exit, leave any background
//! services it started alone. On timeout or cancellation, end the whole tree.
use std::io;
use std::time::Duration;
use tokio::process::{Child, Command};

pub(crate) struct ProcessTree {
    #[cfg(unix)]
    group: Option<i32>,
    #[cfg(windows)]
    leash: Option<super::Leash>,
}

impl ProcessTree {
    pub(crate) fn spawn(command: &mut Command) -> io::Result<(Child, Self)> {
        #[cfg(unix)]
        command.process_group(0);
        Self::spawn_in_own_group(command)
    }

    /// The caller sets up a new process group on Unix, e.g. with setsid.
    pub(crate) fn spawn_in_own_group(command: &mut Command) -> io::Result<(Child, Self)> {
        // A .cmd wrapper can spawn its worker before we assign the job.
        #[cfg(windows)]
        command.creation_flags(
            super::NO_WINDOW | windows_sys::Win32::System::Threading::CREATE_SUSPENDED,
        );
        let child = command.kill_on_drop(true).spawn()?;
        let pid = child
            .id()
            .ok_or_else(|| io::Error::other("Missing process id"))?;
        #[cfg(unix)]
        let tree = Self {
            group: Some(i32::try_from(pid).map_err(io::Error::other)?),
        };
        #[cfg(windows)]
        let tree = {
            // No breakaway. Drop the job without terminating it on normal exit.
            let leash = super::Leash::attach(&child, 0)?;
            resume(pid)?;
            Self { leash: Some(leash) }
        };
        Ok((child, tree))
    }

    pub(crate) fn finished(&mut self) {
        #[cfg(unix)]
        {
            self.group = None;
        }
        #[cfg(windows)]
        {
            self.leash = None;
        }
    }

    /// GitNexus and installers get a chance to close their databases first.
    pub(crate) async fn stop(&mut self, child: &mut Child) {
        #[cfg(unix)]
        if let Some(group) = self.group {
            // SAFETY: this is the child's own group. kill touches no memory.
            unsafe { libc::kill(-group, libc::SIGTERM) };
            let _ = tokio::time::timeout(Duration::from_secs(3), child.wait()).await;
        }
        self.kill(child).await;
    }

    pub(crate) async fn kill(&mut self, child: &mut Child) {
        self.terminate();
        let _ = child.start_kill();
        let _ = tokio::time::timeout(Duration::from_secs(2), child.wait()).await;
    }

    fn terminate(&mut self) {
        #[cfg(unix)]
        if let Some(group) = self.group.take() {
            // SAFETY: this is the child's own group. kill touches no memory.
            unsafe { libc::kill(-group, libc::SIGKILL) };
        }
        #[cfg(windows)]
        if let Some(leash) = self.leash.take() {
            use std::os::windows::io::AsRawHandle;
            use windows_sys::Win32::System::JobObjects::TerminateJobObject;
            // SAFETY: the job stays open for this call and contains only this command.
            unsafe { TerminateJobObject(leash.job.as_raw_handle(), 1) };
        }
    }
}

impl Drop for ProcessTree {
    fn drop(&mut self) {
        self.terminate();
    }
}

/// Tokio exposes the process handle but not the initial thread handle.
/// A process created suspended has only its initial thread at this point.
#[cfg(windows)]
fn resume(pid: u32) -> io::Result<()> {
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use windows_sys::Win32::{
        Foundation::INVALID_HANDLE_VALUE,
        System::{
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, Thread32First, Thread32Next, TH32CS_SNAPTHREAD,
                THREADENTRY32,
            },
            Threading::{OpenThread, ResumeThread, THREAD_SUSPEND_RESUME},
        },
    };
    // SAFETY: handles are checked before taking ownership. The snapshot stays
    // open while enumerating, and entry is initialized with its required size.
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return Err(io::Error::last_os_error());
        }
        let snapshot = OwnedHandle::from_raw_handle(snapshot);
        let mut entry = THREADENTRY32 {
            dwSize: size_of::<THREADENTRY32>() as u32,
            ..Default::default()
        };
        let mut found = Thread32First(snapshot.as_raw_handle(), &mut entry);
        while found != 0 {
            if entry.th32OwnerProcessID == pid {
                let thread = OpenThread(THREAD_SUSPEND_RESUME, 0, entry.th32ThreadID);
                if thread.is_null() {
                    return Err(io::Error::last_os_error());
                }
                let thread = OwnedHandle::from_raw_handle(thread);
                if ResumeThread(thread.as_raw_handle()) == u32::MAX {
                    return Err(io::Error::last_os_error());
                }
                return Ok(());
            }
            found = Thread32Next(snapshot.as_raw_handle(), &mut entry);
        }
        Err(io::Error::last_os_error())
    }
}

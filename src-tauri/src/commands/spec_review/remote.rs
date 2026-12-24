//! A project folder in a WSL distribution or on an SSH host.
use std::fmt;
use std::time::Duration;

use crate::bd::runner::ManagedOutput;
use crate::ssh::SshWorkspace;
use crate::wsl::WslWorkspace;

const OUTPUT_LIMIT: usize = 32 * 1024 * 1024;

#[derive(Debug, Clone)]
pub(crate) enum RemoteFolder {
    Ssh(SshWorkspace),
    Wsl(WslWorkspace),
}

impl RemoteFolder {
    /// `None` for a folder of this computer.
    pub(crate) fn parse(project_path: &str) -> Result<Option<Self>, String> {
        if let Some(ssh) = SshWorkspace::parse(project_path)? {
            return Ok(Some(Self::Ssh(ssh)));
        }
        Ok(WslWorkspace::parse(project_path)?.map(Self::Wsl))
    }

    /// Another folder of the same computer.
    pub(crate) fn with_path(&self, path: &str) -> Result<Self, String> {
        Ok(match self {
            Self::Ssh(ssh) => Self::Ssh(ssh.with_path(path)?),
            Self::Wsl(wsl) => Self::Wsl(wsl.with_path(path)?),
        })
    }

    /// The folder as its own computer names it.
    pub(crate) fn path(&self) -> &str {
        match self {
            Self::Ssh(ssh) => &ssh.path,
            Self::Wsl(wsl) => &wsl.linux_path,
        }
    }

    /// The computer, to name it in a message.
    pub(crate) fn host(&self) -> String {
        match self {
            Self::Ssh(ssh) => ssh.host_label(),
            Self::Wsl(wsl) => format!("WSL ({})", wsl.distro),
        }
    }

    pub(crate) async fn run(
        &self,
        args: &[&str],
        timeout: Duration,
    ) -> Result<ManagedOutput, String> {
        match self {
            Self::Ssh(ssh) => ssh.run_with_timeout(args, timeout).await,
            Self::Wsl(wsl) => wsl.run_with_options(args, &[], timeout, OUTPUT_LIMIT).await,
        }
    }

    /// The output of a shell script. Its arguments follow as `$1` and so on.
    pub(crate) async fn script(&self, script: &str, args: &[&str]) -> Result<String, String> {
        let mut command = vec!["sh", "-c", script, "beadspec"];
        command.extend(args);
        match self {
            Self::Ssh(ssh) => ssh.text(&command).await,
            Self::Wsl(wsl) => wsl.text(&command).await,
        }
    }
}

/// Written like the address of a project.
impl fmt::Display for RemoteFolder {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Ssh(ssh) => ssh.fmt(f),
            Self::Wsl(wsl) => f.write_str(&wsl.to_unc_path()),
        }
    }
}

/// A host for tests: its commands run on this computer.
#[cfg(all(test, unix))]
pub(crate) use crate::ssh::test_host;

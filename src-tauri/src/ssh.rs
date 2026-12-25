//! Remote checkouts reached through the user's OpenSSH configuration.
use crate::bd::runner::{spawn_managed_full, ManagedOutput};
use crate::wsl::quote_posix;
use std::fmt;
use std::time::Duration;

#[derive(Clone, Debug)]
pub(crate) struct SshWorkspace {
    pub(crate) destination: String,
    port: Option<u16>,
    pub(crate) path: String,
}

impl SshWorkspace {
    pub(crate) fn parse(address: &str) -> Result<Option<Self>, String> {
        let Some(address) = address.strip_prefix("ssh://") else {
            return Ok(None);
        };
        let (authority, path) = address
            .split_once('/')
            .ok_or("Enter an SSH host and absolute path, such as ssh://my-host/srv/project")?;
        let (destination, port) = match authority.rsplit_once(':') {
            Some((destination, port)) => (
                destination,
                Some(
                    port.parse::<u16>()
                        .ok()
                        .filter(|port| *port > 0)
                        .ok_or("Invalid SSH port")?,
                ),
            ),
            None => (authority, None),
        };
        let valid_part = |part: &str| {
            !part.is_empty()
                && !part.starts_with('-')
                && part
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-' | b'_'))
        };
        let valid_destination = match destination.split_once('@') {
            Some((user, host)) => valid_part(user) && valid_part(host),
            None => valid_part(destination),
        };
        if !valid_destination {
            return Err("Invalid SSH host or user. Use an SSH config alias for IPv6 hosts.".into());
        }
        let mut workspace = Self {
            destination: destination.into(),
            port,
            path: String::new(),
        };
        workspace.path = normalize_path(&format!("/{path}"))?;
        Ok(Some(workspace))
    }

    /// The host as the user wrote it, without the port.
    pub(crate) fn destination(&self) -> &str {
        &self.destination
    }

    pub(crate) fn port(&self) -> Option<u16> {
        self.port
    }

    /// The host as the user wrote it, with the port that tells two hosts apart.
    pub(crate) fn host_label(&self) -> String {
        match self.port {
            Some(port) => format!("{}:{port}", self.destination),
            None => self.destination.clone(),
        }
    }

    /// What to type in a terminal to sign in. The parts were checked by `parse`, so a shell
    /// reads them as they are.
    pub(crate) fn terminal_command(&self) -> String {
        match self.port {
            Some(port) => format!("ssh -p {port} {}", self.destination),
            None => format!("ssh {}", self.destination),
        }
    }

    pub(crate) fn with_path(&self, path: &str) -> Result<Self, String> {
        Ok(Self {
            path: normalize_path(path)?,
            ..self.clone()
        })
    }

    pub(crate) async fn run(&self, args: &[&str]) -> Result<ManagedOutput, String> {
        self.run_with_timeout(args, Duration::from_secs(25)).await
    }

    pub(crate) async fn run_with_timeout(
        &self,
        args: &[&str],
        timeout: Duration,
    ) -> Result<ManagedOutput, String> {
        let output = self
            .run_limited(args, timeout, 32 * 1024 * 1024, None)
            .await?;
        if output.truncated {
            return Err("SSH command output exceeded 32 MiB".into());
        }
        Ok(output)
    }

    /// Like `run`, but keeps the first `limit` bytes of a longer output and marks it `truncated`.
    pub(crate) async fn run_truncating(
        &self,
        args: &[&str],
        limit: usize,
    ) -> Result<ManagedOutput, String> {
        self.run_limited(args, Duration::from_secs(25), limit, None)
            .await
    }

    /// Runs a shell script that is sent as input, so that its text is in no process list.
    pub(crate) async fn run_script(
        &self,
        script: &str,
        timeout: Duration,
        limit: usize,
    ) -> Result<ManagedOutput, String> {
        let output = self
            .run_limited(&["sh"], timeout, limit, Some(script.as_bytes()))
            .await?;
        if output.truncated {
            return Err("The answer from the SSH host was too long".into());
        }
        Ok(output)
    }

    /// Like `text`, for a command that reads `input` from its standard input.
    pub(crate) async fn text_with_input(
        &self,
        args: &[&str],
        input: Option<&str>,
        timeout: Duration,
    ) -> Result<String, String> {
        let output = self
            .run_limited(args, timeout, 32 * 1024 * 1024, input.map(str::as_bytes))
            .await?;
        if output.truncated {
            return Err("SSH command output exceeded 32 MiB".into());
        }
        text_of(output)
    }

    /// Like `run`, for a command that reads `input` from its standard input.
    pub(crate) async fn run_with_input(
        &self,
        args: &[&str],
        input: &str,
    ) -> Result<ManagedOutput, String> {
        let (timeout, limit) = (Duration::from_secs(25), 1024 * 1024);
        self.run_limited(args, timeout, limit, Some(input.as_bytes()))
            .await
    }

    async fn run_limited(
        &self,
        args: &[&str],
        timeout: Duration,
        limit: usize,
        input: Option<&[u8]>,
    ) -> Result<ManagedOutput, String> {
        // A browser refresh can request many artifacts at once. Stay below the
        // default OpenSSH limit for simultaneous unauthenticated connections.
        static CONNECTIONS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(8);
        let _slot = tokio::time::timeout(Duration::from_secs(30), CONNECTIONS.acquire())
            .await
            .map_err(|_| "Timed out waiting for an SSH connection slot")?
            .map_err(|_| "SSH connections are shutting down")?;
        let ssh_args = self.limited_command_args(args, timeout)?;
        let ssh_args: Vec<&str> = ssh_args.iter().map(String::as_str).collect();
        let cwd = std::env::temp_dir();
        #[cfg(all(test, unix))]
        if let Some(path) = test_host::search_path(self) {
            // The last argument is the command line for the shell of the host.
            let args = ["-c", ssh_args[ssh_args.len() - 1]];
            let env = [("PATH", path.as_str())];
            return spawn_managed_full("sh", &args, &cwd, timeout, &env, limit, input)
                .await
                .map_err(|error| error.to_string());
        }
        let output = spawn_managed_full("ssh", &ssh_args, &cwd, timeout, &[], limit, input)
            .await
            .map_err(|error| format!("SSH to {} failed: {error}", self.destination))?;
        if output.exit_code == Some(255) {
            return Err(format!(
                "SSH to {} failed: {}",
                self.destination,
                String::from_utf8_lossy(&output.stderr).trim()
            ));
        }
        Ok(output)
    }

    /// Like `command_args`, for a command that ends there after `timeout`.
    fn limited_command_args(
        &self,
        args: &[&str],
        timeout: Duration,
    ) -> Result<Vec<String>, String> {
        let limited = crate::process::time_limited(args, timeout);
        let limited: Vec<&str> = limited.iter().map(String::as_str).collect();
        self.command_args(&limited)
    }

    /// Arguments for `ssh` that run one command in this folder.
    pub(crate) fn command_args(&self, args: &[&str]) -> Result<Vec<String>, String> {
        let command = remote_command(&self.path, args)?;
        let port = self.port.map(|port| port.to_string());
        let mut ssh_args = vec![
            "-T",
            "-a",
            "-x",
            "-o",
            "BatchMode=yes",
            "-o",
            "StrictHostKeyChecking=yes",
            "-o",
            "ClearAllForwardings=yes",
            "-o",
            "RemoteCommand=none",
            "-o",
            "PermitLocalCommand=no",
            "-o",
            "ConnectTimeout=8",
        ];
        if let Some(port) = &port {
            ssh_args.extend(["-p", port]);
        }
        ssh_args.extend(["--", &self.destination, &command]);
        Ok(ssh_args.into_iter().map(str::to_owned).collect())
    }

    /// Arguments for `ssh` in a terminal, where it may ask for a password.
    pub(crate) fn terminal_args(&self, script: &str) -> Result<Vec<String>, String> {
        let mut args = [
            "-t",
            "-a",
            "-x",
            "-o",
            "RemoteCommand=none",
            "-o",
            "PermitLocalCommand=no",
        ]
        .map(str::to_owned)
        .to_vec();
        if let Some(port) = self.port {
            args.extend(["-p".into(), port.to_string()]);
        }
        let command = remote_command(&self.path, &["sh", "-c", script])?;
        args.extend(["--".into(), self.destination.clone(), command]);
        Ok(args)
    }

    pub(crate) async fn text(&self, args: &[&str]) -> Result<String, String> {
        text_of(self.run(args).await?)
    }

    /// Like `text`, for arguments that are too long for a command line on Windows.
    pub(crate) async fn text_of_script(
        &self,
        args: &[&str],
        timeout: Duration,
    ) -> Result<String, String> {
        let quoted: Vec<String> = args.iter().map(|arg| quote_posix(arg)).collect();
        let script = format!("exec {}\n", quoted.join(" "));
        text_of(self.run_script(&script, timeout, 32 * 1024 * 1024).await?)
    }
}

/// The output of a remote command, or what it said when it failed.
fn text_of(output: ManagedOutput) -> Result<String, String> {
    if output.exit_code != Some(0) {
        return Err(format!(
            "Remote command failed: {}\n{}",
            String::from_utf8_lossy(&output.stderr).trim(),
            String::from_utf8_lossy(&output.stdout).trim(),
        ));
    }
    String::from_utf8(output.stdout).map_err(|_| "Remote command returned invalid UTF-8".into())
}

impl fmt::Display for SshWorkspace {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "ssh://{}", self.destination)?;
        if let Some(port) = self.port {
            write!(f, ":{port}")?;
        }
        f.write_str(&self.path)
    }
}

fn normalize_path(path: &str) -> Result<String, String> {
    if !path.starts_with('/')
        || path.chars().any(char::is_control)
        || path.split('/').any(|part| matches!(part, "." | ".."))
    {
        return Err("Enter an absolute SSH path without dot segments or control characters".into());
    }
    Ok(format!(
        "/{}",
        path.split('/')
            .filter(|part| !part.is_empty())
            .collect::<Vec<_>>()
            .join("/")
    ))
}

/// Commands over SSH get a shorter `PATH` than a terminal there. These are the folders where
/// installers put tools without an administrator, and the same ones as in `tools::probe`. The
/// host's own `PATH` comes first. The outer shell can be fish or csh, so `sh` sets it.
const WITH_USER_FOLDERS: &str = r#"PATH="$PATH:$HOME/.bd/bin:$HOME/.local/bin:$HOME/go/bin:/home/linuxbrew/.linuxbrew/bin:/opt/homebrew/bin:/usr/local/bin"; export PATH; exec "$@""#;

pub(crate) fn remote_command(path: &str, args: &[&str]) -> Result<String, String> {
    if args.is_empty() || args.iter().any(|arg| arg.contains('\0')) {
        return Err("Invalid SSH command arguments".into());
    }
    let quote = |value: &str| format!("'{}'", value.replace('\'', "'\\''"));
    let arguments = args
        .iter()
        .map(|arg| quote(arg))
        .collect::<Vec<_>>()
        .join(" ");
    let switches = crate::tool_privacy::assignments()
        .collect::<Vec<_>>()
        .join(" ");
    Ok(format!(
        "cd {} && exec env {switches} sh -c {} sh {arguments}",
        quote(path),
        quote(WITH_USER_FOLDERS)
    ))
}

/// A host for tests. Its commands run on this computer, so that scripts for hosts run for real.
#[cfg(all(test, unix))]
pub(crate) mod test_host {
    use super::SshWorkspace;
    use std::path::{Path, PathBuf};
    use std::sync::Mutex;

    const NAME: &str = "this-computer";
    /// The port tells the hosts of different tests apart.
    static HOSTS: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

    /// The address of `folder` on a new host, where the programs in `bin` are found first.
    pub(crate) fn address(bin: &Path, folder: &Path) -> String {
        let mut hosts = HOSTS.lock().unwrap();
        hosts.push(bin.to_owned());
        format!("ssh://{NAME}:{}{}", hosts.len(), folder.display())
    }

    pub(super) fn search_path(host: &SshWorkspace) -> Option<String> {
        if host.destination != NAME {
            return None;
        }
        let bin = HOSTS.lock().unwrap()[usize::from(host.port?) - 1].clone();
        Some(format!(
            "{}:{}",
            bin.display(),
            std::env::var("PATH").unwrap_or_default()
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_normalizes_remote_address_without_touching_local_paths() {
        let target = SshWorkspace::parse("ssh://dev@work-city:2222/srv//feature repo/")
            .unwrap()
            .unwrap();
        assert_eq!(
            target.to_string(),
            "ssh://dev@work-city:2222/srv/feature repo"
        );
        assert_eq!(
            target.with_path("/").unwrap().to_string(),
            "ssh://dev@work-city:2222/"
        );
        assert!(SshWorkspace::parse("/workspaces/project")
            .unwrap()
            .is_none());
    }

    #[test]
    fn rejects_options_and_ambiguous_destinations() {
        for address in [
            "ssh://-F/tmp/project",
            "ssh://user@-host/project",
            "ssh://host:0/project",
            "ssh://host:65536/project",
            "ssh://user@host@extra/project",
            "ssh://host",
            "ssh://host/srv/../project",
            "ssh://host/srv/new\nline",
        ] {
            assert!(SshWorkspace::parse(address).is_err(), "{address}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_remote_command_ends_without_the_connection() {
        let temp = tempfile::tempdir().unwrap();
        let address = format!("ssh://host{}", temp.path().display());
        let target = SshWorkspace::parse(&address).unwrap().unwrap();
        let run = |args: &[&str]| {
            let args = target.limited_command_args(args, Duration::ZERO).unwrap();
            let command = args.last().unwrap();
            let output = std::process::Command::new("sh")
                .args(["-c", command])
                .output();
            output.unwrap()
        };
        assert_eq!(
            run(&["printf", "%s", "it's \"$HOME\""]).stdout,
            b"it's \"$HOME\""
        );
        let start = std::time::Instant::now();
        assert!(!run(&["sleep", "300"]).status.success());
        assert!(start.elapsed() < Duration::from_secs(60));
    }

    /// The install scripts of Beads and Node.js write to `~/.local/bin`, which SSH hosts have on
    /// `PATH` only in a terminal.
    #[cfg(unix)]
    #[test]
    fn a_remote_command_finds_tools_that_need_no_administrator() {
        let home = tempfile::tempdir().unwrap();
        let place = |name: &str, folder: &str| {
            let text = format!("#!/bin/sh\necho {folder}\n");
            crate::test_programs::write_program(&home.path().join(folder).join(name), text);
        };
        place("bd", ".local/bin");
        place("openspec", ".local/bin");
        place("openspec", "own");
        let run = |tool: &str| {
            let command = remote_command("/", &[tool]).unwrap();
            let own = home.path().join("own");
            let output = std::process::Command::new("/bin/sh")
                .args(["-c", &command])
                .env("HOME", home.path())
                .env("PATH", format!("{}:/usr/bin:/bin", own.display()))
                .output();
            String::from_utf8(output.unwrap().stdout).unwrap()
        };
        assert_eq!(run("bd"), ".local/bin\n");
        // A copy that the host finds itself stays the one that is used.
        assert_eq!(run("openspec"), "own\n");
    }

    #[cfg(unix)]
    #[test]
    fn remote_shell_preserves_literal_arguments() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().join("a space and ' quote");
        std::fs::create_dir(&dir).unwrap();
        let arg = "quote ' and $(false); *\nsecond line";
        let command = remote_command(dir.to_str().unwrap(), &["printf", "%s", arg]).unwrap();
        let output = std::process::Command::new("sh")
            .args(["-c", &command])
            .output()
            .unwrap();
        assert!(output.status.success());
        assert_eq!(output.stdout, arg.as_bytes());
    }
}

//! Runs the user's own `cass` where the project is: on this computer, in WSL or over SSH.
//!
//! Every call names a command. `cass` alone opens a window in the terminal and starts to read
//! all sessions.
use super::error::{CassError, CassErrorKind};
use crate::bd::runner::{spawn_managed_with_limit, SpawnError};
use crate::ssh::SshWorkspace;
use crate::wsl::WslWorkspace;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::time::Duration;

const MAX_OUTPUT: usize = 16 * 1024 * 1024;

/// CASS updates its index and looks for new versions while it answers, unless told not to.
const ENV: &[(&str, &str)] = &[
    ("CASS_AUTO_REFRESH", "0"),
    ("CASS_SKIP_UPDATE", "1"),
    ("CODING_AGENT_SEARCH_NO_UPDATE_PROMPT", "1"),
    ("NO_COLOR", "1"),
];

/// A command that comes over SSH has a shorter PATH than a terminal there.
const REMOTE_SCRIPT: &str = r#"PATH="$PATH:$HOME/.local/bin:/home/linuxbrew/.linuxbrew/bin:/opt/homebrew/bin:/usr/local/bin"; export PATH; exec "$@""#;

#[derive(Debug, Clone)]
enum Place {
    Local { program: PathBuf, folder: PathBuf },
    Wsl(WslWorkspace),
    Ssh(SshWorkspace),
}

/// The `cass` command for one project.
#[derive(Debug, Clone)]
pub(crate) struct Cass(Place);

pub(super) struct Output {
    pub stdout: String,
    pub stderr: String,
    pub code: Option<i32>,
}

impl Output {
    pub fn error(&self) -> CassError {
        CassError::from_cli(&self.stdout, &self.stderr, self.code)
    }
}

impl Cass {
    /// `settings_path` is the program from Settings. It is a path on this computer.
    pub(crate) fn for_project(project_path: &str, settings_path: &str) -> Result<Self, CassError> {
        if let Some(remote) = SshWorkspace::parse(project_path).map_err(CassError::other)? {
            return Ok(Self(Place::Ssh(remote)));
        }
        if let Some(wsl) = WslWorkspace::parse(project_path).map_err(CassError::other)? {
            return Ok(Self(Place::Wsl(wsl)));
        }
        let folder = PathBuf::from(project_path);
        // A missing folder would otherwise look like a missing program.
        if !folder.is_dir() {
            return Err(CassError::other("The project folder was not found."));
        }
        let path = std::env::var_os("PATH");
        let program = find_program(settings_path, path.as_deref(), crate::paths::home_dir())
            .ok_or_else(CassError::not_installed)?;
        Ok(Self(Place::Local { program, folder }))
    }

    /// The project folder as the computer names it that CASS runs on.
    pub(super) fn folder(&self) -> String {
        match &self.0 {
            Place::Local { folder, .. } => folder.to_string_lossy().into_owned(),
            Place::Wsl(wsl) => wsl.linux_path.clone(),
            Place::Ssh(remote) => remote.path.clone(),
        }
    }

    /// The computer with the index. All projects on it share one.
    pub(super) fn computer(&self) -> String {
        match &self.0 {
            Place::Local { program, .. } => format!("local:{}", program.display()),
            Place::Wsl(wsl) => format!("wsl:{}", wsl.distro),
            Place::Ssh(remote) => format!("ssh:{}", remote.host_label()),
        }
    }

    pub(super) async fn run(&self, args: &[&str], limit: Duration) -> Result<Output, CassError> {
        debug_assert!(!args.is_empty(), "`cass` alone must never run");
        let mut command = vec!["cass"];
        command.extend_from_slice(args);
        let output = match &self.0 {
            Place::Local { program, folder } => {
                let program = program.to_string_lossy();
                spawn_managed_with_limit(&program, args, folder, limit, ENV, MAX_OUTPUT)
                    .await
                    .map_err(|error| match error {
                        SpawnError::Timeout { .. } => timed_out(limit),
                        SpawnError::Io(error) if error.kind() == std::io::ErrorKind::NotFound => {
                            CassError::not_installed()
                        }
                        SpawnError::Io(error) => {
                            CassError::other(format!("CASS could not be started: {error}"))
                        }
                    })?
            }
            Place::Wsl(wsl) => wsl
                .run_with_options(&command, ENV, limit, MAX_OUTPUT)
                .await
                .map_err(|error| elsewhere(error, limit))?,
            Place::Ssh(remote) => {
                let command = remote_command(&command);
                let command: Vec<&str> = command.iter().map(String::as_str).collect();
                remote
                    .run_with_timeout(&command, limit)
                    .await
                    .map_err(|error| elsewhere(error, limit))?
            }
        };
        if output.exit_code == Some(127) && !matches!(self.0, Place::Local { .. }) {
            return Err(CassError::not_installed());
        }
        if output.truncated {
            return Err(CassError::other("CASS returned more than 16 MiB of data."));
        }
        Ok(Output {
            stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
            code: output.exit_code,
        })
    }
}

fn timed_out(limit: Duration) -> CassError {
    let time = match limit.as_secs() {
        secs if secs >= 120 => format!("{} minutes", secs / 60),
        secs => format!("{secs} seconds"),
    };
    CassError::new(
        CassErrorKind::Timeout,
        format!("CASS did not finish within {time}."),
    )
}

/// The text of a timeout can end with what CASS printed, so it is replaced.
fn elsewhere(error: String, limit: Duration) -> CassError {
    if error.to_ascii_lowercase().contains("timed out") {
        timed_out(limit)
    } else {
        CassError::other(error)
    }
}

fn remote_command(command: &[&str]) -> Vec<String> {
    let settings = ENV.iter().map(|(name, value)| format!("{name}={value}"));
    std::iter::once("env".to_owned())
        .chain(settings)
        .chain(["sh", "-c", REMOTE_SCRIPT, "sh"].map(str::to_owned))
        .chain(command.iter().map(|part| (*part).to_owned()))
        .collect()
}

/// The path from Settings, then PATH, then the folders of the documented installers.
fn find_program(
    settings_path: &str,
    path: Option<&OsStr>,
    home: Option<PathBuf>,
) -> Option<PathBuf> {
    let configured = Path::new(settings_path.trim());
    if configured.is_file() {
        return Some(configured.to_path_buf());
    }
    let name = if cfg!(windows) { "cass.exe" } else { "cass" };
    let own = home.into_iter().flat_map(|home| {
        let folders: &[&str] = if cfg!(windows) {
            &["scoop/shims", ".local/bin"]
        } else {
            &[".local/bin"]
        };
        folders.iter().map(move |folder| home.join(folder))
    });
    let shared: &[&str] = if cfg!(windows) {
        &[]
    } else {
        &[
            "/opt/homebrew/bin",
            "/usr/local/bin",
            "/home/linuxbrew/.linuxbrew/bin",
        ]
    };
    path.into_iter()
        .flat_map(std::env::split_paths)
        .chain(own)
        .chain(shared.iter().map(PathBuf::from))
        .map(|folder| folder.join(name))
        .find(|program| program.is_file())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn projects_run_where_they_are() {
        let wsl = Cass::for_project(r"\\wsl.localhost\Ubuntu\home\dev\harbor", "").unwrap();
        assert_eq!(wsl.folder(), "/home/dev/harbor");
        assert_eq!(wsl.computer(), "wsl:Ubuntu");
        let ssh = Cass::for_project("ssh://dev-box/srv/harbor", "").unwrap();
        assert_eq!(ssh.folder(), "/srv/harbor");
        assert_eq!(ssh.computer(), "ssh:dev-box");
        let missing = Cass::for_project("/no/such/folder", "").unwrap_err();
        assert_eq!(missing.kind, CassErrorKind::Other);
    }

    #[test]
    fn the_program_comes_from_settings_then_path_then_the_home_folder() {
        let dir = tempfile::tempdir().unwrap();
        let name = if cfg!(windows) { "cass.exe" } else { "cass" };
        let program = |folder: &str, name: &str| {
            let folder = dir.path().join(folder);
            std::fs::create_dir_all(&folder).unwrap();
            let program = folder.join(name);
            std::fs::write(&program, "").unwrap();
            program
        };
        let home = Some(dir.path().join("home"));
        let in_home = program("home/.local/bin", name);
        assert_eq!(find_program("", None, home.clone()), Some(in_home));
        let on_path = program("bin", name);
        let path = dir.path().join("bin");
        let path = Some(path.as_os_str());
        assert_eq!(find_program("", path, home.clone()), Some(on_path.clone()));
        let own = program("own", "my-cass");
        let entered = format!(" {} ", own.display());
        assert_eq!(find_program(&entered, path, home.clone()), Some(own));
        assert_eq!(find_program("/missing/cass", path, home), Some(on_path));
    }

    #[test]
    fn a_timeout_elsewhere_does_not_repeat_what_cass_printed() {
        for raw in [
            "SSH to dev-box failed: ssh timed out. It gave no answer within 25 seconds. a private line",
            "WSL command in Ubuntu failed: wsl timed out. It gave no answer within 25 seconds. secret",
            "SSH to dev-box failed: Process timed out after 25000ms: ssh — a private line",
        ] {
            let error = elsewhere(raw.into(), Duration::from_secs(25));
            assert_eq!(error.kind, CassErrorKind::Timeout, "{raw}");
            assert_eq!(error.message, "CASS did not finish within 25 seconds.");
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_remote_call_finds_the_usual_folders_and_keeps_the_words_apart() {
        let home = tempfile::tempdir().unwrap();
        let bin = home.path().join(".local/bin");
        std::fs::create_dir_all(&bin).unwrap();
        let program = bin.join("cass");
        std::fs::write(&program, "#!/bin/sh\necho \"$CASS_AUTO_REFRESH|$2|$3\"\n").unwrap();
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        let command = remote_command(&["cass", "search", "it's $HOME; ls", "--robot"]);
        let command: Vec<&str> = command.iter().map(String::as_str).collect();
        let script = crate::ssh::remote_command("/", &command).unwrap();
        let output = std::process::Command::new("sh")
            .args(["-c", &script])
            .env("HOME", home.path())
            .env("PATH", "/usr/bin:/bin")
            .output()
            .unwrap();
        assert_eq!(
            String::from_utf8_lossy(&output.stdout),
            "0|it's $HOME; ls|--robot\n"
        );
    }
}

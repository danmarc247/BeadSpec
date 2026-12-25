//! Runs git and gh where the project lives: on this computer, in WSL or over SSH.
use super::{TraceError, TraceErrorKind};
use crate::bd::runner::{spawn_managed_with_limit, ManagedOutput, SpawnError};
use crate::ssh::SshWorkspace;
use crate::wsl::WslWorkspace;
use std::path::PathBuf;
use std::time::Duration;

const TIMEOUT: Duration = Duration::from_secs(25);

/// Settings that keep output the same whatever the user or project configured, and that
/// keep git from starting anything: monitors, signature checks, textconv, diff tools.
const GIT_SETTINGS: &[&str] = &[
    "--no-pager",
    "-c",
    "core.quotepath=off",
    "-c",
    "core.fsmonitor=false",
    "-c",
    "log.showSignature=false",
    "-c",
    "log.showRoot=true",
    "-c",
    "log.diffMerges=separate",
    "-c",
    "color.ui=false",
    "-c",
    "diff.relative=false",
    "-c",
    "diff.noprefix=false",
    "-c",
    "diff.mnemonicPrefix=false",
];

/// A partial clone fetches missing objects while a diff runs, with whatever transport and
/// credential helper the project configured. The last two switch that off.
const GIT_ENV: &[(&str, &str)] = &[
    ("LC_ALL", "C"),
    ("GIT_OPTIONAL_LOCKS", "0"),
    ("GIT_TERMINAL_PROMPT", "0"),
    ("GIT_NO_LAZY_FETCH", "1"),
    ("GIT_ALLOW_PROTOCOL", "none"),
];

const GH_ENV: &[(&str, &str)] = &[
    ("GH_PROMPT_DISABLED", "1"),
    ("GH_NO_UPDATE_NOTIFIER", "1"),
    ("GH_NO_EXTENSION_UPDATE_NOTIFIER", "1"),
    ("NO_COLOR", "1"),
];

enum Place {
    Local(PathBuf),
    Wsl(WslWorkspace),
    Ssh(SshWorkspace),
}

/// The command with its variables, for a computer that does not get ours.
fn with_environment(env: &[(&str, &str)], command: &[&str]) -> Vec<String> {
    let settings = env.iter().map(|(name, value)| format!("{name}={value}"));
    std::iter::once("env".to_owned())
        .chain(settings)
        .chain(command.iter().map(|part| (*part).to_owned()))
        .collect()
}

pub(super) enum ToolError {
    Missing,
    TimedOut,
    Failed(String),
}

pub(crate) struct Output {
    pub stdout: Vec<u8>,
    pub stderr: String,
    pub code: Option<i32>,
    pub truncated: bool,
}

impl Output {
    pub fn text(&self) -> std::borrow::Cow<'_, str> {
        String::from_utf8_lossy(&self.stdout)
    }
}

/// Like the lossy text, but each byte that is not UTF-8 becomes `\xE9`, so that a file name
/// with such bytes can be shown and found again.
pub(super) fn readable(bytes: &[u8]) -> String {
    let mut text = String::with_capacity(bytes.len());
    for chunk in bytes.utf8_chunks() {
        text.push_str(chunk.valid());
        for byte in chunk.invalid() {
            text.push_str(&format!("\\x{byte:02X}"));
        }
    }
    text
}

pub(crate) struct Workspace {
    place: Place,
    git: String,
    gh: String,
    ssh: String,
}

impl Workspace {
    pub fn open(project_path: &str) -> Result<Self, TraceError> {
        let invalid = |error: String| TraceError::invalid("project folder").with_detail(&error);
        let place = if let Some(remote) = SshWorkspace::parse(project_path).map_err(invalid)? {
            Place::Ssh(remote)
        } else if let Some(wsl) = WslWorkspace::parse(project_path).map_err(invalid)? {
            Place::Wsl(wsl)
        } else {
            let folder = PathBuf::from(project_path);
            // A missing folder would otherwise look like a missing program.
            if !folder.is_dir() {
                return Err(TraceError::new(
                    TraceErrorKind::NotARepository,
                    "The project folder was not found.",
                ));
            }
            Place::Local(folder)
        };
        Ok(Self {
            place,
            git: "git".into(),
            gh: "gh".into(),
            ssh: "ssh".into(),
        })
    }

    #[cfg(all(test, unix))]
    pub fn with_tools(mut self, git: &str, gh: &str) -> Self {
        self.git = git.into();
        self.gh = gh.into();
        self
    }

    #[cfg(all(test, unix))]
    pub fn with_ssh(mut self, ssh: &str) -> Self {
        self.ssh = ssh.into();
        self
    }

    async fn run(
        &self,
        program: &str,
        args: &[&str],
        env: &[(&str, &str)],
        limit: usize,
    ) -> Result<Output, ToolError> {
        let mut command = vec![program];
        command.extend_from_slice(args);
        let output: ManagedOutput = match &self.place {
            Place::Local(folder) => {
                spawn_managed_with_limit(program, args, folder, TIMEOUT, env, limit)
                    .await
                    .map_err(|error| match error {
                        SpawnError::Io(error) if error.kind() == std::io::ErrorKind::NotFound => {
                            ToolError::Missing
                        }
                        SpawnError::Timeout { .. } => ToolError::TimedOut,
                        error => ToolError::Failed(error.to_string()),
                    })?
            }
            Place::Wsl(wsl) => wsl
                .run_truncating(&command, env, TIMEOUT, limit)
                .await
                .map_err(remote_error)?,
            Place::Ssh(remote) => {
                let command = with_environment(env, &command);
                let command: Vec<&str> = command.iter().map(String::as_str).collect();
                remote
                    .run_truncating(&command, limit)
                    .await
                    .map_err(remote_error)?
            }
        };
        if output.exit_code == Some(127) && !matches!(self.place, Place::Local(_)) {
            return Err(ToolError::Missing);
        }
        Ok(Output {
            stdout: output.stdout,
            stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
            code: output.exit_code,
            truncated: output.truncated,
        })
    }

    /// The folder of the project as the programs in it see it.
    pub fn folder(&self) -> String {
        match &self.place {
            Place::Local(folder) => folder.to_string_lossy().into_owned(),
            Place::Wsl(wsl) => wsl.linux_path.clone(),
            Place::Ssh(remote) => remote.path.clone(),
        }
    }

    /// Run a reading git command. Fails unless git succeeded.
    pub(super) async fn git(&self, args: &[&str], limit: usize) -> Result<Output, TraceError> {
        self.git_ending_with(&[0], args, limit).await
    }

    /// `git grep`, which ends with 1 when it finds nothing.
    pub(crate) async fn git_search(
        &self,
        args: &[&str],
        limit: usize,
    ) -> Result<Output, TraceError> {
        self.git_ending_with(&[0, 1], args, limit).await
    }

    async fn git_ending_with(
        &self,
        good: &[i32],
        args: &[&str],
        limit: usize,
    ) -> Result<Output, TraceError> {
        let mut full = GIT_SETTINGS.to_vec();
        full.extend_from_slice(args);
        let output =
            self.run(&self.git, &full, GIT_ENV, limit)
                .await
                .map_err(|error| match error {
                    ToolError::Missing => TraceError::new(
                        TraceErrorKind::GitMissing,
                        "git was not found where this project is.",
                    ),
                    ToolError::TimedOut => TraceError::new(
                        TraceErrorKind::Failed,
                        "git did not answer in time. Try again.",
                    ),
                    ToolError::Failed(detail) => {
                        TraceError::new(TraceErrorKind::Failed, "git could not be started.")
                            .with_detail(&detail)
                    }
                })?;
        if output.code.is_some_and(|code| good.contains(&code)) {
            return Ok(output);
        }
        let (kind, message) = if output.stderr.contains("not a git repository") {
            (
                TraceErrorKind::NotARepository,
                "This project is not in a git repository.",
            )
        } else if output.stderr.contains("dubious ownership") {
            (
                TraceErrorKind::UntrustedRepository,
                "git does not read this repository, because another user owns its folder.",
            )
        } else {
            (TraceErrorKind::Failed, "git could not read the history.")
        };
        Err(TraceError::new(kind, message).with_detail(&output.stderr))
    }

    /// The host that `alias` stands for in the user's SSH configuration, where the project is.
    /// This only reads the configuration and connects to nothing.
    pub(super) async fn ssh_host(&self, alias: &str) -> Option<String> {
        let output = self
            .run(&self.ssh, &["-G", "--", alias], &[], 256 * 1024)
            .await
            .ok()
            .filter(|output| output.code == Some(0))?;
        let text = output.text();
        let host = text.lines().find_map(|line| line.strip_prefix("hostname "));
        host.map(|host| host.trim().to_owned())
    }

    pub(super) async fn gh(&self, args: &[&str], limit: usize) -> Result<Output, ToolError> {
        self.run(&self.gh, args, GH_ENV, limit).await
    }
}

/// The folder of the project below the root of its repository, such as `apps/web/`. Empty when
/// they are the same.
pub(crate) async fn folder_in_repository(workspace: &Workspace) -> Option<String> {
    let args = ["rev-parse", "--show-prefix"];
    let output = workspace.git(&args, 64 * 1024).await.ok()?;
    Some(output.text().trim_end_matches(['\r', '\n']).to_owned())
}

fn remote_error(error: String) -> ToolError {
    if error.contains("timed out") {
        ToolError::TimedOut
    } else {
        ToolError::Failed(error)
    }
}

#[cfg(all(test, unix))]
/// What SSH hands to the shell of the other computer for a git command in `folder`.
pub(super) fn remote_git(folder: &str, args: &[&str]) -> Result<String, String> {
    let command: Vec<&str> = ["git"]
        .iter()
        .chain(GIT_SETTINGS)
        .chain(args)
        .copied()
        .collect();
    let command = with_environment(GIT_ENV, &command);
    let command: Vec<&str> = command.iter().map(String::as_str).collect();
    crate::ssh::remote_command(folder, &command)
}

//! Which OpenSpec runs for a project: the program on this computer, or the one that is installed
//! in the WSL distribution or on the SSH host of the project.
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use serde_json::Value;

use crate::bd::runner::{lacks_node, spawn_managed_with_limit, ManagedOutput, SpawnError};
use crate::commands::spec_review::remote::RemoteFolder;
use crate::settings::AppSettings;
use crate::ssh::SshWorkspace;

const NOT_FOUND: &str = "The OpenSpec command was not found. Install it in Settings, under Tools & Updates, or set its path there, under Binary Paths.";
const OUTPUT_LIMIT: usize = 64 * 1024 * 1024;
const TIME_LIMIT: Duration = Duration::from_secs(120);

/// OpenSpec can report its use to its makers. When BeadSpec+ runs it, it reports nothing.
pub(crate) const OPENSPEC_ENVIRONMENT: [(&str, &str); 3] = [
    ("NO_COLOR", "1"),
    ("DO_NOT_TRACK", "1"),
    ("GIT_TERMINAL_PROMPT", "0"),
];

/// The same command for another computer or for WSL.
pub(crate) fn remote_openspec<'a>(args: &[&'a str]) -> Vec<&'a str> {
    [
        &[
            "env",
            "NO_COLOR=1",
            "DO_NOT_TRACK=1",
            "GIT_TERMINAL_PROMPT=0",
            "openspec",
        ],
        args,
    ]
    .concat()
}

/// The path from Settings, or the first `openspec` on PATH. npm installs a `.cmd` file on
/// Windows, which the operating system does not find by its bare name.
pub(crate) fn find_openspec(configured: &str) -> Option<PathBuf> {
    let configured = configured.trim();
    if !configured.is_empty() {
        return Some(configured.into()).filter(|path: &PathBuf| path.is_file());
    }
    let names: &[&str] = if cfg!(windows) {
        &["openspec.exe", "openspec.cmd", "openspec.bat"]
    } else {
        &["openspec"]
    };
    std::env::split_paths(&std::env::var_os("PATH")?)
        .flat_map(|dir| names.iter().map(move |name| dir.join(name)))
        .find(|path| path.is_file())
}

/// Reads the first of `$2`, `$3`… that exists. It must be a file without links, of at most `$1` bytes.
const SSH_READ: &str = r#"
most=$1; shift
for file; do [ ! -e "$file" ] && [ ! -L "$file" ] || break; done
dir=${file%/*}
[ -f "$file" ] && [ ! -L "$file" ] && [ "$(cd "$dir" && pwd -P)" = "$(pwd -P)/$dir" ] &&
    [ "$(wc -c < "$file")" -le "$most" ] ||
    { printf 'Choose a regular file of at most %s KiB without links.\n' $((most / 1024)) >&2; exit 1; }
printf '%s\000' "$file"
exec cat "$file"
"#;

/// The first of these files of an SSH project that exists, and its text.
pub(super) async fn read_there(
    ssh: &SshWorkspace,
    files: &[&str],
    most: usize,
) -> Result<(String, String), String> {
    let most = most.to_string();
    let mut args = vec!["sh", "-c", SSH_READ, "beadspec", &most];
    args.extend(files);
    let output = ssh.text(&args).await?;
    let (file, text) = output.split_once('\0').ok_or("The file is incomplete")?;
    Ok((file.into(), text.into()))
}

/// Where to run OpenSpec for a project.
#[derive(Debug, Clone)]
pub(crate) enum OpenSpec {
    Local { program: PathBuf, dir: PathBuf },
    Remote(RemoteFolder),
}

/// Windows opens the files of a WSL distribution like its own, through a network path.
pub(crate) enum ProjectFiles<'a> {
    Here(PathBuf),
    There(&'a SshWorkspace),
}

impl OpenSpec {
    /// `configured` is the path from Settings. It names a program on this computer.
    pub(crate) fn at(project_path: &str, configured: &str) -> Result<Self, String> {
        if let Some(remote) = RemoteFolder::parse(project_path)? {
            return Ok(Self::Remote(remote));
        }
        Ok(Self::Local {
            program: find_openspec(configured).ok_or(NOT_FOUND)?,
            dir: project_path.into(),
        })
    }

    pub(crate) fn new(project_path: &str, settings: &Mutex<AppSettings>) -> Result<Self, String> {
        let configured = settings
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .binary_paths
            .openspec
            .clone();
        Self::at(project_path, &configured)
    }

    /// How BeadSpec+ reads the files of the project.
    pub(crate) fn files(&self) -> ProjectFiles<'_> {
        match self {
            Self::Local { dir, .. } => ProjectFiles::Here(dir.clone()),
            Self::Remote(RemoteFolder::Wsl(wsl)) => ProjectFiles::Here(wsl.to_unc_path().into()),
            Self::Remote(RemoteFolder::Ssh(ssh)) => ProjectFiles::There(ssh),
        }
    }

    /// Names the program and the folder, for the confirmation of a command.
    pub(crate) fn place(&self) -> String {
        match self {
            Self::Local { program, dir } => format!("{} {}", program.display(), dir.display()),
            Self::Remote(remote) => remote.to_string(),
        }
    }

    /// Runs the command in the project folder. It may print a result and still fail.
    pub(crate) async fn output(&self, args: &[&str]) -> Result<ManagedOutput, String> {
        let output = match self {
            Self::Local { program, dir } => spawn_managed_with_limit(
                &program.to_string_lossy(),
                args,
                dir,
                TIME_LIMIT,
                &OPENSPEC_ENVIRONMENT,
                OUTPUT_LIMIT,
            )
            .await
            .map_err(|error| match error {
                SpawnError::Timeout { .. } => "OpenSpec did not answer within two minutes".into(),
                SpawnError::Io(error) => format!("OpenSpec could not start: {error}"),
            })?,
            Self::Remote(remote) => remote.run(&remote_openspec(args), TIME_LIMIT).await?,
        };
        if output.truncated {
            return Err("OpenSpec returned more than 64 MB".into());
        }
        let error = String::from_utf8_lossy(&output.stderr);
        if lacks_node(&error) {
            return Err("OpenSpec needs Node.js, which was not found on your PATH".into());
        }
        if output.exit_code == Some(127) {
            return Err(match self {
                Self::Local { .. } => format!("{NOT_FOUND} {}", error.trim()),
                Self::Remote(remote) => format!(
                    "The OpenSpec command was not found on {}. Install it there. {}",
                    remote.host(),
                    error.trim()
                ),
            });
        }
        Ok(output)
    }

    /// The JSON a command prints. A command may print JSON and still fail, for example
    /// when validation finds errors, so callers look at the content.
    pub(crate) async fn json(&self, args: &[&str]) -> Result<Value, String> {
        Ok(self.json_and_messages(args).await?.0)
    }

    /// The same with what the command prints beside the JSON, such as warnings.
    pub(crate) async fn json_and_messages(&self, args: &[&str]) -> Result<(Value, String), String> {
        let output = self.output(args).await?;
        let messages = String::from_utf8_lossy(&output.stderr).into_owned();
        match serde_json::from_slice(&output.stdout) {
            Ok(value) => Ok((value, messages)),
            Err(_) => Err(format!(
                "OpenSpec did not return a result. {}",
                messages.trim()
            )),
        }
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::commands::spec_review::remote::test_host;
    use crate::test_programs::write_program;

    #[test]
    fn a_project_elsewhere_uses_the_program_there() {
        for (address, host) in [
            (r"\\wsl.localhost\Ubuntu\srv\app", "WSL (Ubuntu)"),
            ("ssh://dev@box/srv/app", "dev@box"),
        ] {
            // The configured path belongs to this computer and does not matter there.
            let OpenSpec::Remote(remote) = OpenSpec::at(address, "/not/here/openspec").unwrap()
            else {
                panic!("{address}")
            };
            assert_eq!(remote.host(), host);
        }
        assert!(OpenSpec::at("/srv/app", "/not/here/openspec").is_err());
        let wsl = OpenSpec::at("wsl://Ubuntu/srv/app", "").unwrap();
        assert!(matches!(wsl.files(), ProjectFiles::Here(dir)
            if dir == std::path::Path::new(r"\\wsl.localhost\Ubuntu\srv\app")));
        let ssh = OpenSpec::at("ssh://box/srv/app", "").unwrap();
        assert!(matches!(ssh.files(), ProjectFiles::There(_)));
    }

    #[tokio::test]
    async fn a_command_runs_in_the_folder_on_the_host() {
        let folder = tempfile::tempdir().unwrap();
        let project = folder.path().join("it's a project");
        std::fs::create_dir(&project).unwrap();
        let bin = folder.path().join("bin");
        write_program(
            &bin.join("openspec"),
            "#!/bin/sh\nprintf '{\"folder\":\"%s\",\"args\":\"%s\",\"color\":\"%s\"}' \"$PWD\" \"$*\" \"$NO_COLOR\"\n",
        );
        let address = test_host::address(&bin, &project);
        let openspec = OpenSpec::at(&address, "").unwrap();
        let said = openspec.json(&["list", "--json"]).await.unwrap();
        assert_eq!(said["args"], "list --json");
        assert_eq!(said["color"], "1");
        assert!(said["folder"].as_str().unwrap().ends_with("it's a project"));

        write_program(&bin.join("openspec"), "#!/bin/sh\nexit 127\n");
        let error = openspec.json(&["list"]).await.unwrap_err();
        assert!(error.contains("not found on"), "{error}");
    }
}

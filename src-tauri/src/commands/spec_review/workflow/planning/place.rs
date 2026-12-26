//! The files of a project on this computer, in WSL or on an SSH host.
use std::path::{Path, PathBuf};
use std::time::Duration;

use super::{kind_of, LARGEST_FILE};
use crate::commands::spec_review::files::{openspec_root, replace_there, SpecFile};
use crate::commands::spec_review::remote::RemoteFolder;
use crate::commands::spec_review::{blocking, write_atomically, GATE};
use crate::ssh::SshWorkspace;

const CONFIG: &str = "openspec/config.yaml";
const SHORT_CONFIG: &str = "openspec/config.yml";

/// Windows opens the files of a WSL distribution like its own, through a network path.
#[derive(Debug, Clone)]
pub(in crate::commands::spec_review::workflow) enum Place {
    Here(PathBuf),
    There(SshWorkspace),
}

impl Place {
    pub(in crate::commands::spec_review::workflow) fn of(
        project_path: &str,
    ) -> Result<Self, String> {
        Ok(match RemoteFolder::parse(project_path)? {
            None => Self::Here(project_path.into()),
            Some(RemoteFolder::Wsl(wsl)) => Self::Here(wsl.to_unc_path().into()),
            Some(RemoteFolder::Ssh(ssh)) => Self::There(ssh),
        })
    }

    /// `None` when there is no such file. The change or workflow of the path has to exist.
    pub(super) async fn read(&self, path: &str) -> Result<Option<SpecFile>, String> {
        kind_of(path)?;
        match self {
            Self::Here(project) => {
                let (project, path) = (project.clone(), path.to_owned());
                blocking(move || read_text(&locate(&project, &path)?, &path)).await
            }
            Self::There(ssh) => read_there(ssh, path).await,
        }
    }

    /// Writes the file when it is still `old`, or not there without `old`. Says whether it did.
    pub(super) async fn write(
        &self,
        path: &str,
        old: Option<&SpecFile>,
        text: &str,
    ) -> Result<bool, String> {
        kind_of(path)?;
        match self {
            Self::Here(project) => {
                let (project, path, text) = (project.clone(), path.to_owned(), text.to_owned());
                let hash = old.map(|file| file.hash.clone());
                blocking(move || write_here(&project, &path, hash.as_deref(), &text)).await
            }
            Self::There(ssh) => match old {
                Some(old) => {
                    let remote = RemoteFolder::Ssh(ssh.clone());
                    Ok(replace_there(&remote, path, &old.text, text).await?)
                }
                None => create_there(ssh, path, text).await,
            },
        }
    }

    /// The project configuration. `config.yml` counts only when there is no `config.yaml`.
    pub(in crate::commands::spec_review::workflow) async fn configuration(
        &self,
    ) -> Result<(&'static str, Option<SpecFile>), String> {
        for path in [CONFIG, SHORT_CONFIG] {
            if let Some(file) = self.read(path).await? {
                return Ok((path, Some(file)));
            }
        }
        Ok((CONFIG, None))
    }
}

/// The file on disk. The change or workflow has to exist, and nothing on the way is a link.
fn locate(project: &Path, path: &str) -> Result<PathBuf, String> {
    let mut target = openspec_root(project).ok_or("This project does not use OpenSpec yet")?;
    let parts: Vec<&str> = path.split('/').skip(1).collect();
    for (at, part) in parts.iter().enumerate() {
        target.push(part);
        let is_file = at + 1 == parts.len();
        match target.symlink_metadata() {
            Ok(meta) if is_file && meta.is_file() || !is_file && meta.is_dir() => {}
            Ok(_) => return Err(is_link(path)),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                if at == 1 && !is_file {
                    return Err(is_gone(path));
                }
            }
            Err(error) => return Err(format!("Cannot open {path}: {error}")),
        }
    }
    Ok(target)
}

fn is_link(path: &str) -> String {
    format!("{path} leads through a link or is not a file")
}

fn is_gone(path: &str) -> String {
    let folder: Vec<&str> = path.split('/').take(3).collect();
    format!("There is no {} any more", folder.join("/"))
}

fn is_large(path: &str) -> String {
    format!("{path} is larger than 1 MiB. Edit it in your editor.")
}

fn as_text(path: &str, bytes: Vec<u8>) -> Result<SpecFile, String> {
    if std::str::from_utf8(&bytes).is_err() {
        return Err(format!(
            "{path} is not UTF-8 text, so it cannot be edited here"
        ));
    }
    Ok(SpecFile::new(path.into(), bytes))
}

/// Reads any text file under the name `path`.
pub(super) fn read_text(target: &Path, path: &str) -> Result<Option<SpecFile>, String> {
    let meta = match target.metadata() {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        meta => meta.map_err(|error| format!("Cannot read {path}: {error}"))?,
    };
    if meta.len() > LARGEST_FILE as u64 {
        return Err(is_large(path));
    }
    let bytes = std::fs::read(target).map_err(|error| format!("Cannot read {path}: {error}"))?;
    as_text(path, bytes).map(Some)
}

fn write_here(project: &Path, path: &str, hash: Option<&str>, text: &str) -> Result<bool, String> {
    let _gate = GATE.lock().unwrap_or_else(|error| error.into_inner());
    let target = locate(project, path)?;
    let now = read_text(&target, path)?;
    if now.as_ref().map(|file| file.hash.as_str()) != hash {
        return Ok(false);
    }
    let failed = |error: std::io::Error| format!("Cannot save {path}: {error}");
    if let Some(folder) = target.parent() {
        std::fs::create_dir_all(folder).map_err(failed)?;
    }
    write_atomically(&target, text.as_bytes()).map_err(failed)?;
    Ok(true)
}

/// Follows the rules of `locate` for the file `$1`. Ends with 7 for a missing change or workflow
/// and with 8 for a link.
const LOCATE: &str = r#"
[ -d openspec ] && [ ! -L openspec ] || { printf 'This project does not use OpenSpec yet\n' >&2; exit 1; }
path=$1; done=; depth=0
while :; do
    part=${path%%/*}; done=${done:+$done/}$part; depth=$((depth + 1))
    [ ! -L "$done" ] || exit 8
    [ "$path" != "$part" ] || break
    if [ -e "$done" ]; then [ -d "$done" ] || exit 8; elif [ "$depth" = 3 ]; then exit 7; fi
    path=${path#*/}
done
[ ! -e "$1" ] || [ -f "$1" ] || exit 8
"#;

/// Ends with 6 for a file with more than `$2` bytes, and with 9 when there is none.
const READ: &str = r#"
[ -e "$1" ] || exit 9
[ "$(wc -c < "$1")" -le "$2" ] || exit 6
exec cat "$1"
"#;

/// Creates the file with the input as its text. Ends with 9 when it is there already.
const CREATE: &str = r#"
[ ! -e "$1" ] || exit 9
mkdir -p "${1%/*}" || exit 1
new="$1.$$.tmp"
trap 'rm -f -- "$new"' EXIT
cat > "$new" && ln "$new" "$1" 2>/dev/null || { [ ! -e "$1" ] || exit 9; exit 1; }
"#;

fn refused(path: &str, code: Option<i32>, messages: &[u8]) -> String {
    match code {
        Some(6) => is_large(path),
        Some(7) => is_gone(path),
        Some(8) => is_link(path),
        _ => format!(
            "Cannot open {path}: {}",
            String::from_utf8_lossy(messages).trim()
        ),
    }
}

async fn read_there(ssh: &SshWorkspace, path: &str) -> Result<Option<SpecFile>, String> {
    let (script, most) = ([LOCATE, READ].concat(), LARGEST_FILE.to_string());
    let args = ["sh", "-c", &script, "beadspec", path, &most];
    let output = ssh.run_with_timeout(&args, Duration::from_secs(25)).await?;
    match output.exit_code {
        Some(0) => as_text(path, output.stdout).map(Some),
        Some(9) => Ok(None),
        code => Err(refused(path, code, &output.stderr)),
    }
}

async fn create_there(ssh: &SshWorkspace, path: &str, text: &str) -> Result<bool, String> {
    let script = [LOCATE, CREATE].concat();
    let args = ["sh", "-c", &script, "beadspec", path];
    let output = ssh.run_with_input(&args, text).await?;
    match output.exit_code {
        Some(0) => Ok(true),
        Some(9) => Ok(false),
        code => Err(refused(path, code, &output.stderr)),
    }
}

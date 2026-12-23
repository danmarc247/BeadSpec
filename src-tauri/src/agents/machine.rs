//! The computer an agent runs on: this one, a WSL distribution or an SSH host.
//!
//! Files are read and replaced on that computer. A file is replaced only when it still is
//! what BeadSpec read, a copy is kept next to BeadSpec's own data there, and links are
//! followed, so that a linked configuration stays a link.
use std::collections::HashMap;
use std::io::{ErrorKind, Write as _};
use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::Engine as _;
use sha2::{Digest, Sha256};

use super::names::{COPIES_FOLDER, REMOTE_DATA_FOLDER, SERVER_PROGRAM as SERVER};
use crate::bd::runner::{spawn_managed_full, ManagedOutput};
use crate::ssh::SshWorkspace;
use crate::tools::probe::{is_program, TARGET_PATH_SCRIPT};
use crate::wsl::{quote_posix, WslWorkspace};

/// Variables that move an agent's configuration.
const VARIABLES: [&str; 4] = [
    "CLAUDE_CONFIG_DIR",
    "CODEX_HOME",
    "PI_CODING_AGENT_DIR",
    "XDG_CONFIG_HOME",
];
/// Starting a program must not start an update or contact anyone.
const QUIET: [(&str, &str); 4] = [
    ("DISABLE_AUTOUPDATER", "1"),
    ("OPENCODE_DISABLE_AUTOUPDATE", "1"),
    ("PI_OFFLINE", "1"),
    ("DO_NOT_TRACK", "1"),
];
const VERSION_TIMEOUT: Duration = Duration::from_secs(8);
const COMMAND_TIMEOUT: Duration = Duration::from_secs(60);
const FILE_LIMIT: u64 = 16 * 1024 * 1024;
const KEPT_COPIES: usize = 5;

#[derive(Debug, Clone, Default)]
pub struct Program {
    pub path: String,
    /// The file behind any links. It shows which package the program is from.
    pub real: String,
    /// First line of what `--version` prints.
    pub version: String,
}

#[derive(Debug, Clone, Default)]
pub struct Facts {
    pub home: String,
    pub vars: HashMap<String, String>,
    pub programs: HashMap<String, Program>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Content {
    Missing,
    Text(String),
    /// Why it cannot be used, to follow the file name.
    Problem(String),
}

#[derive(Debug, Clone)]
pub struct Snapshot {
    pub content: Content,
    pub writable: bool,
    /// The path with the folder behind any links, so that one file has one name.
    pub real: String,
}

impl Snapshot {
    fn problem(text: &str) -> Self {
        Self {
            content: Content::Problem(text.into()),
            writable: false,
            real: String::new(),
        }
    }

    pub fn hash(&self) -> Option<String> {
        match &self.content {
            Content::Text(text) => Some(hash(text.as_bytes())),
            _ => None,
        }
    }
}

pub fn hash(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[derive(Debug, PartialEq)]
pub enum WriteError {
    /// Someone changed the file since it was read. Nothing was written.
    Changed,
    Failed(String),
}

pub struct Local {
    pub home: PathBuf,
    pub vars: HashMap<String, String>,
    pub dirs: Vec<PathBuf>,
    /// BeadSpec's own server program, if it has a place that lasts.
    pub server: Option<PathBuf>,
    pub copies: PathBuf,
    /// Lets a test change a file at the worst moment.
    #[cfg(test)]
    pub before_write: std::sync::Mutex<Option<Box<dyn FnOnce() + Send>>>,
}

pub(crate) enum Shell {
    Wsl(WslWorkspace),
    Ssh(SshWorkspace),
    /// The same scripts in a shell on this computer.
    #[cfg(all(test, unix))]
    Here {
        home: PathBuf,
        path: String,
    },
}

pub(crate) enum Machine {
    Local(Local),
    Shell(Shell),
}

/// The server program next to the app, unless the app runs from a place that changes with
/// every start: an AppImage, or an app that macOS runs from a hidden copy.
fn server_beside(app: &Path, appdir: Option<&Path>) -> Option<PathBuf> {
    let folder = app.parent()?;
    let passing = appdir.is_some_and(|appdir| app.starts_with(appdir))
        || folder
            .components()
            .any(|part| part.as_os_str() == "AppTranslocation");
    let server = folder.join(format!("{SERVER}{}", std::env::consts::EXE_SUFFIX));
    (!passing && server.is_file()).then_some(server)
}

impl Local {
    pub fn this_computer(data_dir: &Path) -> Result<Self, String> {
        let home = crate::paths::home_dir().ok_or("Your home folder is not known.")?;
        let vars = VARIABLES
            .iter()
            .filter_map(|name| Some(((*name).to_owned(), std::env::var(name).ok()?)))
            .filter(|(_, value)| !value.trim().is_empty())
            .collect();
        let mut dirs: Vec<PathBuf> =
            std::env::split_paths(&crate::tools::probe::local_path()).collect();
        dirs.extend([home.join(".local/bin"), home.join(".opencode/bin")]);
        let appdir = std::env::var_os("APPDIR").map(PathBuf::from);
        let server = std::env::current_exe()
            .ok()
            .and_then(|app| server_beside(&app, appdir.as_deref()))
            .or_else(|| find(&dirs, SERVER));
        Ok(Self {
            home,
            vars,
            dirs,
            server,
            copies: data_dir.join(COPIES_FOLDER),
            #[cfg(test)]
            before_write: std::sync::Mutex::default(),
        })
    }

    async fn run(
        &self,
        program: &str,
        args: &[&str],
        timeout: Duration,
        input: Option<&str>,
    ) -> Result<ManagedOutput, String> {
        let home = self.home.to_string_lossy();
        // A program from npm looks for `node` there, and an app that is started from the
        // desktop has a shorter search path than a terminal.
        let inherited = std::env::var_os("PATH").unwrap_or_default();
        let folders = self.dirs.iter().cloned();
        let path = std::env::join_paths(folders.chain(std::env::split_paths(&inherited)))
            .unwrap_or(inherited);
        let path = path.to_string_lossy();
        let mut env = vec![("HOME", &*home), ("PATH", &*path)];
        env.extend(self.vars.iter().map(|(k, v)| (k.as_str(), v.as_str())));
        env.extend(QUIET);
        let input = input.map(str::as_bytes);
        let output = spawn_managed_full(program, args, &self.home, timeout, &env, 65_536, input);
        output.await.map_err(|error| error.to_string())
    }

    async fn program(&self, name: &str) -> Option<Program> {
        let path = if name == SERVER {
            self.server.clone()?
        } else {
            find(&self.dirs, name)?
        };
        let path_text = path.to_string_lossy().into_owned();
        let output = self.run(&path_text, &["--version"], VERSION_TIMEOUT, None);
        let version = output.await.map_or_else(
            |_| String::new(),
            |output| {
                let text = [output.stdout, output.stderr].concat();
                let text = String::from_utf8_lossy(&text).trim().to_owned();
                text.lines().next().unwrap_or_default().to_owned()
            },
        );
        let real = dunce::canonicalize(&path).unwrap_or(path);
        Some(Program {
            path: path_text,
            real: real.to_string_lossy().into_owned(),
            version,
        })
    }

    fn read(path: &Path) -> Snapshot {
        match std::fs::metadata(path) {
            Err(error) if error.kind() == ErrorKind::NotFound => {
                if path.symlink_metadata().is_ok() {
                    return Snapshot::problem("is a link to a file that does not exist");
                }
                return Snapshot {
                    content: Content::Missing,
                    writable: true,
                    real: String::new(),
                };
            }
            Err(_) => return Snapshot::problem("cannot be opened"),
            Ok(meta) if !meta.is_file() => return Snapshot::problem("is not a file"),
            Ok(meta) if meta.len() > FILE_LIMIT => return Snapshot::problem("is too large"),
            Ok(_) => {}
        }
        let content = match std::fs::read(path).map(String::from_utf8) {
            Ok(Ok(text)) => Content::Text(text),
            Ok(Err(_)) => return Snapshot::problem("is not a text file"),
            Err(_) => return Snapshot::problem("cannot be read"),
        };
        Snapshot {
            content,
            writable: std::fs::OpenOptions::new().write(true).open(path).is_ok(),
            real: String::new(),
        }
    }

    /// Checks that a file is what BeadSpec read, and keeps a copy of it.
    fn prepare(&self, path: &Path, expected: Option<&str>, copy: &str) -> Result<(), WriteError> {
        let now = Self::read(path);
        if let Content::Problem(problem) = &now.content {
            return Err(WriteError::Failed(format!("The file {problem}.")));
        }
        if now.hash().as_deref() != expected {
            return Err(WriteError::Changed);
        }
        if !now.writable {
            return Err(WriteError::Failed("The file is read-only.".into()));
        }
        let Content::Text(text) = &now.content else {
            return Ok(());
        };
        let failed = |_| WriteError::Failed("A copy of the file could not be kept.".into());
        std::fs::create_dir_all(&self.copies).map_err(failed)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let private = std::fs::Permissions::from_mode(0o700);
            std::fs::set_permissions(&self.copies, private).map_err(failed)?;
        }
        // A temporary file is readable only for its owner, and stays so.
        let mut file = tempfile::NamedTempFile::new_in(&self.copies).map_err(failed)?;
        file.write_all(text.as_bytes()).map_err(failed)?;
        file.as_file().sync_all().map_err(failed)?;
        file.persist(self.copies.join(copy))
            .map_err(|error| failed(error.error))?;
        self.forget_old_copies(copy);
        Ok(())
    }

    /// Whether the file still is what BeadSpec read. Asked again right before a change,
    /// because keeping a copy and writing the new file take time.
    fn is_still(path: &Path, expected: Option<&str>) -> bool {
        let now = Self::read(path);
        !matches!(now.content, Content::Problem(_)) && now.hash().as_deref() == expected
    }

    fn forget_old_copies(&self, copy: &str) {
        let Some((kind, _)) = copy.rsplit_once('-') else {
            return;
        };
        let Ok(entries) = std::fs::read_dir(&self.copies) else {
            return;
        };
        let mut names: Vec<String> = entries
            .flatten()
            .filter_map(|entry| entry.file_name().into_string().ok())
            .filter(|name| name.rsplit_once('-').is_some_and(|(k, _)| k == kind))
            .collect();
        names.sort();
        for name in names.iter().rev().skip(KEPT_COPIES) {
            std::fs::remove_file(self.copies.join(name)).ok();
        }
    }

    fn write(
        &self,
        path: &Path,
        text: &str,
        expected: Option<&str>,
        copy: &str,
    ) -> Result<(), WriteError> {
        self.prepare(path, expected, copy)?;
        let failed = |_| WriteError::Failed("The file could not be written.".into());
        let target = match expected {
            Some(_) => dunce::canonicalize(path).map_err(failed)?,
            None => path.to_owned(),
        };
        let folder = target.parent().unwrap_or(Path::new("."));
        std::fs::create_dir_all(folder).map_err(failed)?;
        let mut file = tempfile::Builder::new()
            .prefix(".beadspec")
            .tempfile_in(folder)
            .map_err(failed)?;
        file.write_all(text.as_bytes()).map_err(failed)?;
        if expected.is_some() {
            let meta = std::fs::metadata(&target).map_err(failed)?;
            #[cfg(unix)]
            keep_owner(file.path(), &meta)?;
            std::fs::set_permissions(file.path(), meta.permissions()).map_err(failed)?;
        }
        file.as_file().sync_all().map_err(failed)?;
        #[cfg(test)]
        if let Some(hook) = self.before_write.lock().unwrap().take() {
            hook();
        }
        if !Self::is_still(path, expected) {
            return Err(WriteError::Changed);
        }
        if expected.is_some() {
            file.persist(&target).map_err(|error| failed(error.error))?;
            return Ok(());
        }
        match file.persist_noclobber(&target) {
            Ok(_) => Ok(()),
            Err(error) if error.error.kind() == ErrorKind::AlreadyExists => {
                Err(WriteError::Changed)
            }
            // Not every file system can refuse to replace a file.
            Err(error) => {
                let written = error.file.persist(&target);
                written.map(|_| ()).map_err(|error| failed(error.error))
            }
        }
    }

    fn delete(&self, path: &Path, expected: &str, copy: &str) -> Result<(), WriteError> {
        self.prepare(path, Some(expected), copy)?;
        if !Self::is_still(path, Some(expected)) {
            return Err(WriteError::Changed);
        }
        std::fs::remove_file(path)
            .map_err(|_| WriteError::Failed("The file could not be deleted.".into()))
    }
}

/// The path with the folder behind any links. The folder does not have to exist.
fn real_path(path: &Path) -> PathBuf {
    let folders = path.ancestors().skip(1);
    let mut found = folders.filter_map(|dir| Some((dir, dunce::canonicalize(dir).ok()?)));
    match found.next() {
        Some((dir, real)) => path
            .strip_prefix(dir)
            .map_or(path.into(), |rest| real.join(rest)),
        None => path.into(),
    }
}

/// Gives a new file the owner and group of the one it replaces.
#[cfg(unix)]
fn keep_owner(new: &Path, old: &std::fs::Metadata) -> Result<(), WriteError> {
    use std::os::unix::fs::{chown, MetadataExt};
    let meta = std::fs::metadata(new);
    let other = |now: u32, wanted: u32| (now != wanted).then_some(wanted);
    let (user, group) = meta.map_or((Some(old.uid()), Some(old.gid())), |now| {
        (other(now.uid(), old.uid()), other(now.gid(), old.gid()))
    });
    if user.is_none() && group.is_none() {
        return Ok(());
    }
    chown(new, user, group).map_err(|_| WriteError::Failed(OTHER_OWNER.into()))
}

#[cfg(unix)]
const OTHER_OWNER: &str =
    "The file belongs to another user or group, and a new one would not. Nothing was written.";

fn find(dirs: &[PathBuf], name: &str) -> Option<PathBuf> {
    let endings: &[&str] = if cfg!(windows) {
        &[".exe", ".cmd"]
    } else {
        &[""]
    };
    dirs.iter()
        .filter(|dir| dir.is_absolute())
        .flat_map(|dir| {
            endings
                .iter()
                .map(move |end| dir.join(format!("{name}{end}")))
        })
        .find(|path| is_program(path) && can_run(path))
}

#[cfg(unix)]
fn can_run(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    path.metadata()
        .is_ok_and(|meta| meta.permissions().mode() & 0o111 != 0)
}

#[cfg(not(unix))]
fn can_run(_: &Path) -> bool {
    true
}

/// Every answer line starts with a mark, because a login message can come first.
const MARK: &str = "@beadspec ";

const HELPERS: &str = r#"
umask 077
say() { printf '@beadspec %s\n' "$*"; }
sha() { if command -v sha256sum >/dev/null 2>&1; then sha256sum; else shasum -a 256; fi | cut -c1-64; }
soon() { if command -v timeout >/dev/null 2>&1; then timeout 8 "$@"; else "$@"; fi; }
program() {
  file=$(command -v "$1" 2>/dev/null) || return 0
  case "$file" in /*) ;; *) return 0 ;; esac
  say "path $1 $file"
  say "real $1 $(readlink -f "$file" 2>/dev/null || printf %s "$file")"
  say "version $1 $(soon "$file" --version 2>&1 </dev/null | head -n 1 | tr '\r\n' '  ')"
}
look() {
  if [ -d "$1" ]; then say 'problem is not a file'
  elif [ -f "$1" ]; then
    if [ ! -r "$1" ]; then say 'problem cannot be read'; return 0; fi
    if [ "$(wc -c <"$1")" -gt 16777216 ]; then say 'problem is too large'; return 0; fi
    if [ -w "$1" ]; then kind=text; else kind=fixed; fi
    say "$kind $(base64 <"$1" | tr -d '\n')"
  elif [ -L "$1" ]; then say 'problem is a link to a file that does not exist'
  elif [ -e "$1" ]; then say 'problem is not a file'
  else say missing
  fi
}
# Tells the path with the folder behind any links. The folder does not have to exist.
place() {
  folder=${1%/*}
  rest=/${1##*/}
  while [ -n "$folder" ] && [ ! -d "$folder" ]; do
    rest=/${folder##*/}$rest
    folder=${folder%/*}
  done
  if folder=$(cd -P "${folder:-/}" 2>/dev/null && pwd -P); then say "${folder%/}$rest"; else say "$1"; fi
}
# Sets $real to the file behind links.
follow() {
  real=$1
  for step in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16; do
    [ -L "$real" ] || return 0
    link=$(readlink "$real")
    case "$link" in /*) real=$link ;; *) real=${real%/*}/$link ;; esac
  done
}
# prepare <file> <expected hash, or none> <name of the copy>
prepare() {
  if [ -e "$1" ] || [ -L "$1" ]; then
    [ -f "$1" ] || { say 'failed The file cannot be used.'; return 1; }
    [ "$(sha <"$1")" = "$2" ] || { say changed; return 1; }
    [ -w "$1" ] || { say 'failed The file is read-only.'; return 1; }
    { mkdir -p "$copies" && chmod 700 "$copies" && cat <"$1" >"$copies/$3"; } 2>/dev/null ||
      { say 'failed A copy of the file could not be kept.'; return 1; }
    kind=${3%-*}
    ls -1 "$copies" | grep "^$kind-[0-9]*\$" | sort -r | tail -n +6 |
      while IFS= read -r old; do rm -f -- "$copies/$old"; done
  elif [ "$2" != none ]; then say changed; return 1
  fi
}
# still <file> <expected hash, or none>. Keeping a copy and writing take time.
still() {
  if [ -e "$1" ] || [ -L "$1" ]; then [ "$(sha <"$1")" = "$2" ]; else [ "$2" = none ]; fi
}
owner() { ls -dln "$1" | { read -r _ _ user group _; printf %s "$user $group"; }; }
# replace <file> <expected hash, or none> <name of the copy> <new text>
replace() {
  prepare "$1" "$2" "$3" || return 0
  follow "$1"
  folder=${real%/*}
  {
    mkdir -p "$folder" && new=$(mktemp "$folder/.beadspec.XXXXXX") &&
      { [ "$2" = none ] || cp -p "$real" "$new"; } && printf %s "$4" >"$new"
  } 2>/dev/null && {
    if ! still "$1" "$2"; then rm -f -- "$new"; say changed; return 0; fi
    if [ "$2" != none ] && [ "$(owner "$real")" != "$(owner "$new")" ]; then
      rm -f -- "$new"
      say 'failed The file belongs to another user or group, and a new one would not. Nothing was written.'
      return 0
    fi
    mv -f "$new" "$real" 2>/dev/null && { say ok; return 0; }
  }
  [ -z "$new" ] || rm -f -- "$new"
  say 'failed The file could not be written.'
}
delete() {
  prepare "$1" "$2" "$3" || return 0
  still "$1" "$2" || { say changed; return 0; }
  if rm -f -- "$1" 2>/dev/null; then say ok; else say 'failed The file could not be deleted.'; fi
}
PATH="$PATH:$HOME/.opencode/bin"
new=
"#;

impl Shell {
    fn kind(&self) -> &'static str {
        match self {
            Self::Wsl(_) => "wsl",
            Self::Ssh(_) => "ssh",
            #[cfg(all(test, unix))]
            Self::Here { .. } => "ssh",
        }
    }

    /// Runs a script and returns its answers.
    async fn ask(&self, script: &str, timeout: Duration) -> Result<Vec<String>, String> {
        let path = match self {
            Self::Wsl(wsl) => wsl.path_script().await,
            _ => String::new(),
        };
        let quiet: String = (QUIET.iter())
            .map(|(name, value)| format!("export {name}={value}\n"))
            .collect();
        // The braces make the shell read everything before it starts.
        let script = format!(
            "{{\n{quiet}{path}set -- {}\ncopies=\"$HOME/{REMOTE_DATA_FOLDER}/{COPIES_FOLDER}\"\n{TARGET_PATH_SCRIPT}{HELPERS}{script}\nsay done\n}}\n",
            self.kind()
        );
        // Files grow by a third on the way.
        let limit = FILE_LIMIT as usize * 4;
        let output = match self {
            Self::Wsl(wsl) => {
                wsl.run_script_bytes(script.as_bytes(), timeout, limit)
                    .await?
            }
            Self::Ssh(ssh) => {
                ssh.with_path("/")?
                    .run_script(&script, timeout, limit)
                    .await?
            }
            #[cfg(all(test, unix))]
            Self::Here { home, path } => {
                let home = format!("HOME={}", home.display());
                let path = format!("PATH={path}");
                let args = ["-i", &home, &path, "sh"];
                let input = Some(script.as_bytes());
                spawn_managed_full("env", &args, Path::new("/"), timeout, &[], limit, input)
                    .await
                    .map_err(|error| error.to_string())?
            }
        };
        let text = String::from_utf8_lossy(&output.stdout);
        let mut answers: Vec<String> = text
            .lines()
            .filter_map(|line| line.strip_prefix(MARK))
            .map(str::to_owned)
            .collect();
        if answers.pop().as_deref() != Some("done") {
            return Err("The other computer did not answer as expected. It needs a POSIX shell with base64 and sha256sum or shasum.".into());
        }
        Ok(answers)
    }

    async fn write_answer(&self, script: &str) -> Result<(), WriteError> {
        let answers = self
            .ask(script, COMMAND_TIMEOUT)
            .await
            .map_err(WriteError::Failed)?;
        match answers.first().map(String::as_str) {
            Some("ok") => Ok(()),
            Some("changed") => Err(WriteError::Changed),
            Some(other) => Err(WriteError::Failed(
                other.strip_prefix("failed ").unwrap_or(other).to_owned(),
            )),
            None => Err(WriteError::Failed("There was no answer.".into())),
        }
    }
}

fn read_answer(answer: &str) -> Snapshot {
    let (kind, rest) = answer.split_once(' ').unwrap_or((answer, ""));
    match kind {
        "missing" => Snapshot {
            content: Content::Missing,
            writable: true,
            real: String::new(),
        },
        "text" | "fixed" => {
            let bytes = base64::engine::general_purpose::STANDARD.decode(rest.trim());
            match bytes.ok().and_then(|bytes| String::from_utf8(bytes).ok()) {
                Some(text) => Snapshot {
                    content: Content::Text(text),
                    writable: kind == "text",
                    real: String::new(),
                },
                None => Snapshot::problem("is not a text file"),
            }
        }
        _ => Snapshot::problem(rest),
    }
}

impl Machine {
    /// A path below `base`.
    pub fn join(&self, base: &str, rest: &str) -> String {
        match self {
            Self::Local(_) => rest
                .split('/')
                .fold(PathBuf::from(base), |path, part| path.join(part))
                .to_string_lossy()
                .into_owned(),
            Self::Shell(_) => format!("{}/{rest}", base.trim_end_matches('/')),
        }
    }

    pub fn is_full_path(&self, path: &str) -> bool {
        match self {
            Self::Local(_) => Path::new(path).is_absolute(),
            Self::Shell(_) => path.starts_with('/'),
        }
    }

    pub async fn facts(&self, programs: &[&str]) -> Result<Facts, String> {
        let programs = || programs.iter().chain([&SERVER]);
        match self {
            Self::Local(local) => {
                let mut facts = Facts {
                    home: local.home.to_string_lossy().into_owned(),
                    vars: local.vars.clone(),
                    ..Facts::default()
                };
                for name in programs() {
                    if let Some(program) = local.program(name).await {
                        facts.programs.insert((*name).to_owned(), program);
                    }
                }
                Ok(facts)
            }
            Self::Shell(shell) => {
                let mut script = String::from("say \"home $HOME\"\n");
                for name in VARIABLES {
                    script += &format!("[ -z \"${name}\" ] || say \"var {name} ${name}\"\n");
                }
                for name in programs() {
                    script += &format!("program {name}\n");
                }
                let answers = shell.ask(&script, COMMAND_TIMEOUT).await?;
                Ok(parse_facts(&answers))
            }
        }
    }

    pub async fn read(&self, paths: &[String]) -> Result<HashMap<String, Snapshot>, String> {
        let snapshots: Vec<Snapshot> = match self {
            Self::Local(_) => paths
                .iter()
                .map(|path| {
                    let path = Path::new(path);
                    let real = real_path(path).to_string_lossy().into_owned();
                    Snapshot {
                        real,
                        ..Local::read(path)
                    }
                })
                .collect(),
            Self::Shell(shell) => {
                let lines = paths.iter().map(|path| {
                    let path = quote_posix(path);
                    format!("look {path}\nplace {path}\n")
                });
                let answers = shell
                    .ask(&lines.collect::<String>(), COMMAND_TIMEOUT)
                    .await?;
                if answers.len() != 2 * paths.len() {
                    return Err("The other computer did not answer as expected.".into());
                }
                let (answers, _) = answers.as_chunks::<2>();
                (answers.iter())
                    .map(|[file, real]| Snapshot {
                        real: real.clone(),
                        ..read_answer(file)
                    })
                    .collect()
            }
        };
        Ok(paths.iter().cloned().zip(snapshots).collect())
    }

    /// Replaces a file that has the `expected` hash, or makes a new one for `None`.
    pub async fn write(
        &self,
        path: &str,
        text: &str,
        expected: Option<&str>,
        copy: &str,
    ) -> Result<(), WriteError> {
        match self {
            Self::Local(local) => local.write(Path::new(path), text, expected, copy),
            Self::Shell(shell) => {
                let args = [path, expected.unwrap_or("none"), copy, text].map(quote_posix);
                shell
                    .write_answer(&format!("replace {}", args.join(" ")))
                    .await
            }
        }
    }

    pub async fn delete(&self, path: &str, expected: &str, copy: &str) -> Result<(), WriteError> {
        match self {
            Self::Local(local) => local.delete(Path::new(path), expected, copy),
            Self::Shell(shell) => {
                let args = [path, expected, copy].map(quote_posix);
                shell
                    .write_answer(&format!("delete {}", args.join(" ")))
                    .await
            }
        }
    }

    /// Keeps a copy of a file that another program is going to change.
    pub async fn keep_copy(
        &self,
        path: &str,
        expected: Option<&str>,
        copy: &str,
    ) -> Result<(), WriteError> {
        match self {
            Self::Local(local) => local.prepare(Path::new(path), expected, copy),
            Self::Shell(shell) => {
                let args = [path, expected.unwrap_or("none"), copy].map(quote_posix);
                let script = format!("if prepare {}; then say ok; fi", args.join(" "));
                shell.write_answer(&script).await
            }
        }
    }

    /// Removes a folder if it is empty.
    pub async fn remove_folder(&self, path: &str) {
        match self {
            Self::Local(_) => {
                std::fs::remove_dir(path).ok();
            }
            Self::Shell(shell) => {
                let script = format!("rmdir {} 2>/dev/null", quote_posix(path));
                shell.ask(&script, COMMAND_TIMEOUT).await.ok();
            }
        }
    }

    /// Runs a program and tells whether it worked. Its output can hold secrets and is dropped.
    pub async fn run(&self, program: &str, args: &[&str], input: &str) -> Result<bool, String> {
        match self {
            Self::Local(local) => {
                let output = local
                    .run(program, args, COMMAND_TIMEOUT, Some(input))
                    .await?;
                Ok(output.exit_code == Some(0))
            }
            Self::Shell(shell) => {
                let command = std::iter::once(&program)
                    .chain(args)
                    .map(|part| quote_posix(part))
                    .collect::<Vec<_>>()
                    .join(" ");
                let input = quote_posix(input);
                let script = format!(
                    "cd \"$HOME\"\nif printf %s {input} | {command} >/dev/null 2>&1; then say yes; else say no; fi"
                );
                let answers = shell.ask(&script, COMMAND_TIMEOUT).await?;
                Ok(answers.first().is_some_and(|answer| answer == "yes"))
            }
        }
    }
}

fn parse_facts(answers: &[String]) -> Facts {
    let mut facts = Facts::default();
    for answer in answers {
        let Some((kind, rest)) = answer.split_once(' ') else {
            continue;
        };
        if kind == "home" {
            facts.home = rest.to_owned();
            continue;
        }
        let (name, value) = rest.split_once(' ').unwrap_or((rest, ""));
        let value = value.trim().to_owned();
        if kind == "var" {
            if value.is_empty() {
                continue;
            }
            facts.vars.insert(name.to_owned(), value);
            continue;
        }
        let program = facts.programs.entry(name.to_owned()).or_default();
        match kind {
            "path" => program.path = value,
            "real" => program.real = value,
            "version" => program.version = value,
            _ => {}
        }
    }
    facts
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;

    /// A computer of its own in a temporary folder. Nothing of the real one is used: not its
    /// home folder, not its variables and not its programs.
    pub fn local(root: &Path) -> Local {
        let home = root.join("home");
        std::fs::create_dir_all(&home).unwrap();
        Local {
            vars: HashMap::new(),
            dirs: vec![root.join("bin")],
            server: None,
            copies: root.join("data/agent-backups"),
            home,
            before_write: std::sync::Mutex::default(),
        }
    }

    /// This computer, and the scripts for the others where there is a shell to run them.
    pub(crate) fn machines(root: &Path) -> Vec<Machine> {
        vec![
            Machine::Local(local(root)),
            #[cfg(unix)]
            Machine::Shell(shell(root)),
        ]
    }

    #[cfg(unix)]
    pub(crate) fn shell(root: &Path) -> Shell {
        std::fs::create_dir_all(root.join("home")).unwrap();
        Shell::Here {
            home: root.join("home"),
            path: format!("{}:/usr/bin:/bin", root.join("bin").display()),
        }
    }

    async fn read(machine: &Machine, path: &str) -> Snapshot {
        let mut found = machine.read(&[path.to_owned()]).await.unwrap();
        found.remove(path).unwrap()
    }

    #[tokio::test]
    async fn files_are_made_replaced_and_deleted_and_copies_kept() {
        let root = tempfile::tempdir().unwrap();
        for machine in machines(root.path()) {
            let home = root.path().join("home").to_string_lossy().into_owned();
            let path = machine.join(&home, "a folder/it's.json");
            assert_eq!(read(&machine, &path).await.content, Content::Missing);
            let text = "{ \"ü\": '$(x) `y`' }\n\n";
            machine.write(&path, text, None, "c-1").await.unwrap();
            let first = read(&machine, &path).await;
            assert_eq!(first.content, Content::Text(text.into()));

            // Neither a file that appeared nor one that changed is overwritten.
            let changed = Err(WriteError::Changed);
            assert_eq!(machine.write(&path, "x", None, "c-2").await, changed);
            assert_eq!(machine.write(&path, "x", Some("0"), "c-2").await, changed);
            assert_eq!(machine.delete(&path, "0", "c-2").await, changed);
            assert_eq!(read(&machine, &path).await.content, first.content);

            let hash = first.hash().unwrap();
            machine
                .write(&path, "new", Some(&hash), "c-3")
                .await
                .unwrap();
            let hash = read(&machine, &path).await.hash().unwrap();
            machine.delete(&path, &hash, "c-4").await.unwrap();
            assert_eq!(read(&machine, &path).await.content, Content::Missing);
            machine
                .remove_folder(&machine.join(&home, "a folder"))
                .await;
            assert!(!Path::new(&home).join("a folder").exists());

            let copies = match &machine {
                Machine::Local(local) => local.copies.clone(),
                Machine::Shell(_) => {
                    Path::new(&home).join(".local/share/com.beadsspec.app/agent-backups")
                }
            };
            assert_eq!(std::fs::read_to_string(copies.join("c-3")).unwrap(), text);
            assert_eq!(std::fs::read_to_string(copies.join("c-4")).unwrap(), "new");
            assert!(!copies.join("c-2").exists());
        }
    }

    #[tokio::test]
    async fn only_the_newest_copies_are_kept() {
        let root = tempfile::tempdir().unwrap();
        for (index, machine) in machines(root.path()).into_iter().enumerate() {
            let home = root.path().join("home").to_string_lossy().into_owned();
            let path = machine.join(&home, &format!("f{index}"));
            machine.write(&path, "0", None, "f-100").await.unwrap();
            for step in 1..=8 {
                let old = hash((step - 1).to_string().as_bytes());
                let copy = format!("f-{}", 100 + step);
                machine
                    .write(&path, &step.to_string(), Some(&old), &copy)
                    .await
                    .unwrap();
            }
            let copies = match index {
                0 => root.path().join("data/agent-backups"),
                _ => root
                    .path()
                    .join("home/.local/share/com.beadsspec.app/agent-backups"),
            };
            let mut names: Vec<_> = std::fs::read_dir(copies)
                .unwrap()
                .map(|file| file.unwrap().file_name().into_string().unwrap())
                .collect();
            names.sort();
            assert_eq!(names, ["f-104", "f-105", "f-106", "f-107", "f-108"]);
        }
    }

    #[test]
    fn a_server_program_in_a_passing_place_is_not_used() {
        let root = tempfile::tempdir().unwrap();
        let name = format!("{SERVER}{}", std::env::consts::EXE_SUFFIX);
        let place = |folder: &str| {
            let folder = root.path().join(folder);
            std::fs::create_dir_all(&folder).unwrap();
            std::fs::write(folder.join(&name), "").unwrap();
            folder.join("beadspec")
        };
        let app = place("app");
        assert_eq!(server_beside(&app, None), Some(app.with_file_name(&name)));
        assert_eq!(server_beside(&app, Some(&root.path().join("app"))), None);
        assert_eq!(server_beside(&place("AppTranslocation/x"), None), None);
        assert_eq!(server_beside(&root.path().join("beadspec"), None), None);
    }

    #[cfg(unix)]
    mod unix {
        use super::*;
        use std::os::unix::fs::{symlink, PermissionsExt};

        fn mode(path: &Path) -> u32 {
            std::fs::metadata(path).unwrap().permissions().mode() & 0o777
        }

        #[tokio::test]
        async fn links_and_permissions_stay() {
            let root = tempfile::tempdir().unwrap();
            for machine in machines(root.path()) {
                let home = root.path().join("home");
                std::fs::create_dir_all(home.join("dotfiles")).unwrap();
                let real = home.join("dotfiles/config");
                std::fs::write(&real, "old").unwrap();
                std::fs::set_permissions(&real, std::fs::Permissions::from_mode(0o640)).unwrap();
                std::fs::remove_file(home.join("one")).ok();
                std::fs::remove_file(home.join("two")).ok();
                symlink("dotfiles/config", home.join("one")).unwrap();
                symlink(home.join("one"), home.join("two")).unwrap();

                let path = home.join("two").to_string_lossy().into_owned();
                let old = hash(b"old");
                machine
                    .write(&path, "new", Some(&old), "x-1")
                    .await
                    .unwrap();
                assert!(home.join("two").is_symlink() && home.join("one").is_symlink());
                assert_eq!(std::fs::read_to_string(&real).unwrap(), "new");
                assert_eq!(mode(&real), 0o640);

                let new = home.join("new-file").to_string_lossy().into_owned();
                machine.write(&new, "secret", None, "x-2").await.unwrap();
                assert_eq!(mode(Path::new(&new)), 0o600);
                std::fs::remove_file(&new).unwrap();
            }
            let copies = root.path().join("data/agent-backups");
            assert_eq!(mode(&copies), 0o700);
            assert_eq!(mode(&copies.join("x-1")), 0o600);
        }

        /// Making the copy and the new file takes time, and an agent can save in it.
        #[tokio::test]
        async fn a_file_that_changes_at_the_last_moment_is_not_overwritten() {
            let root = tempfile::tempdir().unwrap();
            let bin = root.path().join("bin");
            std::fs::create_dir_all(&bin).unwrap();
            for machine in machines(root.path()) {
                for expected in [None, Some(hash(b"old"))] {
                    let file = root.path().join("home/settings");
                    std::fs::remove_file(&file).ok();
                    if expected.is_some() {
                        std::fs::write(&file, "old").unwrap();
                    }
                    if let Machine::Local(local) = &machine {
                        let file = file.clone();
                        *local.before_write.lock().unwrap() =
                            Some(Box::new(move || std::fs::write(file, "theirs").unwrap()));
                    } else {
                        let script = "#!/bin/sh\nprintf theirs >\"$HOME/settings\"\nexec /usr/bin/mktemp \"$@\"\n";
                        std::fs::write(bin.join("mktemp"), script).unwrap();
                        let mode = std::fs::Permissions::from_mode(0o755);
                        std::fs::set_permissions(bin.join("mktemp"), mode).unwrap();
                    }
                    let path = file.to_string_lossy().into_owned();
                    let result = machine.write(&path, "ours", expected.as_deref(), "x-1");
                    assert_eq!(result.await, Err(WriteError::Changed));
                    assert_eq!(std::fs::read_to_string(&file).unwrap(), "theirs");
                    let left = std::fs::read_dir(root.path().join("home")).unwrap();
                    let left = left.map(|file| file.unwrap().file_name());
                    let left = left.filter(|name| name.to_string_lossy().starts_with(".beadspec"));
                    assert_eq!(left.count(), 0);
                }
            }
        }

        #[tokio::test]
        async fn the_group_of_a_file_stays() {
            use std::os::unix::fs::{chown, MetadataExt};
            let root = tempfile::tempdir().unwrap();
            let groups = std::process::Command::new("id").arg("-G").output().unwrap();
            let groups = String::from_utf8(groups.stdout).unwrap();
            for machine in machines(root.path()) {
                let file = root.path().join("home/shared");
                std::fs::write(&file, "old").unwrap();
                let own = file.metadata().unwrap().gid();
                let mut groups = groups.split_whitespace().filter_map(|id| id.parse().ok());
                let Some(other) = groups.find(|id| *id != own) else {
                    return; // This account has only one group.
                };
                chown(&file, None, Some(other)).unwrap();
                let path = file.to_string_lossy().into_owned();
                let old = hash(b"old");
                machine
                    .write(&path, "new", Some(&old), "x-1")
                    .await
                    .unwrap();
                assert_eq!(file.metadata().unwrap().gid(), other);
            }
        }

        /// Programs from npm start with `env node`. An app that is started from the desktop
        /// does not have the folder of `node` in its search path.
        #[tokio::test]
        async fn a_program_finds_the_program_it_needs() {
            let root = tempfile::tempdir().unwrap();
            let bin = root.path().join("bin");
            std::fs::create_dir_all(&bin).unwrap();
            for (name, text) in [
                ("beadspec-test-node", "#!/bin/sh\necho 1.2.3\n"),
                ("codex", "#!/usr/bin/env beadspec-test-node\n"),
            ] {
                std::fs::write(bin.join(name), text).unwrap();
                let mode = std::fs::Permissions::from_mode(0o755);
                std::fs::set_permissions(bin.join(name), mode).unwrap();
            }
            for machine in machines(root.path()) {
                let facts = machine.facts(&["codex"]).await.unwrap();
                assert_eq!(facts.programs["codex"].version, "1.2.3");
            }
        }

        #[tokio::test]
        async fn what_cannot_be_used_is_said_and_left_alone() {
            let root = tempfile::tempdir().unwrap();
            for machine in machines(root.path()) {
                let home = root.path().join("home");
                let at = |name: &str| home.join(name).to_string_lossy().into_owned();
                for name in ["nowhere", "loop", "fixed"] {
                    std::fs::remove_file(home.join(name)).ok();
                }
                symlink("missing", home.join("nowhere")).unwrap();
                symlink("loop", home.join("loop")).unwrap();
                std::fs::create_dir_all(home.join("folder")).unwrap();
                std::fs::write(home.join("binary"), [0xff, 0xfe, 0]).unwrap();
                for name in ["nowhere", "loop", "folder", "binary"] {
                    let found = read(&machine, &at(name)).await.content;
                    assert!(matches!(found, Content::Problem(_)), "{name}: {found:?}");
                    assert!(machine.write(&at(name), "x", None, "x-1").await.is_err());
                }

                std::fs::write(home.join("fixed"), "old").unwrap();
                let read_only = std::fs::Permissions::from_mode(0o400);
                std::fs::set_permissions(home.join("fixed"), read_only).unwrap();
                // Root may write everywhere, and then there is nothing to refuse.
                let open = std::fs::OpenOptions::new()
                    .write(true)
                    .open(home.join("fixed"));
                if open.is_ok() {
                    continue;
                }
                assert!(!read(&machine, &at("fixed")).await.writable);
                let old = hash(b"old");
                let result = machine.write(&at("fixed"), "x", Some(&old), "x-1").await;
                let refused = WriteError::Failed("The file is read-only.".into());
                assert_eq!(result, Err(refused));
                assert_eq!(std::fs::read_to_string(home.join("fixed")).unwrap(), "old");
            }
        }

        #[tokio::test]
        async fn programs_are_found_and_run() {
            let root = tempfile::tempdir().unwrap();
            let bin = root.path().join("bin");
            std::fs::create_dir_all(&bin).unwrap();
            let program = |name: &str, body: &str| {
                std::fs::write(bin.join(name), format!("#!/bin/sh\n{body}\n")).unwrap();
                let mode = std::fs::Permissions::from_mode(0o755);
                std::fs::set_permissions(bin.join(name), mode).unwrap();
            };
            program("codex", "echo 'codex-cli 0.179.0'; echo more");
            program(
                "claude",
                "cat > \"$HOME/got\"; echo \"$*\" >> \"$HOME/got\"; echo s3cret; exit \"${#2}\"",
            );
            for machine in machines(root.path()) {
                let facts = machine.facts(&["codex", "pi"]).await.unwrap();
                assert_eq!(facts.home, root.path().join("home").to_string_lossy());
                assert_eq!(facts.programs["codex"].version, "codex-cli 0.179.0");
                assert!(!facts.programs.contains_key("pi"));
                assert!(!facts.programs.contains_key(SERVER));

                let claude = bin.join("claude").to_string_lossy().into_owned();
                let input = "{\"a\": \"it's $HOME\"}";
                assert!(machine.run(&claude, &["mcp", ""], input).await.unwrap());
                let got = std::fs::read_to_string(root.path().join("home/got")).unwrap();
                assert_eq!(got.trim(), format!("{input}mcp"));
                assert!(!machine.run(&claude, &["mcp", "x"], input).await.unwrap());
            }
        }
    }
}

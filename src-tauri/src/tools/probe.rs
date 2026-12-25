//! Environment and tool probing across Local, WSL, and Remote SSH targets.

use std::collections::HashMap;
use std::ffi::OsString;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Duration;

use crate::agent_env::find::{is_orca, LocalPlaces};
use crate::bd::runner::{find_bd, spawn_managed_with_limit, ManagedOutput, SpawnError};
use crate::commands::spec_review::workflow::find_openspec;
use crate::settings::BinaryPaths;
use crate::ssh::SshWorkspace;
use crate::wsl::WslWorkspace;

use super::catalog::{Tool, ToolGroup};
use super::plan::{InstalledCopy, NpmFolder, TargetOs, TargetPlatform};
use super::version::parse_version;
use super::{EnvironmentKind, ToolId};

/// Tests get more, because a busy computer can take seconds to start a program.
const PROBE_TIMEOUT: Duration = Duration::from_secs(if cfg!(test) { 60 } else { 8 });
const REMOTE_PROBE_TIMEOUT: Duration = Duration::from_secs(90);
const PROBE_OUTPUT_LIMIT: usize = 1024 * 1024;

/// Keeps the tools from looking for updates, starting servers or sending statistics when they
/// are only asked for their version. Each is documented by its tool.
const QUIET: [(&str, &str); 8] = [
    ("DO_NOT_TRACK", "1"),
    ("GC_DISABLE_USAGE_METRICS", "1"),
    ("DOLT_DISABLE_VERSION_CHECKS", "1"),
    ("GH_NO_UPDATE_NOTIFIER", "1"),
    ("DISABLE_AUTOUPDATER", "1"),
    ("CLAUDE_FLOW_AUTO_UPDATE", "false"),
    ("REX_AUTOSTART", "0"),
    ("npm_config_update_notifier", "false"),
];

/// Search path for looking at tools and for changing them, so that both see the
/// same programs. `$base` keeps the path that BeadSpec+'s other commands get.
///
/// WSL adds the Windows folders to `PATH`. A Windows `npm` or `bd` found there
/// would act on Windows while the wizard says WSL, so those folders are left out.
pub(crate) const TARGET_PATH_SCRIPT: &str = r#"
set -f
base=$PATH
if [ "$1" = wsl ]; then
  kept=
  IFS=:
  for dir in $PATH; do
    case "$dir" in
      /mnt/[A-Za-z]|/mnt/[A-Za-z]/*) ;;
      *) kept="${kept:+$kept:}$dir" ;;
    esac
  done
  unset IFS
  PATH=$kept
fi
shift
PATH="$PATH:$HOME/.bd/bin:$HOME/.local/bin:$HOME/go/bin:/home/linuxbrew/.linuxbrew/bin:/opt/homebrew/bin:/usr/local/bin:$HOME/.opencode/bin:$HOME/.bun/bin:$HOME/.local/share/pnpm:$HOME/superset/bin:$HOME/.paradev/bin"
export PATH
"#;

/// `$1` is the resolved path of a file. Prints the distribution package that owns it, and the
/// addresses of the repositories that offer it. For dnf these are all that are switched on.
const OWNER_SCRIPT: &str = r#"
apt_repositories() {
  # Only the candidate can be installed. Other versions may come from a different source.
  LC_ALL=C apt-cache policy "$1" 2>/dev/null | awk '
    $1 == "Candidate:" { candidate = $2; next }
    $1 == "***" { selected = ($2 == candidate); next }
    NF == 2 && $2 ~ /^-?[0-9]+$/ { selected = ($1 == candidate); next }
    selected && $1 ~ /^-?[0-9]+$/ && $2 ~ /^[a-z+]+:/ { print $2 }'
}
dnf_repositories() {
  # openSUSE has the second folder. Fedora names a list of mirrors instead of an address.
  (set +f; cat /etc/yum.repos.d/*.repo /etc/zypp/repos.d/*.repo 2>/dev/null) | awk -F ' *= *' '
    /^\[/ { if (on && url) print url; url = ""; on = 1 }
    $1 == "baseurl" || $1 == "metalink" || $1 == "mirrorlist" { url = $2 }
    $1 == "enabled" && $2 == "0" { on = 0 }
    END { if (on && url) print url }'
}
owner_of() {
  case "$1" in /usr/local/*) return ;; /usr/*|/bin/*|/opt/*) ;; *) return ;; esac
  if command -v dpkg-query >/dev/null 2>&1; then
    for file in "$1" "${1#/usr}"; do
      name=$(dpkg-query -S "$file" 2>/dev/null | head -n 1)
      if [ -n "$name" ]; then name=${name%%: *}; name=${name%%:*}; printf 'apt:%s ' "$name"; apt_repositories "$name" | tr '\n' ' '; return; fi
    done
  elif command -v rpm >/dev/null 2>&1; then
    name=$(rpm -qf --qf '%{NAME}' "$1" 2>/dev/null) && printf 'dnf:%s ' "$name" && dnf_repositories | tr '\n' ' '
  fi
}
"#;

/// Runs once per look at a WSL distribution or SSH host, after the scripts above, with one
/// `look` line for each tool. Prints `KEY=VALUE` lines; the last one proves that the script
/// reached its end.
const REMOTE_PROBE_SCRIPT: &str = r#"
printf 'UNAME_S=%s\n' "$(uname -s)"
printf 'UNAME_M=%s\n' "$(uname -m)"
pms=
for pm in brew npm bun pnpm yarn curl apt-get dnf zypper; do
  if command -v "$pm" >/dev/null 2>&1; then pms="$pms $pm"; fi
done
printf 'PMS=%s\n' "$pms"
printf 'HOME=%s\n' "$HOME"
printf 'USER_ID=%s\n' "$(id -u)"

brief() {
  if command -v timeout >/dev/null 2>&1; then timeout 8 "$@"; else "$@"; fi
}

# Where `npm install -g` puts tools, and whether it may.
npm_folder() {
  prefix=$(brief npm prefix -g 2>/dev/null </dev/null | tail -n 1)
  prefix=$(cd "$prefix" 2>/dev/null && pwd -P)
  case $prefix in /*) ;; *) return ;; esac
  dir=$prefix/lib/node_modules
  while [ ! -e "$dir" ]; do dir=${dir%/*}; dir=${dir:-/}; done
  if [ -w "$dir" ]; then printf 'NPM_OK=%s\n' "$prefix"; else printf 'NPM_CLOSED=%s\n' "$prefix"; fi
}
if command -v npm >/dev/null 2>&1; then npm_folder; fi

look() {
  id=$1
  name=$2
  shift 2
  other=
  search=$PATH
  if [ "$id" = orca ]; then
    if [ "$(uname -s)" = Darwin ]; then
      name=orca
      app=Applications/Orca.app/Contents/Resources/bin
      search="$PATH:/$app:$HOME/$app"
    else
      search="$PATH:/opt/Orca/resources/bin"
    fi
  fi
  IFS=:
  for dir in $search; do
    unset IFS
    file=$dir/$name
    if [ ! -f "$file" ] || [ ! -x "$file" ]; then continue; fi
    # Without Apple's command line tools this file only opens a window that offers them.
    if [ "$id" = git ] && [ "$file" = /usr/bin/git ] && [ "$(uname -s)" = Darwin ]; then
      xcode-select -p >/dev/null 2>&1 || continue
    fi
    # Other programs are called orca too, such as the screen reader of GNOME, which would
    # begin to speak. So the place counts, and nothing is started to find out.
    if [ "$name" = orca ]; then
      case "$(readlink -f "$file" 2>/dev/null)" in
        */Contents/Resources/bin/orca) ;;
        *) other=$file; continue ;;
      esac
    fi
    out=
    code=0
    case $id in
      # Graphviz has a different gc, and several scripts are named rex.
      gc) out=$(brief "$file" "$@" 2>/dev/null </dev/null | tr '\r\n' '  ')
        case "$out" in *'"version"'*) ;; *) other=$file; continue ;; esac ;;
      rex)
        if [ "$(head -c 2 "$file" | tr -d '\000')" != '#!' ]; then
          out=$(brief "$file" "$@" 2>/dev/null </dev/null | tr '\r\n' '  ')
        fi
        case "$out" in *'"'*[Aa][Pp][Ii]*'"'*) ;; *) other=$file; continue ;; esac ;;
      *)
        if [ $# -gt 0 ]; then
          out=$(brief "$file" "$@" 2>&1 </dev/null)
          code=$?
          out=$(printf '%s\n' "$out" | head -n 20 | tr '\r\n' ' \t')
        fi ;;
    esac
    other=
    real=$(readlink -f "$file" 2>/dev/null)
    printf 'PATH_%s=%s\n' "$id" "$file"
    printf 'REAL_%s=%s\n' "$id" "$real"
    printf 'VER_%s=%s\n' "$id" "$out"
    if [ "$code" != 0 ]; then printf 'FAIL_%s=%s\n' "$id" "$code"; fi
    printf 'OWNER_%s=%s\n' "$id" "$(owner_of "$real")"
    case ":$base:" in
      *":$dir:"*) ;;
      *) printf 'HIDDEN_%s=%s\n' "$id" "$dir" ;;
    esac
    break
  done
  unset IFS
  if [ -n "$other" ]; then printf 'OTHER_%s=%s\n' "$id" "$other"; fi
}
"#;

/// Prints each program and its first argument, with a tab between them. The other arguments
/// can hold passwords. `ps` puts spaces between all of them, and a path can have spaces too:
/// it ends where there is a file with that name.
const PROCESS_SCRIPT: &str = r#"
first_file() {
  file=
  words=$1
  for _ in 1 2 3 4 5 6 7 8; do
    file=$file${words%% *}
    if [ -f "$file" ]; then return 0; fi
    case $words in *' '*) ;; *) return 1 ;; esac
    words=${words#* }
    file="$file "
  done
  return 1
}
first_part() {
  part=${1%% *}
  case $part in /*) if first_file "$1"; then part=$file; fi ;; esac
}
ps -A -o args= 2>/dev/null | while read -r line; do
  first_part "$line"
  program=$part
  line=${line#"$program"}
  first_part "${line# }"
  printf 'RUN=%s\t%s\n' "$program" "$part"
done
echo DONE=1
"#;

fn remote_script(tools: &[ToolId]) -> String {
    let quiet = QUIET
        .iter()
        .map(|(name, value)| format!("export {name}={value}\n"))
        .collect::<String>();
    let looks = tools
        .iter()
        .map(|id| {
            let tool = id.tool();
            let args = tool.version_args.unwrap_or_default().join(" ");
            format!("look {} {} {args}\n", tool.id, tool.binary)
        })
        .collect::<String>();
    format!("{TARGET_PATH_SCRIPT}{quiet}{OWNER_SCRIPT}{REMOTE_PROBE_SCRIPT}{looks}{PROCESS_SCRIPT}")
}

#[derive(Debug, Clone)]
pub(crate) enum TargetEnvironment {
    Local,
    Wsl(WslWorkspace),
    Ssh(SshWorkspace),
}

impl TargetEnvironment {
    pub(crate) fn resolve(target_path: Option<&str>) -> Result<Self, String> {
        let Some(raw) = target_path.map(str::trim).filter(|s| !s.is_empty()) else {
            return Ok(Self::Local);
        };
        if let Some(ssh) = SshWorkspace::parse(raw)? {
            return Ok(Self::Ssh(ssh));
        }
        if let Some(wsl) = WslWorkspace::parse(raw)? {
            return Ok(Self::Wsl(wsl));
        }
        Ok(Self::Local)
    }

    #[cfg(test)]
    pub(crate) fn kind(&self) -> EnvironmentKind {
        match self {
            Self::Local => EnvironmentKind::Local,
            Self::Wsl(_) => EnvironmentKind::Wsl,
            Self::Ssh(_) => EnvironmentKind::Ssh,
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct ToolProbeResult {
    pub installed: bool,
    pub resolved_path: Option<String>,
    pub installed_version: Option<String>,
    /// The file behind any links; it shows which installer owns the copy.
    pub real_path: Option<String>,
    /// The file behind links to its folder, which can start the one in `real_path`.
    pub start_path: Option<String>,
    /// The distribution package that owns the file and its repositories, as in `InstalledCopy`.
    pub owner: Option<String>,
    pub note: Option<String>,
}

impl ToolProbeResult {
    pub fn copy(&self) -> Option<InstalledCopy<'_>> {
        self.resolved_path.as_deref().map(|path| InstalledCopy {
            path,
            real_path: self.real_path.as_deref(),
            start_path: self.start_path.as_deref(),
            owner: self.owner.as_deref(),
            version: self.installed_version.as_deref(),
        })
    }

    /// Reads what a program said, and leaves out another program with the same name.
    fn read(id: ToolId, path: String, real: Option<String>, answer: &Answer) -> Self {
        let said = &answer.said;
        let version = match id.tool().version_args {
            // The message of a failure can name other versions, such as the one of Node.js.
            Some(_) if answer.failed => None,
            // Git for Windows is `2.52.0.windows.1`.
            Some(_) if id == ToolId::Git => parse_version(&said.replace(".windows.", "+windows.")),
            Some(_) => parse_version(said),
            // Homebrew names the folder after the version.
            None => real.as_deref().and_then(cellar_version),
        };
        if id == ToolId::Pi {
            let ours = real.as_deref().is_some_and(|real| {
                real.contains("pi-coding-agent") || real.contains("/.pi/agent/")
            }) || version
                .as_ref()
                .is_some_and(|version| version.to_string() == said.trim());
            if !ours {
                return Self {
                    note: Some(other_program_note(id, &path)),
                    ..Self::default()
                };
            }
        }
        Self {
            installed: true,
            resolved_path: Some(path),
            installed_version: version.map(|version| version.to_string()),
            real_path: real,
            start_path: None,
            owner: None,
            note: answer.failed.then(|| broken_note(said)),
        }
    }
}

/// What a program answered to the question for its version.
#[derive(Debug, Default)]
struct Answer {
    said: String,
    /// It could not be started, reported an error or took too long.
    failed: bool,
}

/// `timeout` ends with this code.
const TOOK_TOO_LONG: &str = "It gave no answer in time.";

fn broken_note(said: &str) -> String {
    let lines = || said.lines().map(str::trim).filter(|line| !line.is_empty());
    let reason = lines()
        .find(|line| {
            let line = line.to_ascii_lowercase();
            ["error", "not found", "cannot", "requires", TOOK_TOO_LONG]
                .iter()
                .any(|sign| line.contains(&sign.to_ascii_lowercase()))
        })
        .or_else(|| lines().next())
        .unwrap_or("It ended with an error and no message.");
    let reason: String = super::exec::clean_output(reason)
        .chars()
        .take(200)
        .collect();
    format!("This copy does not work. {reason}")
}

fn cellar_version(real: &str) -> Option<super::version::SemVer> {
    let (_, rest) = real.split_once("/Cellar/")?;
    parse_version(rest.split('/').nth(1)?.split('_').next()?)
}

fn other_program_note(id: ToolId, path: &str) -> String {
    if id == ToolId::Gc {
        format!("{path} is a different program with the same name. Graphviz also has a gc.")
    } else {
        format!("{path} seems to be a different program with the same name.")
    }
}

#[derive(Debug, Clone)]
pub struct EnvironmentProbe {
    pub environment_kind: EnvironmentKind,
    pub environment_label: String,
    pub platform: TargetPlatform,
    pub package_managers: Vec<String>,
    pub tools: HashMap<ToolId, ToolProbeResult>,
    /// `None` when the list could not be read.
    pub processes: Option<Vec<RunningProgram>>,
}

/// The start of a command line, in lower case with forward slashes. Both parts can have spaces.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RunningProgram {
    program: String,
    /// The first argument, or nothing.
    argument: String,
}

impl RunningProgram {
    fn new(program: &str, argument: &str) -> Self {
        let unify = |text: &str| text.trim().replace('\\', "/").to_ascii_lowercase();
        Self {
            program: unify(program),
            argument: unify(argument),
        }
    }
}

impl EnvironmentProbe {
    pub fn tool(&self, id: ToolId) -> ToolProbeResult {
        self.tools.get(&id).cloned().unwrap_or_default()
    }

    /// Whether the tool runs there. `None` when that is not known.
    pub fn is_running(&self, id: ToolId) -> Option<bool> {
        let tool = id.tool();
        let processes = self.processes.as_ref()?;
        Some(processes.iter().any(|run| belongs_to(tool, run)))
    }
}

fn belongs_to(tool: &Tool, run: &RunningProgram) -> bool {
    let RunningProgram { program, argument } = run;
    let line = format!("{program} {argument}");
    if tool.process_marks.iter().any(|mark| line.contains(mark)) {
        return true;
    }
    // The desktop apps of Claude and Codex are other programs with the same names.
    if line.contains(".app/contents/macos/") || line.contains("/anthropicclaude/") {
        return false;
    }
    let is_tool = |path: &str| {
        let name = path.rsplit('/').next().unwrap_or_default();
        let name = name.strip_suffix(".exe").unwrap_or(name);
        name == tool.binary
            || tool
                .npm
                .iter()
                .any(|package| path.contains(&format!("/node_modules/{package}/")))
    };
    if is_tool(program) {
        return tool.running_args.is_empty() || tool.running_args.contains(&argument.as_str());
    }
    // Tools written in JavaScript run as `node /path/to/tool`, start scripts as `sh /path/to/tool`.
    let runtime = ["node", "bun", "node.exe", "bun.exe", "sh", "bash"]
        .contains(&program.rsplit('/').next().unwrap_or_default());
    runtime && is_tool(argument)
}

pub(crate) async fn probe_environment(
    target: &TargetEnvironment,
    here: &ThisComputer,
    tools: &[ToolId],
) -> Result<EnvironmentProbe, String> {
    match target {
        TargetEnvironment::Local => Ok(here.probe(tools).await),
        TargetEnvironment::Wsl(wsl) => probe_wsl(wsl, tools).await,
        TargetEnvironment::Ssh(ssh) => probe_ssh(ssh, tools).await,
    }
}

pub(crate) fn local_os() -> TargetOs {
    if cfg!(target_os = "macos") {
        TargetOs::MacOs
    } else if cfg!(target_os = "windows") {
        TargetOs::Windows
    } else {
        TargetOs::Linux
    }
}

pub fn normalize_arch(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "aarch64" | "arm64" => "arm64".into(),
        "x86_64" | "amd64" => "x86_64".into(),
        "" => "unknown".into(),
        other => other.into(),
    }
}

/// `PATH` plus the folders where Homebrew lives. Used to look for programs and to run them.
pub(crate) fn local_path() -> OsString {
    let path = std::env::var_os("PATH").unwrap_or_default();
    let extra: &[&str] = if cfg!(windows) {
        &[]
    } else {
        &[
            "/opt/homebrew/bin",
            "/home/linuxbrew/.linuxbrew/bin",
            "/usr/local/bin",
        ]
    };
    let dirs = std::env::split_paths(&path).chain(extra.iter().map(PathBuf::from));
    std::env::join_paths(dirs).unwrap_or(path)
}

pub(crate) fn is_program(path: &Path) -> bool {
    // winget is an app execution alias, a kind of link that cannot be opened as a file.
    path.is_file() || (cfg!(windows) && path.symlink_metadata().is_ok_and(|meta| !meta.is_dir()))
}

/// Where to look on this computer. Tests point it at a temporary folder.
pub struct ThisComputer {
    os: TargetOs,
    /// The folders of `PATH` and of Homebrew. BeadSpec+ itself uses only programs in these.
    dirs: Vec<PathBuf>,
    /// Folders of installers that are often missing from the `PATH` of an app.
    more_dirs: Vec<PathBuf>,
    binary_paths: BinaryPaths,
    /// Orca's command inside its app. It is not needed on `PATH`.
    orca_dirs: Vec<PathBuf>,
    /// Beads and OpenSpec are looked for exactly as when BeadSpec+ uses them.
    same_as_app: bool,
}

impl ThisComputer {
    pub(crate) fn new(binary_paths: BinaryPaths) -> Self {
        let os = local_os();
        let dirs = std::env::split_paths(&local_path())
            // Inside WSL, PATH also has Windows folders. Those belong to the other side.
            .filter(|dir| os != TargetOs::Linux || !is_windows_mount(dir))
            .collect();
        let home = crate::paths::home_dir().unwrap_or_default();
        let folders: &[&str] = if os == TargetOs::Windows {
            &[
                ".local/bin",
                ".bun/bin",
                "scoop/shims",
                "AppData/Local/Microsoft/WinGet/Links",
                "AppData/Local/Programs/OpenAI/Codex/bin",
                "AppData/Local/Programs/Herdr",
                "AppData/Local/pnpm",
            ]
        } else {
            &[
                ".local/bin",
                ".opencode/bin",
                ".bun/bin",
                ".local/share/pnpm",
                "Library/pnpm",
                "superset/bin",
                ".paradev/bin",
            ]
        };
        Self {
            os,
            dirs,
            more_dirs: folders
                .iter()
                .map(|folder| home.join(folder).components().collect())
                .collect(),
            orca_dirs: LocalPlaces::of_this_computer().orca_folders(),
            binary_paths,
            same_as_app: true,
        }
    }

    /// `PATH` for the commands that change a tool.
    pub(crate) fn path(&self) -> OsString {
        let dirs = self.dirs.iter().chain(&self.more_dirs);
        std::env::join_paths(dirs).unwrap_or_else(|_| local_path())
    }

    /// Fake programs in one folder, and nothing else of this computer.
    #[cfg(all(test, unix))]
    pub(super) fn fake(os: TargetOs, dirs: Vec<PathBuf>) -> Self {
        Self {
            os,
            dirs,
            more_dirs: vec![],
            orca_dirs: vec![],
            binary_paths: BinaryPaths::default(),
            same_as_app: false,
        }
    }

    fn package_managers(&self) -> Vec<String> {
        let candidates: &[(&str, &[&str])] = if self.os == TargetOs::Windows {
            &[
                ("winget", &["winget.exe"]),
                ("scoop", &["scoop.cmd", "scoop.ps1", "scoop"]),
                ("npm", &["npm.cmd", "npm.exe"]),
                ("bun", &["bun.exe", "bun.cmd"]),
                ("pnpm", &["pnpm.exe", "pnpm.cmd"]),
                ("yarn", &["yarn.cmd", "yarn.exe"]),
            ]
        } else {
            &[
                ("brew", &["brew"]),
                ("npm", &["npm"]),
                ("bun", &["bun"]),
                ("pnpm", &["pnpm"]),
                ("yarn", &["yarn"]),
                ("curl", &["curl"]),
                ("apt-get", &["apt-get"]),
                ("dnf", &["dnf"]),
                ("zypper", &["zypper"]),
            ]
        };
        candidates
            .iter()
            .filter(|(_, names)| {
                self.dirs
                    .iter()
                    .chain(&self.more_dirs)
                    .any(|dir| names.iter().any(|name| is_program(&dir.join(name))))
            })
            .map(|(label, _)| (*label).to_owned())
            .collect()
    }

    /// On Windows npm has a folder that belongs to the user.
    async fn npm_folder(&self) -> Option<NpmFolder> {
        if cfg!(windows) || self.os == TargetOs::Windows {
            return None;
        }
        let dirs = self.dirs.iter().chain(&self.more_dirs);
        let npm = dirs
            .map(|dir| dir.join("npm"))
            .find(|npm| is_program(npm))?;
        let answer = ask(&npm.to_string_lossy(), &["prefix", "-g"]).await;
        let said = answer.said.lines().last().filter(|_| !answer.failed)?;
        let path = Path::new(said.trim());
        let path = dunce::canonicalize(path)
            .ok()
            .filter(|_| path.is_absolute())?;
        let modules = path.join("lib/node_modules");
        Some(NpmFolder {
            writable: modules
                .ancestors()
                .find(|folder| folder.exists())
                .is_some_and(may_write),
            path: path.to_string_lossy().into_owned(),
        })
    }

    async fn probe(&self, tools: &[ToolId]) -> EnvironmentProbe {
        // First, so that the programs started below are not in it.
        // A simulated computer must not inherit tools running on the test host.
        let processes = if self.same_as_app {
            tokio::task::spawn_blocking(local_processes).await.ok()
        } else {
            None
        };
        let mut looks = tokio::task::JoinSet::new();
        for &id in tools {
            let copies = self.copies(id);
            let os = self.os;
            looks.spawn(async move { (id, look(id, copies, os).await) });
        }
        let npm = self.npm_folder().await;
        let tools = looks.join_all().await.into_iter().collect();
        EnvironmentProbe {
            environment_kind: EnvironmentKind::Local,
            environment_label: format!("This computer ({})", self.os.display_name()),
            platform: TargetPlatform {
                root: self.same_as_app && is_administrator(),
                home: crate::paths::home_dir()
                    .filter(|_| self.same_as_app)
                    .map(|home| home.to_string_lossy().into_owned()),
                node: node_version(&tools),
                npm,
                ..TargetPlatform::new(self.os, &normalize_arch(std::env::consts::ARCH))
            },
            package_managers: self.package_managers(),
            tools,
            processes: processes.filter(|list| !list.is_empty()),
        }
    }

    /// The files with the tool's name, in the order in which they would be used.
    fn copies(&self, id: ToolId) -> Vec<PathBuf> {
        if self.same_as_app {
            match id {
                ToolId::Bd => return find_bd(&self.binary_paths.bd).into_iter().collect(),
                ToolId::Openspec => {
                    let found = find_openspec(&self.binary_paths.openspec);
                    return found.into_iter().collect();
                }
                _ => {}
            }
        }
        let configured = match id {
            ToolId::Gitnexus => &self.binary_paths.gitnexus,
            ToolId::Ruflo => &self.binary_paths.ruflo,
            _ => "",
        }
        .trim();
        if !configured.is_empty() && Path::new(configured).is_file() {
            return vec![configured.into()];
        }
        let tool = id.tool();
        let command = tool.command_on(self.os);
        let names = if self.os == TargetOs::Windows {
            vec![format!("{command}.exe"), format!("{command}.cmd")]
        } else {
            vec![command.to_owned()]
        };
        let more = self
            .more_dirs
            .iter()
            .filter(|_| tool.group != ToolGroup::Core);
        let orca = self.orca_dirs.iter().filter(|_| id == ToolId::Orca);
        self.dirs
            .iter()
            .chain(more)
            .chain(orca)
            .filter(|dir| dir.is_absolute())
            .flat_map(|dir| names.iter().map(move |name| dir.join(name)))
            .filter(|file| is_program(file))
            .collect()
    }
}

fn is_windows_mount(dir: &Path) -> bool {
    let text = dir.to_string_lossy();
    text.strip_prefix("/mnt/").is_some_and(|rest| {
        let drive = rest.split('/').next().unwrap_or_default();
        drive.len() == 1 && drive.as_bytes()[0].is_ascii_alphabetic()
    })
}

#[cfg(unix)]
fn may_write(folder: &Path) -> bool {
    use std::os::unix::ffi::OsStrExt;
    let Ok(path) = std::ffi::CString::new(folder.as_os_str().as_bytes()) else {
        return false;
    };
    // SAFETY: the path ends with a zero byte, and access only reads it.
    unsafe { libc::access(path.as_ptr(), libc::W_OK) == 0 }
}

#[cfg(not(unix))]
fn may_write(_folder: &Path) -> bool {
    true
}

/// Programs start without a password as root. Windows asks in a window of its own.
fn is_administrator() -> bool {
    #[cfg(unix)]
    // SAFETY: geteuid only reads the user of this process.
    let root = unsafe { libc::geteuid() } == 0;
    #[cfg(not(unix))]
    let root = false;
    root
}

fn node_version(tools: &HashMap<ToolId, ToolProbeResult>) -> Option<super::version::SemVer> {
    parse_version(tools.get(&ToolId::Node)?.installed_version.as_deref()?)
}

async fn look(id: ToolId, copies: Vec<PathBuf>, os: TargetOs) -> ToolProbeResult {
    let mut note = None;
    for path in copies {
        let shown = path.to_string_lossy().into_owned();
        if id == ToolId::Orca && !is_orca(os, &path) {
            note = Some(other_program_note(id, &shown));
            continue;
        }
        // Without Apple's command line tools this file only opens a window that offers them.
        if id == ToolId::Git && os == TargetOs::MacOs && shown == "/usr/bin/git" {
            let tools = ask("xcode-select", &["-p"]).await;
            if tools.failed {
                continue;
            }
        }
        // RexOps and others are scripts, which are not started.
        let script = id == ToolId::Rex && start_of(&path).starts_with("#!");
        let answer = match id.tool().version_args {
            Some(args) if !script => ask(&shown, args).await,
            _ => Answer::default(),
        };
        let ours = match id {
            ToolId::Gc => answer.said.contains("\"version\""),
            ToolId::Rex => is_rex(&answer.said),
            _ => true,
        };
        if !ours {
            note = Some(other_program_note(id, &shown));
            continue;
        }
        let real = real_path(&path);
        let mut found = ToolProbeResult::read(id, shown, real, &answer);
        found.start_path = dunce::canonicalize(&path)
            .ok()
            .map(|start| start.to_string_lossy().into_owned());
        if let (true, TargetOs::Linux, Some(real)) = (found.installed, os, &found.real_path) {
            found.owner = owner_of(real).await;
        }
        return found;
    }
    ToolProbeResult {
        note,
        ..ToolProbeResult::default()
    }
}

/// `rex version --json` has the version of Rex and of its API.
fn is_rex(said: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(said.trim())
        .ok()
        .and_then(|value| {
            let fields = value.as_object()?;
            Some(
                fields
                    .keys()
                    .any(|key| key.to_ascii_lowercase().contains("api")),
            )
        })
        .unwrap_or(false)
}

async fn ask(program: &str, args: &[&str]) -> Answer {
    let result = spawn_managed_with_limit(
        program,
        args,
        &std::env::temp_dir(),
        PROBE_TIMEOUT,
        &QUIET,
        PROBE_OUTPUT_LIMIT,
    )
    .await;
    match result {
        Ok(out) => {
            let failed = out.exit_code != Some(0);
            let said = if out.stdout.is_empty() || (failed && !out.stderr.is_empty()) {
                out.stderr
            } else {
                out.stdout
            };
            Answer {
                said: String::from_utf8_lossy(&said).into_owned(),
                failed,
            }
        }
        Err(SpawnError::Timeout { .. }) => Answer {
            said: TOOK_TOO_LONG.into(),
            failed: true,
        },
        Err(error) => Answer {
            said: error.to_string(),
            failed: true,
        },
    }
}

async fn owner_of(real: &str) -> Option<String> {
    if !["/usr/", "/bin/", "/opt/"]
        .iter()
        .any(|folder| real.starts_with(folder))
    {
        return None;
    }
    let script = format!("{OWNER_SCRIPT}owner_of \"$1\"");
    let owner = ask("sh", &["-c", &script, "beadspec", real]).await.said;
    Some(owner).filter(|owner| owner.starts_with("apt:") || owner.starts_with("dnf:"))
}

/// The first part of a small text file, such as a script that starts a tool.
fn start_of(path: &Path) -> String {
    let mut bytes = Vec::new();
    if let Ok(file) = std::fs::File::open(path) {
        let _ = file.take(16 * 1024).read_to_end(&mut bytes);
    }
    String::from_utf8_lossy(&bytes).into_owned()
}

/// The file behind links, and behind the small files with which npm, pnpm and Scoop start tools.
fn real_path(path: &Path) -> Option<String> {
    let real = dunce::canonicalize(path).ok()?;
    let folder = real.parent()?;
    let target = shim_target(folder, &real).unwrap_or(real.clone());
    Some(target.to_string_lossy().into_owned())
}

fn shim_target(folder: &Path, file: &Path) -> Option<PathBuf> {
    static QUOTED: OnceLock<regex::Regex> = OnceLock::new();
    let shim = file.with_extension("shim");
    let scoop = shim.is_file();
    if !scoop {
        let text_file = file
            .extension()
            .is_some_and(|end| end.eq_ignore_ascii_case("cmd"));
        if !text_file && !start_of(file).starts_with("#!/bin/sh") {
            return None;
        }
    }
    let text = start_of(if scoop { &shim } else { file });
    let quoted =
        QUOTED.get_or_init(|| regex::Regex::new(r#""([^"\r\n]+)""#).expect("fixed pattern"));
    let target = quoted
        .captures_iter(&text)
        .map(|found| found[1].to_owned())
        .find(|target| scoop || target.replace('\\', "/").contains("node_modules/"))?;
    let relative = ["%~dp0", "%dp0%", "$basedir"]
        .iter()
        .find_map(|start| target.strip_prefix(start));
    match relative {
        Some(rest) => {
            let rest = rest.trim_start_matches(['/', '\\']);
            dunce::canonicalize(folder.join(rest.replace('\\', "/"))).ok()
        }
        None => Some(PathBuf::from(target)).filter(|target| target.is_absolute()),
    }
}

/// Everything that runs here.
fn local_processes() -> Vec<RunningProgram> {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
    let Ok(mut system) = System::new() else {
        return Vec::new();
    };
    let details = ProcessRefreshKind::nothing()
        .with_cmd(UpdateKind::Always)
        .with_exe(UpdateKind::Always);
    system.refresh_processes_specifics(ProcessesToUpdate::All, true, details);
    system
        .processes()
        .values()
        .map(|process| {
            let mut words = process.cmd().iter().map(|word| word.to_string_lossy());
            let program = words
                .next()
                .unwrap_or_else(|| process.name().to_string_lossy());
            RunningProgram::new(&program, &words.next().unwrap_or_default())
        })
        .collect()
}

async fn probe_wsl(wsl: &WslWorkspace, tools: &[ToolId]) -> Result<EnvironmentProbe, String> {
    let script = remote_script(tools);
    let output = wsl
        .with_path("/")?
        .run_with_options(
            &["sh", "-c", &script, "beadspec", "wsl"],
            &[],
            REMOTE_PROBE_TIMEOUT,
            PROBE_OUTPUT_LIMIT,
        )
        .await?;
    read_remote_probe(
        &output,
        EnvironmentKind::Wsl,
        format!("WSL: {}", wsl.distro),
    )
}

async fn probe_ssh(ssh: &SshWorkspace, tools: &[ToolId]) -> Result<EnvironmentProbe, String> {
    let script = remote_script(tools);
    let output = ssh
        .with_path("/")?
        .run_with_timeout(
            &["sh", "-c", &script, "beadspec", "ssh"],
            REMOTE_PROBE_TIMEOUT,
        )
        .await?;
    read_remote_probe(
        &output,
        EnvironmentKind::Ssh,
        format!("SSH host: {}", ssh.host_label()),
    )
}

/// A look that broke off half way must not read as "nothing is installed".
fn read_remote_probe(
    output: &ManagedOutput,
    kind: EnvironmentKind,
    label: String,
) -> Result<EnvironmentProbe, String> {
    let stdout = String::from_utf8_lossy(&output.stdout);
    if output.exit_code != Some(0) || !stdout.lines().any(|line| line == "DONE=1") {
        let detail = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "Looking for tools did not finish ({label}). {}",
            detail.trim()
        ));
    }
    Ok(parse_remote_probe_output(&stdout, kind, label))
}

pub fn parse_remote_probe_output(
    stdout: &str,
    environment_kind: EnvironmentKind,
    environment_label: String,
) -> EnvironmentProbe {
    let lines = || stdout.lines().filter_map(|line| line.split_once('='));
    let values: HashMap<&str, &str> = lines()
        .map(|(key, value)| (key, value.trim()))
        .filter(|(_, value)| !value.is_empty())
        .collect();
    let value = |key: &str| values.get(key).copied();
    let os = match value("UNAME_S") {
        Some(name) if name.eq_ignore_ascii_case("darwin") => TargetOs::MacOs,
        _ => TargetOs::Linux,
    };
    let package_managers = value("PMS")
        .unwrap_or_default()
        .split_whitespace()
        .map(str::to_owned)
        .collect();
    let tools: HashMap<ToolId, ToolProbeResult> = ToolId::ALL
        .into_iter()
        .map(|id| {
            let tool_value =
                |kind: &str| value(&format!("{kind}_{}", id.as_str())).map(str::to_owned);
            let Some(path) = tool_value("PATH") else {
                let note = tool_value("OTHER").map(|path| other_program_note(id, &path));
                return (
                    id,
                    ToolProbeResult {
                        note,
                        ..ToolProbeResult::default()
                    },
                );
            };
            let failure = tool_value("FAIL");
            let answer = Answer {
                said: match failure.as_deref() {
                    Some("124") => TOOK_TOO_LONG.into(),
                    // The script sends all lines as one.
                    _ => tool_value("VER").unwrap_or_default().replace('\t', "\n"),
                },
                failed: failure.is_some(),
            };
            let mut probe = ToolProbeResult::read(id, path, tool_value("REAL"), &answer);
            probe.owner = tool_value("OWNER");
            // BeadSpec+ itself runs only these.
            if id.tool().group == ToolGroup::Core && !answer.failed {
                probe.note = tool_value("HIDDEN").map(|folder| {
                    format!("BeadSpec+ cannot use this copy yet: commands it sends to this computer do not look in {folder}. Add that folder to PATH for non-interactive shells there.")
                });
            }
            (id, probe)
        })
        .collect();
    let processes: Vec<RunningProgram> = lines()
        .filter(|(key, _)| *key == "RUN")
        .map(|(_, run)| run.split_once('\t').unwrap_or((run, "")))
        .map(|(program, argument)| RunningProgram::new(program, argument))
        .collect();

    EnvironmentProbe {
        environment_kind,
        environment_label,
        platform: TargetPlatform {
            root: value("USER_ID") == Some("0"),
            home: value("HOME").map(str::to_owned),
            node: node_version(&tools),
            npm: [("NPM_OK", true), ("NPM_CLOSED", false)]
                .into_iter()
                .find_map(|(key, writable)| {
                    let path = value(key)?.to_owned();
                    Some(NpmFolder { path, writable })
                }),
            ..TargetPlatform::new(os, &normalize_arch(value("UNAME_M").unwrap_or_default()))
        },
        package_managers,
        tools,
        processes: Some(processes).filter(|list| !list.is_empty()),
    }
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    #[cfg(unix)]
    use crate::tools::{InstallMethod, ToolStatusKind};

    #[test]
    fn resolves_local_wsl_and_ssh_targets() {
        assert_eq!(
            TargetEnvironment::resolve(None).unwrap().kind(),
            EnvironmentKind::Local
        );
        assert_eq!(
            TargetEnvironment::resolve(Some("/home/dev/project"))
                .unwrap()
                .kind(),
            EnvironmentKind::Local
        );
        assert_eq!(
            TargetEnvironment::resolve(Some("ssh://build-box/srv/repo"))
                .unwrap()
                .kind(),
            EnvironmentKind::Ssh
        );
        assert_eq!(
            TargetEnvironment::resolve(Some(r"\\wsl.localhost\Ubuntu\home\dev\repo"))
                .unwrap()
                .kind(),
            EnvironmentKind::Wsl
        );
    }

    #[test]
    fn parses_remote_probe_output_for_ssh_and_wsl() {
        let output = "\
UNAME_S=Linux
UNAME_M=aarch64
PMS= curl npm bun
PATH_bd=/home/dev/.local/bin/bd
VER_bd=bd version 1.4.2 (abc123)
PATH_openspec=/usr/local/bin/openspec
VER_openspec=@fission-ai/openspec/0.12.0 linux-arm64 node-v22.0.0
HIDDEN_bd=/home/dev/.local/bin
OTHER_gc=/usr/bin/gc
";
        let probe =
            parse_remote_probe_output(output, EnvironmentKind::Ssh, "SSH · build-box".into());
        assert_eq!(probe.environment_kind, EnvironmentKind::Ssh);
        assert_eq!(probe.environment_label, "SSH · build-box");
        assert_eq!(probe.platform.os, TargetOs::Linux);
        assert_eq!(probe.platform.arch, "arm64");
        assert_eq!(probe.package_managers, vec!["curl", "npm", "bun"]);

        let bd = &probe.tools[&ToolId::Bd];
        assert!(bd.installed);
        assert_eq!(bd.resolved_path.as_deref(), Some("/home/dev/.local/bin/bd"));
        assert_eq!(bd.installed_version.as_deref(), Some("1.4.2"));
        assert!(bd.note.as_deref().unwrap().contains("/home/dev/.local/bin"));

        let ospec = &probe.tools[&ToolId::Openspec];
        assert!(ospec.installed);
        assert_eq!(ospec.installed_version.as_deref(), Some("0.12.0"));

        let gc = &probe.tools[&ToolId::Gc];
        assert!(!gc.installed);
        assert!(gc.note.as_deref().unwrap_or("").contains("Graphviz"));

        let gn = &probe.tools[&ToolId::Gitnexus];
        assert!(!gn.installed);
    }

    #[test]
    fn parses_remote_macos_ssh_probe_output() {
        let output = "UNAME_S=Darwin\nUNAME_M=arm64\nPMS= brew npm curl\n";
        let probe =
            parse_remote_probe_output(output, EnvironmentKind::Ssh, "SSH · mac-mini".into());
        assert_eq!(probe.platform.os, TargetOs::MacOs);
        assert_eq!(probe.platform.arch, "arm64");
        assert_eq!(probe.package_managers, vec!["brew", "npm", "curl"]);
    }

    #[test]
    fn a_look_that_broke_off_is_an_error_not_an_empty_computer() {
        for (stdout, exit_code) in [
            ("", Some(0)),
            ("UNAME_S=Linux\nPMS= npm\n", Some(0)),
            ("DONE=1\n", Some(1)),
        ] {
            let output = ManagedOutput {
                stdout: stdout.into(),
                stderr: b"connection closed".to_vec(),
                exit_code,
                truncated: false,
            };
            let error = read_remote_probe(&output, EnvironmentKind::Ssh, "SSH host: box".into())
                .unwrap_err();
            assert!(error.contains("connection closed"), "{error}");
        }
    }

    #[cfg(unix)]
    pub(in crate::tools) struct FakeHome(tempfile::TempDir);

    #[cfg(unix)]
    impl FakeHome {
        pub fn new() -> Self {
            Self(tempfile::tempdir().unwrap())
        }

        pub fn at(&self, path: &str) -> String {
            // Like the real path that the looks report; on macOS /tmp is a link.
            let root = dunce::canonicalize(self.0.path()).unwrap();
            root.join(path).display().to_string()
        }

        fn write(&self, path: &str, text: &str) {
            crate::test_programs::write_program(self.at(path).as_ref(), text);
        }

        pub fn program(&self, path: &str, body: &str) {
            self.write(path, &format!("#!/bin/sh\n{body}\n"));
        }

        fn link(&self, to: &str, from: &str) {
            let from = PathBuf::from(self.at(from));
            std::fs::create_dir_all(from.parent().unwrap()).unwrap();
            std::os::unix::fs::symlink(self.at(to), from).unwrap();
        }

        /// The tools as several installers leave them, and other programs with the same names.
        fn with_tools() -> Self {
            let home = Self::new();
            home.program("home/.local/bin/bd", "echo 'bd version 1.4.2 (abc)'");
            home.program("graphviz/gc", "echo 'usage: gc [-necCaDUrsv?]' >&2; exit 1");
            home.program("city/gc", r#"printf '{\n "version": "1.5.3"\n}\n'"#);
            home.program("lib/node_modules/gitnexus/cli.js", "echo 1.6.12");
            home.link("lib/node_modules/gitnexus/cli.js", "bin/gitnexus");
            home.program(
                "home/.local/share/claude/versions/2.1.356",
                r#"echo "2.1.356 (Claude Code) $DISABLE_AUTOUPDATER""#,
            );
            home.link("home/.local/share/claude/versions/2.1.356", "bin/claude");
            // pnpm starts tools through a script of its own.
            home.program(
                "pnpm/global/5/node_modules/@openai/codex/bin/codex.js",
                "echo codex-cli 0.180.0",
            );
            home.program(
                "pnpm/codex",
                "basedir=$(dirname \"$0\")\nexec \"$basedir/global/5/node_modules/@openai/codex/bin/codex.js\" \"$@\"",
            );
            home.program("bin/pi", "echo 'pi 3.14159 calculator'");
            home.program("bin/rex", &format!("touch {}", home.at("rex-was-started")));
            home.program(
                "Cellar/paradev/2.0.23/bin/paradev",
                &format!("touch {}", home.at("paradev-was-started")),
            );
            home.link("Cellar/paradev/2.0.23/bin/paradev", "bin/paradev");
            home.program("bin/npm", "exit 0");
            home.program("bin/bun", "exit 0");
            home
        }

        fn check(&self, probe: &EnvironmentProbe) {
            let version = |id| probe.tool(id).installed_version;
            assert_eq!(version(ToolId::Gc).as_deref(), Some("1.5.3"));
            assert_eq!(
                probe.tool(ToolId::Gc).resolved_path,
                Some(self.at("city/gc"))
            );
            assert_eq!(version(ToolId::Gitnexus).as_deref(), Some("1.6.12"));
            assert_eq!(version(ToolId::ClaudeCode).as_deref(), Some("2.1.356"));
            assert_eq!(
                probe.tool(ToolId::ClaudeCode).real_path,
                Some(self.at("home/.local/share/claude/versions/2.1.356"))
            );
            assert_eq!(version(ToolId::Codex).as_deref(), Some("0.180.0"));
            // The version comes from the folder; the program is not started.
            assert_eq!(version(ToolId::Paradev).as_deref(), Some("2.0.23"));
            for id in [ToolId::Pi, ToolId::Rex] {
                let other = probe.tool(id);
                assert!(!other.installed, "{id:?}");
                assert!(other.note.unwrap().contains("different program"));
            }
            for file in ["rex-was-started", "paradev-was-started"] {
                assert!(!Path::new(&self.at(file)).exists(), "{file}");
            }
            for manager in ["npm", "bun"] {
                assert!(probe.package_managers.iter().any(|name| name == manager));
            }
        }
    }

    /// Runs the real scripts with fake programs in an isolated home folder.
    #[cfg(unix)]
    #[test]
    fn the_probe_script_reads_real_folders_and_ignores_windows_programs_in_wsl() {
        let home = FakeHome::with_tools();
        let path = format!(
            "{}:{}:{}:{}:/usr/bin:/bin:/mnt/c/nodejs",
            home.at("graphviz"),
            home.at("city"),
            home.at("bin"),
            home.at("pnpm"),
        );
        let run = |script: &str, kind: &str| {
            let output = std::process::Command::new("sh")
                .args(["-c", script, "beadspec", kind])
                .env_clear()
                .env("PATH", &path)
                .env("HOME", home.at("home"))
                .output()
                .unwrap();
            assert!(output.status.success(), "{output:?}");
            String::from_utf8(output.stdout).unwrap()
        };
        let output = run(&remote_script(&ToolId::ALL), "ssh");
        assert!(output.ends_with("DONE=1\n"), "{output}");
        let probe = parse_remote_probe_output(&output, EnvironmentKind::Ssh, "box".into());
        home.check(&probe);
        let bd = probe.tool(ToolId::Bd);
        assert_eq!(bd.installed_version.as_deref(), Some("1.4.2"));
        assert!(bd.note.as_deref().unwrap().contains(".local/bin"));
        assert_eq!(probe.tool(ToolId::Gc).note, None);

        let show_path = format!("{TARGET_PATH_SCRIPT}printf %s \"$PATH\"");
        assert!(run(&show_path, "ssh").contains("/mnt/c/nodejs"));
        assert!(!run(&show_path, "wsl").contains("/mnt/c"));
        assert!(run(&show_path, "wsl").starts_with(&home.at("graphviz")));
    }

    /// Where npm puts tools, whether it may, and the version of Node.js decide about the commands.
    #[cfg(unix)]
    #[tokio::test]
    async fn the_folder_of_npm_is_found_and_tried_everywhere() {
        use std::os::unix::fs::PermissionsExt;
        let home = FakeHome::new();
        home.program("linux/uname", "echo Linux");
        home.program("bin/npm", &format!("echo {}", home.at("prefix")));
        home.program("bin/node", "echo v26.15.1");
        home.write("prefix/lib/other", "");
        let is_root = is_administrator();
        for closed in [false, true] {
            let mode = if closed { 0o555 } else { 0o755 };
            let lib = home.at("prefix/lib");
            std::fs::set_permissions(&lib, std::fs::Permissions::from_mode(mode)).unwrap();
            let output = std::process::Command::new("sh")
                .args(["-c", &remote_script(&[ToolId::Node]), "beadspec", "ssh"])
                .env_clear()
                .env(
                    "PATH",
                    format!("{}:{}:/usr/bin:/bin", home.at("linux"), home.at("bin")),
                )
                .env("HOME", home.at("home"))
                .output()
                .unwrap();
            let text = String::from_utf8(output.stdout).unwrap();
            let there = parse_remote_probe_output(&text, EnvironmentKind::Ssh, "box".into());
            assert_eq!(there.platform.home, Some(home.at("home")));
            assert_eq!(there.platform.root, is_root);
            let here = ThisComputer::fake(TargetOs::Linux, vec![home.at("bin").into()]);
            for probe in [there, here.probe(&[ToolId::Node]).await] {
                let expected = NpmFolder {
                    path: home.at("prefix"),
                    writable: !closed || is_root,
                };
                assert_eq!(probe.platform.npm, Some(expected));
                assert_eq!(probe.platform.node, parse_version("26.15.1"));
            }
        }
        let open = std::fs::Permissions::from_mode(0o755);
        std::fs::set_permissions(home.at("prefix/lib"), open).unwrap();
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn this_computer_is_read_by_the_same_rules_as_another_one() {
        let home = FakeHome::with_tools();
        let dirs = ["graphviz", "city", "bin", "pnpm"].map(|dir| home.at(dir).into());
        let here = ThisComputer::fake(local_os(), dirs.to_vec());
        home.check(&here.probe(&ToolId::ALL).await);
    }

    /// What each program answers to the question for its version. Recorded on 2026-12-24 for the
    /// core tools and helpers without Ruflo, else as documented by the maker.
    #[cfg(unix)]
    fn recorded_answer(id: ToolId) -> Option<(&'static str, &'static str)> {
        Some(match id {
            ToolId::Bd => ("bd version 1.4.2 (Homebrew)", "1.4.2"),
            ToolId::Openspec => ("2.4.2", "2.4.2"),
            ToolId::Gc => (
                r#"{"commit":"unknown","date":"unknown","long":false,"ok":true,"schema_version":"1","version":"1.5.3"}"#,
                "1.5.3",
            ),
            ToolId::Gitnexus => ("1.6.12", "1.6.12"),
            ToolId::Dolt => ("dolt version 2.9.0", "2.9.0"),
            ToolId::Gh => (
                "gh version 2.108.0 (2026-12-16)\nhttps://github.com/cli/cli/releases/tag/v2.108.0",
                "2.108.0",
            ),
            ToolId::Ruflo => ("ruflo v3.7.0", "3.7.0"),
            ToolId::ClaudeCode => ("2.1.356 (Claude Code)", "2.1.356"),
            ToolId::Codex => ("codex-cli 0.180.0", "0.180.0"),
            ToolId::Herdr => ("herdr 0.9.5", "0.9.5"),
            ToolId::Rex => (r#"{"version":"1.0.1","api":{"min":1,"max":3}}"#, "1.0.1"),
            ToolId::Opencode
            | ToolId::Antigravity
            | ToolId::Pi
            | ToolId::Openchamber
            | ToolId::T3code
            | ToolId::Paseo
            | ToolId::Orca => ("1.17.4", "1.17.4"),
            ToolId::Node => ("v26.15.1", "26.15.1"),
            ToolId::Git => ("git version 2.52.0.windows.1", "2.52.0"),
            ToolId::Brew => ("Homebrew 5.0.6\nHomebrew/homebrew-core (git revision 1a2b3c4d5e6; last commit 2026-12-20)", "5.0.6"),
            // It is not started, so its folder tells the version.
            ToolId::Paradev => return None,
        })
    }

    /// Every tool that BeadSpec+ knows, here and at the other end of a connection.
    #[cfg(unix)]
    #[tokio::test]
    async fn every_tool_is_found_missing_too_old_and_broken_in_the_same_way_everywhere() {
        // A program for JavaScript that is too old prints its own version after the error.
        const CRASH: &str = "file:///opt/lib/cli.js:3\nimport { styleText } from 'node:util';\n         ^\nSyntaxError: The requested module 'node:util' has no export named 'styleText'\n    at ModuleJob._instantiate (node:internal/modules/esm/module_job:123:21)\n\nNode.js v18.19.1";
        const TOO_OLD: &str = "0.0.9";
        let say = |text: &str| format!("cat <<'END'\n{text}\nEND");

        let looks = |home: &FakeHome, id: ToolId| {
            // Without the fixed folders, where the computer that runs this test can have the tool.
            let script = remote_script(&[id])
                .replace(
                    "/home/linuxbrew/.linuxbrew/bin:/opt/homebrew/bin:/usr/local/bin:",
                    "",
                )
                .replace("/opt/Orca", &home.at("opt/Orca"));
            assert!(!script.contains("brew/bin"));
            let output = std::process::Command::new("sh")
                .args(["-c", &script, "beadspec", "ssh"])
                .env_clear()
                .env(
                    "PATH",
                    format!("{}:{}:/usr/bin:/bin", home.at("linux"), home.at("bin")),
                )
                .env("HOME", home.at("home"))
                .output()
                .unwrap();
            assert!(output.status.success(), "{id:?} {output:?}");
            let there = parse_remote_probe_output(
                &String::from_utf8(output.stdout).unwrap(),
                EnvironmentKind::Ssh,
                "box".into(),
            );
            let here = ThisComputer::fake(TargetOs::Linux, vec![home.at("bin").into()]);
            // A program without a first line for its shell stands in for Rex. Only a shell starts
            // such a file, so on this computer Rex is checked by its answer alone.
            let only_there = id == ToolId::Rex;
            async move {
                let mut looks = vec![("there", there)];
                if !only_there {
                    looks.push(("here", here.probe(&[id]).await));
                }
                looks
            }
        };

        for id in ToolId::ALL {
            let tool = id.tool();
            let install = |body: &str| {
                let home = FakeHome::new();
                home.program("linux/uname", "echo Linux");
                // A script named rex is another program.
                let start = if id == ToolId::Rex { "" } else { "#!/bin/sh\n" };
                // Pi is known by its folder, which it shares with no other program.
                let file = format!("lib/node_modules/pi-coding-agent/{}", tool.binary);
                home.write(&file, &format!("{start}{body}\n"));
                home.link(&file, &format!("bin/{}", tool.binary));
                home
            };
            let status = |found: &ToolProbeResult| {
                crate::tools::version::classify_status(
                    found.installed,
                    found.installed_version.as_deref(),
                    None,
                    tool.min_supported_version,
                )
            };

            let home = FakeHome::new();
            home.program("linux/uname", "echo Linux");
            for (place, probe) in looks(&home, id).await {
                let found = probe.tool(id);
                if place == "here" || !Path::new("/usr/bin").join(tool.binary).exists() {
                    assert_eq!(status(&found), ToolStatusKind::Missing, "{id:?} {place}");
                    assert_eq!(found.note, None, "{id:?} {place}");
                }
            }

            let Some((answer, version)) = recorded_answer(id) else {
                assert_eq!(tool.version_args, None);
                continue;
            };
            assert_eq!(is_rex(answer), id == ToolId::Rex, "{id:?}");
            for (place, probe) in looks(&install(&say(answer)), id).await {
                let found = probe.tool(id);
                assert_eq!(
                    found.installed_version.as_deref(),
                    Some(version),
                    "{id:?} {place}"
                );
                assert_eq!(status(&found), ToolStatusKind::Installed, "{id:?} {place}");
                assert_eq!(found.note, None, "{id:?} {place}");
            }

            for (place, probe) in looks(&install(&say(&answer.replace(version, TOO_OLD))), id).await
            {
                let expected = match tool.min_supported_version {
                    Some(_) => ToolStatusKind::OutdatedUnsupported,
                    None => ToolStatusKind::Installed,
                };
                assert_eq!(status(&probe.tool(id)), expected, "{id:?} {place}");
            }

            let crash = say(CRASH).replacen("cat", "cat >&2", 1) + "\nexit 1";
            for (place, probe) in looks(&install(&crash), id).await {
                let found = probe.tool(id);
                assert_eq!(found.installed_version, None, "{id:?} {place}");
                let note = found.note.unwrap_or_default();
                if matches!(id, ToolId::Gc | ToolId::Rex) {
                    // Only its answer tells it from other programs with the same name.
                    assert!(note.contains("different program"), "{id:?} {place}: {note}");
                } else {
                    assert!(found.installed, "{id:?} {place}");
                    assert!(
                        note.starts_with("This copy does not work. SyntaxError: The requested"),
                        "{id:?} {place}: {note}"
                    );
                }
            }
        }
    }

    #[test]
    fn a_tool_that_gives_no_answer_is_told_from_one_that_fails() {
        let output = "UNAME_S=Linux\nPATH_bd=/usr/local/bin/bd\nFAIL_bd=124\nPATH_openspec=/usr/local/bin/openspec\nVER_openspec=env: 'node': No such file or directory\nFAIL_openspec=127\nPATH_gh=/usr/bin/gh\nFAIL_gh=1\nDONE=1\n";
        let probe = parse_remote_probe_output(output, EnvironmentKind::Ssh, "box".into());
        for (id, reason) in [
            (ToolId::Bd, TOOK_TOO_LONG),
            (ToolId::Openspec, "env: 'node': No such file or directory"),
            (ToolId::Gh, "It ended with an error and no message."),
        ] {
            let note = probe.tool(id).note.unwrap();
            assert_eq!(note, format!("This copy does not work. {reason}"));
        }
    }

    /// The screen reader would begin to speak, so it must not even be asked for its version.
    #[cfg(unix)]
    #[tokio::test]
    async fn only_the_orca_that_runs_agents_is_started() {
        let home = FakeHome::new();
        let started = home.at("screen-reader-was-started");
        home.program("bin/orca", &format!("touch {started}"));
        home.program("mac/uname", "echo Darwin");
        home.program("linux/uname", "echo Linux");
        // Not the Orca of the computer that runs this test.
        let script = remote_script(&[ToolId::Orca])
            .replace(":/$app:", &format!(":{}:", home.at("none")))
            .replace("/opt/Orca", &home.at("opt/Orca"));
        let look_there = |os| {
            let platform = if os == TargetOs::MacOs {
                "mac"
            } else {
                "linux"
            };
            let output = std::process::Command::new("sh")
                .args(["-c", &script, "beadspec", "ssh"])
                .env_clear()
                .env(
                    "PATH",
                    format!("{}:{}:/usr/bin:/bin", home.at(platform), home.at("bin")),
                )
                .env("HOME", home.at("home"))
                .output()
                .unwrap();
            let output = String::from_utf8(output.stdout).unwrap();
            parse_remote_probe_output(&output, EnvironmentKind::Ssh, "box".into())
                .tool(ToolId::Orca)
        };
        let look_here = |os| {
            let here = ThisComputer {
                orca_dirs: vec![home
                    .at("home/Applications/Orca.app/Contents/Resources/bin")
                    .into()],
                ..ThisComputer::fake(os, vec![home.at("bin").into()])
            };
            async move { here.probe(&[ToolId::Orca]).await.tool(ToolId::Orca) }
        };

        for os in [TargetOs::Linux, TargetOs::MacOs] {
            for found in [look_there(os), look_here(os).await] {
                assert!(!found.installed, "{os:?} {found:?}");
                // On Linux the name `orca` belongs to the screen reader.
                assert_eq!(found.note.is_some(), os == TargetOs::MacOs, "{found:?}");
            }
        }

        let app = "home/Applications/Orca.app/Contents/Resources/bin/orca";
        home.program(app, "echo 1.4.321");
        home.program("bin/orca-ide", "echo 1.4.320");
        for (os, path, version) in [
            (TargetOs::MacOs, app, "1.4.321"),
            (TargetOs::Linux, "bin/orca-ide", "1.4.320"),
        ] {
            for found in [look_there(os), look_here(os).await] {
                assert_eq!(found.resolved_path, Some(home.at(path)), "{os:?}");
                assert_eq!(found.installed_version.as_deref(), Some(version));
            }
        }
        assert!(!Path::new(&started).exists());
    }

    /// nvm-windows, fnm and Scoop put a link to the folder of the current Node.js on `PATH`.
    #[cfg(unix)]
    #[tokio::test]
    async fn npm_is_recognised_behind_a_linked_folder_of_nodejs() {
        for (node, linked) in [
            ("nvm/v24.12.0", "Program Files/nodejs"),
            ("scoop/persist/nodejs/bin", "scoop/apps/nodejs/current/bin"),
        ] {
            let home = FakeHome::new();
            home.program(
                &format!("{node}/node_modules/@openai/codex/bin/codex.js"),
                "",
            );
            home.program(
                &format!("{node}/codex.cmd"),
                r#"echo 0.180.0 # "%dp0%\node_modules\@openai\codex\bin\codex.js""#,
            );
            home.link(node, linked);
            let here = ThisComputer::fake(TargetOs::Windows, vec![home.at(linked).into()]);
            let found = here.probe(&[ToolId::Codex]).await.tool(ToolId::Codex);
            assert_eq!(found.installed_version.as_deref(), Some("0.180.0"));
            let origin = crate::tools::plan::origin(ToolId::Codex, found.copy());
            assert_eq!(origin.method, InstallMethod::Npm, "{found:?}");
        }
    }

    /// Files as npm and Scoop write them on Windows.
    #[cfg(unix)]
    #[test]
    fn the_program_behind_a_windows_start_file_is_found() {
        let home = FakeHome::new();
        home.program("npm/node_modules/@openai/codex/bin/codex.js", "");
        home.write("npm/codex.cmd", "@ECHO off\r\nSETLOCAL\r\nIF EXIST \"%dp0%\\node.exe\" (\r\n  SET \"_prog=%dp0%\\node.exe\"\r\n)\r\nendLocal & \"%_prog%\"  \"%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js\" %*\r\n");
        assert_eq!(
            real_path(Path::new(&home.at("npm/codex.cmd"))),
            Some(home.at("npm/node_modules/@openai/codex/bin/codex.js"))
        );
        home.program("scoop/apps/gh/current/bin/gh.exe", "");
        home.write("scoop/shims/gh.exe", "MZ");
        home.write(
            "scoop/shims/gh.shim",
            &format!(
                "path = \"{}\"\r\n",
                home.at("scoop/apps/gh/current/bin/gh.exe")
            ),
        );
        assert_eq!(
            real_path(Path::new(&home.at("scoop/shims/gh.exe"))),
            Some(home.at("scoop/apps/gh/current/bin/gh.exe"))
        );
    }

    /// The names and addresses are those of the real package managers.
    #[cfg(unix)]
    #[test]
    fn the_owner_of_a_file_comes_with_the_repositories_that_offer_it() {
        let home = FakeHome::new();
        // The programs of this computer, without its own package manager.
        for name in ["sh", "cat", "sed", "awk", "head", "tr"] {
            let real = ["/usr/bin", "/bin"].map(|dir| Path::new(dir).join(name));
            let real = real.into_iter().find(|path| path.exists()).unwrap();
            std::fs::create_dir_all(home.at("bin")).unwrap();
            std::os::unix::fs::symlink(real, home.at(&format!("bin/{name}"))).unwrap();
        }
        let owner = || {
            let script = OWNER_SCRIPT
                .replace("/etc/yum.repos.d", &home.at("repos"))
                .replace("/etc/zypp/repos.d", &home.at("zypp"));
            let output = std::process::Command::new(home.at("bin/sh"))
                .current_dir(home.at("."))
                // As in the look at another computer.
                .args(["-c", &format!("set -f\n{script}owner_of /usr/bin/gh")])
                .env_clear()
                .env("PATH", home.at("bin"))
                .output()
                .unwrap();
            String::from_utf8(output.stdout).unwrap().trim().to_owned()
        };
        home.program("bin/rpm", "printf gh");
        assert_eq!(owner(), "dnf:gh");
        home.write(
            "repos/gh-cli.repo",
            "[gh-cli]\nname=GitHub CLI\nbaseurl = https://cli.github.com/packages/rpm\nenabled=1\n\n[old]\nbaseurl=https://old.example\nenabled=0\n",
        );
        assert_eq!(owner(), "dnf:gh https://cli.github.com/packages/rpm");
        home.write(
            "repos/gh-cli.repo",
            "[fedora]\n#baseurl=http://example.org\nmetalink=https://mirrors.example/metalink?repo=fedora\n",
        );
        assert_eq!(owner(), "dnf:gh https://mirrors.example/metalink?repo");
        std::fs::remove_dir_all(home.at("repos")).unwrap();
        home.write(
            "zypp/oss.repo",
            "[oss]\nenabled=1\nbaseurl=https://download.example/oss/\n",
        );
        assert_eq!(owner(), "dnf:gh https://download.example/oss/");

        home.program("bin/dpkg-query", "echo 'gh: /usr/bin/gh'");
        home.program("bin/apt-cache", "cat policy");
        let versions = "gh:
  Installed: 2.45.0
  Candidate: CANDIDATE
  Version table:
     2.90.0 100
        100 https://cli.github.com/packages stable/main amd64 Packages
 *** 2.45.0 500
        500 http://archive.ubuntu.com/ubuntu noble/universe amd64 Packages
        100 /var/lib/dpkg/status
     2.30.0 100
        100 /var/lib/dpkg/status
";
        for (candidate, expected) in [
            ("2.45.0", "apt:gh http://archive.ubuntu.com/ubuntu"),
            ("2.90.0", "apt:gh https://cli.github.com/packages"),
            ("2.30.0", "apt:gh"),
            ("(none)", "apt:gh"),
        ] {
            home.write("policy", &versions.replace("CANDIDATE", candidate));
            assert_eq!(owner(), expected, "{candidate}");
        }
    }

    /// Multi-arch apt packages, merged /bin paths, ignored /usr/local paths, and disabled dnf
    /// sections with `enabled=0` before or after `baseurl` all resolve the right authority.
    #[cfg(unix)]
    #[test]
    fn owner_script_handles_multiarch_usrmerge_local_and_disabled_repos() {
        let home = FakeHome::new();
        for name in ["sh", "cat", "sed", "awk", "head", "tr"] {
            let real = ["/usr/bin", "/bin"].map(|dir| Path::new(dir).join(name));
            let real = real.into_iter().find(|path| path.exists()).unwrap();
            std::fs::create_dir_all(home.at("bin")).unwrap();
            std::os::unix::fs::symlink(real, home.at(&format!("bin/{name}"))).unwrap();
        }
        let owner_for = |file: &str| {
            let script = OWNER_SCRIPT
                .replace("/etc/yum.repos.d", &home.at("repos"))
                .replace("/etc/zypp/repos.d", &home.at("zypp"));
            let output = std::process::Command::new(home.at("bin/sh"))
                .current_dir(home.at("."))
                .args(["-c", &format!("set -f\n{script}owner_of '{file}'")])
                .env_clear()
                .env("PATH", home.at("bin"))
                .output()
                .unwrap();
            String::from_utf8(output.stdout).unwrap().trim().to_owned()
        };

        // /usr/local and home directories never belong to a distro package manager.
        home.program("bin/rpm", "printf should-not-run");
        assert_eq!(owner_for("/usr/local/bin/node"), "");
        assert_eq!(owner_for("/home/dev/.local/bin/node"), "");

        // dnf repo with enabled=0 BEFORE baseurl is skipped; enabled repo with mirrorlist is kept.
        home.program("bin/rpm", "printf nodejs");
        home.write(
            "repos/nodesource.repo",
            "[disabled-before]\nenabled = 0\nbaseurl = https://deb.nodesource.com/old\n\n\
             [nodesource]\nenabled=1\nbaseurl=https://rpm.nodesource.com/pub_24.x/nodistro/rpm\n\n\
             [fedora]\nmirrorlist = https://mirrors.fedoraproject.org/mirrorlist\n",
        );
        assert_eq!(
            owner_for("/usr/bin/node"),
            "dnf:nodejs https://rpm.nodesource.com/pub_24.x/nodistro/rpm https://mirrors.fedoraproject.org/mirrorlist"
        );

        // apt multi-arch name (`nodejs:amd64`) and usrmerge (`/bin/git` fallback for `/usr/bin/git`).
        home.program(
            "bin/dpkg-query",
            "case \"$2\" in\n\
               /usr/bin/node) echo 'nodejs:amd64: /usr/bin/node' ;;\n\
               /bin/git) echo 'git: /bin/git' ;;\n\
               *) exit 1 ;;\n\
             esac",
        );
        home.program(
            "bin/apt-cache",
            "case \"$2\" in\n\
               nodejs) cat policy-node ;;\n\
               git) cat policy-git ;;\n\
             esac",
        );
        home.write(
            "policy-node",
            "nodejs:\n  Installed: 24.12.0-1nodesource1\n  Candidate: 24.12.0-1nodesource1\n  Version table:\n\
             *** 24.12.0-1nodesource1 500\n        500 https://deb.nodesource.com/node_24.x nodistro/main amd64 Packages\n        100 /var/lib/dpkg/status\n\
                 18.19.1+dfsg-6ubuntu5 500\n        500 http://archive.ubuntu.com/ubuntu noble/universe amd64 Packages\n",
        );
        home.write(
            "policy-git",
            "git:\n  Installed: 1:2.43.0-1ubuntu7\n  Candidate: 1:2.43.0-1ubuntu7\n  Version table:\n\
             *** 1:2.43.0-1ubuntu7 500\n        500 http://archive.ubuntu.com/ubuntu noble/main amd64 Packages\n        100 /var/lib/dpkg/status\n",
        );
        assert_eq!(
            owner_for("/usr/bin/node"),
            "apt:nodejs https://deb.nodesource.com/node_24.x"
        );
        assert_eq!(
            owner_for("/usr/bin/git"),
            "apt:git http://archive.ubuntu.com/ubuntu"
        );
    }

    /// `ps` prints one line without a sign where the program ends.
    #[cfg(unix)]
    #[test]
    fn a_running_program_below_a_folder_with_a_space_is_found() {
        let home = FakeHome::new();
        home.program("John Doe/bin/opencode", "");
        home.program("John Doe/bin/node", "");
        home.program("John Doe/node_modules/@openai/codex/bin/codex.js", "");
        home.program("bin/vim", "");
        let line = |program: &str| home.at(program);
        let is_running = |id, line: String| {
            home.program("bin/ps", &format!("echo '{line}'"));
            let output = std::process::Command::new("sh")
                .args(["-c", PROCESS_SCRIPT])
                .env("PATH", format!("{}:/usr/bin:/bin", home.at("bin")))
                .output()
                .unwrap();
            let output = String::from_utf8(output.stdout).unwrap();
            assert!(!output.contains("secret"), "{output}");
            parse_remote_probe_output(&output, EnvironmentKind::Ssh, "box".into()).is_running(id)
        };
        for (id, line, expected) in [
            (ToolId::Opencode, line("John Doe/bin/opencode"), true),
            (
                ToolId::Opencode,
                format!("{} serve --token secret", line("John Doe/bin/opencode")),
                true,
            ),
            (
                ToolId::Codex,
                format!(
                    "{} {} --token secret",
                    line("John Doe/bin/node"),
                    line("John Doe/node_modules/@openai/codex/bin/codex.js")
                ),
                true,
            ),
            (
                ToolId::Opencode,
                format!("{} {}", line("bin/vim"), line("John Doe/bin/opencode")),
                false,
            ),
            // The file is gone since the start.
            (ToolId::Gc, "/gone/bin/gc supervisor secret".into(), true),
        ] {
            assert_eq!(is_running(id, line.clone()), Some(expected), "{line}");
        }
    }

    #[test]
    fn a_running_tool_is_told_from_other_programs() {
        // Where a space can be part of a path, a tab is the end of the program.
        let runs = |id, line: &str| {
            let line = if line.contains('\t') {
                line.to_owned()
            } else {
                line.replacen(' ', "\t", 1)
            };
            let output = format!("UNAME_S=Linux\nRUN={line}\nDONE=1\n");
            parse_remote_probe_output(&output, EnvironmentKind::Ssh, "box".into()).is_running(id)
        };
        for (id, line, expected) in [
            (ToolId::ClaudeCode, "claude --resume", true),
            (
                ToolId::ClaudeCode,
                r"C:\Users\dev\.local\bin\claude.exe",
                true,
            ),
            (
                ToolId::ClaudeCode,
                "/Applications/Claude.app/Contents/MacOS/Claude",
                false,
            ),
            (ToolId::ClaudeCode, "vim claude", false),
            (
                ToolId::Codex,
                "node /usr/local/lib/node_modules/@openai/codex/bin/codex.js",
                true,
            ),
            (ToolId::Codex, "node /srv/app/server.js", false),
            (
                ToolId::Opencode,
                "C:\\Users\\John Doe\\bin\\opencode.exe\t",
                true,
            ),
            (
                ToolId::Codex,
                "C:\\Program Files\\nodejs\\node.exe\tC:\\Users\\John Doe\\npm\\node_modules\\@openai\\codex\\bin\\codex.js",
                true,
            ),
            (ToolId::Gc, "/opt/homebrew/bin/gc supervisor", true),
            (ToolId::Gc, "gc status", false),
            (
                ToolId::Orca,
                "/Applications/Orca.app/Contents/MacOS/Orca",
                true,
            ),
            (ToolId::Orca, "/usr/bin/python3 /usr/bin/orca", false),
            (ToolId::Dolt, "dolt sql-server", true),
            (
                ToolId::T3code,
                "/Applications/T3 Code (Alpha).app/Contents/MacOS/T3",
                true,
            ),
        ] {
            assert_eq!(runs(id, line), Some(expected), "{line}");
        }
        assert_eq!(
            parse_remote_probe_output("DONE=1\n", EnvironmentKind::Ssh, "box".into())
                .is_running(ToolId::Gc),
            None
        );
    }

    #[test]
    fn folders_of_windows_are_told_from_other_mounts() {
        for (dir, expected) in [
            ("/mnt/c/nodejs", true),
            ("/mnt/d", true),
            ("/mnt/data/bin", false),
            ("/usr/bin", false),
        ] {
            assert_eq!(is_windows_mount(Path::new(dir)), expected, "{dir}");
        }
    }
}

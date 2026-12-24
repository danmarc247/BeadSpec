//! Looks for the programs without starting or changing them.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use super::AgentApp;
use crate::bd::runner::{spawn_managed_with_limit, ManagedOutput};
use crate::tools::plan::TargetOs;
use crate::tools::probe::{TargetEnvironment, TARGET_PATH_SCRIPT};
use crate::tools::version::parse_version;
use crate::tools::EnvironmentKind;

/// Tests get more, because a busy computer can take seconds to start a program.
const VERSION_TIMEOUT: Duration = Duration::from_secs(if cfg!(test) { 60 } else { 6 });
const REMOTE_TIMEOUT: Duration = Duration::from_secs(60);
const OUTPUT_LIMIT: usize = 256 * 1024;

/// With this set, no `rex` command starts a server. Rex documents it.
const REX_ENV: (&str, &str) = ("REX_AUTOSTART", "0");

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum FindingState {
    /// The program is there.
    Found,
    /// Only a folder with its settings is there.
    UsedBefore,
    /// Another program has this name, or a version that BeadSpec cannot recognise.
    NotRecognised,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct AgentAppFinding {
    pub app: AgentApp,
    pub state: FindingState,
    pub path: String,
    pub version: Option<String>,
}

impl AgentAppFinding {
    fn new(app: AgentApp, state: FindingState, path: &Path, version: Option<String>) -> Self {
        Self {
            app,
            state,
            path: path.to_string_lossy().into_owned(),
            version,
        }
    }
}

/// What was found on one computer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct AgentAppsPlace {
    pub kind: EnvironmentKind,
    pub label: String,
    /// `windows`, `macos` or `linux`.
    pub os: String,
    /// Set when the look did not finish. `apps` then says nothing.
    pub error: Option<String>,
    pub apps: Vec<AgentAppFinding>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct AgentAppsReport {
    /// This computer, and the WSL distribution or SSH host of the open project.
    pub places: Vec<AgentAppsPlace>,
    /// BeadSpec's MCP server, if it is installed next to the app.
    pub mcp_program: Option<String>,
}

/// Where to look on this computer. Tests point it at a temporary folder.
pub(crate) struct LocalPlaces {
    pub os: TargetOs,
    pub home: Option<PathBuf>,
    /// The folders on `PATH`.
    pub path: Vec<PathBuf>,
    /// `/`, for programs with a fixed place.
    pub root: PathBuf,
    /// `%LOCALAPPDATA%` and `%ProgramFiles%`.
    pub local_app_data: Option<PathBuf>,
    pub program_files: Option<PathBuf>,
}

impl LocalPlaces {
    pub fn of_this_computer() -> Self {
        let folder = |name: &str| std::env::var_os(name).map(PathBuf::from);
        let path = std::env::var_os("PATH").unwrap_or_default();
        Self {
            os: if cfg!(windows) {
                TargetOs::Windows
            } else if cfg!(target_os = "macos") {
                TargetOs::MacOs
            } else {
                TargetOs::Linux
            },
            home: crate::paths::home_dir(),
            path: std::env::split_paths(&path)
                // Inside WSL, PATH also has Windows folders. Those belong to the other side.
                .filter(|dir| !cfg!(target_os = "linux") || !is_windows_mount(dir))
                .collect(),
            root: PathBuf::from("/"),
            local_app_data: folder("LOCALAPPDATA"),
            program_files: folder("ProgramFiles"),
        }
    }

    /// What the command of `app` is called on this computer.
    pub fn command_name(&self, app: AgentApp) -> &'static str {
        match app {
            AgentApp::Orca if self.os != TargetOs::Linux => ORCA_ELSEWHERE,
            _ => app.command(),
        }
    }

    fn file_names(&self, name: &str) -> Vec<String> {
        if self.os == TargetOs::Windows {
            [".exe", ".cmd"]
                .iter()
                .map(|end| format!("{name}{end}"))
                .collect()
        } else {
            vec![name.to_owned()]
        }
    }

    /// Copies of the command, in the order in which they would be used.
    fn commands(&self, app: AgentApp) -> Vec<PathBuf> {
        let mut dirs = self.path.clone();
        if self.os != TargetOs::Windows {
            dirs.extend(self.home.iter().map(|home| home.join(".local/bin")));
        }
        match app {
            AgentApp::Paradev => dirs.extend(self.home.iter().map(|h| h.join(".paradev/bin"))),
            AgentApp::HerdrTerminal => dirs.extend(self.windows_app(&["Programs", "Herdr", "bin"])),
            AgentApp::HerdrCore => dirs.extend(self.windows_app(&["Programs", "herdr-core"])),
            AgentApp::Rex => dirs.extend(self.program_files.iter().map(|p| p.join("Rex Server"))),
            AgentApp::Orca => dirs.extend(self.orca_folders()),
            _ => {}
        }
        programs_in(&dirs, &self.file_names(self.command_name(app)))
            .filter(|file| app != AgentApp::Orca || self.is_orca(file))
            .collect()
    }

    /// Orca's app has its command inside.
    fn orca_folders(&self) -> Vec<PathBuf> {
        match self.os {
            TargetOs::Linux => vec![self.root.join("opt/Orca/resources/bin")],
            TargetOs::MacOs => std::iter::once(&self.root)
                .chain(&self.home)
                .map(|base| base.join("Applications/Orca.app/Contents/Resources/bin"))
                .collect(),
            TargetOs::Windows => self
                .windows_app(&["Programs", "orca", "resources", "bin"])
                .into_iter()
                .collect(),
        }
    }

    /// Other programs are called `orca` too: the screen reader of GNOME, and a tool by
    /// Plotly. So the place counts, and nothing is started to find out.
    fn is_orca(&self, file: &Path) -> bool {
        match self.os {
            // Only Orca uses the name `orca-ide`.
            TargetOs::Linux => true,
            TargetOs::MacOs => dunce::canonicalize(file)
                .is_ok_and(|real| real.ends_with("Contents/Resources/bin/orca")),
            TargetOs::Windows => file.parent().is_some_and(|bin| {
                bin.ends_with("resources/bin")
                    && bin
                        .ancestors()
                        .nth(2)
                        .is_some_and(|app| app.join("Orca.exe").is_file())
            }),
        }
    }

    /// A program called `orca` that is not Orca. It is never started: the screen reader
    /// would begin to speak.
    fn other_orca(&self) -> Option<AgentAppFinding> {
        let path = programs_in(&self.path, &self.file_names(ORCA_ELSEWHERE)).next()?;
        let state = FindingState::NotRecognised;
        Some(AgentAppFinding::new(AgentApp::Orca, state, &path, None))
    }

    fn windows_app(&self, parts: &[&str]) -> Option<PathBuf> {
        (self.os == TargetOs::Windows).then_some(())?;
        let base = self.local_app_data.clone()?;
        Some(parts.iter().fold(base, |path, part| path.join(part)))
    }

    /// Desktop apps with a fixed place. They are never started to ask for a version.
    fn desktop_apps(&self, app: AgentApp) -> Vec<PathBuf> {
        let home = |path: &str| self.home.as_ref().map(|home| home.join(path));
        let candidates: Vec<Option<PathBuf>> = match self.os {
            TargetOs::MacOs => {
                let bundles: &[&str] = match app {
                    AgentApp::T3code => &["T3 Code (Beta).app", "T3 Code.app"],
                    AgentApp::Paseo => &["Paseo.app"],
                    AgentApp::HerdrDesktop => &["Herdr.app"],
                    AgentApp::Rex => &["Rex.app"],
                    AgentApp::Paradev => &["Paradev.app", "Superset.app"],
                    AgentApp::Openchamber => &["OpenChamber.app"],
                    // Orca's app is found by the command inside it.
                    AgentApp::HerdrTerminal | AgentApp::HerdrCore | AgentApp::Orca => &[],
                };
                bundles
                    .iter()
                    .flat_map(|name| {
                        [
                            Some(self.root.join("Applications").join(name)),
                            home("Applications").map(|dir| dir.join(name)),
                        ]
                    })
                    .collect()
            }
            TargetOs::Linux => match app {
                AgentApp::T3code => vec![Some(self.root.join("opt/T3 Code (Beta)"))],
                AgentApp::Paseo => vec![
                    Some(self.root.join("usr/bin/Paseo")),
                    Some(self.root.join("opt/Paseo/Paseo")),
                    home("Applications/Paseo.AppImage"),
                ],
                _ => vec![],
            },
            TargetOs::Windows => match app {
                AgentApp::Paseo => vec![self.windows_app(&["Programs", "Paseo", "Paseo.exe"])],
                AgentApp::Rex => vec![self.windows_app(&["Superlogical", "Rex", "rexapp.exe"])],
                AgentApp::Openchamber => {
                    vec![self.windows_app(&["Programs", "@openchamberelectron", "OpenChamber.exe"])]
                }
                _ => vec![],
            },
        };
        candidates
            .into_iter()
            .flatten()
            .filter(|p| p.exists())
            .collect()
    }

    /// Folders that a program leaves behind.
    fn traces(&self, app: AgentApp) -> Vec<PathBuf> {
        let names: &[&str] = match app {
            AgentApp::T3code => &[".t3"],
            AgentApp::Paseo => &[".paseo"],
            AgentApp::HerdrTerminal => &[".config/herdr"],
            AgentApp::HerdrDesktop => &[".config/herdr-app"],
            AgentApp::HerdrCore | AgentApp::Rex => &[],
            AgentApp::Paradev => &[".paradev"],
            AgentApp::Openchamber => &[".config/openchamber"],
            // Old screen readers used `~/.orca` too, but not this folder.
            AgentApp::Orca => &[".orca/agent-hooks"],
        };
        let Some(home) = &self.home else {
            return vec![];
        };
        names
            .iter()
            .map(|name| home.join(name))
            .filter(|path| path.is_dir())
            .collect()
    }

    /// Paradev was called Superset, and Apache Superset uses the same folder.
    fn old_paradev(&self) -> Option<AgentAppFinding> {
        let path = self.home.as_ref()?.join(".superset");
        let state = FindingState::NotRecognised;
        path.is_dir()
            .then(|| AgentAppFinding::new(AgentApp::Paradev, state, &path, None))
    }

    /// OpenChamber also comes as an extension of VS Code: the folder has the version.
    fn vscode_extension(&self) -> Option<AgentAppFinding> {
        let home = self.home.as_ref()?;
        [".vscode/extensions", ".vscode-server/extensions"]
            .iter()
            .filter_map(|dir| std::fs::read_dir(home.join(dir)).ok())
            .flat_map(|entries| entries.flatten())
            .find_map(|entry| {
                let name = entry.file_name().to_string_lossy().into_owned();
                let version = name.strip_prefix(VSCODE_PREFIX)?;
                Some(AgentAppFinding::new(
                    AgentApp::Openchamber,
                    FindingState::Found,
                    &entry.path(),
                    parse_version(version).map(|version| version.to_string()),
                ))
            })
    }

    /// The command of `app`, if it is really that program.
    pub async fn command(&self, app: AgentApp) -> Option<AgentAppFinding> {
        let copies = self.commands(app);
        if app != AgentApp::Rex {
            let path = copies.first()?;
            let version = match app.tells_version() {
                true => ask_version(path).await,
                false => None,
            };
            return Some(AgentAppFinding::new(
                app,
                FindingState::Found,
                path,
                version,
            ));
        }
        for path in copies.iter().filter(|path| !is_script(path)) {
            if let Some(version) = ask_rex(path).await {
                return Some(AgentAppFinding::new(
                    app,
                    FindingState::Found,
                    path,
                    Some(version),
                ));
            }
        }
        let path = copies.first()?;
        Some(AgentAppFinding::new(
            app,
            FindingState::NotRecognised,
            path,
            None,
        ))
    }

    async fn find(&self, app: AgentApp) -> Vec<AgentAppFinding> {
        let mut found: Vec<_> = self.command(app).await.into_iter().collect();
        found.extend(self.desktop_apps(app).into_iter().map(|path| {
            let version = bundle_version(&path);
            AgentAppFinding::new(app, FindingState::Found, &path, version)
        }));
        if app == AgentApp::Openchamber {
            found.extend(self.vscode_extension());
        }
        if !found.iter().any(|f| f.state == FindingState::Found) {
            found.extend(
                self.traces(app)
                    .first()
                    .map(|path| AgentAppFinding::new(app, FindingState::UsedBefore, path, None)),
            );
        }
        if app == AgentApp::Paradev && found.is_empty() {
            found.extend(self.old_paradev());
        }
        if app == AgentApp::Orca && found.is_empty() {
            found.extend(self.other_orca());
        }
        found
    }

    pub async fn find_all(&self, wanted: &[AgentApp]) -> Vec<AgentAppFinding> {
        let mut apps = Vec::new();
        for &app in wanted {
            apps.extend(self.find(app).await);
        }
        apps
    }
}

const VSCODE_PREFIX: &str = "fedaykindev.openchamber-";

/// The command of Orca on macOS and Windows. On Linux this is the screen reader.
const ORCA_ELSEWHERE: &str = "orca";

fn programs_in<'a>(dirs: &'a [PathBuf], names: &'a [String]) -> impl Iterator<Item = PathBuf> + 'a {
    dirs.iter()
        .filter(|dir| dir.is_absolute())
        .flat_map(move |dir| names.iter().map(move |name| dir.join(name)))
        .filter(|file| is_program(file))
}

fn is_windows_mount(dir: &Path) -> bool {
    let text = dir.to_string_lossy();
    let mut parts = text.split('/').skip(1);
    parts.next() == Some("mnt") && parts.next().is_some_and(|drive| drive.len() == 1)
}

fn is_program(path: &Path) -> bool {
    let Ok(meta) = path.metadata() else {
        return false;
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.is_file() && meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    meta.is_file()
}

/// The version in `Contents/Info.plist` of a Mac app, if that file is text.
fn bundle_version(app: &Path) -> Option<String> {
    let plist = std::fs::read_to_string(app.join("Contents/Info.plist")).ok()?;
    let (_, rest) = plist.split_once("<key>CFBundleShortVersionString</key>")?;
    let (value, _) = rest.split_once("</string>")?;
    parse_version(value.rsplit('>').next()?).map(|version| version.to_string())
}

async fn output_of(path: &Path, args: &[&str], env: &[(&str, &str)]) -> Option<String> {
    let out = spawn_managed_with_limit(
        &path.to_string_lossy(),
        args,
        &std::env::temp_dir(),
        VERSION_TIMEOUT,
        env,
        OUTPUT_LIMIT,
    )
    .await
    .ok()?;
    (out.exit_code == Some(0)).then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

async fn ask_version(path: &Path) -> Option<String> {
    let text = output_of(path, &["--version"], &[]).await?;
    parse_version(&text).map(|version| version.to_string())
}

/// RexOps and other programs are also called `rex`. Theirs are scripts, which are not run.
fn is_script(path: &Path) -> bool {
    let mut start = [0; 2];
    std::fs::File::open(path)
        .and_then(|mut file| std::io::Read::read_exact(&mut file, &mut start))
        .map_or(true, |()| &start == b"#!")
}

async fn ask_rex(path: &Path) -> Option<String> {
    rex_version(&output_of(path, &["version", "--json"], &[REX_ENV]).await?)
}

/// `rex version --json` has the version of Rex and of its API, in documented but not
/// further described fields.
fn rex_version(output: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(output.trim()).ok()?;
    let fields = value.as_object()?;
    let has_api = fields
        .keys()
        .any(|key| key.to_ascii_lowercase().contains("api"));
    if !has_api {
        return None;
    }
    parse_version(&fields.get("version")?.to_string()).map(|version| version.to_string())
}

/// Runs after [`TARGET_PATH_SCRIPT`] in a WSL distribution or on an SSH host. `$1` is put
/// before fixed places, for tests; the other arguments are the commands to look for. Prints `<state> <command>|<path>|<version text>`.
const REMOTE_SCRIPT: &str = r#"
root=$1
shift
wanted=" $* "
wants() { case "$wanted" in *" $1 "*) ;; *) return 1 ;; esac; }
say() { wants "$2" && printf '%s %s|%s|%s\n' "$1" "$2" "$3" "$4"; }
first_line() { head -n 1 | tr '\r\n|' '   '; }
runs() { [ -f "$1" ] && [ -x "$1" ]; }
search="$PATH:$HOME/.paradev/bin"

for app in t3 paseo herdr herdr-app herdr-core paradev openchamber orca-ide; do
  wants "$app" || continue
  IFS=:
  for dir in $search; do
    unset IFS
    if runs "$dir/$app"; then
      case $app in
        # Their commands can start a service or rename folders.
        herdr-core|paradev) version= ;;
        *) version=$("$dir/$app" --version 2>/dev/null </dev/null | first_line) ;;
      esac
      say found "$app" "$dir/$app" "$version"
      break
    fi
  done
  unset IFS
done

other=
IFS=:
for dir in $PATH; do
  unset IFS
  if wants rex && runs "$dir/rex"; then
    if [ "$(head -c 2 "$dir/rex" | tr -d '\000')" != '#!' ]; then
      out=$(REX_AUTOSTART=0 "$dir/rex" version --json 2>/dev/null </dev/null | tr '\r\n|' '   ')
      case "$out" in
        *'"version"'*) say rex rex "$dir/rex" "$out"; other=; break ;;
      esac
    fi
    other=${other:-$dir/rex}
  fi
done
unset IFS
if [ -n "$other" ]; then say other rex "$other" ''; fi

# On a Mac, Orca's command is a link into its app. Any other `orca` is another program, such
# as the screen reader of GNOME, and is never started.
other=
if wants orca-ide; then
  # Only a colon from a variable divides the list.
  search="$PATH:$root/Applications/Orca.app/Contents/Resources/bin"
  IFS=:
  for dir in $search; do
    unset IFS
    runs "$dir/orca" || continue
    case "$dir/orca|$(readlink "$dir/orca")" in
      */Contents/Resources/bin/orca'|'* | */Contents/Resources/bin/orca)
        say found orca-ide "$dir/orca" "$("$dir/orca" --version 2>/dev/null </dev/null | first_line)"
        other=
        break ;;
    esac
    other=${other:-$dir/orca}
  done
  unset IFS
fi
other_orca=$other

there() { if [ -e "$2" ]; then say found "$1" "$2" ''; fi; }
there t3 "$root/opt/T3 Code (Beta)"
there paseo "$root/usr/bin/Paseo"
there paseo "$root/opt/Paseo/Paseo"
there paseo "$HOME/Applications/Paseo.AppImage"
there paseo "$root/Applications/Paseo.app"
there herdr-app "$HOME/Applications/Herdr.app"
there herdr-app "$root/Applications/Herdr.app"
there paradev "$root/Applications/Paradev.app"
there openchamber "$root/Applications/OpenChamber.app"

set +f
for dir in "$HOME"/.vscode/extensions/fedaykindev.openchamber-* "$HOME"/.vscode-server/extensions/fedaykindev.openchamber-*; do
  if [ -d "$dir" ]; then say found openchamber "$dir" "${dir##*/fedaykindev.openchamber-}"; break; fi
done

used() { if [ -d "$2" ]; then say used "$1" "$2" ''; fi; }
used t3 "$HOME/.t3"
used paseo "$HOME/.paseo"
used herdr "$HOME/.config/herdr"
used herdr-app "$HOME/.config/herdr-app"
used paradev "$HOME/.paradev"
# Paradev was called Superset, and Apache Superset uses the same folder.
if [ -d "$HOME/.superset" ]; then say maybe paradev "$HOME/.superset" ''; fi
used openchamber "$HOME/.config/openchamber"
used orca-ide "$HOME/.orca/agent-hooks"
if [ -n "$other_orca" ]; then say maybe orca-ide "$other_orca" ''; fi
printf 'OS %s\n' "$(uname -s)"
echo DONE
"#;

/// The system and the findings, or `None` if the script did not reach its end.
fn read_remote(stdout: &str) -> Option<(TargetOs, Vec<AgentAppFinding>)> {
    if stdout.lines().last()?.trim() != "DONE" {
        return None;
    }
    let os = match stdout.lines().find_map(|line| line.strip_prefix("OS ")) {
        Some(name) if name.trim() == "Darwin" => TargetOs::MacOs,
        _ => TargetOs::Linux,
    };
    let commands: HashMap<_, _> = AgentApp::ALL
        .into_iter()
        .map(|app| (app.command(), app))
        .collect();
    let mut apps: Vec<AgentAppFinding> = Vec::new();
    for line in stdout.lines() {
        let Some((state, rest)) = line.split_once(' ') else {
            continue;
        };
        let mut parts = rest.splitn(3, '|');
        let (Some(name), Some(path), Some(text)) = (parts.next(), parts.next(), parts.next())
        else {
            continue;
        };
        let Some(&app) = commands.get(name) else {
            continue;
        };
        let version = match state {
            "rex" => rex_version(text),
            _ => parse_version(text).map(|version| version.to_string()),
        };
        let state = match state {
            "found" => FindingState::Found,
            "rex" if version.is_some() => FindingState::Found,
            "rex" | "other" => FindingState::NotRecognised,
            "used" if !apps.iter().any(|known| known.app == app) => FindingState::UsedBefore,
            "maybe" if !apps.iter().any(|known| known.app == app) => FindingState::NotRecognised,
            _ => continue,
        };
        apps.push(AgentAppFinding::new(app, state, Path::new(path), version));
    }
    Some((os, apps))
}

fn remote_place(
    kind: EnvironmentKind,
    label: String,
    output: Result<ManagedOutput, String>,
) -> AgentAppsPlace {
    let read = output.and_then(|output| {
        read_remote(&String::from_utf8_lossy(&output.stdout)).ok_or_else(|| {
            let detail = String::from_utf8_lossy(&output.stderr);
            format!("The search did not finish. {}", detail.trim())
        })
    });
    let (os, apps, error) = match read {
        Ok((os, apps)) => (os, apps, None),
        Err(error) => (TargetOs::Linux, vec![], Some(error)),
    };
    AgentAppsPlace {
        kind,
        label,
        os: os.as_str().into(),
        error,
        apps,
    }
}

fn mcp_program() -> Option<String> {
    let name = if cfg!(windows) {
        "beadspec-mcp.exe"
    } else {
        "beadspec-mcp"
    };
    let path = std::env::current_exe().ok()?.parent()?.join(name);
    path.is_file().then(|| path.to_string_lossy().into_owned())
}

/// Looks on this computer, because desktop apps run here, and where the project lives,
/// because agents can run there. Looks for nothing but `wanted`.
pub(crate) async fn find_agent_apps(
    target_path: Option<&str>,
    wanted: &[AgentApp],
) -> Result<AgentAppsReport, String> {
    let target = TargetEnvironment::resolve(target_path)?;
    let local = LocalPlaces::of_this_computer();
    let mut places = vec![AgentAppsPlace {
        kind: EnvironmentKind::Local,
        label: format!("This computer ({})", local.os.display_name()),
        os: local.os.as_str().into(),
        error: None,
        apps: local.find_all(wanted).await,
    }];
    let script = format!("{TARGET_PATH_SCRIPT}{REMOTE_SCRIPT}");
    let command = |place: &'static str| {
        let names = wanted.iter().map(|app| app.command());
        let start = ["sh", "-c", &script, "beadspec", place, ""];
        start.into_iter().chain(names).collect::<Vec<_>>()
    };
    match target {
        TargetEnvironment::Local => {}
        TargetEnvironment::Wsl(wsl) => {
            let output = wsl
                .with_path("/")?
                .run_with_options(&command("wsl"), &[], REMOTE_TIMEOUT, OUTPUT_LIMIT)
                .await;
            let label = format!("WSL: {}", wsl.distro);
            places.push(remote_place(EnvironmentKind::Wsl, label, output));
        }
        TargetEnvironment::Ssh(ssh) => {
            let output = ssh
                .with_path("/")?
                .run_with_timeout(&command("ssh"), REMOTE_TIMEOUT)
                .await;
            let label = format!("SSH host: {}", ssh.host_label());
            places.push(remote_place(EnvironmentKind::Ssh, label, output));
        }
    }
    Ok(AgentAppsReport {
        places,
        mcp_program: mcp_program(),
    })
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    #[cfg(unix)]
    use crate::test_programs::write_program;

    /// Built from the description in Rex's docs, not recorded.
    const REX_ANSWER: &str = r#"{"version":"1.0.1","api":{"min":1,"max":3}}"#;

    /// A temporary computer: its own home, root and PATH, with nothing of the real one.
    pub struct Computer {
        pub dir: tempfile::TempDir,
        pub places: LocalPlaces,
    }

    impl Computer {
        pub fn new(os: TargetOs) -> Self {
            let dir = tempfile::tempdir().unwrap();
            let at = |name: &str| {
                let path = dir.path().join(name);
                std::fs::create_dir_all(&path).unwrap();
                path
            };
            let places = LocalPlaces {
                os,
                home: Some(at("home")),
                path: vec![at("bin")],
                root: at("root"),
                local_app_data: Some(at("local-app-data")),
                program_files: Some(at("program-files")),
            };
            Self { places, dir }
        }

        pub fn file(&self, name: &str, text: &str) -> PathBuf {
            let path = self.dir.path().join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, text).unwrap();
            path
        }

        /// A program that writes down how it was called and prints `output`.
        #[cfg(unix)]
        pub fn program(&self, name: &str, output: &str) -> PathBuf {
            let log = self.dir.path().join("calls");
            let command = name.rsplit('/').next().unwrap();
            let text = format!(
                "#!/bin/sh\nprintf '%s\\n' '{command}' \"$@\" >> '{}'\nprintf '%s\\n' '{output}'\n",
                log.display()
            );
            let path = self.dir.path().join(name);
            write_program(&path, text);
            path
        }

        /// Without `#!` as its first line it passes for a compiled program, which a shell
        /// runs all the same.
        #[cfg(unix)]
        pub fn rex(&self, first_line: &str) -> PathBuf {
            let log = self.dir.path().join("calls");
            let text = format!(
                "{first_line}printf '%s\n' \"rex autostart=$REX_AUTOSTART $*\" >> '{}'\nprintf '%s\\n' '{REX_ANSWER}'\n",
                log.display()
            );
            let path = self.dir.path().join("bin/rex");
            write_program(&path, text);
            path
        }

        /// The names and arguments of every program that ran, one per line.
        #[cfg(unix)]
        pub fn calls(&self) -> String {
            std::fs::read_to_string(self.dir.path().join("calls")).unwrap_or_default()
        }
    }

    fn states(apps: &[AgentAppFinding]) -> Vec<(AgentApp, FindingState, Option<&str>)> {
        apps.iter()
            .map(|found| (found.app, found.state, found.version.as_deref()))
            .collect()
    }

    #[tokio::test]
    async fn finds_nothing_on_an_empty_computer() {
        for os in [TargetOs::Linux, TargetOs::MacOs, TargetOs::Windows] {
            assert_eq!(
                Computer::new(os).places.find_all(&AgentApp::ALL).await,
                vec![]
            );
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn asks_only_harmless_programs_for_their_version() {
        let computer = Computer::new(TargetOs::Linux);
        for (name, output) in [
            ("t3", "0.1.17"),
            ("paseo", "0.22.4"),
            ("herdr", "herdr 0.9.5"),
            ("herdr-app", "herdr-app 0.1.21"),
            ("herdr-core", "started"),
            ("hc", "started"),
            ("paradev", "renamed"),
            ("superset", "Apache Superset"),
            ("openchamber", "2.11.2"),
            ("orca-ide", "1.4.321"),
            ("orca", "speaking"),
        ] {
            computer.program(&format!("bin/{name}"), output);
        }
        let apps = computer.places.find_all(&AgentApp::ALL).await;
        use AgentApp::*;
        use FindingState::Found;
        assert_eq!(
            states(&apps),
            [
                (T3code, Found, Some("0.1.17")),
                (Paseo, Found, Some("0.22.4")),
                (HerdrTerminal, Found, Some("0.9.5")),
                (HerdrDesktop, Found, Some("0.1.21")),
                (HerdrCore, Found, None),
                (Paradev, Found, None),
                (Openchamber, Found, Some("2.11.2")),
                (Orca, Found, Some("1.4.321")),
            ]
        );
        assert_eq!(
            computer.calls(),
            "t3\n--version\npaseo\n--version\nherdr\n--version\nherdr-app\n--version\nopenchamber\n--version\norca-ide\n--version\n"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn the_screen_reader_called_orca_is_never_started() {
        let computer = Computer::new(TargetOs::Linux);
        computer.program("bin/orca", "speaking");
        let find = || computer.places.find_all(&[AgentApp::Orca]);
        assert_eq!(
            states(&find().await),
            [(AgentApp::Orca, FindingState::NotRecognised, None)]
        );
        assert!(computer.places.command(AgentApp::Orca).await.is_none());

        computer.file("home/.orca/agent-hooks/x", "");
        assert_eq!(
            states(&find().await),
            [(AgentApp::Orca, FindingState::UsedBefore, None)]
        );
        computer.program("root/opt/Orca/resources/bin/orca-ide", "1.4.321");
        assert_eq!(
            states(&find().await),
            [(AgentApp::Orca, FindingState::Found, Some("1.4.321"))]
        );
        assert_eq!(computer.calls(), "orca-ide\n--version\n");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn on_a_mac_the_link_into_the_app_tells_orca_from_others() {
        let computer = Computer::new(TargetOs::MacOs);
        let link = computer.dir.path().join("bin/orca");
        let find = || computer.places.find_all(&[AgentApp::Orca]);
        let other = computer.program(
            "root/Applications/plot/orca.app/Contents/MacOS/orca",
            "1.3.1",
        );
        std::os::unix::fs::symlink(other, &link).unwrap();
        assert_eq!(
            states(&find().await),
            [(AgentApp::Orca, FindingState::NotRecognised, None)]
        );
        assert_eq!(computer.calls(), "");

        let app = "root/Applications/Orca.app/Contents/Resources/bin/orca";
        let real = computer.program(app, "1.4.321");
        let found = [(AgentApp::Orca, FindingState::Found, Some("1.4.321"))];
        assert_eq!(states(&find().await), found);
        std::fs::remove_file(&link).unwrap();
        std::os::unix::fs::symlink(real, &link).unwrap();
        let apps = find().await;
        assert_eq!(states(&apps), found);
        assert_eq!(apps[0].path, link.to_str().unwrap());
    }

    #[tokio::test]
    async fn on_windows_the_app_next_to_the_command_tells_orca_from_others() {
        let computer = Computer::new(TargetOs::Windows);
        let find = || computer.places.find_all(&[AgentApp::Orca]);
        // On Unix a file has to be executable to count as a program.
        let program = |name: &str| {
            let path = computer.file(name, "");
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
            }
            path
        };
        program("bin/orca.exe");
        assert_eq!(
            states(&find().await),
            [(AgentApp::Orca, FindingState::NotRecognised, None)]
        );
        let command = program("local-app-data/Programs/orca/resources/bin/orca.exe");
        computer.file("local-app-data/Programs/orca/Orca.exe", "");
        let apps = find().await;
        assert_eq!(states(&apps), [(AgentApp::Orca, FindingState::Found, None)]);
        // As paths, because Windows accepts both separators.
        assert_eq!(Path::new(&apps[0].path), command);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_rex_that_is_a_script_is_another_program_and_is_not_run() {
        let computer = Computer::new(TargetOs::Linux);
        computer.program("bin/rex", r#"{"version":"1.0.1","api_version":3}"#);
        let apps = computer.places.find_all(&AgentApp::ALL).await;
        assert_eq!(
            states(&apps),
            [(AgentApp::Rex, FindingState::NotRecognised, None)]
        );
        assert_eq!(computer.calls(), "");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn asks_rex_without_starting_its_server() {
        let computer = Computer::new(TargetOs::Linux);
        let rex = computer.rex("#!/bin/sh\n");
        assert_eq!(ask_rex(&rex).await.as_deref(), Some("1.0.1"));
        assert_eq!(computer.calls(), "rex autostart=0 version --json\n");
    }

    #[test]
    fn rex_is_recognised_by_its_answer() {
        assert_eq!(rex_version(REX_ANSWER).as_deref(), Some("1.0.1"));
        for other in ["", "rex 1.0.1", "[]", "{}", r#"{"version":"1.14.0"}"#] {
            assert_eq!(rex_version(other), None, "{other}");
        }
    }

    #[tokio::test]
    async fn an_old_settings_folder_is_not_an_installation() {
        let computer = Computer::new(TargetOs::Linux);
        computer.file("home/.superset/x", "");
        computer.file("home/.t3/userdata/settings.json", "not read");
        let apps = computer.places.find_all(&AgentApp::ALL).await;
        assert_eq!(
            states(&apps),
            [
                (AgentApp::T3code, FindingState::UsedBefore, None),
                (AgentApp::Paradev, FindingState::NotRecognised, None),
            ]
        );
    }

    #[tokio::test]
    async fn finds_mac_apps_with_the_version_in_their_folder() {
        let computer = Computer::new(TargetOs::MacOs);
        computer.file(
            "root/Applications/Superset.app/Contents/Info.plist",
            "<dict><key>CFBundleShortVersionString</key>\n<string>2.0.23</string></dict>",
        );
        computer.file(
            "home/Applications/Herdr.app/Contents/Info.plist",
            "bplist00",
        );
        let apps = computer.places.find_all(&AgentApp::ALL).await;
        assert_eq!(
            states(&apps),
            [
                (AgentApp::HerdrDesktop, FindingState::Found, None),
                (AgentApp::Paradev, FindingState::Found, Some("2.0.23")),
            ]
        );
    }

    #[tokio::test]
    async fn finds_windows_apps_and_the_vs_code_extension() {
        let computer = Computer::new(TargetOs::Windows);
        computer.file("local-app-data/Programs/Paseo/Paseo.exe", "");
        computer.file("local-app-data/Superlogical/Rex/rexapp.exe", "");
        computer.file(
            "home/.vscode/extensions/fedaykindev.openchamber-2.11.2/package.json",
            "{}",
        );
        let apps = computer.places.find_all(&AgentApp::ALL).await;
        use FindingState::Found;
        assert_eq!(
            states(&apps),
            [
                (AgentApp::Paseo, Found, None),
                (AgentApp::Rex, Found, None),
                (AgentApp::Openchamber, Found, Some("2.11.2")),
            ]
        );
    }

    #[test]
    fn windows_folders_inside_wsl_are_recognised() {
        assert!(is_windows_mount(Path::new("/mnt/c/Users/dev/npm")));
        assert!(!is_windows_mount(Path::new("/mnt/data/bin")));
        assert!(!is_windows_mount(Path::new("/usr/bin")));
    }

    /// The script for WSL and SSH, run in a shell that sees only the temporary computer.
    #[cfg(unix)]
    #[test]
    fn the_remote_script_finds_the_same_without_starting_anything() {
        let computer = Computer::new(TargetOs::Linux);
        for tool in ["head", "tr", "uname", "readlink"] {
            let real = ["/usr/bin", "/bin"]
                .iter()
                .map(|dir| Path::new(dir).join(tool))
                .find(|path| path.is_file())
                .unwrap();
            std::os::unix::fs::symlink(real, computer.dir.path().join("bin").join(tool)).unwrap();
        }
        computer.program("bin/t3", "0.1.17");
        computer.program("bin/herdr-core", "started");
        computer.program("bin/hc", "started");
        computer.program("bin/rex", r#"{"version":"1.14.0"}"#);
        computer.program("home/.paradev/bin/paradev", "renamed");
        computer.program("bin/orca", "speaking");
        computer.file("home/.t3/settings.json", "");
        computer.file("home/.superset/x", "");
        computer.file("home/.config/openchamber/x", "");
        computer.file("root/opt/Paseo/Paseo", "");
        let look = |wanted: &[AgentApp]| {
            let output = std::process::Command::new("/bin/sh")
                .args(["-c", REMOTE_SCRIPT, "beadspec"])
                .arg(computer.dir.path().join("root"))
                .args(wanted.iter().map(|app| app.command()))
                .env_clear()
                .env("HOME", computer.dir.path().join("home"))
                .env("PATH", computer.dir.path().join("bin"))
                .output()
                .unwrap();
            String::from_utf8(output.stdout).unwrap()
        };
        let (_, apps) = read_remote(&look(&AgentApp::ALL)).unwrap();
        use AgentApp::*;
        use FindingState::*;
        assert_eq!(
            states(&apps),
            [
                (T3code, Found, Some("0.1.17")),
                (HerdrCore, Found, None),
                (Paradev, Found, None),
                (Rex, NotRecognised, None),
                (Paseo, Found, None),
                (Openchamber, UsedBefore, None),
                (Orca, NotRecognised, None),
            ]
        );
        assert_eq!(computer.calls(), "t3\n--version\n");

        // Nothing else is looked at, so nothing else can run.
        let (_, apps) = read_remote(&look(&[Paseo])).unwrap();
        assert_eq!(states(&apps), [(Paseo, Found, None)]);
        assert_eq!(computer.calls(), "t3\n--version\n");

        computer.rex("");
        let (_, apps) = read_remote(&look(&AgentApp::ALL)).unwrap();
        assert!(states(&apps).contains(&(Rex, Found, Some("1.0.1"))));
        assert!(computer
            .calls()
            .ends_with("rex autostart=0 version --json\n"));

        let calls = computer.calls();
        let orca = [(Orca, Found, Some("1.4.321"))];
        computer.program("bin/orca-ide", "1.4.321");
        let (_, apps) = read_remote(&look(&[Orca])).unwrap();
        assert_eq!(states(&apps), orca);
        std::fs::remove_file(computer.dir.path().join("bin/orca-ide")).unwrap();
        computer.program(
            "root/Applications/Orca.app/Contents/Resources/bin/orca",
            "1.4.321",
        );
        let (_, apps) = read_remote(&look(&[Orca])).unwrap();
        assert_eq!(states(&apps), orca);
        assert_eq!(
            computer.calls(),
            format!("{calls}orca-ide\n--version\norca\n--version\n")
        );
    }

    #[test]
    fn a_remote_look_that_broke_off_is_an_error_and_not_nothing_installed() {
        let output = ManagedOutput {
            stdout: b"found t3|/usr/bin/t3|0.1.17\n".to_vec(),
            stderr: b"connection closed".to_vec(),
            exit_code: Some(255),
            truncated: false,
        };
        let place = remote_place(EnvironmentKind::Ssh, "SSH host: build".into(), Ok(output));
        assert_eq!(place.apps, vec![]);
        assert!(place.error.unwrap().contains("connection closed"));
    }
}

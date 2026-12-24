//! Looks at the place a project may live in, before it is added: this computer, a WSL
//! distribution or an SSH host. Nothing here writes, and nothing asks for a password.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;

use crate::bd::runner::ManagedOutput;
use crate::commands::project::{
    detect_capabilities_for_path, parse_remote_capabilities, ProjectCapabilities,
    REMOTE_CAPABILITIES_PROBE,
};
use crate::ssh::SshWorkspace;
use crate::tools::probe::TargetEnvironment;
use crate::wsl::decode_wsl_output;

/// What stands in the way. The interface has the words and the next step for each one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum LocationProblemKind {
    /// The text is no path or address that BeadSpec+ can use.
    Address,
    FolderMissing,
    NotAFolder,
    NoPermission,
    SshMissing,
    HostKeyUnknown,
    HostKeyChanged,
    /// The host answered, but no key of the user was accepted.
    NotSignedIn,
    HostNotFound,
    HostUnreachable,
    WslMissing,
    DistributionMissing,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct LocationProblem {
    pub kind: LocationProblemKind,
    /// The original message, for "Technical details".
    pub detail: String,
    /// A command for the user's own terminal that helps with this problem.
    pub command: Option<String>,
}

impl LocationProblem {
    fn new(kind: LocationProblemKind, detail: impl Into<String>) -> Self {
        Self {
            kind,
            detail: detail.into(),
            command: None,
        }
    }
}

/// A folder and what was found in it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct ProjectLocation {
    /// What `connect_project` takes: a path, a WSL path or an SSH address.
    pub address: String,
    pub name: String,
    pub capabilities: ProjectCapabilities,
}

/// What a first look at a computer shows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct EnvironmentLook {
    pub home: Option<String>,
    /// Projects in the usual folders below the home folder.
    pub projects: Vec<ProjectLocation>,
}

const LOOK_TIMEOUT: Duration = Duration::from_secs(25);
const LOOK_LIMIT: usize = 1024 * 1024;
const MOST_PROJECTS: usize = 100;

/// Comes first in the output, so that a greeting printed by the shell is not read as a result.
const MARK: &str = "beadspec-look";

/// Answers why a folder cannot be used, or goes there and runs the usual probe.
fn folder_script() -> String {
    format!(
        r#"
if ! cd "$1" 2>/dev/null; then
    if [ -d "$1" ]; then printf '{MARK}:denied\n'
    elif [ -e "$1" ]; then printf '{MARK}:file\n'
    else printf '{MARK}:missing\n'; fi
    exit 0
fi
printf '{MARK}:ok\n'
{REMOTE_CAPABILITIES_PROBE}"#
    )
}

/// Prints NUL-separated `folder, what it has` pairs after the home folder.
fn look_script() -> String {
    format!(
        r#"
printf '\0{MARK}\0%s\0' "$HOME"
seen=
for sub in workspaces Projects projects code dev; do
    [ -d "$HOME/$sub" ] || continue
    # On a Mac, Projects and projects are one folder.
    for other in $seen; do
        [ "$HOME/$sub" -ef "$HOME/$other" ] && continue 2
    done
    seen="$seen $sub"
    for dir in "$HOME/$sub"/*; do
        [ -d "$dir" ] || continue
        has=
        [ -d "$dir/.beads" ] && has="$has beads"
        [ -d "$dir/openspec" ] && has="$has openspec"
        [ -f "$dir/city.toml" ] && has="$has gascity"
        [ -d "$dir/.gitnexus" ] && has="$has gitnexus"
        [ -e "$dir/.git" ] && has="$has git"
        [ -n "$has" ] || continue
        real=$(cd "$dir" 2>/dev/null && pwd -P) || continue
        printf '%s\0%s\0' "$real" "$has"
    done
done
exit 0
"#
    )
}

/// Turns what `ssh` said into something that can be explained.
fn ssh_problem(host: &SshWorkspace, message: &str) -> LocationProblem {
    use LocationProblemKind as Kind;
    let has = |parts: &[&str]| parts.iter().any(|part| message.contains(part));
    // A changed key also ends with "verification failed", so it is asked first.
    let kind = if has(&["IDENTIFICATION HAS CHANGED", "REVOKED HOST KEY"]) {
        Kind::HostKeyChanged
    } else if has(&["host key is known for", "Host key verification failed"]) {
        Kind::HostKeyUnknown
    } else if has(&["Permission denied (", "Too many authentication failures"]) {
        Kind::NotSignedIn
    } else if has(&["Could not resolve hostname"]) {
        Kind::HostNotFound
    } else if has(&["IO error:"]) {
        Kind::SshMissing
    } else if has(&[
        "Connection refused",
        "timed out",
        "No route to host",
        "Network is unreachable",
        "Connection closed",
        "Connection reset",
        "Timed out",
    ]) {
        Kind::HostUnreachable
    } else {
        Kind::Other
    };
    let command =
        matches!(kind, Kind::HostKeyUnknown | Kind::NotSignedIn).then(|| host.terminal_command());
    LocationProblem {
        command,
        ..LocationProblem::new(kind, message)
    }
}

fn wsl_problem(message: String) -> LocationProblem {
    use LocationProblemKind as Kind;
    let kind = if message.contains("was not found") || message.contains("DISTRO_NOT_FOUND") {
        Kind::DistributionMissing
    } else if message.contains("require Windows") || message.contains("IO error:") {
        Kind::WslMissing
    } else {
        Kind::Other
    };
    LocationProblem::new(kind, message)
}

/// Runs a script on another computer, from its root folder.
async fn run_there(
    target: &TargetEnvironment,
    script: &str,
    argument: &str,
) -> Result<Vec<u8>, LocationProblem> {
    let args = ["sh", "-c", script, "sh", argument];
    let problem = |detail: String| LocationProblem::new(LocationProblemKind::Other, detail);
    let finished = |output: ManagedOutput| {
        if output.exit_code == Some(0) {
            Ok(output.stdout)
        } else {
            Err(problem(decode_wsl_output(&output.stderr).trim().to_owned()))
        }
    };
    match target {
        TargetEnvironment::Local => Err(problem("This runs on another computer only".into())),
        TargetEnvironment::Ssh(ssh) => {
            let output = ssh
                .with_path("/")
                .map_err(problem)?
                .run_with_timeout(&args, LOOK_TIMEOUT)
                .await
                .map_err(|message| ssh_problem(ssh, &message))?;
            finished(output)
        }
        TargetEnvironment::Wsl(wsl) => {
            let output = wsl
                .with_path("/")
                .map_err(problem)?
                .run_with_options(&args, &[], LOOK_TIMEOUT, LOOK_LIMIT)
                .await
                .map_err(wsl_problem)?;
            finished(output)
        }
    }
}

fn read_folder(output: &str, path: &str) -> Result<ProjectCapabilities, LocationProblem> {
    use LocationProblemKind as Kind;
    let answer = output
        .split_once(&format!("{MARK}:"))
        .map(|(_, rest)| rest.split_once('\n').unwrap_or((rest, "")));
    match answer {
        Some(("ok", found)) => Ok(parse_remote_capabilities(found)),
        Some(("missing", _)) => Err(LocationProblem::new(Kind::FolderMissing, path)),
        Some(("file", _)) => Err(LocationProblem::new(Kind::NotAFolder, path)),
        Some(("denied", _)) => Err(LocationProblem::new(Kind::NoPermission, path)),
        _ => Err(LocationProblem::new(
            Kind::Other,
            format!("Unexpected answer: {}", output.trim()),
        )),
    }
}

fn read_look(
    output: &[u8],
    address: impl Fn(&str) -> Result<String, String>,
) -> Option<EnvironmentLook> {
    let text = String::from_utf8_lossy(output);
    let (_, rest) = text.split_once(&format!("\0{MARK}\0"))?;
    let mut fields = rest.split('\0');
    let home = fields.next().filter(|home| home.starts_with('/'));
    let mut projects: Vec<ProjectLocation> = Vec::new();
    while let (Some(path), Some(found)) = (fields.next(), fields.next()) {
        // A folder name may hold anything; one that makes no valid address is left out.
        let Ok(address) = address(path) else { continue };
        if projects.iter().any(|known| known.address == address) {
            continue;
        }
        projects.push(ProjectLocation {
            address,
            name: last_part(path),
            capabilities: parse_remote_capabilities(&found.replace(' ', "\n")),
        });
        if projects.len() == MOST_PROJECTS {
            break;
        }
    }
    Some(EnvironmentLook {
        home: home.map(str::to_owned),
        projects,
    })
}

fn last_part(path: &str) -> String {
    path.rsplit(['/', '\\'])
        .find(|part| !part.is_empty())
        .unwrap_or(path)
        .to_owned()
}

/// `~` as people type it. Only for this computer; other computers have their own home folder.
fn expand_home(path: &str, home: Option<PathBuf>) -> PathBuf {
    let rest = path
        .strip_prefix('~')
        .filter(|rest| rest.is_empty() || rest.starts_with(['/', '\\']));
    match (rest, home) {
        (Some(rest), Some(home)) => home.join(rest.trim_start_matches(['/', '\\'])),
        _ => PathBuf::from(path),
    }
}

async fn check_local(path: &Path) -> Result<ProjectLocation, LocationProblem> {
    use LocationProblemKind as Kind;
    let shown = path.display().to_string();
    if !path.is_absolute() {
        return Err(LocationProblem::new(Kind::Address, shown));
    }
    let io_problem = |error: std::io::Error| {
        let kind = match error.kind() {
            std::io::ErrorKind::NotFound => Kind::FolderMissing,
            std::io::ErrorKind::NotADirectory => Kind::NotAFolder,
            std::io::ErrorKind::PermissionDenied => Kind::NoPermission,
            _ => Kind::Other,
        };
        LocationProblem::new(kind, format!("{shown}: {error}"))
    };
    if !std::fs::metadata(path).map_err(io_problem)?.is_dir() {
        return Err(LocationProblem::new(Kind::NotAFolder, shown.clone()));
    }
    std::fs::read_dir(path).map_err(io_problem)?;
    let address = crate::db::pool::canonical_path(&path.to_string_lossy())
        .map_err(|error| LocationProblem::new(Kind::Other, error))?;
    let capabilities = detect_capabilities_for_path(&address)
        .await
        .map_err(|error| LocationProblem::new(Kind::Other, error))?;
    Ok(ProjectLocation {
        name: last_part(&address),
        address,
        capabilities,
    })
}

fn resolve(address: &str) -> Result<TargetEnvironment, LocationProblem> {
    TargetEnvironment::resolve(Some(address))
        .map_err(|error| LocationProblem::new(LocationProblemKind::Address, error))
}

/// Whether a folder can be used as a project, and what it already has.
pub async fn check(address: &str) -> Result<ProjectLocation, LocationProblem> {
    let address = address.trim();
    if address.is_empty() || address.contains('\0') {
        return Err(LocationProblem::new(LocationProblemKind::Address, address));
    }
    let target = resolve(address)?;
    let (path, canonical) = match &target {
        TargetEnvironment::Local => {
            return check_local(&expand_home(address, crate::paths::home_dir())).await;
        }
        TargetEnvironment::Ssh(ssh) => (&ssh.path, ssh.to_string()),
        TargetEnvironment::Wsl(wsl) => (&wsl.linux_path, wsl.to_unc_path()),
    };
    let output = run_there(&target, &folder_script(), path).await?;
    let capabilities = read_folder(&String::from_utf8_lossy(&output), path)?;
    Ok(ProjectLocation {
        name: last_part(path),
        address: canonical,
        capabilities,
    })
}

/// Connects once, and lists the projects in the usual folders. An empty address is this computer.
pub async fn look(address: &str) -> Result<EnvironmentLook, LocationProblem> {
    let target = resolve(address)?;
    if matches!(target, TargetEnvironment::Local) {
        return Ok(look_here().await);
    }
    let output = run_there(&target, &look_script(), "").await?;
    let look = match &target {
        TargetEnvironment::Ssh(ssh) => read_look(&output, |path| {
            ssh.with_path(path).map(|project| project.to_string())
        }),
        TargetEnvironment::Wsl(wsl) => read_look(&output, |path| {
            wsl.with_path(path).map(|project| project.to_unc_path())
        }),
        TargetEnvironment::Local => None,
    };
    look.ok_or_else(|| {
        LocationProblem::new(
            LocationProblemKind::Other,
            format!("Unexpected answer: {}", String::from_utf8_lossy(&output)),
        )
    })
}

async fn look_here() -> EnvironmentLook {
    let mut projects = Vec::new();
    let found = crate::commands::project::discover_projects_from_env(|name| std::env::var_os(name));
    for project in found.into_iter().take(MOST_PROJECTS) {
        let Ok(capabilities) = detect_capabilities_for_path(&project.project_path).await else {
            continue;
        };
        projects.push(ProjectLocation {
            address: project.project_path,
            name: project.name,
            capabilities,
        });
    }
    EnvironmentLook {
        home: crate::paths::home_dir().map(|home| home.to_string_lossy().into_owned()),
        projects,
    }
}

/// Host names from an OpenSSH configuration that BeadSpec+ could connect to. Patterns are
/// left out, and so is every name that is no plain host name.
pub(crate) fn parse_ssh_hosts(config: &str) -> Vec<String> {
    let mut hosts: Vec<String> = Vec::new();
    for line in config.lines() {
        let line = line.trim();
        let Some((keyword, names)) = line.split_once([' ', '\t', '=']) else {
            continue;
        };
        if !keyword.eq_ignore_ascii_case("host") {
            continue;
        }
        for name in names
            .trim_start_matches([' ', '\t', '='])
            .split([' ', '\t', '"'])
        {
            let usable = !name.is_empty()
                && matches!(SshWorkspace::parse(&format!("ssh://{name}/")), Ok(Some(_)));
            if usable && !hosts.iter().any(|known| known == name) {
                hosts.push(name.to_owned());
            }
        }
    }
    hosts
}

/// Suggestions for the host field. A missing or unreadable file only means no suggestions.
pub fn ssh_hosts() -> Vec<String> {
    crate::paths::home_dir()
        .and_then(|home| std::fs::read_to_string(home.join(".ssh").join("config")).ok())
        .map(|config| parse_ssh_hosts(&config))
        .unwrap_or_default()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct WslDistribution {
    pub name: String,
    pub running: bool,
    pub is_default: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct WslDistributions {
    /// Whether this computer can have WSL at all.
    pub supported: bool,
    pub distributions: Vec<WslDistribution>,
}

pub async fn wsl_distributions() -> Result<WslDistributions, String> {
    let distributions = crate::wsl::list_distros()
        .await?
        .into_iter()
        .filter(|distro| crate::wsl::is_user_distro_name(&distro.name))
        .map(|distro| WslDistribution {
            running: distro.is_running(),
            is_default: distro.is_default,
            name: distro.name,
        })
        .collect();
    Ok(WslDistributions {
        supported: cfg!(windows),
        distributions,
    })
}

/// Where the folder picker starts: a local folder, or a WSL folder seen from Windows.
pub(crate) fn picker_start(start: Option<&str>) -> Option<PathBuf> {
    let start = start.map(str::trim).filter(|start| !start.is_empty())?;
    match TargetEnvironment::resolve(Some(start)).ok()? {
        TargetEnvironment::Local => Some(expand_home(start, crate::paths::home_dir())),
        TargetEnvironment::Wsl(wsl) if cfg!(windows) => Some(PathBuf::from(wsl.to_unc_path())),
        TargetEnvironment::Wsl(_) | TargetEnvironment::Ssh(_) => None,
    }
}

#[cfg(test)]
#[path = "locations_tests.rs"]
mod tests;

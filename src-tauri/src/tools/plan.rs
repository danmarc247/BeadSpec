//! Builds the one command that installs, updates or removes a tool.
//!
//! A command is made here from an allowlisted tool, an action and what was found
//! on the target. It never contains text from the UI or from release data. The
//! text shown to the user is rendered from the command that runs, so the two
//! cannot differ.
//!
//! Update and uninstall always use the way the copy was installed. When that is
//! not proven there is no command: another package manager would change another copy.
//!
//! The facts about each tool, with their sources, are in `catalog.rs`.

use super::catalog::{github_releases, Brew, ByHand, Tool, ToolGroup};
use super::latest::Source;
use super::version::{parse_version, SemVer};
use super::{InstallMethod, ToolActionKind, ToolActionPlan, ToolActionPlans, ToolId};

pub const BEADS_INSTALL_SCRIPT: &str = "set -o pipefail; curl -fsSL https://raw.githubusercontent.com/gastownhall/beads/main/scripts/install.sh | bash";
/// The commands of https://openspec.dev/docs/installation. They need no Node.js.
pub const OPENSPEC_INSTALL_SCRIPT: &str =
    "set -o pipefail; curl -fsSL https://openspec.dev/cli/install.sh | sh";
const OPENSPEC_INSTALL_POWERSHELL: &str = "irm https://openspec.dev/cli/install.ps1 | iex";

/// Unpacks Node.js into `~/.local`, from where `npm install -g` also works without an
/// administrator. The new copy has to run before the old one is replaced. In the index, the
/// tenth column names the versions with long-term support.
pub const NODE_INSTALL_SCRIPT: &str = r#"set -euo pipefail
case "$(uname -s)" in Darwin) os=darwin ;; *) os=linux ;; esac
case "$(uname -m)" in
  x86_64 | amd64) cpu=x64 ;;
  arm64 | aarch64) cpu=arm64 ;;
  *) echo "nodejs.org has no download for this processor." >&2; exit 1 ;;
esac
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
site=https://nodejs.org/dist
curl -fsSL "$site/index.tab" -o index
version=$(awk -F '\t' '$1 ~ /^v[0-9]/ && $10 != "-" && !done { print $1; done = 1 }' index)
name=node-$version-$os-$cpu
curl -fsSLO "$site/$version/$name.tar.gz"
curl -fsSL "$site/$version/SHASUMS256.txt" -o sums
grep " $name.tar.gz\$" sums >sum
if command -v sha256sum >/dev/null; then sha256sum -c sum; else shasum -a 256 -c sum; fi
tar -xzf "$name.tar.gz"
"$name/bin/node" --version
mkdir -p "$HOME/.local"
rm -rf "$HOME/.local/lib/node_modules/npm"
(cd "$name" && tar -cf - bin include lib share) | tar -xf - -C "$HOME/.local""#;

/// Homebrew's own command. On Linux it needs a compiler and a few programs first.
const BREW_INSTALL: &str = r#"/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)""#;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TargetOs {
    Linux,
    MacOs,
    Windows,
}

impl TargetOs {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Linux => "linux",
            Self::MacOs => "macos",
            Self::Windows => "windows",
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            Self::Linux => "Linux",
            Self::MacOs => "macOS",
            Self::Windows => "Windows",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TargetPlatform {
    pub os: TargetOs,
    pub arch: String,
    /// Commands run as the administrator there, so that packages of the distribution need no
    /// password. Homebrew refuses to run like this.
    pub root: bool,
    pub home: Option<String>,
    /// The version of the Node.js that runs tools from npm. `None` when it is not known.
    pub node: Option<SemVer>,
    /// Where `npm install -g` puts tools. `None` when it is not known.
    pub npm: Option<NpmFolder>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NpmFolder {
    pub path: String,
    pub writable: bool,
}

/// Where commands are planned for, and the package managers that are there.
#[derive(Debug, Clone)]
pub struct ToolSet {
    pub platform: TargetPlatform,
    pub managers: Vec<String>,
}

impl TargetPlatform {
    pub fn new(os: TargetOs, arch: &str) -> Self {
        Self {
            os,
            arch: arch.into(),
            root: false,
            home: None,
            node: None,
            npm: None,
        }
    }

    /// Where npm can put a new tool when it may not write to its own folder, as with the
    /// Node.js of a Linux distribution. BeadSpec+ looks for tools there on every computer.
    fn other_npm_folder(&self) -> Option<String> {
        let npm = self.npm.as_ref()?;
        let home = self.home.as_deref()?;
        let is_plain = home.starts_with('/') && !home.chars().any(char::is_control);
        (!npm.writable && is_plain).then(|| format!("{}/.local", home.trim_end_matches('/')))
    }

    /// Why this Node.js cannot run the tool.
    pub fn node_problem(&self, tool: &Tool) -> Option<String> {
        let (needs, node) = (tool.node.as_ref()?, self.node.as_ref()?);
        (!needs.fits(node)).then(|| {
            format!(
                "{} needs Node.js {}. The one found here is {node}.",
                tool.name, needs.text
            )
        })
    }
}

/// The copy of a tool that was found on the target.
#[derive(Debug, Clone, Copy, Default)]
pub struct InstalledCopy<'a> {
    /// Where the shell finds it.
    pub path: &'a str,
    /// The file behind any links, when it could be resolved.
    pub real_path: Option<&'a str>,
    /// The file behind links to its folder. On Windows it can be a small file that starts
    /// `real_path`.
    pub start_path: Option<&'a str>,
    /// The distribution package that owns the file, as `apt:gh` or `dnf:gh`, and the
    /// addresses of the repositories that offer it.
    pub owner: Option<&'a str>,
    pub version: Option<&'a str>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ExecutablePlan {
    /// A program with literal arguments; no shell reads them.
    Argv { program: String, args: Vec<String> },
    /// A fixed script for `bash -c`.
    Bash { script: &'static str },
    /// Nothing to run here. `command` is what the maker documents, for the user to copy.
    Unsupported {
        reason: String,
        command: Option<String>,
    },
}

impl ExecutablePlan {
    /// The command as a person would type it.
    pub fn preview(&self) -> String {
        match self {
            Self::Argv { program, args } => std::iter::once(program)
                .chain(args)
                .map(|part| quote_if_needed(part))
                .collect::<Vec<_>>()
                .join(" "),
            Self::Bash { script } => (*script).into(),
            Self::Unsupported { .. } => String::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BuiltPlan {
    pub plan: ToolActionPlan,
    pub executable: ExecutablePlan,
}

fn quote_if_needed(value: &str) -> String {
    let plain = |c: u8| c.is_ascii_alphanumeric() || b"/._-@:=+".contains(&c);
    // Windows shells take a backslash as it is.
    let windows_path = value.as_bytes().get(1..3) == Some(b":\\");
    if !value.is_empty()
        && value
            .bytes()
            .all(|c| plain(c) || (windows_path && c == b'\\'))
    {
        value.into()
    } else {
        crate::wsl::quote_posix(value)
    }
}

/// How a copy was installed, and what the installer calls it.
#[derive(Debug, Clone, Copy)]
pub struct Origin {
    pub method: InstallMethod,
    /// The name that the installer's commands take. Never text from the target.
    package: Option<&'static str>,
    brew: Option<&'static Brew>,
    /// Where copies like this one get their new versions.
    pub latest: Option<Source>,
}

impl Origin {
    fn new(method: InstallMethod, package: Option<&'static str>, latest: Option<Source>) -> Self {
        Self {
            method,
            package,
            brew: None,
            latest,
        }
    }
}

/// Lower case with forward slashes, so that one rule fits all systems.
fn unify(path: &str) -> String {
    path.replace('\\', "/").to_ascii_lowercase()
}

/// `$` at the end means that the path ends there, `=` in front the whole path.
fn has_mark(path: &str, marks: &[&str]) -> bool {
    marks.iter().any(
        |mark| match (mark.strip_prefix('='), mark.strip_suffix('$')) {
            (Some(whole), _) => path == whole,
            (_, Some(end)) => path.ends_with(end),
            _ => path.contains(mark),
        },
    )
}

/// Managers that keep versions of many programs. BeadSpec+ has no command for them.
fn other_manager(path: &str) -> Option<&'static str> {
    [
        ("/nix/store/", "Nix"),
        ("/.nix-profile/", "Nix"),
        ("/mise/", "mise"),
        ("/.asdf/", "asdf"),
        ("/chocolatey/", "Chocolatey"),
    ]
    .into_iter()
    .find_map(|(part, name)| path.contains(part).then_some(name))
}

/// Work out how a copy was installed. Only the resolved path and the package database are
/// proof: npm and Homebrew both put links in `/opt/homebrew/bin` and `/usr/local/bin`.
pub fn origin(id: ToolId, copy: Option<InstalledCopy>) -> Origin {
    let tool = id.tool();
    let unknown = Origin::new(InstallMethod::Unknown, None, tool.latest);
    let Some(copy) = copy else {
        return unknown;
    };
    let path = unify(copy.path);
    let real = copy.real_path.map_or_else(|| path.clone(), unify);
    let either = |part: &str| real.contains(part) || path.contains(part);

    if other_manager(&real).or(other_manager(&path)).is_some() {
        return unknown;
    }
    for (folder, cask) in [("/cellar/", false), ("/caskroom/", true)] {
        let Some((_, rest)) = real.split_once(folder) else {
            continue;
        };
        let name = rest.split('/').next().unwrap_or_default();
        let brew = tool
            .brew
            .iter()
            .find(|brew| brew.cask == cask && brew.folder == name);
        return Origin {
            method: InstallMethod::Homebrew,
            package: brew.map(|brew| brew.name),
            brew,
            latest: brew.map_or(tool.latest, |brew| Some(brew.latest)),
        };
    }
    let start = copy.start_path.map_or_else(|| path.clone(), unify);
    if let Some(origin) = javascript_origin(tool, &path, &start, &real) {
        return origin;
    }
    if either("/scoop/") {
        let app = [&real, &path].into_iter().find_map(|path| {
            let (_, rest) = path.split_once("/scoop/apps/")?;
            rest.split('/').next()
        });
        return match tool.scoop {
            Some((bucket, name)) if app.is_none_or(|app| app == name) => Origin::new(
                InstallMethod::Scoop,
                Some(name),
                Some(Source::Scoop { bucket, app: name }),
            ),
            _ => unknown,
        };
    }
    if either("/winget/") {
        let folder = real
            .split_once("/winget/packages/")
            .and_then(|(_, rest)| rest.split('/').next());
        return match tool.winget {
            Some(name)
                if folder.is_none_or(|folder| {
                    folder.starts_with(&format!("{}_", name.to_ascii_lowercase()))
                }) =>
            {
                Origin::new(
                    InstallMethod::Winget,
                    Some(name),
                    Some(Source::Winget(name)),
                )
            }
            _ => unknown,
        };
    }
    let mut owner = copy.owner.unwrap_or_default().split_whitespace();
    if let Some((manager, package)) = owner.next().and_then(|name| name.split_once(':')) {
        let method = match manager {
            "apt" => InstallMethod::Apt,
            "dnf" => InstallMethod::Dnf,
            _ => return unknown,
        };
        let package = tool.distro.iter().find(|entry| entry.name == package);
        // A distribution decides itself which version it offers, often an old one.
        let from_maker = match package {
            Some(package) => package
                .only_from
                .is_none_or(|maker| owner.any(|repository| repository.contains(maker))),
            // Such as a package that was downloaded from the maker.
            None => by_hand_entry(tool, &path, &real).is_some(),
        };
        let latest = tool.latest.filter(|_| from_maker);
        return Origin::new(method, package.map(|package| package.name), latest);
    }
    if tool
        .own
        .as_ref()
        .is_some_and(|own| has_mark(&real, own.marks))
    {
        let latest = match (id, copy.version.and_then(parse_version)) {
            // `opencode upgrade` stays on version 1, which has a package of its own.
            (ToolId::Opencode, Some(version)) if version.major < 2 => {
                Some(Source::Npm("opencode-ai"))
            }
            (ToolId::Openspec, _) => Some(github_releases("Fission-AI/OpenSpec")),
            _ => tool.latest,
        };
        return Origin::new(InstallMethod::Own, None, latest);
    }
    // Where the script above puts it. nvm and others only have a link there.
    if id == ToolId::Node && real.ends_with("/.local/bin/node") {
        return Origin::new(InstallMethod::Binary, None, tool.latest);
    }
    if matches!(id, ToolId::Bd | ToolId::Gc) {
        if path.contains("/go/bin/") {
            return Origin::new(InstallMethod::Go, None, tool.latest);
        }
        if in_user_bin(&path) || path.contains("/appdata/local/programs/") {
            return Origin::new(InstallMethod::Binary, None, tool.latest);
        }
    }
    unknown
}

/// What the maker documents for copies in this place.
fn by_hand_entry(tool: &Tool, path: &str, real: &str) -> Option<&'static ByHand> {
    tool.by_hand
        .iter()
        .find(|hand| has_mark(real, hand.marks) || has_mark(path, hand.marks))
}

/// npm, bun, pnpm and Yarn. `None` when none of them installed the copy.
fn javascript_origin(tool: &Tool, path: &str, start: &str, real: &str) -> Option<Origin> {
    let either = |part: &str| real.contains(part) || path.contains(part);
    let method = if either("/.bun/") {
        InstallMethod::Bun
    } else if either("/pnpm/") || either("/.pnpm/") {
        InstallMethod::Pnpm
    } else if either("/yarn/") || either("/.yarn/") {
        InstallMethod::Yarn
    } else if real.contains("/lib/node_modules/") || path.contains("/.volta/") {
        InstallMethod::Npm
    } else {
        // On Windows npm puts `tool.cmd` next to its own node_modules. The one of a single
        // project has its commands inside of node_modules. nvm-windows, fnm and Scoop have a
        // link to this folder on `PATH`, so the folder behind it counts.
        let folder = start.rsplit_once('/')?.0;
        real.starts_with(&format!("{folder}/node_modules/"))
            .then_some(InstallMethod::Npm)?
    };
    let package = if real.contains("/node_modules/") {
        tool.npm
            .iter()
            .find(|name| real.contains(&format!("/node_modules/{name}/")))
    } else {
        // Some of them start tools through a small file of their own.
        tool.npm.first().filter(|_| tool.npm.len() == 1)
    };
    let Some(package) = package.copied() else {
        return Some(Origin::new(InstallMethod::Unknown, None, tool.latest));
    };
    Some(Origin::new(
        method,
        Some(package),
        Some(Source::Npm(package)),
    ))
}

/// Folders where people and install scripts put single programs. Distribution
/// packages use `/usr/bin`, which only the package manager may change.
fn in_user_bin(path: &str) -> bool {
    let folder = path.rsplit_once('/').map_or("", |(folder, _)| folder);
    folder == "/usr/local/bin" || folder.ends_with("/.local/bin") || folder.ends_with("/.bd/bin")
}

fn has_pm(package_managers: &[String], name: &str) -> bool {
    package_managers.iter().any(|pm| pm == name)
}

pub(super) fn method_label(method: InstallMethod) -> &'static str {
    match method {
        InstallMethod::Homebrew => "Homebrew",
        InstallMethod::Npm => "npm",
        InstallMethod::Bun => "Bun",
        InstallMethod::Pnpm => "pnpm",
        InstallMethod::Yarn => "Yarn",
        InstallMethod::Winget => "winget",
        InstallMethod::Scoop => "Scoop",
        InstallMethod::Apt => "apt",
        InstallMethod::Dnf => "dnf",
        InstallMethod::Own => "Its own update command",
        InstallMethod::Go => "Go",
        InstallMethod::Binary => "Direct download",
        InstallMethod::Unknown => "By hand",
    }
}

/// These can install any version again.
pub fn can_go_back(method: InstallMethod) -> bool {
    matches!(
        method,
        InstallMethod::Npm | InstallMethod::Bun | InstallMethod::Pnpm | InstallMethod::Yarn
    )
}

fn argv(program: &str, args: &[&str]) -> ExecutablePlan {
    ExecutablePlan::Argv {
        program: program.into(),
        args: args.iter().map(|arg| (*arg).into()).collect(),
    }
}

fn unsupported(reason: impl Into<String>) -> ExecutablePlan {
    ExecutablePlan::Unsupported {
        reason: reason.into(),
        command: None,
    }
}

pub fn build_all_plans(
    tool: ToolId,
    platform: &TargetPlatform,
    package_managers: &[String],
    copy: Option<InstalledCopy>,
    previous: Option<&str>,
) -> ToolActionPlans {
    let plan = |action| build_plan(tool, action, platform, package_managers, copy, previous).plan;
    let mut installs = install_plans(tool, platform, package_managers)
        .into_iter()
        .map(|built| built.plan);
    ToolActionPlans {
        install: installs
            .next()
            .unwrap_or_else(|| plan(ToolActionKind::Install)),
        other_installs: installs.collect(),
        update: plan(ToolActionKind::Update),
        uninstall: plan(ToolActionKind::Uninstall),
        restore: Some(plan(ToolActionKind::Restore)).filter(|plan| plan.supported),
    }
}

/// `previous` is the version before the last update that BeadSpec+ made.
pub fn build_plan(
    tool: ToolId,
    action: ToolActionKind,
    platform: &TargetPlatform,
    package_managers: &[String],
    copy: Option<InstalledCopy>,
    previous: Option<&str>,
) -> BuiltPlan {
    let (method, mut executable) = match (action, copy) {
        (ToolActionKind::Install, _) => install_ways(tool, platform, package_managers)
            .into_iter()
            .next()
            .unwrap_or_else(|| no_way_to_install(tool, platform, package_managers)),
        (_, None) => (
            InstallMethod::Unknown,
            unsupported(format!("{} is not installed here.", tool.tool().name)),
        ),
        (_, Some(copy)) => {
            let origin = origin(tool, Some(copy));
            let change = Change {
                id: tool,
                action,
                origin,
                platform,
                package_managers,
                copy,
                previous,
            };
            (origin.method, change.build())
        }
    };
    let from_npm = method == InstallMethod::Npm && action == ToolActionKind::Update;
    if from_npm && has_pm(package_managers, "npm") {
        if let Some(problem) = platform.node_problem(tool.tool()) {
            executable = unsupported(problem);
        }
    }
    describe(tool, action, method, platform, executable)
}

/// All commands that install the tool here, the usual one first.
pub fn install_plans(
    tool: ToolId,
    platform: &TargetPlatform,
    package_managers: &[String],
) -> Vec<BuiltPlan> {
    install_ways(tool, platform, package_managers)
        .into_iter()
        .map(|(method, command)| describe(tool, ToolActionKind::Install, method, platform, command))
        .collect()
}

fn describe(
    tool: ToolId,
    action: ToolActionKind,
    method: InstallMethod,
    platform: &TargetPlatform,
    executable: ExecutablePlan,
) -> BuiltPlan {
    let label = match (method, action) {
        (InstallMethod::Own, ToolActionKind::Install) => "Its own installer",
        _ => method_label(method),
    };
    let (supported, manual_command, notes) = match &executable {
        ExecutablePlan::Unsupported { reason, command } => {
            (false, command.clone(), vec![reason.clone()])
        }
        _ => {
            let mut notes = notes(tool, action, method);
            let folder = platform.other_npm_folder();
            if let (ToolActionKind::Install, InstallMethod::Npm, Some(folder)) =
                (action, method, folder)
            {
                notes.insert(
                    0,
                    format!(
                        "npm may not write to its own folder here. This puts {} into {folder}, which needs no administrator rights.",
                        tool.tool().name
                    ),
                );
            }
            (true, None, notes)
        }
    };
    let needs_first = match action {
        _ if supported => None,
        ToolActionKind::Install => requirement(tool, platform),
        ToolActionKind::Update
            if method == InstallMethod::Npm && platform.node_problem(tool.tool()).is_some() =>
        {
            Some(ToolId::Node)
        }
        _ => None,
    };
    BuiltPlan {
        plan: ToolActionPlan {
            action,
            supported,
            method,
            method_label: label.into(),
            command_preview: executable.preview(),
            manual_command,
            needs_first: needs_first.map(|id| id.as_str().into()),
            notes,
        },
        executable,
    }
}

/// What makes it possible to install a tool that has no command here.
fn requirement(id: ToolId, platform: &TargetPlatform) -> Option<ToolId> {
    let tool = id.tool();
    let brew = !tool.brew.is_empty() && platform.os != TargetOs::Windows && !platform.root;
    match id {
        // These need a program of the system, which their own texts name.
        ToolId::Bd | ToolId::Node | ToolId::Git | ToolId::Brew => None,
        // OpenSpec has its own standalone installer needing only curl; Node.js is only needed when
        // npm is present with an incompatible Node.js version and curl is missing.
        ToolId::Openspec => platform.node_problem(tool).map(|_| ToolId::Node),
        _ if !tool.npm.is_empty() => Some(ToolId::Node),
        // On Linux the maker's own command needs less than Homebrew does.
        _ if brew && (platform.os == TargetOs::MacOs || tool.terminal.is_empty()) => {
            (id != ToolId::Gh || platform.os == TargetOs::MacOs).then_some(ToolId::Brew)
        }
        _ => None,
    }
}

/// The package manager of the Linux distribution, as `package_managers` lists it.
fn distribution_manager(package_managers: &[String]) -> Option<&'static str> {
    ["apt-get", "dnf", "zypper"]
        .into_iter()
        .find(|name| has_pm(package_managers, name))
}

/// Commands of the distribution. The administrator runs them without a question. Others need
/// a password, which only a terminal can ask for.
fn as_administrator(
    platform: &TargetPlatform,
    commands: &[String],
    reason: String,
) -> ExecutablePlan {
    if platform.root {
        let commands: Vec<String> = commands
            .iter()
            .map(|command| {
                command
                    .replacen("apt-get install", "apt-get install -y", 1)
                    .replacen("apt-get remove", "apt-get remove -y", 1)
                    .replacen("dnf ", "dnf -y ", 1)
                    .replacen("zypper ", "zypper --non-interactive ", 1)
            })
            .collect();
        let script = format!(
            "export DEBIAN_FRONTEND=noninteractive; {}",
            commands.join(" && ")
        );
        return argv("sh", &["-c", &script]);
    }
    let commands: Vec<String> = commands
        .iter()
        .map(|command| format!("sudo {command}"))
        .collect();
    ExecutablePlan::Unsupported {
        reason,
        command: Some(commands.join(" && ")),
    }
}

fn distribution_install(manager: &str, packages: &str) -> Vec<String> {
    if manager == "apt-get" {
        vec![
            "apt-get update".into(),
            format!("apt-get install {packages}"),
        ]
    } else {
        vec![format!("{manager} install {packages}")]
    }
}

/// Most servers have curl. Without it nothing can be downloaded.
fn needs_curl(
    tool: &Tool,
    platform: &TargetPlatform,
    package_managers: &[String],
) -> ExecutablePlan {
    let reason = format!(
        "BeadSpec+ downloads {} with curl, which was not found here. Install curl first, then check again.",
        tool.name
    );
    let command = distribution_manager(package_managers).map(|manager| {
        let sudo = if platform.root { "" } else { "sudo " };
        let commands = distribution_install(manager, "curl");
        let commands: Vec<_> = commands
            .iter()
            .map(|line| format!("{sudo}{line}"))
            .collect();
        commands.join(" && ")
    });
    ExecutablePlan::Unsupported { reason, command }
}

fn install_homebrew(platform: &TargetPlatform, package_managers: &[String]) -> ExecutablePlan {
    if platform.os == TargetOs::Windows {
        return unsupported("Homebrew has no Windows version.");
    }
    if platform.root {
        return unsupported("Homebrew cannot be used as the administrator (root). Connect with another user of that computer.");
    }
    let before = match distribution_manager(package_managers) {
        Some("apt-get") => {
            "sudo apt-get update && sudo apt-get install build-essential procps curl file git && "
        }
        Some("dnf") => {
            "sudo dnf group install development-tools && sudo dnf install procps-ng curl file && "
        }
        _ => "",
    };
    ExecutablePlan::Unsupported {
        reason: "Homebrew's installer asks for an administrator password, which cannot be typed in BeadSpec+. Run this command in a terminal there, then check again.".into(),
        command: Some(format!("{before}{BREW_INSTALL}")),
    }
}

fn install_ways(
    id: ToolId,
    platform: &TargetPlatform,
    package_managers: &[String],
) -> Vec<(InstallMethod, ExecutablePlan)> {
    let tool = id.tool();
    let has = |name| has_pm(package_managers, name);
    let windows = platform.os == TargetOs::Windows;
    let by_javascript = |method| {
        let package = tool.npm.first().filter(|_| {
            manager_program(method).is_some_and(has) && platform.node_problem(tool).is_none()
        })?;
        let folder = (method == InstallMethod::Npm)
            .then(|| platform.other_npm_folder())
            .flatten();
        let command = javascript_command(tool, method, package, Some("latest"), folder.as_deref());
        Some((method, command))
    };
    let by_npm = || by_javascript(InstallMethod::Npm);
    let by_brew = || {
        // Homebrew has casks for Linux only for some programs.
        let brew = tool.brew.iter().find(|brew| {
            !windows
                && !platform.root
                && has("brew")
                && (!brew.cask || platform.os == TargetOs::MacOs)
        })?;
        Some((InstallMethod::Homebrew, brew_command("install", brew)))
    };
    let by_winget = || {
        let package = tool.winget.filter(|_| windows && has("winget"))?;
        Some((InstallMethod::Winget, winget("install", package)))
    };
    let by_scoop = || {
        let (_, app) = tool.scoop.filter(|_| windows && has("scoop"))?;
        Some((InstallMethod::Scoop, argv("scoop", &["install", app])))
    };

    let by_script = |method, script| {
        let command = ExecutablePlan::Bash { script };
        (!windows && has("curl")).then_some((method, command))
    };

    let ways = match id {
        ToolId::Openspec => {
            let by_powershell = || {
                let flags = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command"];
                let args = [&flags[..], &[OPENSPEC_INSTALL_POWERSHELL]].concat();
                (InstallMethod::Own, argv("powershell.exe", &args))
            };
            vec![
                by_npm(),
                by_brew(),
                by_script(InstallMethod::Own, OPENSPEC_INSTALL_SCRIPT)
                    .or_else(|| windows.then(by_powershell)),
                // Without Node.js these install a program that does not start, so they come last.
                by_javascript(InstallMethod::Pnpm),
                by_javascript(InstallMethod::Bun),
                by_javascript(InstallMethod::Yarn),
            ]
        }
        ToolId::Node => vec![
            by_winget(),
            by_scoop(),
            by_brew(),
            by_script(InstallMethod::Binary, NODE_INSTALL_SCRIPT),
        ],
        ToolId::Git => {
            let by_root_distro = || {
                let manager = distribution_manager(package_managers).filter(|_| platform.root)?;
                let method = if manager == "apt-get" {
                    InstallMethod::Apt
                } else {
                    InstallMethod::Dnf
                };
                let commands = distribution_install(manager, "git");
                Some((method, as_administrator(platform, &commands, String::new())))
            };
            vec![by_winget(), by_scoop(), by_brew(), by_root_distro()]
        }
        ToolId::Gitnexus => vec![
            by_npm(),
            by_brew(),
            by_javascript(InstallMethod::Pnpm),
            by_javascript(InstallMethod::Bun),
            by_javascript(InstallMethod::Yarn),
        ],
        ToolId::Bd if windows => vec![
            by_winget(),
            by_scoop(),
            by_npm(),
            by_javascript(InstallMethod::Pnpm),
            by_javascript(InstallMethod::Bun),
            by_javascript(InstallMethod::Yarn),
        ],
        ToolId::Bd => vec![
            by_brew(),
            by_script(InstallMethod::Binary, BEADS_INSTALL_SCRIPT),
            by_npm(),
            by_javascript(InstallMethod::Pnpm),
            by_javascript(InstallMethod::Bun),
            by_javascript(InstallMethod::Yarn),
        ],
        _ => vec![
            by_winget(),
            by_scoop(),
            by_brew(),
            by_npm(),
            by_javascript(InstallMethod::Pnpm),
            by_javascript(InstallMethod::Bun),
            by_javascript(InstallMethod::Yarn),
        ],
    };
    ways.into_iter().flatten().collect()
}

fn no_way_to_install(
    id: ToolId,
    platform: &TargetPlatform,
    package_managers: &[String],
) -> (InstallMethod, ExecutablePlan) {
    let tool = id.tool();
    let windows = platform.os == TargetOs::Windows;
    let nothing = |reason: String| (InstallMethod::Unknown, unsupported(reason));
    let no_windows_manager = windows && (tool.winget.is_some() || tool.scoop.is_some());
    if id == ToolId::Git {
        if let Some(manager) = distribution_manager(package_managers) {
            let method = if manager == "apt-get" {
                InstallMethod::Apt
            } else {
                InstallMethod::Dnf
            };
            let reason = "Git comes with your Linux distribution, whose packages need an administrator password. It cannot be typed in BeadSpec+, so run this command in a terminal there, then check again.";
            let commands = distribution_install(manager, "git");
            return (method, as_administrator(platform, &commands, reason.into()));
        }
    }
    match id {
        ToolId::Brew => (
            InstallMethod::Unknown,
            install_homebrew(platform, package_managers),
        ),
        _ if platform.node_problem(tool).is_some() => {
            nothing(platform.node_problem(tool).unwrap_or_default())
        }
        ToolId::Bd | ToolId::Node | ToolId::Openspec if !windows => (
            InstallMethod::Unknown,
            needs_curl(tool, platform, package_managers),
        ),
        ToolId::Gc if windows => nothing(
            "Gas City has no Windows version. Open a project that is inside WSL to install it there."
                .into(),
        ),
        ToolId::Gc if platform.root => nothing(
            "BeadSpec+ installs Gas City with Homebrew, which cannot be used as the administrator (root). Connect with another user of that computer."
                .into(),
        ),
        ToolId::Gc => nothing(
            "BeadSpec+ installs Gas City with Homebrew, which also installs the programs it needs. Homebrew was not found here."
                .into(),
        ),
        _ if no_windows_manager => nothing(format!(
            "Neither winget nor Scoop was found on this computer. BeadSpec+ installs {} with one of them. winget is part of App Installer in the Microsoft Store.",
            tool.name
        )),
        _ if !tool.npm.is_empty() => nothing(match &tool.node {
            Some(needs) => format!(
                "{} needs Node.js {}, which was not found here with npm.",
                tool.name, needs.text
            ),
            None => format!(
                "BeadSpec+ installs {} with npm, which comes with Node.js. It was not found here.",
                tool.name
            ),
        }),
        _ => {
            let command = tool.terminal.iter().find(|(os, _)| *os == platform.os);
            let reason = match command {
                Some(_) => format!(
                    "BeadSpec+ does not run the installer of {}. Its maker documents this command.",
                    tool.name
                ),
                None => format!(
                    "BeadSpec+ has no command to install {} here. The instructions of its maker say more.",
                    tool.name
                ),
            };
            let command = command.map(|(_, command)| (*command).to_owned());
            (
                InstallMethod::Unknown,
                ExecutablePlan::Unsupported { reason, command },
            )
        }
    }
}

fn brew_command(verb: &str, brew: &Brew) -> ExecutablePlan {
    if brew.cask {
        argv("brew", &[verb, "--cask", brew.name])
    } else {
        argv("brew", &[verb, brew.name])
    }
}

/// Installs `version` of a global package, or removes the package. `folder` is for npm, when
/// its own folder is not the right one.
fn javascript_command(
    tool: &Tool,
    method: InstallMethod,
    package: &str,
    version: Option<&str>,
    folder: Option<&str>,
) -> ExecutablePlan {
    let (program, add, remove): (&str, &[&str], &[&str]) = match method {
        InstallMethod::Bun => ("bun", &["add", "-g"], &["remove", "-g"]),
        InstallMethod::Pnpm => ("pnpm", &["add", "-g"], &["remove", "-g"]),
        InstallMethod::Yarn => ("yarn", &["global", "add"], &["global", "remove"]),
        _ => ("npm", &["install", "-g"], &["uninstall", "-g"]),
    };
    let folder: Vec<&str> = folder.map_or_else(Vec::new, |folder| vec!["--prefix", folder]);
    match version {
        Some(version) => {
            let package = format!("{package}@{version}");
            argv(
                program,
                &[add, tool.npm_flags, &folder, &[&package]].concat(),
            )
        }
        None => argv(program, &[remove, &folder, &[package]].concat()),
    }
}

fn winget(verb: &str, id: &str) -> ExecutablePlan {
    let mut args = vec![verb, "--id", id, "--exact", "--source", "winget"];
    if verb != "uninstall" {
        args.push("--accept-package-agreements");
    }
    args.extend(["--accept-source-agreements", "--disable-interactivity"]);
    argv("winget", &args)
}

/// A change to the copy that was found, with the tool that installed it.
struct Change<'a> {
    id: ToolId,
    action: ToolActionKind,
    origin: Origin,
    platform: &'a TargetPlatform,
    package_managers: &'a [String],
    copy: InstalledCopy<'a>,
    previous: Option<&'a str>,
}

impl Change<'_> {
    fn build(&self) -> ExecutablePlan {
        let tool = self.id.tool();
        let method = self.origin.method;
        let update = self.action == ToolActionKind::Update;
        if self.action == ToolActionKind::Restore && !can_go_back(method) {
            return unsupported("BeadSpec+ cannot install an older version of this copy.");
        }
        if let Some(program) = manager_program(method) {
            if !has_pm(self.package_managers, program) {
                let manager = method_label(method);
                return unsupported(format!(
                    "{} was installed with {manager}, but {manager} was not found here.",
                    tool.name
                ));
            }
        }
        match method {
            InstallMethod::Homebrew => self.homebrew(update),
            InstallMethod::Npm | InstallMethod::Bun | InstallMethod::Pnpm | InstallMethod::Yarn => {
                let Some(package) = self.origin.package else {
                    return self.unknown();
                };
                let version = match self.action {
                    ToolActionKind::Update => Some("latest".to_owned()),
                    ToolActionKind::Restore => match self.previous.and_then(parse_version) {
                        Some(version) => Some(version.to_string()),
                        None => return unsupported("The version before the update is not known."),
                    },
                    _ => None,
                };
                let folder = self.npm_folder();
                let command = |folder: Option<&str>| {
                    javascript_command(tool, method, package, version.as_deref(), folder)
                };
                let own = self.platform.npm.as_ref();
                match own.filter(|npm| method == InstallMethod::Npm && !npm.writable) {
                    // The folder of another Node.js is not known well enough to say this.
                    Some(npm) if folder.is_none() => ExecutablePlan::Unsupported {
                        reason: format!("{} is in {}, where only the administrator may write. The password cannot be typed in BeadSpec+, so run this command in a terminal.", tool.name, npm.path),
                        command: Some(format!("sudo {}", command(None).preview())),
                    },
                    _ => command(folder.as_deref()),
                }
            }
            InstallMethod::Winget => match self.origin.package {
                Some(id) => winget(if update { "upgrade" } else { "uninstall" }, id),
                None => self.unknown(),
            },
            InstallMethod::Scoop => match self.origin.package {
                Some(app) => argv("scoop", &[if update { "update" } else { "uninstall" }, app]),
                None => self.unknown(),
            },
            InstallMethod::Apt | InstallMethod::Dnf => self.distribution(update),
            // Its documentation says to delete the file. The path behind it shows that it is no link.
            InstallMethod::Own
                if !update
                    && self.id == ToolId::Openspec
                    && self.copy.real_path == Some(self.copy.path)
                    && self.removable() =>
            {
                argv("rm", &["--", self.copy.path])
            }
            InstallMethod::Own => match &tool.own {
                // The file that was found, so that no other copy is changed.
                Some(own) if update => argv(self.copy.path, own.args),
                _ => self.by_hand("This copy came from the tool's own installer"),
            },
            InstallMethod::Binary if self.id == ToolId::Node => {
                if !update {
                    return ExecutablePlan::Unsupported {
                        reason: "Tools from npm need Node.js, so BeadSpec+ does not remove it. This command removes the copy in .local, but not the tools.".into(),
                        command: Some("rm -rf ~/.local/bin/{node,npm,npx} ~/.local/include/node ~/.local/lib/node_modules/npm".into()),
                    };
                }
                if !has_pm(self.package_managers, "curl") {
                    return needs_curl(tool, self.platform, self.package_managers);
                }
                ExecutablePlan::Bash {
                    script: NODE_INSTALL_SCRIPT,
                }
            }
            InstallMethod::Binary | InstallMethod::Go if !update && self.removable() => {
                argv("rm", &["--", self.copy.path])
            }
            // The script writes to /usr/local/bin or ~/.local/bin and nowhere else.
            InstallMethod::Binary
                if update
                    && self.id == ToolId::Bd
                    && self.platform.os != TargetOs::Windows
                    && !self.copy.path.contains("/.bd/bin/")
                    && has_pm(self.package_managers, "curl") =>
            {
                ExecutablePlan::Bash {
                    script: BEADS_INSTALL_SCRIPT,
                }
            }
            InstallMethod::Binary => self.by_hand("This copy was downloaded directly"),
            InstallMethod::Go => self.by_hand("This copy was built with Go"),
            InstallMethod::Unknown => self.unknown(),
        }
    }

    /// The folder of this copy, when npm would change a different one. That happens with more
    /// than one Node.js, and with tools that were put into `.local`.
    fn npm_folder(&self) -> Option<String> {
        let npm = self.platform.npm.as_ref()?;
        let real = self.copy.real_path?;
        let (folder, _) = real.split_once("/lib/node_modules/")?;
        // Volta has a folder for each tool and changes only its own.
        let is_other = self.origin.method == InstallMethod::Npm
            && !real.contains("/.volta/")
            && folder != npm.path
            && !folder.chars().any(char::is_control);
        is_other.then(|| folder.to_owned())
    }

    fn homebrew(&self, update: bool) -> ExecutablePlan {
        if self.platform.root {
            return unsupported("Homebrew cannot be used as the administrator (root). Connect with another user of that computer.");
        }
        // The old Beads tap called its package `bd`; it gets no new versions.
        let old_tap = self.id == ToolId::Bd
            && self
                .copy
                .real_path
                .is_some_and(|path| path.contains("/Cellar/bd/"));
        match (old_tap, update, self.origin.brew) {
            (true, true, _) => unsupported(
                "This copy came from the old Homebrew package `bd`, which gets no new versions. Uninstall it here, then install Beads again. Your issues stay.",
            ),
            (true, false, _) => argv("brew", &["uninstall", "bd"]),
            (_, _, None) => self.by_hand("BeadSpec+ has no command for this Homebrew package"),
            (_, true, Some(brew)) => brew_command("upgrade", brew),
            (_, false, Some(brew)) => brew_command("uninstall", brew),
        }
    }

    /// These need an administrator password, and BeadSpec+ runs commands without a terminal.
    fn distribution(&self, update: bool) -> ExecutablePlan {
        let name = self.id.tool().name;
        let manager = method_label(self.origin.method);
        let Some(package) = self.origin.package else {
            return self.official().unwrap_or_else(|| {
                self.by_hand("This copy belongs to a package of your Linux distribution")
            });
        };
        let zypper = distribution_manager(self.package_managers) == Some("zypper");
        let commands = match (self.origin.method, update) {
            (InstallMethod::Apt, true) => vec![
                "apt-get update".to_owned(),
                format!("apt-get install --only-upgrade {package}"),
            ],
            (InstallMethod::Apt, false) => vec![format!("apt-get remove {package}")],
            (_, true) if zypper => vec![format!("zypper update {package}")],
            (_, false) if zypper => vec![format!("zypper remove {package}")],
            (_, true) => vec![format!("dnf upgrade --refresh {package}")],
            (_, false) => vec![format!("dnf remove {package}")],
        };
        let reason = format!("{name} was installed with {manager}, which needs an administrator password. It cannot be typed in BeadSpec+, so run this command in a terminal.");
        as_administrator(self.platform, &commands, reason)
    }

    fn by_hand(&self, how: &str) -> ExecutablePlan {
        let verb = if self.action == ToolActionKind::Update {
            "Update"
        } else {
            "Remove"
        };
        unsupported(format!(
            "{how} ({}). {verb} it the same way it was installed, or see {}.",
            self.copy.path,
            self.id.tool().install_help
        ))
    }

    /// What the maker documents for an update of copies in this place.
    fn official(&self) -> Option<ExecutablePlan> {
        if self.action != ToolActionKind::Update {
            return None;
        }
        let path = unify(self.copy.path);
        let real = self.copy.real_path.map_or_else(|| path.clone(), unify);
        let hand = by_hand_entry(self.id.tool(), &path, &real)?;
        Some(ExecutablePlan::Unsupported {
            reason: hand.reason.into(),
            command: hand.command.map(str::to_owned),
        })
    }

    fn unknown(&self) -> ExecutablePlan {
        let tool = self.id.tool();
        let path = unify(self.copy.path);
        let real = self.copy.real_path.map_or_else(|| path.clone(), unify);
        if let Some(manager) = other_manager(&real).or(other_manager(&path)) {
            return self.by_hand(&format!(
                "This copy came from {manager}, for which BeadSpec+ has no commands"
            ));
        }
        if let Some(plan) = self.official() {
            return plan;
        }
        // An installer from winget and one from a web page leave the same files here.
        if let (true, Some(id), ToolActionKind::Update) =
            (path.contains("/program files"), tool.winget, self.action)
        {
            return ExecutablePlan::Unsupported {
                reason: format!("{} can come from winget or from a downloaded installer, and the files do not show which. If it came from winget, the command below updates it. If not, see {}.", tool.name, tool.install_help),
                command: Some(format!("winget upgrade --id {id} --source winget")),
            };
        }
        self.by_hand("BeadSpec+ cannot tell how this copy was installed")
    }

    /// Only a file with the tool's own name, in a folder for single programs, is
    /// deleted. A path from Settings can point at anything.
    fn removable(&self) -> bool {
        let path = self.copy.path;
        let Some((folder, file)) = path.rsplit_once('/') else {
            return false;
        };
        self.platform.os != TargetOs::Windows
            && path.starts_with('/')
            && !path.chars().any(char::is_control)
            && !path.split('/').any(|part| part == "..")
            && file == self.id.tool().binary
            && (in_user_bin(path) || folder.ends_with("/go/bin"))
    }
}

/// The program that a method needs, as `package_managers` lists it.
fn manager_program(method: InstallMethod) -> Option<&'static str> {
    Some(match method {
        InstallMethod::Homebrew => "brew",
        InstallMethod::Npm => "npm",
        InstallMethod::Bun => "bun",
        InstallMethod::Pnpm => "pnpm",
        InstallMethod::Yarn => "yarn",
        InstallMethod::Winget => "winget",
        InstallMethod::Scoop => "scoop",
        _ => return None,
    })
}

/// What a person should know before they agree.
fn notes(id: ToolId, action: ToolActionKind, method: InstallMethod) -> Vec<String> {
    use ToolActionKind::{Restore, Uninstall, Update};
    let mut notes: Vec<String> = Vec::new();
    let mut say = |note: &str| notes.push(note.to_owned());

    if id == ToolId::Node && method == InstallMethod::Binary {
        say("This downloads the newest version of Node.js with long-term support from nodejs.org, compares it with the published checksum and unpacks it into .local in your home folder. No administrator rights are needed.");
    }
    if id == ToolId::Bd && method == InstallMethod::Binary && action != Uninstall {
        say("This downloads a script from the Beads project on GitHub and runs it straight away. The script checks the download before it installs it.");
        say("It installs to /usr/local/bin if you may write there, otherwise to .local/bin in your home folder. It asks for administrator rights (sudo) only if it cannot write to either.");
    }
    if (id, method) == (ToolId::Openspec, InstallMethod::Own) && action != Uninstall {
        say("This downloads the install script of OpenSpec and runs it straight away. The script checks the program that it downloads before it installs it.");
        say("The program needs no Node.js and no administrator rights. A new copy goes to .local/bin in your home folder, on Windows to AppData\\Local\\Programs\\openspec.");
    }
    if method == InstallMethod::Winget && action != Uninstall {
        say("This accepts the licence terms of winget and of the package for you.");
    }
    if id.tool().group == ToolGroup::Requirement {
        if method == InstallMethod::Winget && action != Uninstall {
            say("Windows can ask for permission in a window of its own.");
        }
        if action == Uninstall {
            say("Other programs can need this one and stop working without it.");
        }
    }
    match (id, action) {
        (ToolId::Bd, Update) => say("Back up important projects first: a new version can change how issues are stored. Reopen your project afterwards."),
        (ToolId::Bd, Restore) => say("An older version may not be able to read issues that a newer one has stored in a new way."),
        (ToolId::Gc, Update) => say("Homebrew also updates Beads (bd) when needed. Run `gc start` for each city afterwards."),
        (ToolId::Gc, Uninstall) => say("First stop your cities with `gc stop`, then run `gc supervisor uninstall`. Otherwise its background service stays behind."),
        _ => {}
    }
    if action != Uninstall && can_go_back(method) {
        if let Some(node) = &id.tool().node {
            let disk = if id == ToolId::Gitnexus {
                "Uses about 1.9 GB of disk space and needs"
            } else {
                "Needs"
            };
            say(&format!("{disk} Node.js {}.", node.text));
        }
    }
    if action == Update {
        say(if can_go_back(method) {
            "BeadSpec+ can install the old version again afterwards."
        } else {
            "BeadSpec+ cannot go back to the old version of this copy."
        });
    }
    if action == Uninstall {
        say("This removes only the program. Your projects, issues, plans and settings stay.");
        if method == InstallMethod::Homebrew {
            say("Homebrew also removes programs that it installed only for this one, which can include Beads (bd) and Dolt.");
        }
    }
    notes
}

#[cfg(test)]
mod tests {
    use super::*;
    use InstallMethod as M;
    use ToolActionKind as A;
    use ToolId as T;

    fn build(
        tool: ToolId,
        action: ToolActionKind,
        os: TargetOs,
        managers: &[&str],
        copy: Option<(&str, Option<&str>)>,
    ) -> BuiltPlan {
        let managers: Vec<String> = managers.iter().map(|s| (*s).to_string()).collect();
        let platform = TargetPlatform::new(os, "x86_64");
        let copy = copy.map(|(path, real_path)| InstalledCopy {
            path,
            real_path,
            ..InstalledCopy::default()
        });
        build_plan(tool, action, &platform, &managers, copy, None)
    }

    fn command(
        tool: ToolId,
        action: ToolActionKind,
        os: TargetOs,
        managers: &[&str],
        copy: Option<(&str, Option<&str>)>,
    ) -> Option<String> {
        let plan = build(tool, action, os, managers, copy).plan;
        assert_eq!(plan.supported, !plan.command_preview.is_empty());
        assert!(plan.supported || !plan.notes.is_empty());
        plan.supported.then_some(plan.command_preview)
    }

    const ALL: [&str; 8] = [
        "brew", "npm", "bun", "pnpm", "yarn", "curl", "winget", "scoop",
    ];
    const WINGET_FLAGS: &str = "--id GasTownHall.Beads --exact --source winget";

    #[test]
    fn installs_use_the_documented_package_names() {
        use TargetOs::{Linux, MacOs, Windows};
        let install = |tool, os, managers: &[&str]| command(tool, A::Install, os, managers, None);
        for os in [Linux, MacOs] {
            assert_eq!(install(T::Bd, os, &ALL).unwrap(), "brew install beads");
            assert_eq!(install(T::Gc, os, &ALL).unwrap(), "brew install gascity");
            assert_eq!(
                install(T::Bd, os, &["npm"]).unwrap(),
                "npm install -g @beads/bd@latest"
            );
        }
        assert_eq!(
            install(T::Bd, Linux, &["curl", "npm"]).unwrap(),
            BEADS_INSTALL_SCRIPT
        );
        assert_eq!(
            install(T::Bd, Windows, &["winget", "scoop"]).unwrap(),
            format!("winget install {WINGET_FLAGS} --accept-package-agreements --accept-source-agreements --disable-interactivity")
        );
        assert_eq!(
            install(T::Bd, Windows, &["scoop"]).unwrap(),
            "scoop install beads"
        );
        for os in [Linux, MacOs, Windows] {
            assert_eq!(
                install(T::Openspec, os, &ALL).unwrap(),
                "npm install -g @fission-ai/openspec@latest"
            );
            assert_eq!(
                install(T::Gitnexus, os, &ALL).unwrap(),
                "npm install -g gitnexus@latest"
            );
        }
        assert_eq!(
            install(T::Openspec, MacOs, &["brew"]).unwrap(),
            "brew install openspec"
        );
        // Another program has the short name in Homebrew.
        assert_eq!(
            install(T::Orca, MacOs, &["brew"]).unwrap(),
            "brew install --cask stablyai/orca/orca"
        );
        assert_eq!(install(T::Orca, Linux, &ALL), None);
    }

    #[test]
    fn openspec_can_be_installed_without_node_and_in_every_documented_way() {
        use TargetOs::{Linux, MacOs, Windows};
        let ways = |os, managers: &[&str]| {
            let managers: Vec<String> = managers.iter().map(|s| (*s).to_string()).collect();
            let platform = TargetPlatform::new(os, "x86_64");
            let plans = build_all_plans(T::Openspec, &platform, &managers, None, None);
            std::iter::once(plans.install)
                .chain(plans.other_installs)
                .map(|plan| (plan.method, plan.command_preview, plan.notes.join(" ")))
                .collect::<Vec<_>>()
        };
        let powershell = "powershell.exe -NoProfile -ExecutionPolicy Bypass -Command 'irm https://openspec.dev/cli/install.ps1 | iex'";
        for (os, script) in [
            (Linux, OPENSPEC_INSTALL_SCRIPT),
            (MacOs, OPENSPEC_INSTALL_SCRIPT),
            (Windows, powershell),
        ] {
            let alone = ways(os, &["curl"]);
            assert_eq!(alone.len(), 1);
            assert_eq!((alone[0].0, &*alone[0].1), (M::Own, script));
            assert!(alone[0].2.contains("needs no Node.js"), "{alone:?}");
        }
        let methods: Vec<_> = ways(Linux, &ALL).into_iter().map(|way| way.0).collect();
        assert_eq!(
            methods,
            [M::Npm, M::Homebrew, M::Own, M::Pnpm, M::Bun, M::Yarn]
        );
        let none = ways(Linux, &[]);
        assert!(none[0].1.is_empty() && none[0].2.contains("curl"));
    }

    #[test]
    fn a_standalone_openspec_is_updated_by_itself_and_removed_as_a_file() {
        let path = "/home/dev/.local/bin/openspec";
        let change = |action, real| {
            let copy = Some((path, Some(real)));
            command(T::Openspec, action, TargetOs::Linux, &ALL, copy)
        };
        assert_eq!(change(A::Update, path).unwrap(), format!("{path} install"));
        assert_eq!(change(A::Uninstall, path).unwrap(), format!("rm -- {path}"));
        // npm with ~/.local as its folder puts a link at the same place.
        let module = "/home/dev/.local/lib/node_modules/@fission-ai/openspec/bin/openspec.js";
        assert_eq!(
            change(A::Uninstall, module).unwrap(),
            "npm uninstall -g @fission-ai/openspec"
        );
        let exe = r"C:\Users\dev\AppData\Local\Programs\openspec\openspec.exe";
        let copy = Some((exe, Some(exe)));
        assert_eq!(
            command(T::Openspec, A::Update, TargetOs::Windows, &ALL, copy).unwrap(),
            format!("{exe} install")
        );
        assert_eq!(
            command(T::Openspec, A::Uninstall, TargetOs::Windows, &ALL, copy),
            None
        );
    }

    #[test]
    fn there_is_no_command_where_upstream_offers_none() {
        // Gas City publishes no Windows build and no install script.
        let gc = |os, managers: &[&str]| build(T::Gc, A::Install, os, managers, None).plan;
        assert!(!gc(TargetOs::Windows, &ALL).supported);
        assert!(gc(TargetOs::Windows, &ALL).notes[0].contains("WSL"));
        assert!(!gc(TargetOs::Linux, &["curl", "npm", "go"]).supported);
        assert!(gc(TargetOs::Linux, &["curl"]).notes[0].contains("Homebrew"));
        for tool in [T::Gitnexus, T::Ruflo] {
            let plan = build(tool, A::Install, TargetOs::Linux, &["curl"], None).plan;
            assert!(!plan.supported);
            assert!(plan.notes[0].contains("needs Node.js"), "{plan:?}");
        }
    }

    #[test]
    fn update_and_uninstall_use_the_way_a_copy_was_installed() {
        use TargetOs::{Linux, MacOs, Windows};
        let both = |tool, os, path, real| {
            [A::Update, A::Uninstall].map(|action| {
                command(tool, action, os, &ALL, Some((path, real))).unwrap_or_default()
            })
        };
        let cellar = Some("/opt/homebrew/Cellar/beads/1.4.2/bin/bd");
        assert_eq!(
            both(T::Bd, MacOs, "/opt/homebrew/bin/bd", cellar),
            ["brew upgrade beads", "brew uninstall beads"]
        );
        let cellar = Some("/usr/local/Cellar/bd/0.60.0/bin/bd");
        assert_eq!(
            both(T::Bd, MacOs, "/usr/local/bin/bd", cellar),
            ["", "brew uninstall bd"]
        );
        let modules = Some("/home/dev/.nvm/versions/node/v24/lib/node_modules/@beads/bd/bin/bd.js");
        assert_eq!(
            both(
                T::Bd,
                MacOs,
                "/home/dev/.nvm/versions/node/v24/bin/bd",
                modules
            ),
            [
                "npm install -g @beads/bd@latest",
                "npm uninstall -g @beads/bd"
            ]
        );
        assert_eq!(
            both(T::Bd, Linux, "/home/dev/.local/bin/bd", None),
            [BEADS_INSTALL_SCRIPT, "rm -- /home/dev/.local/bin/bd"]
        );
        // The script does not update these two folders.
        assert_eq!(
            both(T::Bd, Linux, "/home/dev/.bd/bin/bd", None),
            ["", "rm -- /home/dev/.bd/bin/bd"]
        );
        assert_eq!(
            both(T::Bd, Linux, "/home/dev/go/bin/bd", None),
            ["", "rm -- /home/dev/go/bin/bd"]
        );
        assert_eq!(
            both(T::Gc, Linux, "/usr/local/bin/gc", None),
            ["", "rm -- /usr/local/bin/gc"]
        );
        assert_eq!(
            both(T::Bd, Windows, r"C:\Users\dev\scoop\shims\bd.exe", None),
            ["scoop update beads", "scoop uninstall beads"]
        );
        let links = r"C:\Users\dev\AppData\Local\Microsoft\WinGet\Links\bd.exe";
        assert_eq!(
            both(T::Bd, Windows, links, None),
            [
                format!("winget upgrade {WINGET_FLAGS} --accept-package-agreements --accept-source-agreements --disable-interactivity"),
                format!("winget uninstall {WINGET_FLAGS} --accept-source-agreements --disable-interactivity"),
            ]
        );
        let openspec = r"C:\Users\dev\AppData\Roaming\npm\openspec.cmd";
        assert_eq!(
            both(
                T::Openspec,
                Windows,
                openspec,
                Some(
                    r"C:\Users\dev\AppData\Roaming\npm\node_modules\@fission-ai\openspec\bin\openspec.js"
                )
            ),
            [
                "npm install -g @fission-ai/openspec@latest",
                "npm uninstall -g @fission-ai/openspec"
            ]
        );
        // Homebrew's OpenSpec has a node_modules folder inside its own Cellar folder.
        let formula =
            Some("/opt/homebrew/Cellar/openspec/2.4.2/libexec/lib/node_modules/@fission-ai/openspec/bin/openspec.js");
        assert_eq!(
            both(T::Openspec, MacOs, "/opt/homebrew/bin/openspec", formula),
            ["brew upgrade openspec", "brew uninstall openspec"]
        );
    }

    #[test]
    fn never_deletes_or_replaces_a_copy_it_does_not_understand() {
        for (tool, path, real) in [
            (T::Bd, "/usr/bin/bd", None),
            (T::Bd, "/home/dev/scripts/my-wrapper.sh", None),
            (T::Bd, "/home/dev/.local/bin/my-wrapper", None),
            (T::Bd, "/home/dev/.beads/bd", None),
            (T::Bd, "/home/dev/src/../go/bin/bd", None),
            (T::Openspec, "/home/dev/.local/bin/openspec", None),
            // Without the file behind it, the folder of npm proves nothing.
            (
                T::Openspec,
                r"C:\Users\dev\AppData\Roaming\npm\openspec.cmd",
                None,
            ),
            (
                T::Openspec,
                "/srv/app/node_modules/.bin/openspec",
                Some("/srv/app/node_modules/@fission-ai/openspec/bin/openspec.js"),
            ),
            (T::Gitnexus, "/opt/homebrew/bin/gitnexus", None),
        ] {
            assert_eq!(
                command(
                    tool,
                    A::Uninstall,
                    TargetOs::Linux,
                    &ALL,
                    Some((path, real))
                ),
                None,
                "{path}"
            );
        }
        let exe = r"C:\Users\dev\AppData\Local\Programs\bd\bd.exe";
        for action in [A::Update, A::Uninstall] {
            assert_eq!(
                command(T::Bd, action, TargetOs::Windows, &ALL, Some((exe, None))),
                None
            );
        }
    }

    #[test]
    fn a_missing_package_manager_is_explained() {
        let real = Some("/home/dev/lib/node_modules/gitnexus/dist/cli/index.js");
        let copy = Some(("/home/dev/bin/gitnexus", real));
        let plan = build(T::Gitnexus, A::Update, TargetOs::Linux, &["curl"], copy).plan;
        assert_eq!(plan.method, M::Npm);
        assert_eq!(
            plan.notes,
            ["GitNexus was installed with npm, but npm was not found here."]
        );
    }

    #[test]
    fn the_preview_is_the_command_that_runs() {
        let path = "/home/o'brien $(id)/.local/bin/bd";
        let built = build(
            T::Bd,
            A::Uninstall,
            TargetOs::Linux,
            &[],
            Some((path, None)),
        );
        assert_eq!(
            built.executable,
            ExecutablePlan::Argv {
                program: "rm".into(),
                args: vec!["--".into(), path.into()]
            }
        );
        assert_eq!(
            built.plan.command_preview,
            r"rm -- '/home/o'\''brien $(id)/.local/bin/bd'"
        );
    }

    #[test]
    fn people_are_told_about_scripts_background_services_and_kept_data() {
        let notes = |tool, action, managers: &[&str], copy| {
            build(tool, action, TargetOs::Linux, managers, copy)
                .plan
                .notes
                .join("\n")
        };
        let script = notes(T::Bd, A::Install, &["curl"], None);
        assert!(script.contains("downloads a script") && script.contains("sudo"));
        let gc = Some((
            "/home/linuxbrew/.linuxbrew/bin/gc",
            Some("/home/linuxbrew/.linuxbrew/Cellar/gascity/1.5.3/bin/gc"),
        ));
        let removal = notes(T::Gc, A::Uninstall, &["brew"], gc);
        assert!(removal.contains("gc supervisor uninstall"));
        assert!(removal.contains("issues, plans and settings stay"));
        assert!(notes(T::Gitnexus, A::Install, &["npm"], None).contains("1.9 GB"));
    }

    /// `false | bash` succeeds without pipefail, so a failed download looked installed.
    #[cfg(unix)]
    #[test]
    fn a_failed_script_download_is_a_failure() {
        for script in [BEADS_INSTALL_SCRIPT, OPENSPEC_INSTALL_SCRIPT] {
            let folder = tempfile::tempdir().unwrap();
            let curl = folder.path().join("curl");
            crate::test_programs::write_program(&curl, "#!/bin/sh\nexit 22\n");
            let path = format!("{}:/usr/bin:/bin", folder.path().display());
            let status = std::process::Command::new("bash")
                .args(["-c", script])
                .env("PATH", path)
                .status()
                .unwrap();
            assert!(!status.success());
        }
    }

    /// One row for each way a tool can be installed: path, resolved path, update, removal.
    #[test]
    fn every_way_of_installing_has_its_own_commands() {
        use TargetOs::{Linux, MacOs, Windows};
        type Row = (
            ToolId,
            TargetOs,
            &'static str,
            &'static str,
            &'static str,
            &'static str,
        );
        let rows: [Row; 21] = [
            (
                T::ClaudeCode,
                MacOs,
                "/opt/homebrew/bin/claude",
                "/opt/homebrew/Caskroom/claude-code/2.1.352/claude",
                "brew upgrade --cask claude-code",
                "brew uninstall --cask claude-code",
            ),
            (
                T::ClaudeCode,
                MacOs,
                "/opt/homebrew/bin/claude",
                "/opt/homebrew/Caskroom/claude-code@latest/2.1.357/claude",
                "brew upgrade --cask claude-code@latest",
                "brew uninstall --cask claude-code@latest",
            ),
            (
                T::ClaudeCode,
                Linux,
                "/home/dev/.local/bin/claude",
                "/home/dev/.local/share/claude/versions/2.1.356",
                "/home/dev/.local/bin/claude update",
                "",
            ),
            (
                T::Codex,
                Linux,
                "/home/dev/.bun/bin/codex",
                "/home/dev/.bun/install/global/node_modules/@openai/codex/bin/codex.js",
                "bun add -g @openai/codex@latest",
                "bun remove -g @openai/codex",
            ),
            (
                T::Codex,
                Linux,
                "/home/dev/.local/share/pnpm/codex",
                "/home/dev/.local/share/pnpm/global/5/node_modules/@openai/codex/bin/codex.js",
                "pnpm add -g @openai/codex@latest",
                "pnpm remove -g @openai/codex",
            ),
            (
                T::Codex,
                Linux,
                "/home/dev/.yarn/bin/codex",
                "/home/dev/.config/yarn/global/node_modules/@openai/codex/bin/codex.js",
                "yarn global add @openai/codex@latest",
                "yarn global remove @openai/codex",
            ),
            (
                T::Codex,
                Linux,
                "/home/dev/.local/bin/codex",
                "/home/dev/.codex/packages/standalone/0.180.0/codex",
                "/home/dev/.local/bin/codex update",
                "",
            ),
            (
                T::Opencode,
                Linux,
                "/home/dev/.opencode/bin/opencode",
                "/home/dev/.opencode/bin/opencode",
                "/home/dev/.opencode/bin/opencode upgrade",
                "",
            ),
            (
                T::Opencode,
                MacOs,
                "/opt/homebrew/bin/opencode",
                "/opt/homebrew/Cellar/opencode-v2/2.6.7/bin/opencode",
                "brew upgrade anomalyco/tap/opencode-v2",
                "brew uninstall anomalyco/tap/opencode-v2",
            ),
            (
                T::Opencode,
                Linux,
                "/usr/local/bin/opencode",
                "/usr/local/lib/node_modules/opencode-ai/bin/opencode",
                "npm install -g opencode-ai@latest",
                "npm uninstall -g opencode-ai",
            ),
            (
                T::Antigravity,
                Linux,
                "/home/dev/.local/bin/agy",
                "/home/dev/.local/bin/agy",
                "/home/dev/.local/bin/agy update",
                "",
            ),
            (
                T::Pi,
                Linux,
                "/usr/local/bin/pi",
                "/usr/local/lib/node_modules/@earendil-works/pi-coding-agent/dist/cli.js",
                "npm install -g --ignore-scripts @earendil-works/pi-coding-agent@latest",
                "npm uninstall -g @earendil-works/pi-coding-agent",
            ),
            (
                T::Herdr,
                Linux,
                "/home/dev/.local/bin/herdr",
                "/home/dev/.local/bin/herdr",
                "/home/dev/.local/bin/herdr update",
                "",
            ),
            (
                T::Herdr,
                Windows,
                r"C:\Users\dev\scoop\shims\herdr.exe",
                r"C:\Users\dev\scoop\apps\herdr\current\herdr.exe",
                "scoop update herdr",
                "scoop uninstall herdr",
            ),
            (
                T::Openchamber,
                Linux,
                "/usr/local/bin/openchamber",
                "/usr/local/lib/node_modules/@openchamber/web/bin/cli.js",
                "npm install -g @openchamber/web@latest",
                "npm uninstall -g @openchamber/web",
            ),
            (
                T::Paseo,
                Linux,
                "/usr/local/bin/paseo",
                "/usr/local/lib/node_modules/@getpaseo/cli/bin/paseo",
                "npm install -g @getpaseo/cli@latest",
                "npm uninstall -g @getpaseo/cli",
            ),
            (
                T::Dolt,
                MacOs,
                "/opt/homebrew/bin/dolt",
                "/opt/homebrew/Cellar/dolt/2.9.0/bin/dolt",
                "brew upgrade dolt",
                "brew uninstall dolt",
            ),
            (
                T::Paradev,
                MacOs,
                "/opt/homebrew/bin/paradev",
                "/opt/homebrew/Cellar/paradev/2.0.23/bin/paradev",
                "brew upgrade paradevai/tap/paradev",
                "brew uninstall paradevai/tap/paradev",
            ),
            // Another program's package, or a package with another name.
            (
                T::Codex,
                Windows,
                r"C:\Users\dev\scoop\shims\codex.exe",
                r"C:\Users\dev\scoop\apps\other\current\codex.exe",
                "",
                "",
            ),
            (
                T::Codex,
                Windows,
                r"C:\Users\dev\AppData\Local\Microsoft\WinGet\Links\codex.exe",
                r"C:\Users\dev\AppData\Local\Microsoft\WinGet\Packages\Other.Codex_Microsoft.Winget.Source_8wekyb3d8bbwe\codex.exe",
                "",
                "",
            ),
            (
                T::Dolt,
                MacOs,
                "/opt/homebrew/bin/dolt",
                "/opt/homebrew/Cellar/dolt-fork/2.9.0/bin/dolt",
                "",
                "",
            ),
        ];
        for (tool, os, path, real, update, removal) in rows {
            let copy = Some((path, Some(real)));
            for (action, expected) in [(A::Update, update), (A::Uninstall, removal)] {
                let found = command(tool, action, os, &ALL, copy).unwrap_or_default();
                assert_eq!(found, expected, "{action:?} {real}");
            }
        }
    }

    #[test]
    fn a_copy_with_no_safe_command_gets_the_official_one_to_copy() {
        let manual = |tool, os, path: &str, real: Option<&str>, owner| {
            let platform = TargetPlatform::new(os, "x86_64");
            let copy = InstalledCopy {
                path,
                real_path: real,
                owner,
                ..InstalledCopy::default()
            };
            let managers = ALL.map(str::to_owned);
            let plan = build_plan(tool, A::Update, &platform, &managers, Some(copy), None).plan;
            assert!(!plan.supported && !plan.notes[0].is_empty(), "{path}");
            plan.manual_command
        };
        use TargetOs::{Linux, Windows};
        for (tool, path, real, owner, expected) in [
            (T::Gh, "/usr/bin/gh", None, Some("apt:gh"), Some("sudo apt-get update && sudo apt-get install --only-upgrade gh")),
            (T::Gh, "/usr/bin/gh", None, Some("dnf:gh"), Some("sudo dnf upgrade --refresh gh")),
            // A distribution's own package has another name and other versions.
            (T::Pi, "/usr/bin/pi", None, Some("apt:pi"), None),
            (T::Dolt, "/usr/local/bin/dolt", None, None, Some("sudo bash -c 'curl -L https://github.com/dolthub/dolt/releases/latest/download/install.sh | bash'")),
            (T::T3code, "/home/dev/.local/bin/t3", Some("/home/dev/.t3/runtime/bin/t3"), None, Some("t3 update")),
            (T::Paradev, "/home/dev/superset/bin/paradev", None, None, Some("paradev update")),
            (T::Paradev, "/home/dev/.paradev/bin/paradev", None, None, None),
            (T::Codex, "/home/dev/.local/share/mise/installs/codex/1/bin/codex", None, None, None),
            (T::Gh, "/home/dev/.nix-profile/bin/gh", Some("/nix/store/abc-gh-2.9/bin/gh"), None, None),
            (T::Codex, "/home/dev/tools/codex", None, None, None),
            (T::Orca, "/opt/homebrew/bin/orca", Some("/Applications/Orca.app/Contents/Resources/bin/orca"), None, Some("brew upgrade --cask stablyai/orca/orca")),
            // apt has no source for this package, so its usual command would do nothing.
            (T::Orca, "/usr/bin/orca-ide", Some("/opt/Orca/resources/bin/orca-ide"), Some("apt:orca-ide"), None),
            (T::Orca, "/home/dev/.local/bin/orca-ide", None, None, None),
        ] {
            assert_eq!(manual(tool, Linux, path, real, owner).as_deref(), expected, "{path}");
        }
        assert_eq!(
            manual(
                T::Gh,
                Windows,
                r"C:\Program Files\GitHub CLI\gh.exe",
                None,
                None
            )
            .as_deref(),
            Some("winget upgrade --id GitHub.cli --source winget")
        );
    }

    #[test]
    fn only_the_javascript_package_managers_can_go_back() {
        let platform = TargetPlatform::new(TargetOs::Linux, "x86_64");
        let managers = ALL.map(str::to_owned);
        let plans = |tool, path, real, previous| {
            let copy = InstalledCopy {
                path,
                real_path: Some(real),
                ..InstalledCopy::default()
            };
            build_all_plans(tool, &platform, &managers, Some(copy), previous)
        };
        let codex = "/usr/local/lib/node_modules/@openai/codex/bin/codex.js";
        let npm = |previous| plans(T::Codex, "/usr/local/bin/codex", codex, previous);
        assert_eq!(
            npm(Some("0.179.0")).restore.unwrap().command_preview,
            "npm install -g @openai/codex@0.179.0"
        );
        // Text from a changed file never becomes part of a command.
        for previous in [None, Some("latest"), Some("$(id)")] {
            assert_eq!(npm(previous).restore, None);
        }
        assert!(npm(None)
            .update
            .notes
            .concat()
            .contains("can install the old version"));

        let cellar = "/home/linuxbrew/.linuxbrew/Cellar/dolt/2.9.0/bin/dolt";
        let brew = plans(
            T::Dolt,
            "/home/linuxbrew/.linuxbrew/bin/dolt",
            cellar,
            Some("2.8.0"),
        );
        assert_eq!(brew.restore, None);
        assert!(brew.update.notes.concat().contains("cannot go back"));
    }

    #[test]
    fn a_package_of_the_distribution_is_not_compared_with_the_releases_of_the_maker() {
        let latest = |tool, path, owner| {
            let copy = InstalledCopy {
                path,
                owner: Some(owner),
                ..InstalledCopy::default()
            };
            origin(tool, Some(copy)).latest
        };
        let gh = |owner| latest(T::Gh, "/usr/bin/gh", owner);
        for owner in [
            "apt:gh http://archive.ubuntu.com/ubuntu",
            "dnf:gh https://example.org/fedora",
            // Nothing is known about the repositories.
            "apt:gh",
            "dnf:gh",
        ] {
            assert_eq!(gh(owner), None, "{owner}");
        }
        for owner in [
            "apt:gh http://archive.ubuntu.com/ubuntu https://cli.github.com/packages",
            "dnf:gh https://cli.github.com/packages/rpm",
        ] {
            assert_eq!(gh(owner), T::Gh.tool().latest, "{owner}");
        }
        assert_eq!(latest(T::Pi, "/usr/bin/pi", "apt:pi"), None);
        // Only the makers of these have a package with the name.
        let claude = latest(T::ClaudeCode, "/usr/bin/claude", "apt:claude-code");
        assert_eq!(claude, T::ClaudeCode.tool().latest);
        let orca = latest(T::Orca, "/opt/Orca/resources/bin/orca-ide", "apt:orca-ide");
        assert_eq!(orca, T::Orca.tool().latest);
        // Node.js from a Linux distribution is not compared with nodejs.org, unlike NodeSource.
        for owner in [
            "apt:nodejs http://archive.ubuntu.com/ubuntu",
            "dnf:nodejs https://mirrors.fedoraproject.org/metalink",
            "apt:nodejs",
            "dnf:nodejs",
        ] {
            assert_eq!(latest(T::Node, "/usr/bin/node", owner), None, "{owner}");
        }
        for owner in [
            "apt:nodejs https://deb.nodesource.com/node_24.x",
            "dnf:nodejs https://rpm.nodesource.com/pub_24.x/nodistro/rpm",
        ] {
            assert_eq!(
                latest(T::Node, "/usr/bin/node", owner),
                T::Node.tool().latest,
                "{owner}"
            );
        }
    }

    #[test]
    fn the_newest_version_is_read_where_the_copy_gets_it() {
        let latest = |tool, path, real, version| {
            origin(
                tool,
                Some(InstalledCopy {
                    path,
                    real_path: Some(real),
                    version,
                    ..InstalledCopy::default()
                }),
            )
            .latest
        };
        let own = "/home/dev/.opencode/bin/opencode";
        for (found, expected) in [
            (
                latest(
                    T::ClaudeCode,
                    "/opt/homebrew/bin/claude",
                    "/opt/homebrew/Caskroom/claude-code/2.1.352/claude",
                    None,
                ),
                Source::Cask("claude-code"),
            ),
            (
                latest(
                    T::Bd,
                    "/opt/homebrew/bin/bd",
                    "/opt/homebrew/Cellar/beads/1.4.1/bin/bd",
                    None,
                ),
                Source::Formula("beads"),
            ),
            (
                latest(T::Opencode, own, own, Some("1.19.6")),
                Source::Npm("opencode-ai"),
            ),
            (
                latest(T::Opencode, own, own, Some("2.6.0")),
                Source::Npm("@opencode/cli"),
            ),
        ] {
            assert_eq!(found, Some(expected));
        }
    }

    fn plan_on(
        platform: &TargetPlatform,
        tool: ToolId,
        action: ToolActionKind,
        managers: &[&str],
        copy: Option<(&str, &str)>,
    ) -> ToolActionPlan {
        let managers: Vec<String> = managers.iter().map(|name| (*name).to_owned()).collect();
        let copy = copy.map(|(path, real)| InstalledCopy {
            path,
            real_path: Some(real),
            ..InstalledCopy::default()
        });
        build_plan(tool, action, platform, &managers, copy, None).plan
    }

    #[test]
    fn a_tool_says_what_has_to_be_there_first() {
        use TargetOs::{Linux, MacOs, Windows};
        for (tool, os, managers, expected) in [
            (T::Openspec, Linux, &["curl"][..], None),
            (T::Openspec, Windows, &["winget"], None),
            (T::Gitnexus, Linux, &["curl"], Some("node")),
            (T::Gitnexus, Windows, &["winget"], Some("node")),
            (T::Ruflo, MacOs, &["brew"], Some("node")),
            (T::Openspec, MacOs, &["brew"], None),
            (T::Gc, Linux, &["curl"], Some("brew")),
            (T::Gh, MacOs, &[], Some("brew")),
            // Its page names the packages of the distribution first.
            (T::Gh, Linux, &[], None),
            // The maker's own command needs less than Homebrew does.
            (T::Dolt, Linux, &[], None),
            (T::Gc, Windows, &["winget"], None),
            (T::Bd, Linux, &[], None),
        ] {
            let plan = plan_on(
                &TargetPlatform::new(os, "x86_64"),
                tool,
                A::Install,
                managers,
                None,
            );
            assert_eq!(plan.needs_first.as_deref(), expected, "{tool:?} {os:?}");
        }

        let old_node = TargetPlatform {
            node: parse_version("18.19.1"),
            ..TargetPlatform::new(Linux, "x86_64")
        };
        let real = "/home/dev/.nvm/versions/node/v18.19.1/lib/node_modules/gitnexus/cli.js";
        let copy = Some(("/home/dev/.nvm/versions/node/v18.19.1/bin/gitnexus", real));
        for (action, copy) in [(A::Install, None), (A::Update, copy)] {
            let plan = plan_on(&old_node, T::Gitnexus, action, &["npm"], copy);
            assert_eq!(plan.needs_first.as_deref(), Some("node"), "{action:?}");
            assert!(plan.notes[0].contains("The one found here is 18.19.1"));
        }
        let os_real =
            "/home/dev/.nvm/versions/node/v18.19.1/lib/node_modules/@fission-ai/openspec/cli.js";
        let os_copy = Some((
            "/home/dev/.nvm/versions/node/v18.19.1/bin/openspec",
            os_real,
        ));
        let os_update = plan_on(&old_node, T::Openspec, A::Update, &["npm"], os_copy);
        assert_eq!(os_update.needs_first.as_deref(), Some("node"));
    }

    #[test]
    fn npm_changes_only_folders_that_it_may_write_to() {
        let on = |path: &str, writable| TargetPlatform {
            home: Some("/home/dev".into()),
            npm: Some(NpmFolder {
                path: path.into(),
                writable,
            }),
            ..TargetPlatform::new(TargetOs::Linux, "x86_64")
        };
        let run = |platform: &TargetPlatform, action, copy| {
            plan_on(platform, T::Openspec, action, &["npm"], copy)
        };
        let there = |folder: &str| format!("{folder}/lib/node_modules/@fission-ai/openspec/cli.js");
        let package = "@fission-ai/openspec";

        let plan = run(&on("/usr/local", true), A::Install, None);
        assert_eq!(
            plan.command_preview,
            format!("npm install -g {package}@latest")
        );
        let plan = run(&on("/usr/local", false), A::Install, None);
        assert_eq!(
            plan.command_preview,
            format!("npm install -g --prefix /home/dev/.local {package}@latest")
        );
        assert!(plan.notes[0].contains("no administrator rights"));

        // The copy that was put there is changed there.
        let own = there("/home/dev/.local");
        let copy = Some(("/home/dev/.local/bin/openspec", own.as_str()));
        let closed = on("/usr/local", false);
        assert_eq!(
            run(&closed, A::Update, copy).command_preview,
            format!("npm install -g --prefix /home/dev/.local {package}@latest")
        );
        assert_eq!(
            run(&closed, A::Uninstall, copy).command_preview,
            format!("npm uninstall -g --prefix /home/dev/.local {package}")
        );

        let system = there("/usr/local");
        let copy = Some(("/usr/local/bin/openspec", system.as_str()));
        let plan = run(&closed, A::Update, copy);
        assert!(!plan.supported);
        assert_eq!(
            plan.manual_command,
            Some(format!("sudo npm install -g {package}@latest"))
        );
    }

    #[test]
    fn what_other_tools_need_is_installed_or_explained() {
        use TargetOs::{Linux, MacOs, Windows};
        let user = |os| TargetPlatform::new(os, "x86_64");
        let root = TargetPlatform {
            root: true,
            ..user(Linux)
        };
        let install = |platform: &TargetPlatform, tool, managers: &[&str]| {
            plan_on(platform, tool, A::Install, managers, None)
        };
        for (os, managers, expected) in [
            (Linux, &["curl", "apt-get"][..], NODE_INSTALL_SCRIPT),
            (MacOs, &["curl"], NODE_INSTALL_SCRIPT),
            (MacOs, &["curl", "brew"], "brew install node"),
            (Windows, &["scoop"], "scoop install nodejs-lts"),
        ] {
            let plan = install(&user(os), T::Node, managers);
            assert_eq!(plan.command_preview, expected, "{os:?}");
        }
        let winget = install(&user(Windows), T::Node, &["winget"]);
        assert!(winget.command_preview.contains("OpenJS.NodeJS.LTS"));
        assert!(winget.notes.concat().contains("Windows can ask"));

        // Only a terminal can ask for the password.
        for (os, managers, expected) in [
            (
                Linux,
                &["apt-get"][..],
                "sudo apt-get update && sudo apt-get install git",
            ),
            (Linux, &["dnf"], "sudo dnf install git"),
            (Linux, &["zypper"], "sudo zypper install git"),
            (MacOs, &[], "xcode-select --install"),
        ] {
            let plan = install(&user(os), T::Git, managers);
            assert!(!plan.supported, "{managers:?}");
            assert_eq!(plan.manual_command.as_deref(), Some(expected));
        }
        assert_eq!(
            install(&root, T::Git, &["dnf"]).command_preview,
            "sh -c 'export DEBIAN_FRONTEND=noninteractive; dnf -y install git'"
        );
        let curl = install(&user(Linux), T::Bd, &["apt-get"]);
        assert!(curl.notes[0].contains("curl"));
        assert_eq!(
            curl.manual_command.as_deref(),
            Some("sudo apt-get update && sudo apt-get install curl")
        );

        let brew = install(&user(MacOs), T::Brew, &["curl"]);
        assert_eq!(brew.manual_command.as_deref(), Some(BREW_INSTALL));
        for tool in [T::Brew, T::Gc] {
            let plan = install(&root, tool, &["brew", "curl"]);
            assert!(
                !plan.supported && plan.notes[0].contains("(root)"),
                "{plan:?}"
            );
            assert_eq!(plan.needs_first, None);
        }
    }

    /// The script with a site in a folder instead of nodejs.org.
    #[cfg(unix)]
    #[test]
    fn nodejs_is_unpacked_only_when_the_checksum_is_right() {
        use crate::test_programs::write_program;
        let folder = tempfile::tempdir().unwrap();
        let at = |path: &str| folder.path().join(path);
        write_program(
            &at("bin/curl"),
            format!(
                "#!/bin/sh\nfor word; do case $word in https://nodejs.org/dist/*) url=$word ;; esac; done\nfile='{}'/${{url#https://nodejs.org/dist/}}\ncase $1 in -fsSLO) cp \"$file\" . ;; *) cp \"$file\" \"$4\" ;; esac\n",
                at("site").display()
            ),
        );
        write_program(
            &at("bin/uname"),
            "#!/bin/sh\n[ \"$1\" = -s ] && echo Linux || echo x86_64\n",
        );
        let name = "node-v26.15.1-linux-x64";
        write_program(
            &at(&format!("make/{name}/bin/node")),
            "#!/bin/sh\necho v26.15.1\n",
        );
        for part in ["include", "lib", "share"] {
            std::fs::create_dir_all(at(&format!("make/{name}/{part}"))).unwrap();
        }
        std::fs::create_dir_all(at("site/v26.15.1")).unwrap();
        let sh = |script: &str| {
            std::process::Command::new("bash")
                .args(["-c", script])
                .current_dir(folder.path())
                .env("HOME", at("home"))
                .env("PATH", format!("{}:/usr/bin:/bin", at("bin").display()))
                .output()
                .unwrap()
        };
        let archive = format!("site/v26.15.1/{name}.tar.gz");
        assert!(sh(&format!("tar -czf {archive} -C make {name}"))
            .status
            .success());
        // The first lines of the real index, shortened.
        std::fs::write(at("site/index.tab"), "version\tdate\tfiles\tnpm\tv8\tuv\tzlib\topenssl\tmodules\tlts\tsecurity\nv27.1.0\t2026-12-16\tx\t11\t1\t1\t1\t1\t1\t-\tfalse\nv26.15.1\t2026-12-09\tx\t11\t1\t1\t1\t1\t1\tNewest\ttrue\nv24.12.0\t2026-12-02\tx\t11\t1\t1\t1\t1\t1\tKrypton\tfalse\n").unwrap();

        std::fs::write(
            at("site/v26.15.1/SHASUMS256.txt"),
            format!("{}  {name}.tar.gz\n", "0".repeat(64)),
        )
        .unwrap();
        let refused = sh(NODE_INSTALL_SCRIPT);
        assert!(!refused.status.success());
        assert!(!at("home/.local/bin/node").exists());

        let sums = "cd site/v26.15.1; if command -v sha256sum >/dev/null; then sha256sum *.gz; else shasum -a 256 *.gz; fi >SHASUMS256.txt";
        assert!(sh(sums).status.success());
        // npm of the version before must not be mixed with the new one.
        let old = at("home/.local/lib/node_modules/npm/old.js");
        write_program(&old, "");
        let kept = at("home/.local/lib/node_modules/gitnexus/cli.js");
        write_program(&kept, "");
        let done = sh(NODE_INSTALL_SCRIPT);
        assert!(done.status.success(), "{done:?}");
        assert!(at("home/.local/bin/node").exists());
        assert!(!old.exists() && kept.exists());
    }
}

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

use super::catalog::{github_releases, Brew, ByHand, Tool};
use super::latest::Source;
use super::version::parse_version;
use super::{InstallMethod, ToolActionKind, ToolActionPlan, ToolActionPlans, ToolId};

pub const BEADS_INSTALL_SCRIPT: &str = "set -o pipefail; curl -fsSL https://raw.githubusercontent.com/gastownhall/beads/main/scripts/install.sh | bash";
/// The commands of https://openspec.dev/docs/installation. They need no Node.js.
pub const OPENSPEC_INSTALL_SCRIPT: &str =
    "set -o pipefail; curl -fsSL https://openspec.dev/cli/install.sh | sh";
const OPENSPEC_INSTALL_POWERSHELL: &str = "irm https://openspec.dev/cli/install.ps1 | iex";
const NODE_URL: &str = "https://nodejs.org";
const BREW_URL: &str = "https://brew.sh";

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

fn method_label(method: InstallMethod) -> &'static str {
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
    let (method, executable) = match (action, copy) {
        (ToolActionKind::Install, _) => install_ways(tool, platform, package_managers)
            .into_iter()
            .next()
            .unwrap_or_else(|| {
                let reason = no_way_to_install(tool, platform);
                (InstallMethod::Unknown, unsupported(reason))
            }),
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
    describe(tool, action, method, executable)
}

/// All commands that install the tool here, the usual one first.
pub fn install_plans(
    tool: ToolId,
    platform: &TargetPlatform,
    package_managers: &[String],
) -> Vec<BuiltPlan> {
    install_ways(tool, platform, package_managers)
        .into_iter()
        .map(|(method, command)| describe(tool, ToolActionKind::Install, method, command))
        .collect()
}

fn describe(
    tool: ToolId,
    action: ToolActionKind,
    method: InstallMethod,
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
        _ => (true, None, notes(tool, action, method)),
    };
    BuiltPlan {
        plan: ToolActionPlan {
            action,
            supported,
            method,
            method_label: label.into(),
            command_preview: executable.preview(),
            manual_command,
            notes,
        },
        executable,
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
        let package = tool
            .npm
            .first()
            .filter(|_| manager_program(method).is_some_and(has))?;
        let command = javascript_command(tool, method, package, Some("latest"));
        Some((method, command))
    };
    let by_npm = || by_javascript(InstallMethod::Npm);
    let by_brew = || {
        // Homebrew has casks for Linux only for some programs.
        let brew = tool.brew.iter().find(|brew| {
            !windows && has("brew") && (!brew.cask || platform.os == TargetOs::MacOs)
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
        ToolId::Gitnexus => vec![by_npm(), by_brew()],
        ToolId::Bd if windows => vec![by_winget(), by_scoop()],
        ToolId::Bd => vec![
            by_brew(),
            by_script(InstallMethod::Binary, BEADS_INSTALL_SCRIPT),
            by_npm(),
        ],
        _ => vec![by_winget(), by_scoop(), by_brew(), by_npm()],
    };
    ways.into_iter().flatten().collect()
}

fn no_way_to_install(id: ToolId, platform: &TargetPlatform) -> String {
    let tool = id.tool();
    let windows = platform.os == TargetOs::Windows;
    match id {
        ToolId::Bd if windows => format!(
            "Neither winget nor Scoop was found on this computer. See {} for other ways to install Beads.",
            tool.install_help
        ),
        ToolId::Bd | ToolId::Openspec => format!(
            "None of Homebrew, curl and npm was found here. See {} for other ways to install {}.",
            tool.install_help, tool.name
        ),
        ToolId::Gc if windows => {
            "Gas City has no Windows version. Open a project that is inside WSL to install it there."
                .into()
        }
        ToolId::Gc => format!(
            "BeadSpec+ installs Gas City with Homebrew, which also installs the programs it needs. Homebrew was not found here. Get it from {BREW_URL}, or follow {}.",
            tool.install_help
        ),
        _ if tool.node.is_some() => format!(
            "{} needs Node.js, which was not found here. Install Node.js from {NODE_URL}, then check again.",
            tool.name
        ),
        _ => format!(
            "BeadSpec+ has no command to install {} here. See {}.",
            tool.name, tool.install_help
        ),
    }
}

fn brew_command(verb: &str, brew: &Brew) -> ExecutablePlan {
    if brew.cask {
        argv("brew", &[verb, "--cask", brew.name])
    } else {
        argv("brew", &[verb, brew.name])
    }
}

/// Installs `version` of a global package, or removes the package.
fn javascript_command(
    tool: &Tool,
    method: InstallMethod,
    package: &str,
    version: Option<&str>,
) -> ExecutablePlan {
    let (program, add, remove): (&str, &[&str], &[&str]) = match method {
        InstallMethod::Bun => ("bun", &["add", "-g"], &["remove", "-g"]),
        InstallMethod::Pnpm => ("pnpm", &["add", "-g"], &["remove", "-g"]),
        InstallMethod::Yarn => ("yarn", &["global", "add"], &["global", "remove"]),
        _ => ("npm", &["install", "-g"], &["uninstall", "-g"]),
    };
    match version {
        Some(version) => {
            let package = format!("{package}@{version}");
            argv(program, &[add, tool.npm_flags, &[&package]].concat())
        }
        None => argv(program, &[remove, &[package]].concat()),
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
                javascript_command(tool, method, package, version.as_deref())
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

    fn homebrew(&self, update: bool) -> ExecutablePlan {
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
        let command = match (self.origin.method, update) {
            (InstallMethod::Apt, true) => {
                format!("sudo apt-get update && sudo apt-get install --only-upgrade {package}")
            }
            (InstallMethod::Apt, false) => format!("sudo apt-get remove {package}"),
            (_, true) => format!("sudo dnf upgrade --refresh {package}"),
            (_, false) => format!("sudo dnf remove {package}"),
        };
        ExecutablePlan::Unsupported {
            reason: format!("{name} was installed with {manager}, which needs an administrator password. It cannot be typed in BeadSpec+, so run this command in a terminal."),
            command: Some(command),
        }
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

    if method == InstallMethod::Binary && action != Uninstall {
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
    match (id, action) {
        (ToolId::Bd, Update) => say("Back up important projects first: a new version can change how issues are stored. Reopen your project afterwards."),
        (ToolId::Bd, Restore) => say("An older version may not be able to read issues that a newer one has stored in a new way."),
        (ToolId::Gc, Update) => say("Homebrew also updates Beads (bd) when needed. Run `gc start` for each city afterwards."),
        (ToolId::Gc, Uninstall) => say("First stop your cities with `gc stop`, then run `gc supervisor uninstall`. Otherwise its background service stays behind."),
        _ => {}
    }
    if action != Uninstall && can_go_back(method) {
        if let Some(node) = id.tool().node {
            let disk = if id == ToolId::Gitnexus {
                "Uses about 1.9 GB of disk space and needs"
            } else {
                "Needs"
            };
            say(&format!("{disk} Node.js {node}."));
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
        let platform = TargetPlatform {
            os,
            arch: "x86_64".into(),
        };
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
            let platform = TargetPlatform {
                os,
                arch: "x86_64".into(),
            };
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
            let platform = TargetPlatform {
                os,
                arch: "x86_64".into(),
            };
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
        let platform = TargetPlatform {
            os: TargetOs::Linux,
            arch: "x86_64".into(),
        };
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
}

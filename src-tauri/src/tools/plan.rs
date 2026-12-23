//! Builds the one command that installs, updates or removes a tool.
//!
//! A command is made here from an allowlisted tool, an action and what was found
//! on the target. It never contains text from the UI or from release data. The
//! text shown to the user is rendered from the command that runs, so the two
//! cannot differ.
//!
//! Update and uninstall always use the way the copy was installed. When that is
//! unknown there is no command: another package manager would change another copy.
//!
//! Sources, checked in December 2026:
//! - Beads: `docs/getting-started/installation.md` and `docs/recovery/uninstalling.md`
//!   in gastownhall/beads; winget-pkgs `GasTownHall.Beads`; Scoop main `beads`.
//! - Gas City: https://docs.gascity.com/getting-started/installation (Homebrew or a
//!   manual download; no install script and no Windows build).
//! - OpenSpec: README of Fission-AI/OpenSpec (npm or Homebrew).
//! - GitNexus: README of abhigyanpatwari/GitNexus (npm).

use super::{InstallMethod, ToolActionKind, ToolActionPlan, ToolActionPlans, ToolId};

pub const BEADS_INSTALL_SCRIPT: &str = "set -o pipefail; curl -fsSL https://raw.githubusercontent.com/gastownhall/beads/main/scripts/install.sh | bash";
const NODE_URL: &str = "https://nodejs.org";
const BREW_URL: &str = "https://brew.sh";
const WINGET_ID: &str = "GasTownHall.Beads";
const SCOOP_PACKAGE: &str = "beads";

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
#[derive(Debug, Clone, Copy)]
pub struct InstalledCopy<'a> {
    /// Where the shell finds it.
    pub path: &'a str,
    /// The file behind any links, when it could be resolved.
    pub real_path: Option<&'a str>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ExecutablePlan {
    /// A program with literal arguments; no shell reads them.
    Argv { program: String, args: Vec<String> },
    /// A fixed script for `bash -c`.
    Bash { script: &'static str },
    /// Nothing to run here.
    Unsupported { reason: String },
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
    if !value.is_empty() && value.bytes().all(plain) {
        value.into()
    } else {
        crate::wsl::quote_posix(value)
    }
}

/// Work out how a copy was installed. Only the resolved path is proof: npm and
/// Homebrew both put links in `/opt/homebrew/bin` and `/usr/local/bin`.
pub fn detect_install_method(tool: ToolId, copy: Option<InstalledCopy>) -> InstallMethod {
    let Some(copy) = copy else {
        return InstallMethod::Unknown;
    };
    let unify = |path: &str| path.replace('\\', "/").to_ascii_lowercase();
    let path = unify(copy.path);
    let real = copy.real_path.map_or_else(|| path.clone(), unify);

    if real.contains("/cellar/") {
        return InstallMethod::Homebrew;
    }
    // Other JavaScript package managers also use node_modules, but npm cannot
    // update or remove what they installed.
    if ["/.bun/", "/pnpm/", "/yarn/"]
        .iter()
        .any(|part| real.contains(part) || path.contains(part))
    {
        return InstallMethod::Unknown;
    }
    if path.contains("/scoop/") {
        return InstallMethod::Scoop;
    }
    if path.contains("/winget/") {
        return InstallMethod::Winget;
    }
    if real.contains("/node_modules/") || path.contains("/.volta/") || path.ends_with(".cmd") {
        return InstallMethod::Npm;
    }
    if matches!(tool, ToolId::Bd | ToolId::Gc) {
        if path.contains("/go/bin/") {
            return InstallMethod::Go;
        }
        if in_user_bin(&path) || path.contains("/appdata/local/programs/") {
            return InstallMethod::Binary;
        }
    }
    InstallMethod::Unknown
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
        InstallMethod::Winget => "winget",
        InstallMethod::Scoop => "Scoop",
        InstallMethod::Go => "Go",
        InstallMethod::Binary => "Direct download",
        InstallMethod::Unknown => "By hand",
    }
}

fn npm_package(tool: ToolId) -> Option<&'static str> {
    match tool {
        ToolId::Bd => Some("@beads/bd"),
        ToolId::Openspec => Some("@fission-ai/openspec"),
        ToolId::Gitnexus => Some("gitnexus"),
        ToolId::Gc => None,
    }
}

fn brew_formula(tool: ToolId) -> Option<&'static str> {
    match tool {
        ToolId::Bd => Some("beads"),
        ToolId::Openspec => Some("openspec"),
        ToolId::Gc => Some("gascity"),
        ToolId::Gitnexus => None,
    }
}

fn install_help(tool: ToolId) -> &'static str {
    match tool {
        ToolId::Bd => {
            "https://github.com/gastownhall/beads/blob/main/docs/getting-started/installation.md"
        }
        ToolId::Openspec => "https://github.com/Fission-AI/OpenSpec#readme",
        ToolId::Gc => "https://docs.gascity.com/getting-started/installation",
        ToolId::Gitnexus => "https://github.com/abhigyanpatwari/GitNexus#readme",
    }
}

fn argv(program: &str, args: &[&str]) -> ExecutablePlan {
    ExecutablePlan::Argv {
        program: program.into(),
        args: args.iter().map(|arg| (*arg).into()).collect(),
    }
}

fn unsupported(reason: String) -> ExecutablePlan {
    ExecutablePlan::Unsupported { reason }
}

pub fn build_all_plans(
    tool: ToolId,
    platform: &TargetPlatform,
    package_managers: &[String],
    copy: Option<InstalledCopy>,
) -> ToolActionPlans {
    let plan = |action| build_plan(tool, action, platform, package_managers, copy).plan;
    ToolActionPlans {
        install: plan(ToolActionKind::Install),
        update: plan(ToolActionKind::Update),
        uninstall: plan(ToolActionKind::Uninstall),
    }
}

pub fn build_plan(
    tool: ToolId,
    action: ToolActionKind,
    platform: &TargetPlatform,
    package_managers: &[String],
    copy: Option<InstalledCopy>,
) -> BuiltPlan {
    let (method, executable) = match (action, copy) {
        (ToolActionKind::Install, _) => install(tool, platform, package_managers),
        (_, None) => (
            InstallMethod::Unknown,
            unsupported(format!("{} is not installed here.", tool.meta().name)),
        ),
        (_, Some(copy)) => {
            let method = detect_install_method(tool, Some(copy));
            let executable = change(tool, action, method, platform, package_managers, copy);
            (method, executable)
        }
    };
    let (supported, notes) = match &executable {
        ExecutablePlan::Unsupported { reason } => (false, vec![reason.clone()]),
        _ => (true, notes(tool, action, method)),
    };
    BuiltPlan {
        plan: ToolActionPlan {
            action,
            supported,
            method,
            method_label: method_label(method).into(),
            command_preview: executable.preview(),
            notes,
        },
        executable,
    }
}

fn install(
    tool: ToolId,
    platform: &TargetPlatform,
    package_managers: &[String],
) -> (InstallMethod, ExecutablePlan) {
    let has = |name| has_pm(package_managers, name);
    let windows = platform.os == TargetOs::Windows;
    let by_npm = |package: &str| {
        (
            InstallMethod::Npm,
            argv("npm", &["install", "-g", &format!("{package}@latest")]),
        )
    };
    let by_brew = |formula| (InstallMethod::Homebrew, argv("brew", &["install", formula]));
    let nothing = |reason: String| (InstallMethod::Unknown, unsupported(reason));

    match tool {
        ToolId::Openspec if has("npm") => by_npm("@fission-ai/openspec"),
        ToolId::Openspec if has("brew") => by_brew("openspec"),
        ToolId::Gitnexus if has("npm") => by_npm("gitnexus"),
        ToolId::Openspec | ToolId::Gitnexus => nothing(format!(
            "{} needs Node.js, which was not found here. Install Node.js from {NODE_URL}, then check again.",
            tool.meta().name
        )),
        ToolId::Bd if windows && has("winget") => (InstallMethod::Winget, winget("install")),
        ToolId::Bd if windows && has("scoop") => (
            InstallMethod::Scoop,
            argv("scoop", &["install", SCOOP_PACKAGE]),
        ),
        ToolId::Bd if windows => nothing(format!(
            "Neither winget nor Scoop was found on this computer. See {} for other ways to install Beads.",
            install_help(tool)
        )),
        ToolId::Bd if has("brew") => by_brew("beads"),
        ToolId::Bd if has("curl") => (
            InstallMethod::Binary,
            ExecutablePlan::Bash {
                script: BEADS_INSTALL_SCRIPT,
            },
        ),
        ToolId::Bd if has("npm") => by_npm("@beads/bd"),
        ToolId::Bd => nothing(format!(
            "None of Homebrew, curl and npm was found here. See {} for other ways to install Beads.",
            install_help(tool)
        )),
        ToolId::Gc if windows => nothing(
            "Gas City has no Windows version. Open a project that is inside WSL to install it there."
                .into(),
        ),
        ToolId::Gc if has("brew") => by_brew("gascity"),
        ToolId::Gc => nothing(format!(
            "BeadSpec installs Gas City with Homebrew, which also installs the programs it needs. Homebrew was not found here. Get it from {BREW_URL}, or follow {}.",
            install_help(tool)
        )),
    }
}

fn winget(verb: &str) -> ExecutablePlan {
    let mut args = vec![verb, "--id", WINGET_ID, "--exact", "--source", "winget"];
    if verb != "uninstall" {
        args.push("--accept-package-agreements");
    }
    args.extend(["--accept-source-agreements", "--disable-interactivity"]);
    argv("winget", &args)
}

/// Update or uninstall the copy that was found, with the tool that installed it.
fn change(
    tool: ToolId,
    action: ToolActionKind,
    method: InstallMethod,
    platform: &TargetPlatform,
    package_managers: &[String],
    copy: InstalledCopy,
) -> ExecutablePlan {
    let update = action == ToolActionKind::Update;
    let name = tool.meta().name;
    let by_hand = |how: &str| {
        unsupported(format!(
            "{how} ({}). {} it the same way it was installed, or see {}.",
            copy.path,
            if update { "Update" } else { "Remove" },
            install_help(tool)
        ))
    };
    let missing = |manager: &str| {
        unsupported(format!(
            "{name} was installed with {manager}, but {manager} was not found here."
        ))
    };
    match method {
        InstallMethod::Homebrew => {
            let Some(formula) = brew_formula(tool) else {
                return by_hand("BeadSpec does not recognise this Homebrew package");
            };
            if !has_pm(package_managers, "brew") {
                return missing("Homebrew");
            }
            // The old Beads tap called its package `bd`; it gets no new versions.
            let old_tap = tool == ToolId::Bd
                && copy
                    .real_path
                    .is_some_and(|path| path.contains("/Cellar/bd/"));
            match (old_tap, update) {
                (true, true) => unsupported(
                    "This copy came from the old Homebrew package `bd`, which gets no new versions. Uninstall it here, then install Beads again. Your issues stay."
                        .into(),
                ),
                (true, false) => argv("brew", &["uninstall", "bd"]),
                (false, true) => argv("brew", &["upgrade", formula]),
                (false, false) => argv("brew", &["uninstall", formula]),
            }
        }
        InstallMethod::Npm => {
            let Some(package) = npm_package(tool) else {
                return by_hand("BeadSpec does not recognise this npm package");
            };
            if !has_pm(package_managers, "npm") {
                return missing("npm");
            }
            if update {
                argv("npm", &["install", "-g", &format!("{package}@latest")])
            } else {
                argv("npm", &["uninstall", "-g", package])
            }
        }
        InstallMethod::Winget if tool == ToolId::Bd => {
            if !has_pm(package_managers, "winget") {
                return missing("winget");
            }
            winget(if update { "upgrade" } else { "uninstall" })
        }
        InstallMethod::Scoop if tool == ToolId::Bd => {
            if !has_pm(package_managers, "scoop") {
                return missing("Scoop");
            }
            argv(
                "scoop",
                &[if update { "update" } else { "uninstall" }, SCOOP_PACKAGE],
            )
        }
        InstallMethod::Binary | InstallMethod::Go if !update && removable(tool, platform, copy) => {
            argv("rm", &["--", copy.path])
        }
        // The script writes to /usr/local/bin or ~/.local/bin and nowhere else.
        InstallMethod::Binary
            if update
                && tool == ToolId::Bd
                && platform.os != TargetOs::Windows
                && !copy.path.contains("/.bd/bin/")
                && has_pm(package_managers, "curl") =>
        {
            ExecutablePlan::Bash {
                script: BEADS_INSTALL_SCRIPT,
            }
        }
        InstallMethod::Binary => by_hand("This copy was downloaded directly"),
        InstallMethod::Go => by_hand("This copy was built with Go"),
        _ => by_hand("BeadSpec cannot tell how this copy was installed"),
    }
}

/// Only a file with the tool's own name, in a folder for single programs, is
/// deleted. A path from Settings can point at anything.
fn removable(tool: ToolId, platform: &TargetPlatform, copy: InstalledCopy) -> bool {
    let Some((folder, file)) = copy.path.rsplit_once('/') else {
        return false;
    };
    platform.os != TargetOs::Windows
        && copy.path.starts_with('/')
        && !copy.path.chars().any(char::is_control)
        && !copy.path.split('/').any(|part| part == "..")
        && file == tool.meta().binary
        && (in_user_bin(copy.path) || folder.ends_with("/go/bin"))
}

/// What a person should know before they agree.
fn notes(tool: ToolId, action: ToolActionKind, method: InstallMethod) -> Vec<String> {
    use ToolActionKind::{Install, Uninstall, Update};
    let mut notes: Vec<&str> = Vec::new();

    if method == InstallMethod::Binary && action != Uninstall {
        notes.push("This downloads a script from the Beads project on GitHub and runs it straight away. The script checks the download before it installs it.");
        notes.push("It installs to /usr/local/bin if you may write there, otherwise to .local/bin in your home folder. It asks for administrator rights (sudo) only if it cannot write to either.");
    }
    if method == InstallMethod::Winget && action != Uninstall {
        notes.push("This accepts the licence terms of winget and of the package for you.");
    }
    match (tool, action) {
        (ToolId::Bd, Update) => notes.push(
            "Back up important projects first: a new version can change how issues are stored. Reopen your project afterwards.",
        ),
        (ToolId::Gc, Update) => notes.push(
            "Homebrew also updates Beads (bd) when needed. Run `gc start` for each city afterwards.",
        ),
        (ToolId::Gc, Uninstall) => notes.push(
            "First stop your cities with `gc stop`, then run `gc supervisor uninstall`. Otherwise its background service stays behind.",
        ),
        (ToolId::Openspec, Install | Update) if method == InstallMethod::Npm => {
            notes.push("Needs Node.js 22.20 or newer.");
        }
        (ToolId::Gitnexus, Install | Update) => {
            notes.push("Uses about 1.9 GB of disk space and needs Node.js 22.18 or 24.11 and newer.");
        }
        _ => {}
    }
    if action == Uninstall {
        notes
            .push("This removes only the program. Your projects, issues, plans and settings stay.");
        if method == InstallMethod::Homebrew {
            notes.push("Homebrew also removes programs that it installed only for this one, which can include Beads (bd) and Dolt.");
        }
    }
    notes.into_iter().map(str::to_owned).collect()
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
        let copy = copy.map(|(path, real_path)| InstalledCopy { path, real_path });
        build_plan(tool, action, &platform, &managers, copy)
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

    const ALL: [&str; 6] = ["brew", "npm", "curl", "go", "winget", "scoop"];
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
    }

    #[test]
    fn there_is_no_command_where_upstream_offers_none() {
        // Gas City publishes no Windows build and no install script.
        let gc = |os, managers: &[&str]| build(T::Gc, A::Install, os, managers, None).plan;
        assert!(!gc(TargetOs::Windows, &ALL).supported);
        assert!(gc(TargetOs::Windows, &ALL).notes[0].contains("WSL"));
        assert!(!gc(TargetOs::Linux, &["curl", "npm", "go"]).supported);
        assert!(gc(TargetOs::Linux, &["curl"]).notes[0].contains("Homebrew"));
        assert_eq!(
            command(T::Gitnexus, A::Install, TargetOs::Linux, &["curl"], None),
            None
        );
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
            both(T::Openspec, Windows, openspec, None),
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
            (
                T::Openspec,
                "/home/dev/.bun/bin/openspec",
                Some("/home/dev/.bun/install/global/node_modules/@fission-ai/openspec/bin/openspec.js"),
            ),
            (T::Gitnexus, "/opt/homebrew/bin/gitnexus", None),
        ] {
            assert_eq!(
                command(tool, A::Uninstall, TargetOs::Linux, &ALL, Some((path, real))),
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
        use std::os::unix::fs::PermissionsExt;
        let folder = tempfile::tempdir().unwrap();
        let curl = folder.path().join("curl");
        std::fs::write(&curl, "#!/bin/sh\nexit 22\n").unwrap();
        std::fs::set_permissions(&curl, std::fs::Permissions::from_mode(0o755)).unwrap();
        let path = format!("{}:/usr/bin:/bin", folder.path().display());
        let status = std::process::Command::new("bash")
            .args(["-c", BEADS_INSTALL_SCRIPT])
            .env("PATH", path)
            .status()
            .unwrap();
        assert!(!status.success());
    }
}

//! Deterministic, platform-aware action plan builder for allowlisted CLI tools.
//!
//! Every executable command is constructed exclusively on the Rust backend from
//! an allowlisted `(ToolId, ToolActionKind)` pair — arbitrary command text is
//! never accepted from the frontend.

use super::{InstallMethod, ToolActionKind, ToolActionPlan, ToolActionPlans, ToolId};

pub const BEADS_INSTALL_SCRIPT_URL: &str =
    "https://raw.githubusercontent.com/gastownhall/beads/main/scripts/install.sh";
pub const GASCITY_INSTALL_SCRIPT_URL: &str =
    "https://raw.githubusercontent.com/gastownhall/gascity/main/scripts/install.sh";
pub const OPENSPEC_NPM_PACKAGE: &str = "@fission-ai/openspec";
pub const GITNEXUS_NPM_PACKAGE: &str = "gitnexus";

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
    pub is_remote: bool,
}

/// Server-built command ready for execution on Local, WSL, or SSH.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ExecutablePlan {
    /// Direct binary execution without a shell wrapper.
    Argv { program: String, args: Vec<String> },
    /// Official POSIX shell snippet (Linux / macOS / WSL / SSH).
    PosixShell { script: String },
    /// Not runnable automatically in this environment.
    Unsupported { reason: String },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BuiltPlan {
    pub plan: ToolActionPlan,
    pub executable: ExecutablePlan,
}

/// Quote a single literal argument safely for POSIX `/bin/sh`.
pub fn shell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

/// Infer how a tool was installed from its resolved path and available package managers.
pub fn detect_install_method(
    tool: ToolId,
    resolved_path: Option<&str>,
    package_managers: &[String],
) -> InstallMethod {
    let Some(path) = resolved_path else {
        return InstallMethod::Unknown;
    };
    let lower = path.to_ascii_lowercase();

    if lower.contains("/opt/homebrew/")
        || lower.contains("/cellar/")
        || lower.contains("/linuxbrew/")
    {
        return InstallMethod::Homebrew;
    }
    if lower.contains("scoop\\shims") || lower.contains("/scoop/") || lower.contains("\\scoop\\") {
        return InstallMethod::Scoop;
    }
    if lower.contains("winget") {
        return InstallMethod::Winget;
    }
    if lower.contains("node_modules")
        || lower.contains("/.nvm/")
        || lower.contains("/.volta/")
        || lower.contains("/.fnm/")
        || lower.contains("\\npm\\")
        || (matches!(tool, ToolId::Openspec | ToolId::Gitnexus)
            && (lower.ends_with(".cmd") || has_pm(package_managers, "npm")))
    {
        return InstallMethod::Npm;
    }
    if lower.contains("/go/bin/") || lower.contains("\\go\\bin\\") {
        return InstallMethod::Go;
    }
    if lower.contains("/.local/bin/")
        || lower.contains("/.bd/bin/")
        || lower.contains("/usr/local/bin/")
        || lower.contains("/usr/bin/")
        || lower.contains("\\appdata\\local\\programs\\")
    {
        return InstallMethod::Binary;
    }

    InstallMethod::Unknown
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
        InstallMethod::Binary => "Release installer",
        InstallMethod::Unknown => "Manual",
    }
}

fn is_safe_removal_path(path: &str) -> bool {
    let trimmed = path.trim();
    !trimmed.is_empty()
        && !trimmed.chars().any(char::is_control)
        && !trimmed.contains('\0')
        && (trimmed.starts_with('/')
            || (trimmed.len() >= 3
                && trimmed.as_bytes()[0].is_ascii_alphabetic()
                && trimmed.as_bytes()[1] == b':'))
}

pub fn build_all_plans(
    tool: ToolId,
    platform: &TargetPlatform,
    package_managers: &[String],
    detected_method: InstallMethod,
    resolved_path: Option<&str>,
) -> ToolActionPlans {
    ToolActionPlans {
        install: build_plan(
            tool,
            ToolActionKind::Install,
            platform,
            package_managers,
            detected_method,
            resolved_path,
        )
        .plan,
        update: build_plan(
            tool,
            ToolActionKind::Update,
            platform,
            package_managers,
            detected_method,
            resolved_path,
        )
        .plan,
        uninstall: build_plan(
            tool,
            ToolActionKind::Uninstall,
            platform,
            package_managers,
            detected_method,
            resolved_path,
        )
        .plan,
    }
}

pub fn build_plan(
    tool: ToolId,
    action: ToolActionKind,
    platform: &TargetPlatform,
    package_managers: &[String],
    detected_method: InstallMethod,
    resolved_path: Option<&str>,
) -> BuiltPlan {
    match tool {
        ToolId::Openspec => build_npm_plan(OPENSPEC_NPM_PACKAGE, action, package_managers),
        ToolId::Gitnexus => build_npm_plan(GITNEXUS_NPM_PACKAGE, action, package_managers),
        ToolId::Bd => build_binary_tool_plan(
            BinaryToolDef {
                brew_formula: "bd",
                winget_id: "GasTownHall.Beads",
                scoop_pkg: "bd",
                go_pkg: "github.com/gastownhall/beads/cmd/bd@latest",
                install_script_url: BEADS_INSTALL_SCRIPT_URL,
                releases_url: "https://github.com/gastownhall/beads/releases",
                update_note: Some(
                    "Reconnect your project or restart BeadSpec after updating bd if a local Dolt server is active.",
                ),
            },
            action,
            platform,
            package_managers,
            detected_method,
            resolved_path,
        ),
        ToolId::Gc => build_binary_tool_plan(
            BinaryToolDef {
                brew_formula: "gascity",
                winget_id: "GasTownHall.GasCity",
                scoop_pkg: "gascity",
                go_pkg: "github.com/gastownhall/gascity/cmd/gc@latest",
                install_script_url: GASCITY_INSTALL_SCRIPT_URL,
                releases_url: "https://github.com/gastownhall/gascity/releases",
                update_note: None,
            },
            action,
            platform,
            package_managers,
            detected_method,
            resolved_path,
        ),
    }
}

fn build_npm_plan(package: &str, action: ToolActionKind, package_managers: &[String]) -> BuiltPlan {
    let args: Vec<String> = match action {
        ToolActionKind::Install => vec!["install".into(), "-g".into(), package.into()],
        ToolActionKind::Update => {
            vec!["install".into(), "-g".into(), format!("{package}@latest")]
        }
        ToolActionKind::Uninstall => vec!["uninstall".into(), "-g".into(), package.into()],
    };
    let preview = format!("npm {}", args.join(" "));
    if has_pm(package_managers, "npm") {
        BuiltPlan {
            plan: ToolActionPlan {
                action,
                supported: true,
                method: InstallMethod::Npm,
                method_label: method_label(InstallMethod::Npm).into(),
                command_preview: preview,
                notes: vec![],
            },
            executable: ExecutablePlan::Argv {
                program: "npm".into(),
                args,
            },
        }
    } else {
        let reason =
            "npm was not found in this environment. Install Node.js (including npm) first."
                .to_string();
        BuiltPlan {
            plan: ToolActionPlan {
                action,
                supported: false,
                method: InstallMethod::Npm,
                method_label: method_label(InstallMethod::Npm).into(),
                command_preview: preview,
                notes: vec![reason.clone()],
            },
            executable: ExecutablePlan::Unsupported { reason },
        }
    }
}

struct BinaryToolDef {
    brew_formula: &'static str,
    winget_id: &'static str,
    scoop_pkg: &'static str,
    go_pkg: &'static str,
    install_script_url: &'static str,
    releases_url: &'static str,
    update_note: Option<&'static str>,
}

fn build_binary_tool_plan(
    def: BinaryToolDef,
    action: ToolActionKind,
    platform: &TargetPlatform,
    package_managers: &[String],
    detected_method: InstallMethod,
    resolved_path: Option<&str>,
) -> BuiltPlan {
    let mut extra_notes: Vec<String> = Vec::new();
    if matches!(action, ToolActionKind::Update | ToolActionKind::Uninstall) {
        if let Some(note) = def.update_note {
            extra_notes.push(note.into());
        }
    }

    match platform.os {
        TargetOs::MacOs => {
            if has_pm(package_managers, "brew")
                && (detected_method != InstallMethod::Go || action == ToolActionKind::Install)
            {
                return brew_plan(def.brew_formula, action, extra_notes);
            }
            if detected_method == InstallMethod::Go
                && has_pm(package_managers, "go")
                && action != ToolActionKind::Uninstall
            {
                return go_install_plan(def.go_pkg, action, extra_notes);
            }
            if action == ToolActionKind::Uninstall {
                return unix_uninstall_plan(resolved_path, def.releases_url, extra_notes);
            }
            if has_pm(package_managers, "curl") {
                return curl_install_plan(def.install_script_url, action, extra_notes);
            }
            unsupported_plan(
                action,
                format!(
                    "Install Homebrew or curl, or download manually from {}.",
                    def.releases_url
                ),
                extra_notes,
            )
        }
        TargetOs::Linux => {
            // Respect Homebrew on Linux/WSL/SSH if the tool was installed via Linuxbrew.
            if detected_method == InstallMethod::Homebrew && has_pm(package_managers, "brew") {
                return brew_plan(def.brew_formula, action, extra_notes);
            }
            if action == ToolActionKind::Uninstall {
                return unix_uninstall_plan(resolved_path, def.releases_url, extra_notes);
            }
            if has_pm(package_managers, "curl") {
                return curl_install_plan(def.install_script_url, action, extra_notes);
            }
            if has_pm(package_managers, "brew") {
                return brew_plan(def.brew_formula, action, extra_notes);
            }
            if has_pm(package_managers, "go") {
                return go_install_plan(def.go_pkg, action, extra_notes);
            }
            unsupported_plan(
                action,
                format!(
                    "Install curl or Homebrew, or download manually from {}.",
                    def.releases_url
                ),
                extra_notes,
            )
        }
        TargetOs::Windows => {
            if detected_method == InstallMethod::Scoop && has_pm(package_managers, "scoop") {
                return scoop_plan(def.scoop_pkg, action, extra_notes);
            }
            if has_pm(package_managers, "winget") {
                return winget_plan(def.winget_id, action, extra_notes);
            }
            if has_pm(package_managers, "scoop") {
                return scoop_plan(def.scoop_pkg, action, extra_notes);
            }
            if action != ToolActionKind::Uninstall && has_pm(package_managers, "go") {
                return go_install_plan(def.go_pkg, action, extra_notes);
            }
            unsupported_plan(
                action,
                format!(
                    "winget or Scoop was not found. Download the Windows binary from {}.",
                    def.releases_url
                ),
                extra_notes,
            )
        }
    }
}

fn brew_plan(formula: &str, action: ToolActionKind, notes: Vec<String>) -> BuiltPlan {
    let sub = match action {
        ToolActionKind::Install => "install",
        ToolActionKind::Update => "upgrade",
        ToolActionKind::Uninstall => "uninstall",
    };
    let args = vec![sub.to_string(), formula.to_string()];
    BuiltPlan {
        plan: ToolActionPlan {
            action,
            supported: true,
            method: InstallMethod::Homebrew,
            method_label: method_label(InstallMethod::Homebrew).into(),
            command_preview: format!("brew {sub} {formula}"),
            notes,
        },
        executable: ExecutablePlan::Argv {
            program: "brew".into(),
            args,
        },
    }
}

fn winget_plan(package_id: &str, action: ToolActionKind, notes: Vec<String>) -> BuiltPlan {
    let sub = match action {
        ToolActionKind::Install => "install",
        ToolActionKind::Update => "upgrade",
        ToolActionKind::Uninstall => "uninstall",
    };
    let mut args = vec![
        sub.to_string(),
        "--id".to_string(),
        package_id.to_string(),
        "--exact".to_string(),
    ];
    if action != ToolActionKind::Uninstall {
        args.push("--accept-package-agreements".to_string());
        args.push("--accept-source-agreements".to_string());
    }
    let preview = format!("winget {}", args.join(" "));
    BuiltPlan {
        plan: ToolActionPlan {
            action,
            supported: true,
            method: InstallMethod::Winget,
            method_label: method_label(InstallMethod::Winget).into(),
            command_preview: preview,
            notes,
        },
        executable: ExecutablePlan::Argv {
            program: "winget".into(),
            args,
        },
    }
}

fn scoop_plan(package: &str, action: ToolActionKind, notes: Vec<String>) -> BuiltPlan {
    let sub = match action {
        ToolActionKind::Install => "install",
        ToolActionKind::Update => "update",
        ToolActionKind::Uninstall => "uninstall",
    };
    let args = vec![sub.to_string(), package.to_string()];
    BuiltPlan {
        plan: ToolActionPlan {
            action,
            supported: true,
            method: InstallMethod::Scoop,
            method_label: method_label(InstallMethod::Scoop).into(),
            command_preview: format!("scoop {sub} {package}"),
            notes,
        },
        executable: ExecutablePlan::Argv {
            program: "scoop".into(),
            args,
        },
    }
}

fn go_install_plan(go_pkg: &str, action: ToolActionKind, notes: Vec<String>) -> BuiltPlan {
    let args = vec!["install".to_string(), go_pkg.to_string()];
    BuiltPlan {
        plan: ToolActionPlan {
            action,
            supported: true,
            method: InstallMethod::Go,
            method_label: method_label(InstallMethod::Go).into(),
            command_preview: format!("go install {go_pkg}"),
            notes,
        },
        executable: ExecutablePlan::Argv {
            program: "go".into(),
            args,
        },
    }
}

fn curl_install_plan(
    script_url: &str,
    action: ToolActionKind,
    mut notes: Vec<String>,
) -> BuiltPlan {
    let script = format!("curl -fsSL {script_url} | bash");
    notes.push("Runs the official upstream release installer script.".into());
    BuiltPlan {
        plan: ToolActionPlan {
            action,
            supported: true,
            method: InstallMethod::Binary,
            method_label: method_label(InstallMethod::Binary).into(),
            command_preview: script.clone(),
            notes,
        },
        executable: ExecutablePlan::PosixShell { script },
    }
}

fn unix_uninstall_plan(
    resolved_path: Option<&str>,
    releases_url: &str,
    mut notes: Vec<String>,
) -> BuiltPlan {
    let Some(path) = resolved_path.filter(|p| is_safe_removal_path(p)) else {
        return unsupported_plan(
            ToolActionKind::Uninstall,
            format!("Binary path could not be resolved for safe removal. See {releases_url}."),
            notes,
        );
    };

    if path.starts_with("/usr/bin/") || path.starts_with("/bin/") {
        notes.push(
            "This binary lives in a system directory and may require elevated permissions.".into(),
        );
    }
    let preview = format!("rm -f {}", shell_quote(path));
    BuiltPlan {
        plan: ToolActionPlan {
            action: ToolActionKind::Uninstall,
            supported: true,
            method: InstallMethod::Binary,
            method_label: method_label(InstallMethod::Binary).into(),
            command_preview: preview,
            notes,
        },
        executable: ExecutablePlan::Argv {
            program: "rm".into(),
            args: vec!["-f".into(), path.to_string()],
        },
    }
}

fn unsupported_plan(action: ToolActionKind, reason: String, mut notes: Vec<String>) -> BuiltPlan {
    notes.push(reason.clone());
    BuiltPlan {
        plan: ToolActionPlan {
            action,
            supported: false,
            method: InstallMethod::Unknown,
            method_label: method_label(InstallMethod::Unknown).into(),
            command_preview: String::new(),
            notes,
        },
        executable: ExecutablePlan::Unsupported { reason },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pms(items: &[&str]) -> Vec<String> {
        items.iter().map(|s| (*s).to_string()).collect()
    }

    #[test]
    fn macos_homebrew_plans_for_bd_and_gc() {
        let mac = TargetPlatform {
            os: TargetOs::MacOs,
            arch: "arm64".into(),
            is_remote: false,
        };
        let managers = pms(&["brew", "npm", "curl"]);

        let bd_install = build_plan(
            ToolId::Bd,
            ToolActionKind::Install,
            &mac,
            &managers,
            InstallMethod::Unknown,
            None,
        );
        assert!(bd_install.plan.supported);
        assert_eq!(bd_install.plan.method, InstallMethod::Homebrew);
        assert_eq!(bd_install.plan.command_preview, "brew install bd");
        assert_eq!(
            bd_install.executable,
            ExecutablePlan::Argv {
                program: "brew".into(),
                args: vec!["install".into(), "bd".into()],
            }
        );

        let gc_update = build_plan(
            ToolId::Gc,
            ToolActionKind::Update,
            &mac,
            &managers,
            InstallMethod::Homebrew,
            Some("/opt/homebrew/bin/gc"),
        );
        assert!(gc_update.plan.supported);
        assert_eq!(gc_update.plan.command_preview, "brew upgrade gascity");

        let gc_uninstall = build_plan(
            ToolId::Gc,
            ToolActionKind::Uninstall,
            &mac,
            &managers,
            InstallMethod::Homebrew,
            Some("/opt/homebrew/bin/gc"),
        );
        assert_eq!(gc_uninstall.plan.command_preview, "brew uninstall gascity");
    }

    #[test]
    fn windows_winget_and_npm_plans() {
        let win = TargetPlatform {
            os: TargetOs::Windows,
            arch: "x86_64".into(),
            is_remote: false,
        };
        let managers = pms(&["winget", "npm"]);

        let bd = build_plan(
            ToolId::Bd,
            ToolActionKind::Install,
            &win,
            &managers,
            InstallMethod::Unknown,
            None,
        );
        assert!(bd.plan.supported);
        assert_eq!(bd.plan.method, InstallMethod::Winget);
        assert!(bd
            .plan
            .command_preview
            .starts_with("winget install --id GasTownHall.Beads"));

        let openspec = build_plan(
            ToolId::Openspec,
            ToolActionKind::Update,
            &win,
            &managers,
            InstallMethod::Npm,
            Some(r"C:\Users\dev\AppData\Roaming\npm\openspec.cmd"),
        );
        assert!(openspec.plan.supported);
        assert_eq!(
            openspec.plan.command_preview,
            "npm install -g @fission-ai/openspec@latest"
        );

        let gitnexus = build_plan(
            ToolId::Gitnexus,
            ToolActionKind::Install,
            &win,
            &managers,
            InstallMethod::Unknown,
            None,
        );
        assert!(gitnexus.plan.supported);
        assert_eq!(gitnexus.plan.command_preview, "npm install -g gitnexus");
    }

    #[test]
    fn linux_and_remote_ssh_wsl_plans_use_curl_and_npm() {
        let remote_linux = TargetPlatform {
            os: TargetOs::Linux,
            arch: "x86_64".into(),
            is_remote: true,
        };
        let managers = pms(&["curl", "npm"]);

        let bd_install = build_plan(
            ToolId::Bd,
            ToolActionKind::Install,
            &remote_linux,
            &managers,
            InstallMethod::Unknown,
            None,
        );
        assert!(bd_install.plan.supported);
        assert_eq!(
            bd_install.plan.command_preview,
            format!("curl -fsSL {BEADS_INSTALL_SCRIPT_URL} | bash")
        );

        let bd_uninstall = build_plan(
            ToolId::Bd,
            ToolActionKind::Uninstall,
            &remote_linux,
            &managers,
            InstallMethod::Binary,
            Some("/home/dev/.local/bin/bd"),
        );
        assert!(bd_uninstall.plan.supported);
        assert_eq!(
            bd_uninstall.plan.command_preview,
            "rm -f '/home/dev/.local/bin/bd'"
        );

        let openspec_uninstall = build_plan(
            ToolId::Openspec,
            ToolActionKind::Uninstall,
            &remote_linux,
            &managers,
            InstallMethod::Npm,
            Some("/usr/local/bin/openspec"),
        );
        assert!(openspec_uninstall.plan.supported);
        assert_eq!(
            openspec_uninstall.plan.command_preview,
            "npm uninstall -g @fission-ai/openspec"
        );
    }

    #[test]
    fn missing_npm_marks_npm_tools_unsupported_with_clear_preview() {
        let linux = TargetPlatform {
            os: TargetOs::Linux,
            arch: "x86_64".into(),
            is_remote: false,
        };
        let managers = pms(&["curl"]);
        let plan = build_plan(
            ToolId::Gitnexus,
            ToolActionKind::Install,
            &linux,
            &managers,
            InstallMethod::Unknown,
            None,
        );
        assert!(!plan.plan.supported);
        assert_eq!(plan.plan.command_preview, "npm install -g gitnexus");
        assert!(!plan.plan.notes.is_empty());
    }

    #[test]
    fn detects_install_method_from_binary_path() {
        assert_eq!(
            detect_install_method(ToolId::Bd, Some("/opt/homebrew/bin/bd"), &[]),
            InstallMethod::Homebrew
        );
        assert_eq!(
            detect_install_method(ToolId::Bd, Some("/home/linuxbrew/.linuxbrew/bin/bd"), &[]),
            InstallMethod::Homebrew
        );
        assert_eq!(
            detect_install_method(
                ToolId::Openspec,
                Some("/home/dev/.nvm/versions/node/v22/bin/openspec"),
                &pms(&["npm"])
            ),
            InstallMethod::Npm
        );
        assert_eq!(
            detect_install_method(ToolId::Bd, Some(r"C:\Users\dev\scoop\shims\bd.exe"), &[]),
            InstallMethod::Scoop
        );
        assert_eq!(
            detect_install_method(ToolId::Gc, Some("/home/dev/.local/bin/gc"), &[]),
            InstallMethod::Binary
        );
    }

    #[test]
    fn shell_quote_escapes_single_quotes() {
        assert_eq!(shell_quote("/home/a'b/bd"), "'/home/a'\\''b/bd'");
    }
}

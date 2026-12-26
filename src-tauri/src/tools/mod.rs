//! Finds, installs, updates and removes the command-line tools BeadSpec+ works with,
//! on the computer where the open project lives: this one, WSL or an SSH host.
//!
//! The tools, and what is known about each, are in `catalog.rs`.

pub mod beads_setup;
pub mod catalog;
pub mod exec;
#[cfg(test)]
mod guide_tests;
pub mod latest;
pub mod pinned;
pub mod plan;
pub mod probe;
pub mod release;
pub mod setup;
pub mod version;

use serde::{Deserialize, Serialize};

use std::collections::HashSet;

use self::catalog::{ToolGroup, TESTED_BEADS};
use self::exec::{ActionSlot, ExecEnd};
use self::latest::{LatestCheck, LatestLookup, VersionBook};
use self::plan::{build_all_plans, build_plan, install_plans, origin, ExecutablePlan, TargetOs};
use self::probe::{
    probe_environment, EnvironmentProbe, TargetEnvironment, ThisComputer, ToolProbeResult,
};
use self::version::{classify_status, parse_version};

/// The tools that BeadSpec+ can find and change. No other name is accepted.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ToolId {
    Bd,
    Openspec,
    Gc,
    Gitnexus,
    Dolt,
    Ruflo,
    Gh,
    ClaudeCode,
    Codex,
    Opencode,
    Antigravity,
    Pi,
    Herdr,
    Openchamber,
    T3code,
    Paseo,
    Rex,
    Paradev,
    Orca,
    Brew,
    Git,
    Node,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ToolActionKind {
    Install,
    Update,
    Uninstall,
    /// Install the version that was there before the last update.
    Restore,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ToolStatusKind {
    /// Installed, but its version or the newest version is not known.
    Installed,
    UpToDate,
    UpdateAvailable,
    Missing,
    OutdatedUnsupported,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum InstallMethod {
    Homebrew,
    Npm,
    Bun,
    Pnpm,
    Yarn,
    Winget,
    Scoop,
    Apt,
    Dnf,
    /// The tool's own installer and update command.
    Own,
    Go,
    Binary,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum EnvironmentKind {
    Local,
    Wsl,
    Ssh,
    Demo,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct ToolActionPlan {
    pub action: ToolActionKind,
    pub supported: bool,
    pub method: InstallMethod,
    pub method_label: String,
    pub command_preview: String,
    /// An official command that BeadSpec+ does not run, for a terminal.
    pub manual_command: Option<String>,
    /// The id of the tool that has to be installed or updated before this is possible.
    pub needs_first: Option<String>,
    pub notes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct ToolActionPlans {
    pub install: ToolActionPlan,
    /// More commands that install it here.
    pub other_installs: Vec<ToolActionPlan>,
    pub update: ToolActionPlan,
    pub uninstall: ToolActionPlan,
    /// Only when the version before the last update can be installed again.
    pub restore: Option<ToolActionPlan>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum UpdateWarningKind {
    /// Something that the update can interrupt is running.
    Running,
    /// The first number of the version changes.
    Major,
    /// BeadSpec+ was not tested with the new version.
    Untested,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct UpdateWarning {
    pub kind: UpdateWarningKind,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct ToolStatus {
    pub id: String,
    pub name: String,
    pub binary: String,
    pub group: ToolGroup,
    pub description: String,
    pub homepage: String,
    pub release_notes: String,
    pub install_help: String,
    pub installed: bool,
    pub status: ToolStatusKind,
    pub resolved_path: Option<String>,
    pub installed_version: Option<String>,
    pub latest_version: Option<String>,
    pub min_supported_version: Option<String>,
    pub install_method: InstallMethod,
    pub latest_check_error: Option<String>,
    pub notes: Vec<String>,
    /// What the tool does about updates itself, or who else decides about them.
    pub self_update: Option<String>,
    /// Nothing shows where this copy gets new versions. The install help then says more.
    pub update_source_unknown: bool,
    /// Whether it runs now. `None` when that is not known.
    pub running: Option<bool>,
    /// What to say before an update.
    pub update_warnings: Vec<UpdateWarning>,
    /// The version before the last update that BeadSpec+ made.
    pub previous_version: Option<String>,
    pub plans: ToolActionPlans,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct ToolsEnvironmentReport {
    pub environment_kind: EnvironmentKind,
    pub environment_label: String,
    pub target_path: Option<String>,
    pub read_only: bool,
    pub os: String,
    pub arch: String,
    pub package_managers: Vec<String>,
    /// When the newest versions were read, in milliseconds since 1970. The oldest answer counts.
    pub latest_checked_at: Option<f64>,
    pub tools: Vec<ToolStatus>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ToolActionOutcome {
    /// The command worked, and a second look at the target confirms the result.
    Succeeded,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct ToolActionResult {
    pub tool_id: String,
    pub action: ToolActionKind,
    pub outcome: ToolActionOutcome,
    /// One plain sentence about what happened.
    pub message: String,
    pub environment_label: String,
    pub command_preview: String,
    pub output: String,
    pub truncated: bool,
}

/// What a person should hear before an update. `latest` can be unknown.
fn update_warnings(
    id: ToolId,
    env: &EnvironmentProbe,
    installed: Option<&str>,
    latest: Option<&str>,
) -> Vec<UpdateWarning> {
    let tool = id.tool();
    let mut warnings = vec![];
    let mut warn = |kind, text: String| warnings.push(UpdateWarning { kind, text });
    if let Some(text) = running_warning(id, env) {
        warn(UpdateWarningKind::Running, text);
    }
    let latest = latest.and_then(parse_version);
    if let (Some(old), Some(new)) = (installed.and_then(parse_version), &latest) {
        if new.major > old.major {
            warn(
                UpdateWarningKind::Major,
                format!(
                    "Version {} is a new main version, which can work differently. Read the release notes first.",
                    new.major
                ),
            );
        }
    }
    if let (ToolId::Bd, Some(new), Some(tested)) = (id, &latest, parse_version(TESTED_BEADS)) {
        if *new > tested {
            warn(
                UpdateWarningKind::Untested,
                format!(
                    "BeadSpec+ was tested with {} {TESTED_BEADS}, not with {new}.",
                    tool.name
                ),
            );
        }
    }
    warnings
}

fn running_warning(id: ToolId, env: &EnvironmentProbe) -> Option<String> {
    let running = |id| env.is_running(id) == Some(true);
    if matches!(id, ToolId::Bd | ToolId::Dolt) && running(ToolId::Gc) {
        return Some(format!(
            "Gas City is running and uses {}. The update can interrupt its agents.",
            id.tool().name
        ));
    }
    let tool = id.tool();
    let text = tool.running?;
    match env.is_running(id) {
        Some(running) => running.then(|| text.to_owned()),
        None => Some(format!(
            "It is not known whether {} is running. An update can interrupt it.",
            tool.name
        )),
    }
}

/// The version to go back to, when it is older than the one that is installed.
fn version_to_restore(
    book: &VersionBook,
    env: &EnvironmentProbe,
    id: ToolId,
    probe: &ToolProbeResult,
) -> Option<String> {
    let previous = book.previous(&env.environment_label, id.as_str())?;
    let installed = parse_version(probe.installed_version.as_deref()?)?;
    (parse_version(&previous)? < installed).then_some(previous)
}

fn build_tool_status(
    id: ToolId,
    env: &EnvironmentProbe,
    probe: &ToolProbeResult,
    latest_lookup: Option<&LatestLookup>,
    previous: Option<String>,
) -> ToolStatus {
    let tool = id.tool();
    let LatestLookup {
        version: latest_version,
        problem: latest_check_error,
    } = latest_lookup.cloned().unwrap_or_default();
    let origin = origin(id, probe.copy());
    // Where the maker names a newest version, but a package manager offers another one.
    let by_package = matches!(origin.method, InstallMethod::Apt | InstallMethod::Dnf)
        && origin.latest.is_none()
        && tool.latest.is_some();
    // Such as a package that was downloaded and installed by hand.
    let update_source_unknown = by_package
        && probe
            .owner
            .as_deref()
            .is_none_or(|owner| owner.split_whitespace().nth(1).is_none());
    let self_update = if update_source_unknown {
        Some("BeadSpec+ does not know where this copy gets new versions.")
    } else if by_package {
        Some("Your Linux distribution decides which version this copy gets.")
    } else {
        tool.self_update
    };
    let installed_version = probe.installed_version.as_deref();
    let status = classify_status(
        probe.installed,
        installed_version,
        latest_version.as_deref(),
        tool.min_supported_version,
    );
    let plans = build_all_plans(
        id,
        &env.platform,
        &env.package_managers,
        probe.copy(),
        previous.as_deref(),
    );

    ToolStatus {
        id: tool.id.into(),
        name: tool.name.into(),
        binary: tool.command_on(env.platform.os).into(),
        group: tool.group,
        description: tool.description.into(),
        homepage: tool.homepage.into(),
        release_notes: tool.release_notes.into(),
        install_help: tool.install_help.into(),
        installed: probe.installed,
        status,
        resolved_path: probe.resolved_path.clone(),
        installed_version: probe.installed_version.clone(),
        min_supported_version: tool.min_supported_version.map(str::to_string),
        install_method: origin.method,
        latest_check_error,
        notes: probe.note.iter().cloned().collect(),
        self_update: self_update.map(str::to_owned),
        update_source_unknown,
        running: env.is_running(id),
        update_warnings: if probe.installed {
            update_warnings(id, env, installed_version, latest_version.as_deref())
        } else {
            vec![]
        },
        previous_version: previous.filter(|_| plans.restore.is_some()),
        latest_version,
        plans,
    }
}

pub async fn inspect(
    target_path: Option<String>,
    check: LatestCheck,
    here: &ThisComputer,
    book: &VersionBook,
) -> Result<ToolsEnvironmentReport, String> {
    let target = TargetEnvironment::resolve(target_path.as_deref())?;
    let env = probe_environment(&target, here, &ToolId::ALL).await?;
    let found: Vec<_> = ToolId::ALL
        .into_iter()
        .map(|id| {
            let probe = env.tool(id);
            let source = origin(id, probe.copy()).latest;
            (id, probe, source)
        })
        .collect();
    let sources: HashSet<_> = found
        .iter()
        // The automatic check asks only about tools that are there.
        .filter(|(_, probe, _)| probe.installed || check == LatestCheck::Now)
        .filter_map(|(_, _, source)| *source)
        .collect();
    let known = book.look_up(sources, check).await;
    let tools = found
        .iter()
        .filter(|(id, ..)| *id != ToolId::Brew || env.platform.os != TargetOs::Windows)
        .map(|(id, probe, source)| {
            let latest = source.and_then(|source| known.versions.get(&source));
            let previous = version_to_restore(book, &env, *id, probe);
            build_tool_status(*id, &env, probe, latest, previous)
        })
        .collect();

    Ok(ToolsEnvironmentReport {
        environment_kind: env.environment_kind,
        environment_label: env.environment_label,
        target_path,
        read_only: false,
        os: env.platform.os.as_str().into(),
        arch: env.platform.arch,
        package_managers: env.package_managers,
        latest_checked_at: known.checked_at.map(|at| at as f64),
        tools,
    })
}

/// What the user agreed to.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct ConfirmedAction {
    pub tool_id: String,
    pub action: ToolActionKind,
    /// The text of the command that was shown.
    pub command: String,
    /// The warning that the tool is running was shown.
    pub accepts_interruption: bool,
}

/// Runs the command the user confirmed, and nothing else: when a fresh look at
/// the target leads to another command, it is not run.
pub async fn run_action(
    target_path: Option<String>,
    confirmed: &ConfirmedAction,
    here: &ThisComputer,
    book: &VersionBook,
) -> Result<ToolActionResult, String> {
    let tool = ToolId::parse(&confirmed.tool_id)?;
    let action = confirmed.action;
    let target = TargetEnvironment::resolve(target_path.as_deref())?;
    let slot = ActionSlot::take()?;
    // Its version decides whether a tool from npm can run.
    let looked_at: &[ToolId] = match tool {
        ToolId::Node => &[ToolId::Node],
        _ => &[tool, ToolId::Node],
    };
    let env = probe_environment(&target, here, looked_at).await?;
    let before = env.tool(tool);
    let previous = version_to_restore(book, &env, tool, &before);
    let chosen_way = (action == ToolActionKind::Install)
        .then(|| {
            install_plans(tool, &env.platform, &env.package_managers)
                .into_iter()
                .find(|way| way.plan.command_preview == confirmed.command)
        })
        .flatten();
    let mut built = chosen_way.unwrap_or_else(|| {
        build_plan(
            tool,
            action,
            &env.platform,
            &env.package_managers,
            before.copy(),
            previous.as_deref(),
        )
    });
    let mut is_pin_alignment = false;
    if built.plan.command_preview != confirmed.command
        && matches!(action, ToolActionKind::Install | ToolActionKind::Update)
    {
        if let Some(path) = target_path.as_deref() {
            let project_pins = pinned::read_project_tool_pins(path).await;
            if let Some(pin) = project_pins
                .pins
                .iter()
                .find(|pin| pin.tool_id == tool.as_str())
            {
                let candidate_method = if before.installed {
                    origin(tool, before.copy()).method
                } else if env.package_managers.iter().any(|pm| pm == "npm") {
                    InstallMethod::Npm
                } else {
                    InstallMethod::Unknown
                };
                if let Some(exec) =
                    pinned::executable_pin_alignment(tool, candidate_method, &pin.pinned_version)
                {
                    let preview = exec.preview();
                    if preview == confirmed.command {
                        built.plan.command_preview = preview;
                        built.plan.supported = true;
                        built.plan.method = candidate_method;
                        built.executable = exec;
                        is_pin_alignment = true;
                    }
                }
            }
        }
    }
    if let ExecutablePlan::Unsupported { reason, .. } = built.executable {
        return Err(reason);
    }
    let install = action == ToolActionKind::Install;
    if built.plan.command_preview != confirmed.command || install == before.installed {
        return Err(
            "Something changed on that computer since you opened this page. Nothing was run. Check again and look at the new command."
                .into(),
        );
    }
    if !install && !confirmed.accepts_interruption {
        if let Some(warning) = running_warning(tool, &env) {
            return Err(format!("{warning} Nothing was run. Check again first."));
        }
    }

    // Updating one tool can also update another, as Homebrew does with Gas City and Beads.
    if action == ToolActionKind::Update && !is_pin_alignment {
        let source = origin(tool, before.copy()).latest;
        let known = book
            .look_up(source.into_iter().collect(), LatestCheck::Known)
            .await;
        let latest = known.versions.values().next();
        let latest = latest.and_then(|lookup| lookup.version.as_deref());
        if let (Some(latest), Some(installed)) = (latest, &before.installed_version) {
            if parse_version(installed) >= parse_version(latest) {
                return Ok(ToolActionResult {
                    tool_id: tool.as_str().into(),
                    action,
                    outcome: ToolActionOutcome::Succeeded,
                    message: format!(
                        "{} {installed} is installed already. Nothing had to be done.",
                        tool.tool().name
                    ),
                    environment_label: env.environment_label,
                    command_preview: built.plan.command_preview,
                    output: String::new(),
                    truncated: false,
                });
            }
        }
    }

    let run = exec::execute_plan(&target, here, &built.executable, &slot).await?;
    let (outcome, message) = match run.end {
        ExecEnd::Cancelled => (
            ToolActionOutcome::Cancelled,
            format!(
                "Stopped. {} may be only partly changed. Check again to see its state.",
                tool.tool().name
            ),
        ),
        ExecEnd::TimedOut => (
            ToolActionOutcome::Failed,
            "Stopped, because the command did not finish in 30 minutes.".into(),
        ),
        ExecEnd::Exited(Some(0)) => {
            let after = probe_environment(&target, here, &[tool])
                .await
                .map(|env| env.tool(tool));
            let result = verify(tool, action, &before, after, previous.as_deref());
            if result.0 == ToolActionOutcome::Succeeded {
                let old = before.installed_version.filter(|_| {
                    action == ToolActionKind::Update && plan::can_go_back(built.plan.method)
                });
                book.set_previous(&env.environment_label, tool.as_str(), old);
            }
            result
        }
        ExecEnd::Exited(Some(255)) if matches!(target, TargetEnvironment::Ssh(_)) => (
            ToolActionOutcome::Failed,
            "The connection to the SSH host failed or broke. Check again to see what was changed."
                .into(),
        ),
        ExecEnd::Exited(code) => (
            ToolActionOutcome::Failed,
            match code {
                Some(code) => format!("The command failed with exit code {code}."),
                None => "The command was ended by the system.".into(),
            },
        ),
    };
    Ok(ToolActionResult {
        tool_id: tool.as_str().into(),
        action,
        outcome,
        message,
        environment_label: env.environment_label,
        command_preview: built.plan.command_preview,
        output: run.output,
        truncated: run.truncated,
    })
}

/// An exit code of 0 is not proof: npm "removes" a package that belongs to another
/// Node.js, and an installer can write a copy that a different one hides.
fn verify(
    tool: ToolId,
    action: ToolActionKind,
    before: &ToolProbeResult,
    after: Result<ToolProbeResult, String>,
    previous: Option<&str>,
) -> (ToolActionOutcome, String) {
    let name = tool.tool().name;
    let failed = |message: String| (ToolActionOutcome::Failed, message);
    let after = match after {
        Ok(after) => after,
        Err(error) => {
            return failed(format!(
                "The command finished, but the result could not be checked. {error}"
            ))
        }
    };
    let path = after.resolved_path.as_deref().unwrap_or_default();
    let version = after.installed_version.as_deref();
    let done = |verb: &str| {
        let version = version.map_or_else(String::new, |version| format!(" {version}"));
        (
            ToolActionOutcome::Succeeded,
            format!("{name}{version} is {verb}."),
        )
    };
    match action {
        ToolActionKind::Uninstall if after.installed => failed(format!(
            "The command finished, but {name} is still there: {path}. This can be a second copy."
        )),
        ToolActionKind::Uninstall => (
            ToolActionOutcome::Succeeded,
            format!("{name} is no longer installed."),
        ),
        _ if !after.installed => failed(format!(
            "The command finished, but BeadSpec+ cannot find {name}. The output below may say where it was put."
        )),
        ToolActionKind::Install => done("installed"),
        ToolActionKind::Restore if version != previous => failed(format!(
            "The command finished, but {name} at {path} is version {}, not {}.",
            version.unwrap_or("unknown"),
            previous.unwrap_or("the old one")
        )),
        ToolActionKind::Restore => done("installed again"),
        ToolActionKind::Update
            if after.installed_version == before.installed_version =>
        {
            failed(format!(
                "The command finished, but {name} is still {} at {path}. The new version may not be available there yet, or a second copy was updated.",
                version.map_or("the same".into(), |version| format!("version {version}"))
            ))
        }
        ToolActionKind::Update => done("installed now"),
    }
}

#[derive(Debug, Serialize)]
pub struct InstalledTool {
    pub id: &'static str,
    pub name: &'static str,
    pub version: Option<String>,
}

/// The tools on this computer. Asks only the programs themselves, never the internet.
pub async fn installed_here() -> Vec<InstalledTool> {
    let here = ThisComputer::new(crate::settings::BinaryPaths::default());
    let Ok(probe) = probe_environment(&TargetEnvironment::Local, &here, &ToolId::ALL).await else {
        return Vec::new();
    };
    ToolId::ALL
        .into_iter()
        .map(|id| (id.tool(), probe.tool(id)))
        .filter(|(_, found)| found.installed)
        .map(|(tool, found)| InstalledTool {
            id: tool.id,
            name: tool.name,
            version: found.installed_version,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings::BinaryPaths;

    fn confirmed(tool_id: &str, action: ToolActionKind, command: &str) -> ConfirmedAction {
        ConfirmedAction {
            tool_id: tool_id.into(),
            action,
            command: command.into(),
            accepts_interruption: false,
        }
    }

    fn no_book() -> VersionBook {
        VersionBook::new(None, latest::Endpoints::default())
    }

    #[test]
    fn allowlist_accepts_known_tools_and_rejects_unknown_or_injected_ids() {
        assert_eq!(ToolId::parse("bd").unwrap(), ToolId::Bd);
        assert_eq!(ToolId::parse("openspec").unwrap(), ToolId::Openspec);
        assert_eq!(ToolId::parse("gc").unwrap(), ToolId::Gc);
        assert_eq!(ToolId::parse("gitnexus").unwrap(), ToolId::Gitnexus);

        for invalid in ["", "rm", "bd; id", "../bd", "curl", "Codex", "claude"] {
            assert!(
                ToolId::parse(invalid).is_err(),
                "expected allowlist rejection for '{invalid}'"
            );
        }
    }

    fn copy(version: Option<&str>) -> ToolProbeResult {
        ToolProbeResult {
            installed: true,
            resolved_path: Some("/home/dev/.local/bin/bd".into()),
            installed_version: version.map(str::to_owned),
            ..ToolProbeResult::default()
        }
    }

    #[test]
    fn success_needs_proof_on_the_target() {
        use ToolActionKind::{Install, Uninstall, Update};
        use ToolActionOutcome::{Failed, Succeeded};
        let none = ToolProbeResult::default;
        let (old, new) = (|| copy(Some("1.4.1")), || copy(Some("1.4.2")));
        for (action, before, after, expected) in [
            (Install, none(), Ok(new()), Succeeded),
            (Install, none(), Ok(none()), Failed),
            (Update, old(), Ok(new()), Succeeded),
            (Update, old(), Ok(old()), Failed),
            (Update, old(), Ok(none()), Failed),
            (Uninstall, old(), Ok(none()), Succeeded),
            (Uninstall, old(), Ok(old()), Failed),
            (Uninstall, old(), Err("connection lost".to_owned()), Failed),
        ] {
            let (outcome, message) = verify(ToolId::Bd, action, &before, after, None);
            assert_eq!(outcome, expected, "{action:?}: {message}");
        }
    }

    /// The whole path with a fake Beads in a scratch folder: a stale confirmation
    /// runs nothing, a correct one removes exactly the file that was shown.
    #[cfg(unix)]
    #[tokio::test]
    async fn runs_only_the_confirmed_command() {
        let _turn = exec::tests::TURN.lock().await;
        let home = tempfile::tempdir().unwrap();
        let folder = home.path().join(".local/bin");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::create_dir_all(home.path().join("project/.beads")).unwrap();
        let bd = folder.join("bd");
        crate::test_programs::write_program(&bd, "#!/bin/sh\necho bd version 1.4.1\n");
        let run = |command: String| {
            let here = ThisComputer::fake(probe::local_os(), vec![folder.clone(), "/bin".into()]);
            async move {
                run_action(
                    None,
                    &confirmed("bd", ToolActionKind::Uninstall, &command),
                    &here,
                    &no_book(),
                )
                .await
            }
        };

        let error = run("rm -- /home/dev/.local/bin/bd".into())
            .await
            .unwrap_err();
        assert!(error.contains("Nothing was run"), "{error}");
        assert!(bd.exists());

        let result = run(format!("rm -- {}", bd.display())).await.unwrap();
        assert!(!bd.exists(), "{result:?}");
        assert!(home.path().join("project/.beads").exists());
    }

    #[tokio::test]
    async fn run_action_rejects_unknown_tool_id_before_probing() {
        let err = run_action(
            None,
            &confirmed("not-a-tool; rm -rf /", ToolActionKind::Install, ""),
            &ThisComputer::new(BinaryPaths::default()),
            &no_book(),
        )
        .await
        .unwrap_err();
        assert!(err.contains("Unknown tool"));
    }

    fn probe_of(running: &[&str]) -> EnvironmentProbe {
        let running: String = running
            .iter()
            .map(|line| format!("RUN={}\n", line.replacen(' ', "\t", 1)))
            .collect();
        probe::parse_remote_probe_output(
            &format!("UNAME_S=Linux\nRUN=sh\n{running}"),
            EnvironmentKind::Ssh,
            "box".into(),
        )
    }

    #[test]
    fn a_package_says_who_decides_about_its_versions() {
        const DISTRIBUTION: Option<&str> =
            Some("Your Linux distribution decides which version this copy gets.");
        const NOT_KNOWN: Option<&str> =
            Some("BeadSpec+ does not know where this copy gets new versions.");
        let rex = ToolId::Rex.tool().self_update;
        for (id, owner, text, not_known) in [
            // Its maker names no newest version, which says nothing about the distribution.
            (ToolId::Rex, "apt:rex", rex, false),
            (
                ToolId::Rex,
                "dnf:rex https://example.org/fedora",
                rex,
                false,
            ),
            (
                ToolId::Gh,
                "apt:gh http://archive.ubuntu.com/ubuntu",
                DISTRIBUTION,
                false,
            ),
            (
                ToolId::Gh,
                "apt:gh https://cli.github.com/packages",
                None,
                false,
            ),
            (ToolId::Gh, "apt:gh", NOT_KNOWN, true),
            (ToolId::Gh, "dnf:gh", NOT_KNOWN, true),
            // Node.js has the same split between Linux distributions and NodeSource.
            (
                ToolId::Node,
                "apt:nodejs http://archive.ubuntu.com/ubuntu",
                DISTRIBUTION,
                false,
            ),
            (
                ToolId::Node,
                "dnf:nodejs https://mirrors.fedoraproject.org/metalink",
                DISTRIBUTION,
                false,
            ),
            (
                ToolId::Node,
                "apt:nodejs https://deb.nodesource.com/node_24.x",
                None,
                false,
            ),
            (
                ToolId::Node,
                "dnf:nodejs https://rpm.nodesource.com/pub_24.x/nodistro/rpm",
                None,
                false,
            ),
            (ToolId::Node, "apt:nodejs", NOT_KNOWN, true),
            (ToolId::Node, "dnf:nodejs", NOT_KNOWN, true),
            // Maker's own package name needs no repo match.
            (
                ToolId::ClaudeCode,
                "apt:claude-code",
                ToolId::ClaudeCode.tool().self_update,
                false,
            ),
            // Distribution's own unrelated package with the same name.
            (
                ToolId::Pi,
                "apt:pi http://archive.ubuntu.com/ubuntu",
                DISTRIBUTION,
                false,
            ),
        ] {
            let probe = ToolProbeResult {
                installed: true,
                resolved_path: Some(format!("/usr/bin/{}", id.tool().binary)),
                owner: Some(owner.into()),
                ..ToolProbeResult::default()
            };
            let status = build_tool_status(id, &probe_of(&[]), &probe, None, None);
            assert_eq!(status.self_update.as_deref(), text, "{id:?} {owner}");
            assert_eq!(status.update_source_unknown, not_known, "{id:?} {owner}");
        }
    }

    #[test]
    fn ssh_apt_and_dnf_packages_use_their_authority_for_updates_and_commands() {
        // SSH host running Ubuntu with distro nodejs, official gh repo, and manual .deb gh.
        let ubuntu = probe::parse_remote_probe_output(
            "UNAME_S=Linux\nHOME=/home/dev\nUSER_ID=1000\nPMS=apt-get curl\n\
             PATH_node=/usr/bin/node\nREAL_node=/usr/bin/node\nVER_node=v18.19.1\n\
             OWNER_node=apt:nodejs http://archive.ubuntu.com/ubuntu\n\
             PATH_gh=/usr/bin/gh\nREAL_gh=/usr/bin/gh\nVER_gh=gh version 2.45.0\n\
             OWNER_gh=apt:gh https://cli.github.com/packages\nDONE=1\n",
            EnvironmentKind::Ssh,
            "SSH host: ubuntu-box".into(),
        );
        let node_probe = ubuntu.tool(ToolId::Node);
        assert_eq!(origin(ToolId::Node, node_probe.copy()).latest, None);
        let node_status = build_tool_status(ToolId::Node, &ubuntu, &node_probe, None, None);
        assert_eq!(node_status.status, ToolStatusKind::Installed);
        assert_eq!(
            node_status.self_update.as_deref(),
            Some("Your Linux distribution decides which version this copy gets.")
        );
        assert!(!node_status.update_source_unknown);
        assert!(!node_status.plans.update.supported);
        assert_eq!(
            node_status.plans.update.manual_command.as_deref(),
            Some("sudo apt-get update && sudo apt-get install --only-upgrade nodejs")
        );

        let gh_probe = ubuntu.tool(ToolId::Gh);
        assert_eq!(
            origin(ToolId::Gh, gh_probe.copy()).latest,
            ToolId::Gh.tool().latest
        );
        let latest_gh = LatestLookup {
            version: Some("2.108.0".into()),
            problem: None,
        };
        let gh_status = build_tool_status(ToolId::Gh, &ubuntu, &gh_probe, Some(&latest_gh), None);
        assert_eq!(gh_status.status, ToolStatusKind::UpdateAvailable);
        assert_eq!(gh_status.self_update, None);

        // SSH host as root on Fedora: dnf package update runs non-interactively without sudo.
        let fedora_root = probe::parse_remote_probe_output(
            "UNAME_S=Linux\nHOME=/root\nUSER_ID=0\nPMS=dnf curl\n\
             PATH_gh=/usr/bin/gh\nREAL_gh=/usr/bin/gh\nVER_gh=gh version 2.45.0\n\
             OWNER_gh=dnf:gh https://mirrors.fedoraproject.org/metalink\nDONE=1\n",
            EnvironmentKind::Ssh,
            "SSH host: fedora-root".into(),
        );
        let root_gh = fedora_root.tool(ToolId::Gh);
        assert_eq!(origin(ToolId::Gh, root_gh.copy()).latest, None);
        let root_gh_status = build_tool_status(ToolId::Gh, &fedora_root, &root_gh, None, None);
        assert_eq!(
            root_gh_status.self_update.as_deref(),
            Some("Your Linux distribution decides which version this copy gets.")
        );
        assert!(root_gh_status.plans.update.supported);
        assert_eq!(
            root_gh_status.plans.update.command_preview,
            "sh -c 'export DEBIAN_FRONTEND=noninteractive; dnf -y upgrade --refresh gh'"
        );
    }

    #[test]
    fn an_update_that_can_interrupt_or_surprise_has_a_warning() {
        use UpdateWarningKind::{Major, Running, Untested};
        for (id, running, installed, latest, expected) in [
            (ToolId::Codex, vec![], "0.179.0", "0.180.0", vec![]),
            (
                ToolId::Codex,
                vec!["codex exec"],
                "0.179.0",
                "0.180.0",
                vec![Running],
            ),
            (
                ToolId::Opencode,
                vec!["opencode"],
                "1.19.6",
                "2.6.7",
                vec![Running, Major],
            ),
            (ToolId::Bd, vec![], "1.4.0", TESTED_BEADS, vec![]),
            (ToolId::Bd, vec![], "1.4.1", "1.999.0", vec![Untested]),
            (
                ToolId::Bd,
                vec!["gc supervisor"],
                "1.4.1",
                "2.0.0",
                vec![Running, Major, Untested],
            ),
            // GitNexus runs for a moment only, so nothing is interrupted.
            (ToolId::Gitnexus, vec!["gitnexus"], "1.6.0", "1.7.0", vec![]),
        ] {
            let warnings = update_warnings(id, &probe_of(&running), Some(installed), Some(latest));
            let kinds: Vec<_> = warnings.iter().map(|warning| warning.kind).collect();
            assert_eq!(kinds, expected, "{id:?} {latest}");
        }
        // Without a list of processes nobody can say that it is safe.
        let mut unknown = probe_of(&[]);
        unknown.processes = None;
        let warnings = update_warnings(ToolId::Codex, &unknown, Some("0.179.0"), Some("0.180.0"));
        assert!(warnings[0].text.contains("not known"));
    }

    /// Real processes, a fake npm and a local list of versions. Nothing of this computer is used.
    #[cfg(unix)]
    mod with_a_fake_npm {
        use super::*;
        use latest::tests::MockLists;
        use probe::tests::FakeHome;

        const CODEX: &str = "lib/node_modules/@openai/codex/bin/codex.js";

        struct Setup {
            home: FakeHome,
            here: ThisComputer,
            book: VersionBook,
            _lists: MockLists,
        }

        impl Setup {
            /// `npm` writes the version that it was asked for, or 0.180.0 for `latest`.
            async fn new(installed: &str) -> Self {
                let home = FakeHome::new();
                let version = home.at("version");
                std::fs::write(&version, installed).unwrap();
                home.program(CODEX, &format!("echo \"codex-cli $(cat '{version}')\""));
                std::fs::create_dir_all(home.at("bin")).unwrap();
                std::os::unix::fs::symlink(home.at(CODEX), home.at("bin/codex")).unwrap();
                let calls = home.at("calls");
                home.program("bin/node", "echo v24.12.0");
                home.program("bin/npm", &format!(
                    "[ \"$1\" = prefix ] && exit 1\necho \"$*\" >>'{calls}'\nwanted=${{3##*@}}\n[ \"$wanted\" = latest ] && wanted=0.180.0\nprintf %s \"$wanted\" >'{version}'\necho \"changed 1 package\""
                ));
                let lists =
                    MockLists::start(&[("/npm/@openai/codex/latest", r#"{"version":"0.180.0"}"#)])
                        .await;
                Self {
                    here: ThisComputer::fake(
                        probe::local_os(),
                        vec![home.at("bin").into(), "/usr/bin".into(), "/bin".into()],
                    ),
                    book: VersionBook::new(None, lists.endpoints.clone()),
                    home,
                    _lists: lists,
                }
            }

            async fn codex(&self) -> ToolStatus {
                let report = inspect(None, LatestCheck::Now, &self.here, &self.book).await;
                let tools = report.unwrap().tools;
                tools.into_iter().find(|tool| tool.id == "codex").unwrap()
            }

            async fn run(&self, plan: &ToolActionPlan) -> Result<ToolActionResult, String> {
                let mut confirmed = confirmed("codex", plan.action, &plan.command_preview);
                // Codex may really be running on the computer of whoever runs this test.
                confirmed.accepts_interruption = true;
                run_action(None, &confirmed, &self.here, &self.book).await
            }

            fn calls(&self) -> String {
                std::fs::read_to_string(self.home.at("calls")).unwrap_or_default()
            }
        }

        #[tokio::test]
        async fn an_update_is_proven_and_can_be_taken_back() {
            let _turn = exec::tests::TURN.lock().await;
            let setup = Setup::new("0.179.0").await;
            let codex = setup.codex().await;
            assert_eq!(codex.status, ToolStatusKind::UpdateAvailable);
            assert_eq!(codex.latest_version.as_deref(), Some("0.180.0"));
            assert_eq!((codex.previous_version, codex.plans.restore), (None, None));

            let result = setup.run(&codex.plans.update).await.unwrap();
            assert_eq!(result.outcome, ToolActionOutcome::Succeeded, "{result:?}");
            assert_eq!(result.output, "changed 1 package");

            let codex = setup.codex().await;
            assert_eq!(codex.status, ToolStatusKind::UpToDate);
            assert_eq!(codex.previous_version.as_deref(), Some("0.179.0"));
            let restored = setup.run(&codex.plans.restore.unwrap()).await.unwrap();
            assert_eq!(restored.message, "Codex 0.179.0 is installed again.");
            assert_eq!(setup.codex().await.plans.restore, None);
            assert_eq!(
                setup.calls(),
                "install -g @openai/codex@latest\ninstall -g @openai/codex@0.179.0\n"
            );
        }

        #[tokio::test]
        async fn a_tool_that_is_up_to_date_by_now_is_not_updated_again() {
            let _turn = exec::tests::TURN.lock().await;
            let setup = Setup::new("0.179.0").await;
            let update = setup.codex().await.plans.update;
            std::fs::write(setup.home.at("version"), "0.180.0").unwrap();
            let result = setup.run(&update).await.unwrap();
            assert!(result.message.contains("already"), "{result:?}");
            assert_eq!(setup.calls(), "");
        }

        #[tokio::test]
        async fn the_chosen_way_to_install_is_the_one_that_runs() {
            let _turn = exec::tests::TURN.lock().await;
            let setup = Setup::new("0.179.0").await;
            let (calls, program) = (setup.home.at("calls"), setup.home.at("bin/openspec"));
            setup.home.program("bin/pnpm", &format!(
                "echo \"pnpm $*\" >>'{calls}'\nprintf '#!/bin/sh\\necho 2.4.2\\n' >'{program}'\nchmod +x '{program}'"
            ));
            let report = inspect(None, LatestCheck::Known, &setup.here, &setup.book).await;
            let tools = report.unwrap().tools;
            let openspec = tools
                .into_iter()
                .find(|tool| tool.id == "openspec")
                .unwrap();
            assert_eq!(openspec.plans.install.method, InstallMethod::Npm);
            let others = &openspec.plans.other_installs;
            let pnpm = others
                .iter()
                .find(|way| way.method == InstallMethod::Pnpm)
                .unwrap();

            let made_up = confirmed("openspec", ToolActionKind::Install, "pnpm add -g other");
            run_action(None, &made_up, &setup.here, &setup.book)
                .await
                .unwrap_err();
            let chosen = confirmed("openspec", ToolActionKind::Install, &pnpm.command_preview);
            let result = run_action(None, &chosen, &setup.here, &setup.book)
                .await
                .unwrap();
            assert_eq!(result.outcome, ToolActionOutcome::Succeeded, "{result:?}");
            assert_eq!(setup.calls(), "pnpm add -g @fission-ai/openspec@latest\n");
        }

        #[tokio::test]
        async fn a_tool_that_was_started_since_is_not_updated_without_a_warning() {
            let _turn = exec::tests::TURN.lock().await;
            let setup = Setup::new("0.179.0").await;
            let update = setup.codex().await.plans.update;
            // A user folder with a space.
            setup.home.program("John Doe/codex", "read line");
            let mut session = std::process::Command::new(setup.home.at("John Doe/codex"))
                .stdin(std::process::Stdio::piped())
                .spawn()
                .unwrap();
            let confirmed = confirmed("codex", ToolActionKind::Update, &update.command_preview);
            let result = run_action(None, &confirmed, &setup.here, &setup.book).await;
            // Closing its input ends the session.
            drop(session.stdin.take());
            session.wait().unwrap();
            let error = result.unwrap_err();
            assert!(error.contains("Codex is running"), "{error}");
            assert_eq!(setup.calls(), "");
        }
    }
}

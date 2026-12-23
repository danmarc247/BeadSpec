//! Finds, installs, updates and removes the command-line tools BeadSpec works with,
//! on the computer where the open project lives: this one, WSL or an SSH host.
//!
//! The tools:
//! - Beads (`bd`)
//! - OpenSpec (`openspec`)
//! - Gas City (`gc`)
//! - GitNexus (`gitnexus`)

pub mod beads_setup;
pub mod exec;
pub mod latest;
pub mod plan;
pub mod probe;
pub mod version;

use serde::{Deserialize, Serialize};

use crate::settings::BinaryPaths;

use self::exec::{ActionSlot, ExecEnd};
use self::latest::{fetch_latest_versions, LatestLookup, LatestMap};
use self::plan::{build_all_plans, build_plan, detect_install_method, ExecutablePlan};
use self::probe::{probe_environment, EnvironmentProbe, TargetEnvironment, ToolProbeResult};
use self::version::classify_status;

/// Allowlisted companion tools managed by BeadSpec.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ToolId {
    Bd,
    Openspec,
    Gc,
    Gitnexus,
}

impl ToolId {
    pub const ALL: [Self; 4] = [Self::Bd, Self::Openspec, Self::Gc, Self::Gitnexus];

    pub fn parse(raw: &str) -> Result<Self, String> {
        match raw.trim() {
            "bd" => Ok(Self::Bd),
            "openspec" => Ok(Self::Openspec),
            "gc" => Ok(Self::Gc),
            "gitnexus" => Ok(Self::Gitnexus),
            other => Err(format!(
                "Unknown tool '{other}'. Supported tools are: bd, openspec, gc, gitnexus."
            )),
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Bd => "bd",
            Self::Openspec => "openspec",
            Self::Gc => "gc",
            Self::Gitnexus => "gitnexus",
        }
    }

    pub fn meta(self) -> ToolMetadata {
        match self {
            Self::Bd => ToolMetadata {
                name: "Beads",
                binary: "bd",
                description: "Stores your issues and their history. BeadSpec needs it to show them.",
                homepage: "https://github.com/gastownhall/beads",
                min_supported_version: Some("1.3.0"),
            },
            Self::Openspec => ToolMetadata {
                name: "OpenSpec",
                binary: "openspec",
                description: "Keeps written plans for changes, and checks them. Needed to review and create plans.",
                homepage: "https://github.com/Fission-AI/OpenSpec",
                min_supported_version: None,
            },
            Self::Gc => ToolMetadata {
                name: "Gas City",
                binary: "gc",
                description: "Runs coding agents that work on your issues. Optional.",
                homepage: "https://github.com/gastownhall/gascity",
                min_supported_version: None,
            },
            Self::Gitnexus => ToolMetadata {
                name: "GitNexus",
                binary: "gitnexus",
                description: "Maps your code, to show what a change can affect. Optional.",
                homepage: "https://github.com/abhigyanpatwari/GitNexus",
                min_supported_version: Some(crate::gitnexus::error::MIN_VERSION),
            },
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct ToolMetadata {
    pub name: &'static str,
    pub binary: &'static str,
    pub description: &'static str,
    pub homepage: &'static str,
    pub min_supported_version: Option<&'static str>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ToolActionKind {
    Install,
    Update,
    Uninstall,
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
    Winget,
    Scoop,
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
    pub notes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct ToolActionPlans {
    pub install: ToolActionPlan,
    pub update: ToolActionPlan,
    pub uninstall: ToolActionPlan,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct ToolStatus {
    pub id: String,
    pub name: String,
    pub binary: String,
    pub description: String,
    pub homepage: String,
    pub installed: bool,
    pub status: ToolStatusKind,
    pub resolved_path: Option<String>,
    pub installed_version: Option<String>,
    pub latest_version: Option<String>,
    pub min_supported_version: Option<String>,
    pub install_method: InstallMethod,
    pub latest_check_error: Option<String>,
    pub notes: Vec<String>,
    pub plans: ToolActionPlans,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct ToolsEnvironmentReport {
    pub environment_kind: EnvironmentKind,
    pub environment_label: String,
    pub target_path: Option<String>,
    pub read_only: bool,
    pub os: String,
    pub arch: String,
    pub package_managers: Vec<String>,
    pub latest_checked: bool,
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

fn build_tool_status(
    id: ToolId,
    env: &EnvironmentProbe,
    probe: &ToolProbeResult,
    latest_lookup: Option<&LatestLookup>,
) -> ToolStatus {
    let meta = id.meta();
    let (latest_version, latest_check_error) = match latest_lookup {
        Some(LatestLookup::Version(v)) => (Some(v.clone()), None),
        Some(LatestLookup::Unavailable(err)) => (None, Some(err.clone())),
        None => (None, None),
    };

    let install_method = detect_install_method(id, probe.copy());
    let status = classify_status(
        probe.installed,
        probe.installed_version.as_deref(),
        latest_version.as_deref(),
        meta.min_supported_version,
    );
    let plans = build_all_plans(id, &env.platform, &env.package_managers, probe.copy());

    ToolStatus {
        id: id.as_str().into(),
        name: meta.name.into(),
        binary: meta.binary.into(),
        description: meta.description.into(),
        homepage: meta.homepage.into(),
        installed: probe.installed,
        status,
        resolved_path: probe.resolved_path.clone(),
        installed_version: probe.installed_version.clone(),
        latest_version,
        min_supported_version: meta.min_supported_version.map(str::to_string),
        install_method,
        latest_check_error,
        notes: probe.note.iter().cloned().collect(),
        plans,
    }
}

pub async fn inspect(
    target_path: Option<String>,
    check_latest: bool,
    binary_paths: &BinaryPaths,
) -> Result<ToolsEnvironmentReport, String> {
    let target = TargetEnvironment::resolve(target_path.as_deref())?;

    let (env_res, latest_map): (Result<EnvironmentProbe, String>, LatestMap) = if check_latest {
        let (env, latest) = tokio::join!(
            probe_environment(&target, binary_paths),
            fetch_latest_versions(),
        );
        (env, latest)
    } else {
        (
            probe_environment(&target, binary_paths).await,
            LatestMap::new(),
        )
    };

    let env = env_res?;
    let tools = ToolId::ALL
        .into_iter()
        .map(|id| {
            let tool_probe = env.tools.get(&id).cloned().unwrap_or_default();
            build_tool_status(id, &env, &tool_probe, latest_map.get(&id))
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
        latest_checked: check_latest,
        tools,
    })
}

/// Runs the command the user confirmed, and nothing else: when a fresh look at
/// the target leads to another command, it is not run.
pub async fn run_action(
    target_path: Option<String>,
    tool_id: &str,
    action: ToolActionKind,
    confirmed_command: &str,
    binary_paths: &BinaryPaths,
) -> Result<ToolActionResult, String> {
    let tool = ToolId::parse(tool_id)?;
    let target = TargetEnvironment::resolve(target_path.as_deref())?;
    let slot = ActionSlot::take()?;
    let env = probe_environment(&target, binary_paths).await?;
    let before = env.tools.get(&tool).cloned().unwrap_or_default();
    let built = build_plan(
        tool,
        action,
        &env.platform,
        &env.package_managers,
        before.copy(),
    );
    if let ExecutablePlan::Unsupported { reason } = built.executable {
        return Err(reason);
    }
    let install = action == ToolActionKind::Install;
    if built.plan.command_preview != confirmed_command || install == before.installed {
        return Err(
            "Something changed on that computer since you opened this page. Nothing was run. Check again and look at the new command."
                .into(),
        );
    }

    let run = exec::execute_plan(&target, &built.executable, &slot).await?;
    let (outcome, message) = match run.end {
        ExecEnd::Cancelled => (
            ToolActionOutcome::Cancelled,
            format!(
                "Stopped. {} may be only partly changed. Check again to see its state.",
                tool.meta().name
            ),
        ),
        ExecEnd::TimedOut => (
            ToolActionOutcome::Failed,
            "Stopped, because the command did not finish in 30 minutes.".into(),
        ),
        ExecEnd::Exited(Some(0)) => {
            let after = probe_environment(&target, binary_paths)
                .await
                .map(|env| env.tools.get(&tool).cloned().unwrap_or_default());
            verify(tool, action, &before, after)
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
) -> (ToolActionOutcome, String) {
    let name = tool.meta().name;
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
            "The command finished, but BeadSpec cannot find {name}. The output below may say where it was put."
        )),
        ToolActionKind::Install => done("installed"),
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allowlist_accepts_known_tools_and_rejects_unknown_or_injected_ids() {
        assert_eq!(ToolId::parse("bd").unwrap(), ToolId::Bd);
        assert_eq!(ToolId::parse("openspec").unwrap(), ToolId::Openspec);
        assert_eq!(ToolId::parse("gc").unwrap(), ToolId::Gc);
        assert_eq!(ToolId::parse("gitnexus").unwrap(), ToolId::Gitnexus);

        for invalid in ["", "rm", "bd; id", "../bd", "curl", "ruflo", "dolt"] {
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
            let (outcome, message) = verify(ToolId::Bd, action, &before, after);
            assert_eq!(outcome, expected, "{action:?}: {message}");
        }
    }

    /// The whole path with a fake Beads in a scratch folder: a stale confirmation
    /// runs nothing, a correct one removes exactly the file that was shown.
    #[cfg(unix)]
    #[tokio::test]
    async fn runs_only_the_confirmed_command() {
        use std::os::unix::fs::PermissionsExt;
        let _turn = exec::tests::TURN.lock().await;
        let home = tempfile::tempdir().unwrap();
        let folder = home.path().join(".local/bin");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::create_dir_all(home.path().join("project/.beads")).unwrap();
        let bd = folder.join("bd");
        std::fs::write(&bd, "#!/bin/sh\necho bd version 1.4.1\n").unwrap();
        std::fs::set_permissions(&bd, std::fs::Permissions::from_mode(0o755)).unwrap();
        let paths = BinaryPaths {
            bd: bd.display().to_string(),
            ..BinaryPaths::default()
        };
        let run = |command: String| {
            let paths = paths.clone();
            async move { run_action(None, "bd", ToolActionKind::Uninstall, &command, &paths).await }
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
            "not-a-tool; rm -rf /",
            ToolActionKind::Install,
            "",
            &BinaryPaths::default(),
        )
        .await
        .unwrap_err();
        assert!(err.contains("Unknown tool"));
    }
}

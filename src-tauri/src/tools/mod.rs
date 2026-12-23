//! Local, WSL, and Remote SSH CLI tool inspection and install/update/uninstall wizard.
//!
//! Manages the four official BeadSpec companion tools:
//! - Beads (`bd`)
//! - OpenSpec (`openspec`)
//! - Gas City (`gc`)
//! - GitNexus (`gitnexus`)

pub mod exec;
pub mod latest;
pub mod plan;
pub mod probe;
pub mod version;

use serde::{Deserialize, Serialize};

use crate::settings::BinaryPaths;

use self::latest::{fetch_latest_versions, LatestLookup, LatestMap};
use self::plan::{build_all_plans, build_plan, detect_install_method};
use self::probe::{
    probe_environment, probe_single_tool, EnvironmentProbe, TargetEnvironment, ToolProbeResult,
};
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
                description: "Issue tracker CLI and local Dolt database engine (required, v1.3+).",
                homepage: "https://github.com/gastownhall/beads",
                min_supported_version: Some("1.3.0"),
            },
            Self::Openspec => ToolMetadata {
                name: "OpenSpec",
                binary: "openspec",
                description: "Spec-driven change proposals, validation, and archiving.",
                homepage: "https://github.com/Fission-AI/OpenSpec",
                min_supported_version: None,
            },
            Self::Gc => ToolMetadata {
                name: "Gas City",
                binary: "gc",
                description: "Multi-agent city supervisor, convoys, rigs, and orders.",
                homepage: "https://github.com/gastownhall/gascity",
                min_supported_version: None,
            },
            Self::Gitnexus => ToolMetadata {
                name: "GitNexus",
                binary: "gitnexus",
                description: "Codebase symbol graph, execution flows, and impact analysis.",
                homepage: "https://www.npmjs.com/package/gitnexus",
                min_supported_version: None,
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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct ToolActionResult {
    pub tool_id: String,
    pub action: ToolActionKind,
    pub success: bool,
    pub exit_code: Option<i32>,
    pub command_preview: String,
    pub stdout: String,
    pub stderr: String,
    pub truncated: bool,
    pub verified_version: Option<String>,
    pub tool: ToolStatus,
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

    let install_method =
        detect_install_method(id, probe.resolved_path.as_deref(), &env.package_managers);
    let status = classify_status(
        probe.installed,
        probe.installed_version.as_deref(),
        latest_version.as_deref(),
        meta.min_supported_version,
    );
    let plans = build_all_plans(
        id,
        &env.platform,
        &env.package_managers,
        install_method,
        probe.resolved_path.as_deref(),
    );

    let mut notes = Vec::new();
    if let Some(note) = &probe.note {
        notes.push(note.clone());
    }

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
        notes,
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

pub async fn run_action(
    target_path: Option<String>,
    tool_id_raw: String,
    action: ToolActionKind,
    binary_paths: &BinaryPaths,
) -> Result<ToolActionResult, String> {
    let tool_id = ToolId::parse(&tool_id_raw)?;
    let target = TargetEnvironment::resolve(target_path.as_deref())?;
    let env = probe_environment(&target, binary_paths).await?;

    let before_probe = env.tools.get(&tool_id).cloned().unwrap_or_default();
    let detected_method = detect_install_method(
        tool_id,
        before_probe.resolved_path.as_deref(),
        &env.package_managers,
    );
    let built = build_plan(
        tool_id,
        action,
        &env.platform,
        &env.package_managers,
        detected_method,
        before_probe.resolved_path.as_deref(),
    );

    let outcome = exec::execute_plan(&target, &built.executable).await?;

    // Re-probe the tool after running the command to verify its actual new state & version.
    let after_probe = probe_single_tool(&target, tool_id, binary_paths)
        .await
        .unwrap_or_default();
    let verified_version = after_probe.installed_version.clone();
    let tool_status = build_tool_status(tool_id, &env, &after_probe, None);

    Ok(ToolActionResult {
        tool_id: tool_id.as_str().into(),
        action,
        success: outcome.success,
        exit_code: outcome.exit_code,
        command_preview: built.plan.command_preview,
        stdout: outcome.stdout,
        stderr: outcome.stderr,
        truncated: outcome.truncated,
        verified_version,
        tool: tool_status,
    })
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

    #[tokio::test]
    async fn run_action_rejects_unknown_tool_id_before_probing() {
        let err = run_action(
            None,
            "not-a-tool; rm -rf /".into(),
            ToolActionKind::Install,
            &BinaryPaths::default(),
        )
        .await
        .unwrap_err();
        assert!(err.contains("Unknown tool"));
    }
}

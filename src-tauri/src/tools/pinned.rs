//! Project-level pinned tool versions (`.beadspec-tools.json`, `mise.toml`, `.tool-versions`)
//! and safe version-pinned alignment command planning.

use std::collections::HashMap;
use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::wsl::WslWorkspace;

use super::plan::{method_label, ExecutablePlan};
use super::version::parse_version;
use super::{InstallMethod, ToolId};

/// Manifest filenames checked in priority order at the project root.
pub const PIN_MANIFEST_FILES: [&str; 3] = [".beadspec-tools.json", "mise.toml", ".tool-versions"];

const MAX_MANIFEST_BYTES: usize = 256 * 1024;
const WSL_READ_TIMEOUT: Duration = Duration::from_secs(8);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct ToolVersionPin {
    pub tool_id: String,
    pub pinned_version: String,
    pub raw_name: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct ProjectToolPins {
    pub source_file: Option<String>,
    pub pins: Vec<ToolVersionPin>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct PinAlignmentPlan {
    pub tool_id: String,
    pub pinned_version: String,
    pub supported: bool,
    pub method: InstallMethod,
    pub command_preview: Option<String>,
    pub manual_instructions: Option<String>,
}

/// Normalize a raw version pin (strips leading `v`/`V` and surrounding whitespace,
/// rejects symbolic keywords like `latest` or unsafe shell characters).
pub fn normalize_pinned_version(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_matches(|c| c == '"' || c == '\'');
    if trimmed.is_empty() {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    if matches!(lower.as_str(), "latest" | "lts" | "system" | "stable")
        || lower.starts_with("ref:")
        || lower.starts_with("path:")
        || lower.starts_with("prefix:")
    {
        return None;
    }

    let stripped = trimmed.trim_start_matches(['v', 'V']);
    if stripped.is_empty()
        || !stripped
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'+'))
    {
        return None;
    }

    if let Some(parsed) = parse_version(stripped) {
        return Some(parsed.to_string());
    }

    // Allow partial numeric pins like `22` or `22.20` (common in mise.toml / .tool-versions)
    // as long as every segment is strictly digits (with optional safe prerelease suffix).
    let (core, pre) = match stripped.split_once('-') {
        Some((c, p)) if !p.is_empty() => (c, Some(p)),
        Some(_) => return None,
        None => (stripped, None),
    };
    let parts: Vec<&str> = core.split('.').collect();
    if parts.is_empty() || parts.len() > 3 {
        return None;
    }
    if !parts
        .iter()
        .all(|seg| !seg.is_empty() && seg.bytes().all(|b| b.is_ascii_digit()))
    {
        return None;
    }
    if let Some(pre_str) = pre {
        if !pre_str
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-'))
        {
            return None;
        }
    }
    Some(stripped.to_owned())
}

/// Map a manifest tool name (including common aliases and mise backend prefixes)
/// to a known `ToolId`.
pub fn resolve_pin_tool_id(raw_name: &str) -> Option<ToolId> {
    let trimmed = raw_name.trim();
    if trimmed.is_empty() {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    let candidate = lower
        .strip_prefix("npm:")
        .or_else(|| lower.strip_prefix("aqua:"))
        .or_else(|| lower.strip_prefix("ubi:"))
        .or_else(|| lower.strip_prefix("github:"))
        .unwrap_or(&lower);

    if let Ok(id) = ToolId::parse(candidate) {
        return Some(id);
    }

    match candidate {
        "beads" | "@beads/bd" | "gastownhall/beads" => Some(ToolId::Bd),
        "@fission-ai/openspec" | "fission-ai/openspec" => Some(ToolId::Openspec),
        "gascity" | "gas-city" | "gastownhall/gascity" => Some(ToolId::Gc),
        "abhigyanpatwari/gitnexus" => Some(ToolId::Gitnexus),
        "dolthub/dolt" => Some(ToolId::Dolt),
        "ruvnet/ruflo" => Some(ToolId::Ruflo),
        "github-cli" | "github_cli" | "cli/cli" => Some(ToolId::Gh),
        "claude" | "claude-code" | "@anthropic-ai/claude-code" => Some(ToolId::ClaudeCode),
        "@openai/codex" | "openai/codex" => Some(ToolId::Codex),
        "@opencode/cli" | "opencode-ai" | "anomalyco/opencode" => Some(ToolId::Opencode),
        "agy" | "antigravity-cli" => Some(ToolId::Antigravity),
        "pi-coding-agent" | "@earendil-works/pi-coding-agent" => Some(ToolId::Pi),
        "t3" | "t3-code" | "pingdotgg/t3code" => Some(ToolId::T3code),
        "nodejs" | "node.js" => Some(ToolId::Node),
        "homebrew" => Some(ToolId::Brew),
        _ => None,
    }
}

#[derive(Deserialize)]
struct BeadspecToolsManifest {
    #[serde(default)]
    tools: HashMap<String, String>,
}

/// Parse `.beadspec-tools.json` content into normalized pins.
pub fn parse_beadspec_tools_json(content: &str) -> Result<Vec<ToolVersionPin>, String> {
    let manifest: BeadspecToolsManifest = serde_json::from_str(content)
        .map_err(|err| format!("Invalid .beadspec-tools.json: {err}"))?;
    let mut entries = Vec::new();
    for (raw_name, raw_version) in manifest.tools {
        if let (Some(id), Some(version)) = (
            resolve_pin_tool_id(&raw_name),
            normalize_pinned_version(&raw_version),
        ) {
            entries.push((id, raw_name, version));
        }
    }
    Ok(finalize_pins(entries))
}

/// Parse `mise.toml` `[tools]` section into normalized pins.
pub fn parse_mise_toml(content: &str) -> Result<Vec<ToolVersionPin>, String> {
    let value: toml::Value =
        toml::from_str(content).map_err(|err| format!("Invalid mise.toml: {err}"))?;
    let Some(tools) = value.get("tools").and_then(toml::Value::as_table) else {
        return Ok(Vec::new());
    };
    let mut entries = Vec::new();
    for (raw_name, raw_val) in tools {
        let Some(id) = resolve_pin_tool_id(raw_name) else {
            continue;
        };
        let version_str = extract_mise_version(raw_val);
        if let Some(version) = version_str.and_then(|v| normalize_pinned_version(&v)) {
            entries.push((id, raw_name.clone(), version));
        }
    }
    Ok(finalize_pins(entries))
}

fn extract_mise_version(value: &toml::Value) -> Option<String> {
    match value {
        toml::Value::String(s) => Some(s.clone()),
        toml::Value::Integer(n) => Some(n.to_string()),
        toml::Value::Float(f) => Some(f.to_string()),
        toml::Value::Table(table) => table.get("version").and_then(extract_mise_version),
        toml::Value::Array(items) => items.iter().find_map(extract_mise_version),
        _ => None,
    }
}

/// Parse asdf `.tool-versions` content into normalized pins.
pub fn parse_tool_versions(content: &str) -> Vec<ToolVersionPin> {
    let mut entries = Vec::new();
    for line in content.lines() {
        let without_comment = line.split('#').next().unwrap_or("").trim();
        if without_comment.is_empty() {
            continue;
        }
        let mut parts = without_comment.split_whitespace();
        let Some(raw_name) = parts.next() else {
            continue;
        };
        let Some(raw_version) = parts.next() else {
            continue;
        };
        if let (Some(id), Some(version)) = (
            resolve_pin_tool_id(raw_name),
            normalize_pinned_version(raw_version),
        ) {
            entries.push((id, raw_name.to_owned(), version));
        }
    }
    finalize_pins(entries)
}

fn finalize_pins(entries: Vec<(ToolId, String, String)>) -> Vec<ToolVersionPin> {
    let mut by_id: HashMap<ToolId, ToolVersionPin> = HashMap::new();
    for (id, raw_name, pinned_version) in entries {
        by_id.entry(id).or_insert(ToolVersionPin {
            tool_id: id.as_str().to_owned(),
            pinned_version,
            raw_name,
        });
    }
    ToolId::ALL
        .into_iter()
        .filter_map(|id| by_id.remove(&id))
        .collect()
}

/// Parse a manifest file's contents by its filename.
fn parse_manifest(file_name: &str, content: &str) -> Option<Vec<ToolVersionPin>> {
    match file_name {
        ".beadspec-tools.json" => parse_beadspec_tools_json(content).ok(),
        "mise.toml" => parse_mise_toml(content).ok(),
        ".tool-versions" => Some(parse_tool_versions(content)),
        _ => None,
    }
}

/// Read project-level tool version pins from a local directory in priority order.
pub async fn read_local_pins(root: &Path) -> ProjectToolPins {
    for file_name in PIN_MANIFEST_FILES {
        let path = root.join(file_name);
        let Ok(metadata) = tokio::fs::metadata(&path).await else {
            continue;
        };
        if !metadata.is_file() || metadata.len() as usize > MAX_MANIFEST_BYTES {
            continue;
        }
        let Ok(content) = tokio::fs::read_to_string(&path).await else {
            continue;
        };
        if let Some(pins) = parse_manifest(file_name, &content) {
            return ProjectToolPins {
                source_file: Some(file_name.to_owned()),
                pins,
            };
        }
    }
    ProjectToolPins::default()
}

/// Read project-level tool version pins from a WSL workspace.
async fn read_wsl_pins(wsl: &WslWorkspace) -> ProjectToolPins {
    // Prefer direct UNC filesystem access when available (fast on Windows).
    let unc_root = Path::new(&wsl.to_unc_path()).to_path_buf();
    let from_unc = read_local_pins(&unc_root).await;
    if from_unc.source_file.is_some() {
        return from_unc;
    }

    // Fallback via wsl.exe shell script when UNC isn't mounted locally.
    let script = r#"
for f in .beadspec-tools.json mise.toml .tool-versions; do
  if [ -f "$f" ] && [ -r "$f" ]; then
    printf 'FILE=%s\n' "$f"
    head -c 262144 "$f"
    exit 0
  fi
done
"#;
    let Ok(output) = wsl
        .run_script_bytes(
            script.as_bytes(),
            WSL_READ_TIMEOUT,
            MAX_MANIFEST_BYTES + 256,
        )
        .await
    else {
        return ProjectToolPins::default();
    };
    if output.exit_code != Some(0) {
        return ProjectToolPins::default();
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let Some(first_line) = text.lines().next() else {
        return ProjectToolPins::default();
    };
    let Some(file_name) = first_line.strip_prefix("FILE=") else {
        return ProjectToolPins::default();
    };
    let body = text.split_once('\n').map(|(_, rest)| rest).unwrap_or("");
    if let Some(pins) = parse_manifest(file_name, body) {
        return ProjectToolPins {
            source_file: Some(file_name.to_owned()),
            pins,
        };
    }
    ProjectToolPins::default()
}

/// Read optional project-level version pins from local or WSL project paths.
/// Gracefully returns empty pins when no manifest exists, the path is SSH, or files are unreadable.
pub async fn read_project_tool_pins(project_path: &str) -> ProjectToolPins {
    let trimmed = project_path.trim();
    if trimmed.is_empty() || trimmed.starts_with("ssh://") {
        return ProjectToolPins::default();
    }
    if let Ok(Some(wsl)) = WslWorkspace::parse(trimmed) {
        return read_wsl_pins(&wsl).await;
    }
    read_local_pins(Path::new(trimmed)).await
}

/// Build an executable argv plan for aligning a tool to a specific pinned version,
/// when the install method supports exact version pinning.
pub fn executable_pin_alignment(
    tool_id: ToolId,
    install_method: InstallMethod,
    pinned_version: &str,
) -> Option<ExecutablePlan> {
    let version = normalize_pinned_version(pinned_version)?;
    let tool = tool_id.tool();
    let package = *tool.npm.first()?;

    let (program, prefix_args): (&str, &[&str]) = match install_method {
        InstallMethod::Npm => ("npm", &["install", "-g"]),
        InstallMethod::Bun => ("bun", &["add", "-g"]),
        InstallMethod::Pnpm => ("pnpm", &["add", "-g"]),
        InstallMethod::Yarn => ("yarn", &["global", "add"]),
        _ => return None,
    };

    let spec = format!("{package}@{version}");
    let mut args: Vec<String> = prefix_args.iter().map(|s| (*s).to_owned()).collect();
    args.extend(tool.npm_flags.iter().map(|s| (*s).to_owned()));
    args.push(spec);

    Some(ExecutablePlan::Argv {
        program: program.to_owned(),
        args,
    })
}

/// Generate a safe version-pinned install/update command preview where supported
/// (e.g. `npm install -g <pkg>@<version>`), or clear manual instructions when the
/// package manager does not support arbitrary version pinning.
pub fn plan_pin_alignment(
    tool_id: ToolId,
    install_method: InstallMethod,
    pinned_version: &str,
) -> PinAlignmentPlan {
    let tool = tool_id.tool();
    let Some(normalized) = normalize_pinned_version(pinned_version) else {
        return PinAlignmentPlan {
            tool_id: tool.id.to_owned(),
            pinned_version: pinned_version.trim().to_owned(),
            supported: false,
            method: install_method,
            command_preview: None,
            manual_instructions: Some(format!(
                "Cannot align {} to '{}' because it is not a pinned version number. See {}.",
                tool.name,
                pinned_version.trim(),
                tool.install_help
            )),
        };
    };

    if let Some(exec) = executable_pin_alignment(tool_id, install_method, &normalized) {
        return PinAlignmentPlan {
            tool_id: tool.id.to_owned(),
            pinned_version: normalized,
            supported: true,
            method: install_method,
            command_preview: Some(exec.preview()),
            manual_instructions: None,
        };
    }

    let manager = method_label(install_method);
    let manual = match install_method {
        InstallMethod::Homebrew => format!(
            "Homebrew does not support installing arbitrary pinned versions directly. Install {} {} with mise/asdf or see {}.",
            tool.name, normalized, tool.install_help
        ),
        InstallMethod::Apt | InstallMethod::Dnf => format!(
            "{manager} packages are controlled by your Linux distribution and cannot be pinned here. Install {} {} manually or with mise/asdf ({}).",
            tool.name, normalized, tool.install_help
        ),
        InstallMethod::Npm | InstallMethod::Bun | InstallMethod::Pnpm | InstallMethod::Yarn => {
            format!(
                "{} has no npm package for version pinning with {manager}. Install {} {} manually ({}).",
                tool.name, tool.name, normalized, tool.install_help
            )
        }
        _ => {
            if let Some(pkg) = tool.npm.first() {
                format!(
                    "{} ({manager}) does not support automatic version pinning here. Run `npm install -g {pkg}@{normalized}` or install {} {} via {}.",
                    tool.name, tool.name, normalized, tool.install_help
                )
            } else {
                format!(
                    "{} ({manager}) does not support automatic version pinning here. Install {} {} manually via mise/asdf or see {}.",
                    tool.name, tool.name, normalized, tool.install_help
                )
            }
        }
    };

    PinAlignmentPlan {
        tool_id: tool.id.to_owned(),
        pinned_version: normalized,
        supported: false,
        method: install_method,
        command_preview: None,
        manual_instructions: Some(manual),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn normalizes_versions_and_rejects_keywords_or_injection() {
        assert_eq!(normalize_pinned_version("1.4.1").as_deref(), Some("1.4.1"));
        assert_eq!(normalize_pinned_version("v1.4.1").as_deref(), Some("1.4.1"));
        assert_eq!(
            normalize_pinned_version(" V2.4.2 ").as_deref(),
            Some("2.4.2")
        );
        assert_eq!(
            normalize_pinned_version("1.6.0-rc.2").as_deref(),
            Some("1.6.0-rc.2")
        );
        assert_eq!(normalize_pinned_version("22.20").as_deref(), Some("22.20"));
        assert_eq!(normalize_pinned_version("22").as_deref(), Some("22"));

        assert_eq!(normalize_pinned_version(""), None);
        assert_eq!(normalize_pinned_version("latest"), None);
        assert_eq!(normalize_pinned_version("system"), None);
        assert_eq!(normalize_pinned_version("lts"), None);
        assert_eq!(normalize_pinned_version("1.4.1; rm -rf /"), None);
        assert_eq!(normalize_pinned_version("$(whoami)"), None);
    }

    #[test]
    fn parses_beadspec_tools_json_with_aliases_and_normalization() {
        let json = r#"{
            "tools": {
                "bd": "v1.4.1",
                "openspec": "2.4.2",
                "gc": "1.5.3",
                "gitnexus": "1.6.12",
                "ruflo": "3.88.1",
                "nodejs": "22.20.0",
                "unknown_tool": "9.9.9"
            }
        }"#;
        let pins = parse_beadspec_tools_json(json).unwrap();
        let ids: Vec<(&str, &str, &str)> = pins
            .iter()
            .map(|p| {
                (
                    p.tool_id.as_str(),
                    p.pinned_version.as_str(),
                    p.raw_name.as_str(),
                )
            })
            .collect();
        assert_eq!(
            ids,
            vec![
                ("bd", "1.4.1", "bd"),
                ("openspec", "2.4.2", "openspec"),
                ("gc", "1.5.3", "gc"),
                ("gitnexus", "1.6.12", "gitnexus"),
                ("ruflo", "3.88.1", "ruflo"),
                ("node", "22.20.0", "nodejs"),
            ]
        );
    }

    #[test]
    fn parses_mise_toml_strings_tables_and_backend_prefixes() {
        let toml = r#"
[tools]
bd = "v1.4.1"
"npm:@fission-ai/openspec" = "2.4.2"
node = { version = "22.20.0" }
ruflo = ["3.88.1", "3.87.0"]
python = "3.12"
git = "latest"
"#;
        let pins = parse_mise_toml(toml).unwrap();
        assert_eq!(
            pins,
            vec![
                ToolVersionPin {
                    tool_id: "bd".into(),
                    pinned_version: "1.4.1".into(),
                    raw_name: "bd".into(),
                },
                ToolVersionPin {
                    tool_id: "openspec".into(),
                    pinned_version: "2.4.2".into(),
                    raw_name: "npm:@fission-ai/openspec".into(),
                },
                ToolVersionPin {
                    tool_id: "ruflo".into(),
                    pinned_version: "3.88.1".into(),
                    raw_name: "ruflo".into(),
                },
                ToolVersionPin {
                    tool_id: "node".into(),
                    pinned_version: "22.20.0".into(),
                    raw_name: "node".into(),
                },
            ]
        );
    }

    #[test]
    fn parses_asdf_tool_versions_with_comments_and_aliases() {
        let content = r#"
# Project runtime versions
bd v1.4.1 # beads cli
openspec 2.4.2
nodejs 22.20.0
python 3.12.1
ruflo latest
"#;
        let pins = parse_tool_versions(content);
        assert_eq!(
            pins,
            vec![
                ToolVersionPin {
                    tool_id: "bd".into(),
                    pinned_version: "1.4.1".into(),
                    raw_name: "bd".into(),
                },
                ToolVersionPin {
                    tool_id: "openspec".into(),
                    pinned_version: "2.4.2".into(),
                    raw_name: "openspec".into(),
                },
                ToolVersionPin {
                    tool_id: "node".into(),
                    pinned_version: "22.20.0".into(),
                    raw_name: "nodejs".into(),
                },
            ]
        );
    }

    #[tokio::test]
    async fn respects_priority_order_and_handles_missing_paths() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();

        // Empty directory -> no pins
        let empty = read_project_tool_pins(root.to_str().unwrap()).await;
        assert_eq!(empty, ProjectToolPins::default());

        // Only .tool-versions
        std::fs::write(root.join(".tool-versions"), "bd 1.3.0\nnodejs 22.18.0\n").unwrap();
        let third = read_project_tool_pins(root.to_str().unwrap()).await;
        assert_eq!(third.source_file.as_deref(), Some(".tool-versions"));
        assert_eq!(third.pins.len(), 2);

        // Add mise.toml -> takes precedence over .tool-versions
        std::fs::write(root.join("mise.toml"), "[tools]\nbd = \"1.4.0\"\n").unwrap();
        let second = read_project_tool_pins(root.to_str().unwrap()).await;
        assert_eq!(second.source_file.as_deref(), Some("mise.toml"));
        assert_eq!(second.pins.len(), 1);
        assert_eq!(second.pins[0].pinned_version, "1.4.0");

        // Add .beadspec-tools.json -> highest priority
        std::fs::write(
            root.join(".beadspec-tools.json"),
            r#"{"tools":{"bd":"1.4.1","openspec":"2.4.2"}}"#,
        )
        .unwrap();
        let first = read_project_tool_pins(root.to_str().unwrap()).await;
        assert_eq!(first.source_file.as_deref(), Some(".beadspec-tools.json"));
        assert_eq!(first.pins.len(), 2);
        assert_eq!(first.pins[0].pinned_version, "1.4.1");

        // Nonexistent and SSH paths return empty pins gracefully
        assert_eq!(
            read_project_tool_pins("/nonexistent/path/for/beadspec-pins").await,
            ProjectToolPins::default()
        );
        assert_eq!(
            read_project_tool_pins("ssh://build-box/home/dev/repo").await,
            ProjectToolPins::default()
        );
    }

    #[test]
    fn plans_pin_alignment_for_supported_and_manual_managers() {
        let npm_plan = plan_pin_alignment(ToolId::Openspec, InstallMethod::Npm, "v2.4.2");
        assert!(npm_plan.supported);
        assert_eq!(npm_plan.pinned_version, "2.4.2");
        assert_eq!(
            npm_plan.command_preview.as_deref(),
            Some("npm install -g @fission-ai/openspec@2.4.2")
        );
        assert!(npm_plan.manual_instructions.is_none());

        let pi_plan = plan_pin_alignment(ToolId::Pi, InstallMethod::Npm, "1.2.3");
        assert!(pi_plan.supported);
        assert_eq!(
            pi_plan.command_preview.as_deref(),
            Some("npm install -g --ignore-scripts @earendil-works/pi-coding-agent@1.2.3")
        );

        let bun_plan = plan_pin_alignment(ToolId::Ruflo, InstallMethod::Bun, "3.88.1");
        assert!(bun_plan.supported);
        assert_eq!(
            bun_plan.command_preview.as_deref(),
            Some("bun add -g ruflo@3.88.1")
        );

        let brew_plan = plan_pin_alignment(ToolId::Bd, InstallMethod::Homebrew, "1.4.1");
        assert!(!brew_plan.supported);
        assert!(brew_plan.command_preview.is_none());
        assert!(brew_plan
            .manual_instructions
            .as_deref()
            .unwrap()
            .contains("Homebrew"));

        let apt_plan = plan_pin_alignment(ToolId::Gh, InstallMethod::Apt, "2.107.0");
        assert!(!apt_plan.supported);
        assert!(apt_plan.command_preview.is_none());
        assert!(apt_plan
            .manual_instructions
            .as_deref()
            .unwrap()
            .contains("apt"));

        let bad_version =
            plan_pin_alignment(ToolId::Openspec, InstallMethod::Npm, "2.4.2 && echo hi");
        assert!(!bad_version.supported);
        assert!(bad_version.command_preview.is_none());
    }
}

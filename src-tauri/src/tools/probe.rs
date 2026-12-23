//! Environment and tool probing across Local, WSL, and Remote SSH targets.

use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Duration;

use crate::bd::runner::{find_bd, spawn_managed_with_limit};
use crate::commands::spec_review::workflow::find_openspec;
use crate::gascity::LocalTools;
use crate::settings::BinaryPaths;
use crate::ssh::SshWorkspace;
use crate::wsl::WslWorkspace;

use super::plan::{TargetOs, TargetPlatform};
use super::version::parse_version;
use super::{EnvironmentKind, ToolId};

const PROBE_TIMEOUT: Duration = Duration::from_secs(6);
const PROBE_OUTPUT_LIMIT: usize = 256 * 1024;

/// Remote POSIX shell probe script run once per inspection on WSL or SSH.
/// Prints simple `KEY=VALUE` lines with no special escaping assumptions.
const REMOTE_PROBE_SCRIPT: &str = r#"
export PATH="$PATH:$HOME/.bd/bin:$HOME/.local/bin:$HOME/.cargo/bin:$HOME/go/bin:/home/linuxbrew/.linuxbrew/bin:/opt/homebrew/bin:/usr/local/bin"
printf 'UNAME_S=%s\n' "$(uname -s 2>/dev/null || echo Linux)"
printf 'UNAME_M=%s\n' "$(uname -m 2>/dev/null || echo x86_64)"
pms=""
for pm in brew npm curl go; do
  if command -v "$pm" >/dev/null 2>&1; then
    pms="$pms $pm"
  fi
done
printf 'PMS=%s\n' "$pms"

probe_std() {
  id="$1"
  bin="$2"
  p="$(command -v "$bin" 2>/dev/null || true)"
  if [ -n "$p" ]; then
    printf 'PATH_%s=%s\n' "$id" "$p"
    v="$("$p" --version 2>&1 | head -n 1 | tr '\r\n' '  ')"
    printf 'VER_%s=%s\n' "$id" "$v"
  fi
}

probe_std bd bd
probe_std openspec openspec
probe_std gitnexus gitnexus

# Gas City: skip Graphviz's unrelated `gc` binary.
gc_found=""
gc_ver=""
gc_note=""
IFS=':'
for dir in $PATH; do
  cand="$dir/gc"
  if [ -f "$cand" ] && [ -x "$cand" ]; then
    out="$(DO_NOT_TRACK=1 GC_DISABLE_USAGE_METRICS=1 "$cand" version --json 2>/dev/null || true)"
    case "$out" in
      *'"version"'*)
        gc_found="$cand"
        gc_ver="$(printf '%s' "$out" | tr '\r\n' '  ')"
        break
        ;;
      *)
        gc_note="$cand did not answer as Gas City (Graphviz ships a tool named gc)."
        ;;
    esac
  fi
done
unset IFS
if [ -n "$gc_found" ]; then
  printf 'PATH_gc=%s\n' "$gc_found"
  printf 'VER_gc=%s\n' "$gc_ver"
elif [ -n "$gc_note" ]; then
  printf 'NOTE_gc=%s\n' "$gc_note"
fi
"#;

#[derive(Debug, Clone)]
pub(crate) enum TargetEnvironment {
    Local,
    Wsl(WslWorkspace),
    Ssh(SshWorkspace),
}

impl TargetEnvironment {
    pub(crate) fn resolve(target_path: Option<&str>) -> Result<Self, String> {
        let Some(raw) = target_path.map(str::trim).filter(|s| !s.is_empty()) else {
            return Ok(Self::Local);
        };
        if let Some(ssh) = SshWorkspace::parse(raw)? {
            return Ok(Self::Ssh(ssh));
        }
        if let Some(wsl) = WslWorkspace::parse(raw)? {
            return Ok(Self::Wsl(wsl));
        }
        Ok(Self::Local)
    }

    #[cfg(test)]
    pub(crate) fn kind(&self) -> EnvironmentKind {
        match self {
            Self::Local => EnvironmentKind::Local,
            Self::Wsl(_) => EnvironmentKind::Wsl,
            Self::Ssh(_) => EnvironmentKind::Ssh,
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct ToolProbeResult {
    pub installed: bool,
    pub resolved_path: Option<String>,
    pub installed_version: Option<String>,
    pub note: Option<String>,
}

#[derive(Debug, Clone)]
pub struct EnvironmentProbe {
    pub environment_kind: EnvironmentKind,
    pub environment_label: String,
    pub platform: TargetPlatform,
    pub package_managers: Vec<String>,
    pub tools: HashMap<ToolId, ToolProbeResult>,
}

pub(crate) async fn probe_environment(
    target: &TargetEnvironment,
    binary_paths: &BinaryPaths,
) -> Result<EnvironmentProbe, String> {
    match target {
        TargetEnvironment::Local => Ok(probe_local(binary_paths).await),
        TargetEnvironment::Wsl(wsl) => probe_wsl(wsl).await,
        TargetEnvironment::Ssh(ssh) => probe_ssh(ssh).await,
    }
}

pub(crate) async fn probe_single_tool(
    target: &TargetEnvironment,
    tool: ToolId,
    binary_paths: &BinaryPaths,
) -> Result<ToolProbeResult, String> {
    match target {
        TargetEnvironment::Local => Ok(probe_local_tool(tool, binary_paths).await),
        TargetEnvironment::Wsl(wsl) => {
            let env = probe_wsl(wsl).await?;
            Ok(env.tools.get(&tool).cloned().unwrap_or_default())
        }
        TargetEnvironment::Ssh(ssh) => {
            let env = probe_ssh(ssh).await?;
            Ok(env.tools.get(&tool).cloned().unwrap_or_default())
        }
    }
}

fn local_os() -> TargetOs {
    if cfg!(target_os = "macos") {
        TargetOs::MacOs
    } else if cfg!(target_os = "windows") {
        TargetOs::Windows
    } else {
        TargetOs::Linux
    }
}

pub fn normalize_arch(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "aarch64" | "arm64" => "arm64".into(),
        "x86_64" | "amd64" => "x86_64".into(),
        "" => "unknown".into(),
        other => other.into(),
    }
}

fn detect_local_package_managers(os: TargetOs) -> Vec<String> {
    let candidates: &[(&str, &[&str])] = match os {
        TargetOs::Windows => &[
            ("winget", &["winget.exe"]),
            ("scoop", &["scoop.cmd", "scoop.ps1", "scoop"]),
            ("npm", &["npm.cmd", "npm.exe"]),
            ("go", &["go.exe"]),
            ("curl", &["curl.exe"]),
        ],
        TargetOs::MacOs => &[
            ("brew", &["brew"]),
            ("npm", &["npm"]),
            ("curl", &["curl"]),
            ("go", &["go"]),
        ],
        TargetOs::Linux => &[
            ("brew", &["brew"]),
            ("npm", &["npm"]),
            ("curl", &["curl"]),
            ("go", &["go"]),
        ],
    };

    let path_var = std::env::var_os("PATH").unwrap_or_default();
    let mut dirs: Vec<PathBuf> = std::env::split_paths(&path_var).collect();
    if os == TargetOs::MacOs {
        dirs.push(PathBuf::from("/opt/homebrew/bin"));
        dirs.push(PathBuf::from("/usr/local/bin"));
    } else if os == TargetOs::Linux {
        dirs.push(PathBuf::from("/home/linuxbrew/.linuxbrew/bin"));
        dirs.push(PathBuf::from("/usr/local/bin"));
    }

    let mut found = Vec::new();
    for (label, names) in candidates {
        let present = dirs
            .iter()
            .any(|dir| names.iter().any(|name| dir.join(name).is_file()));
        if present {
            found.push((*label).to_string());
        }
    }
    found
}

async fn probe_local(binary_paths: &BinaryPaths) -> EnvironmentProbe {
    let os = local_os();
    let arch = normalize_arch(std::env::consts::ARCH);
    let label = format!("Local ({} {arch})", os.display_name());
    let package_managers = detect_local_package_managers(os);

    let (bd, openspec, gc, gitnexus) = tokio::join!(
        probe_local_tool(ToolId::Bd, binary_paths),
        probe_local_tool(ToolId::Openspec, binary_paths),
        probe_local_tool(ToolId::Gc, binary_paths),
        probe_local_tool(ToolId::Gitnexus, binary_paths),
    );

    EnvironmentProbe {
        environment_kind: EnvironmentKind::Local,
        environment_label: label,
        platform: TargetPlatform {
            os,
            arch,
            is_remote: false,
        },
        package_managers,
        tools: HashMap::from([
            (ToolId::Bd, bd),
            (ToolId::Openspec, openspec),
            (ToolId::Gc, gc),
            (ToolId::Gitnexus, gitnexus),
        ]),
    }
}

async fn probe_local_tool(tool: ToolId, binary_paths: &BinaryPaths) -> ToolProbeResult {
    match tool {
        ToolId::Bd => {
            let Some(path) = find_bd(&binary_paths.bd) else {
                return ToolProbeResult::default();
            };
            probe_local_binary(&path, &["--version"], &[]).await
        }
        ToolId::Openspec => {
            let Some(path) = find_openspec(&binary_paths.openspec) else {
                return ToolProbeResult::default();
            };
            probe_local_binary(&path, &["--version"], &[]).await
        }
        ToolId::Gitnexus => {
            let Some(path) = find_gitnexus_local(&binary_paths.gitnexus) else {
                return ToolProbeResult::default();
            };
            probe_local_binary(&path, &["--version"], &[]).await
        }
        ToolId::Gc => {
            let candidates = LocalTools::default().candidates();
            let mut note = None;
            for path in candidates {
                let cwd = std::env::temp_dir();
                let res = spawn_managed_with_limit(
                    &path.to_string_lossy(),
                    &["version", "--json"],
                    &cwd,
                    PROBE_TIMEOUT,
                    &[("DO_NOT_TRACK", "1"), ("GC_DISABLE_USAGE_METRICS", "1")],
                    PROBE_OUTPUT_LIMIT,
                )
                .await;
                if let Ok(out) = res {
                    let stdout = String::from_utf8_lossy(&out.stdout);
                    if stdout.contains("\"version\"") {
                        let ver = parse_version(&stdout).map(|v| v.to_string());
                        return ToolProbeResult {
                            installed: true,
                            resolved_path: Some(path.to_string_lossy().into_owned()),
                            installed_version: ver,
                            note: None,
                        };
                    }
                }
                note = Some(format!(
                    "{} did not answer as Gas City (Graphviz ships a tool named gc).",
                    path.display()
                ));
            }
            ToolProbeResult {
                installed: false,
                resolved_path: None,
                installed_version: None,
                note,
            }
        }
    }
}

fn find_gitnexus_local(configured: &str) -> Option<PathBuf> {
    let trimmed = configured.trim();
    if !trimmed.is_empty() {
        let p = PathBuf::from(trimmed);
        if p.is_file() {
            return Some(p);
        }
    }
    let names: &[&str] = if cfg!(windows) {
        &["gitnexus.cmd", "gitnexus.exe"]
    } else {
        &["gitnexus"]
    };
    let path_var = std::env::var_os("PATH")?;
    std::env::split_paths(&path_var)
        .flat_map(|dir| names.iter().map(move |name| dir.join(name)))
        .find(|candidate| candidate.is_file())
}

async fn probe_local_binary(
    path: &std::path::Path,
    args: &[&str],
    env: &[(&str, &str)],
) -> ToolProbeResult {
    let cwd = std::env::temp_dir();
    let resolved = path.to_string_lossy().into_owned();
    let version = match spawn_managed_with_limit(
        &resolved,
        args,
        &cwd,
        PROBE_TIMEOUT,
        env,
        PROBE_OUTPUT_LIMIT,
    )
    .await
    {
        Ok(out) => {
            let combined = format!(
                "{}\n{}",
                String::from_utf8_lossy(&out.stdout),
                String::from_utf8_lossy(&out.stderr)
            );
            parse_version(&combined).map(|v| v.to_string())
        }
        Err(_) => None,
    };

    ToolProbeResult {
        installed: true,
        resolved_path: Some(resolved),
        installed_version: version,
        note: None,
    }
}

async fn probe_wsl(wsl: &WslWorkspace) -> Result<EnvironmentProbe, String> {
    let root = wsl.with_path("/")?;
    let output = root
        .run_with_options(
            &["sh", "-c", REMOTE_PROBE_SCRIPT],
            &[],
            Duration::from_secs(15),
            PROBE_OUTPUT_LIMIT,
        )
        .await?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    Ok(parse_remote_probe_output(
        &stdout,
        EnvironmentKind::Wsl,
        format!("WSL · {}", wsl.distro),
    ))
}

async fn probe_ssh(ssh: &SshWorkspace) -> Result<EnvironmentProbe, String> {
    let root = ssh.with_path("/")?;
    let output = root
        .run_with_timeout(&["sh", "-c", REMOTE_PROBE_SCRIPT], Duration::from_secs(15))
        .await?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    Ok(parse_remote_probe_output(
        &stdout,
        EnvironmentKind::Ssh,
        format!("SSH · {}", ssh.destination()),
    ))
}

pub fn parse_remote_probe_output(
    stdout: &str,
    environment_kind: EnvironmentKind,
    environment_label: String,
) -> EnvironmentProbe {
    let mut os = TargetOs::Linux;
    let mut arch = "x86_64".to_string();
    let mut package_managers = Vec::new();
    let mut paths: HashMap<&str, String> = HashMap::new();
    let mut versions: HashMap<&str, String> = HashMap::new();
    let mut notes: HashMap<&str, String> = HashMap::new();

    for line in stdout.lines() {
        let Some((key, val)) = line.split_once('=') else {
            continue;
        };
        let val = val.trim();
        match key {
            "UNAME_S" => {
                if val.eq_ignore_ascii_case("darwin") {
                    os = TargetOs::MacOs;
                } else {
                    os = TargetOs::Linux;
                }
            }
            "UNAME_M" => arch = normalize_arch(val),
            "PMS" => {
                package_managers = val.split_whitespace().map(str::to_string).collect();
            }
            "PATH_bd" if !val.is_empty() => {
                paths.insert("bd", val.into());
            }
            "PATH_openspec" if !val.is_empty() => {
                paths.insert("openspec", val.into());
            }
            "PATH_gc" if !val.is_empty() => {
                paths.insert("gc", val.into());
            }
            "PATH_gitnexus" if !val.is_empty() => {
                paths.insert("gitnexus", val.into());
            }
            "VER_bd" if !val.is_empty() => {
                versions.insert("bd", val.into());
            }
            "VER_openspec" if !val.is_empty() => {
                versions.insert("openspec", val.into());
            }
            "VER_gc" if !val.is_empty() => {
                versions.insert("gc", val.into());
            }
            "VER_gitnexus" if !val.is_empty() => {
                versions.insert("gitnexus", val.into());
            }
            "NOTE_gc" if !val.is_empty() => {
                notes.insert("gc", val.into());
            }
            _ => {}
        }
    }

    let mut tools = HashMap::new();
    for id in ToolId::ALL {
        let key = id.as_str();
        let resolved_path = paths.get(key).cloned();
        let installed = resolved_path.is_some();
        let installed_version = versions
            .get(key)
            .and_then(|raw| parse_version(raw))
            .map(|v| v.to_string());
        let note = notes.get(key).cloned();
        tools.insert(
            id,
            ToolProbeResult {
                installed,
                resolved_path,
                installed_version,
                note,
            },
        );
    }

    EnvironmentProbe {
        environment_kind,
        environment_label,
        platform: TargetPlatform {
            os,
            arch,
            is_remote: true,
        },
        package_managers,
        tools,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_local_wsl_and_ssh_targets() {
        assert_eq!(
            TargetEnvironment::resolve(None).unwrap().kind(),
            EnvironmentKind::Local
        );
        assert_eq!(
            TargetEnvironment::resolve(Some("/home/dev/project"))
                .unwrap()
                .kind(),
            EnvironmentKind::Local
        );
        assert_eq!(
            TargetEnvironment::resolve(Some("ssh://build-box/srv/repo"))
                .unwrap()
                .kind(),
            EnvironmentKind::Ssh
        );
        assert_eq!(
            TargetEnvironment::resolve(Some(r"\\wsl.localhost\Ubuntu\home\dev\repo"))
                .unwrap()
                .kind(),
            EnvironmentKind::Wsl
        );
    }

    #[test]
    fn parses_remote_probe_output_for_ssh_and_wsl() {
        let output = "\
UNAME_S=Linux
UNAME_M=aarch64
PMS= curl npm go
PATH_bd=/home/dev/.local/bin/bd
VER_bd=bd version 1.4.2 (abc123)
PATH_openspec=/usr/local/bin/openspec
VER_openspec=@fission-ai/openspec/0.12.0 linux-arm64 node-v22.0.0
NOTE_gc=/usr/bin/gc did not answer as Gas City (Graphviz ships a tool named gc).
";
        let probe =
            parse_remote_probe_output(output, EnvironmentKind::Ssh, "SSH · build-box".into());
        assert_eq!(probe.environment_kind, EnvironmentKind::Ssh);
        assert_eq!(probe.environment_label, "SSH · build-box");
        assert_eq!(probe.platform.os, TargetOs::Linux);
        assert_eq!(probe.platform.arch, "arm64");
        assert_eq!(probe.package_managers, vec!["curl", "npm", "go"]);

        let bd = &probe.tools[&ToolId::Bd];
        assert!(bd.installed);
        assert_eq!(bd.resolved_path.as_deref(), Some("/home/dev/.local/bin/bd"));
        assert_eq!(bd.installed_version.as_deref(), Some("1.4.2"));

        let ospec = &probe.tools[&ToolId::Openspec];
        assert!(ospec.installed);
        assert_eq!(ospec.installed_version.as_deref(), Some("0.12.0"));

        let gc = &probe.tools[&ToolId::Gc];
        assert!(!gc.installed);
        assert!(gc.note.as_deref().unwrap_or("").contains("Graphviz"));

        let gn = &probe.tools[&ToolId::Gitnexus];
        assert!(!gn.installed);
    }

    #[test]
    fn parses_remote_macos_ssh_probe_output() {
        let output = "UNAME_S=Darwin\nUNAME_M=arm64\nPMS= brew npm curl\n";
        let probe =
            parse_remote_probe_output(output, EnvironmentKind::Ssh, "SSH · mac-mini".into());
        assert_eq!(probe.platform.os, TargetOs::MacOs);
        assert_eq!(probe.platform.arch, "arm64");
        assert_eq!(probe.package_managers, vec!["brew", "npm", "curl"]);
    }
}

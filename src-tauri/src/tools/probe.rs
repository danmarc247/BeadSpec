//! Environment and tool probing across Local, WSL, and Remote SSH targets.

use std::collections::HashMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::time::Duration;

use crate::bd::runner::{find_bd, spawn_managed_with_limit, ManagedOutput};
use crate::commands::spec_review::workflow::find_openspec;
use crate::gascity::LocalTools;
use crate::settings::BinaryPaths;
use crate::ssh::SshWorkspace;
use crate::wsl::WslWorkspace;

use super::plan::{InstalledCopy, TargetOs, TargetPlatform};
use super::version::parse_version;
use super::{EnvironmentKind, ToolId};

/// Tests get more, because a busy computer can take seconds to start a program.
const PROBE_TIMEOUT: Duration = Duration::from_secs(if cfg!(test) { 60 } else { 6 });
const REMOTE_PROBE_TIMEOUT: Duration = Duration::from_secs(40);
const PROBE_OUTPUT_LIMIT: usize = 256 * 1024;

/// Search path for looking at tools and for changing them, so that both see the
/// same programs. `$base` keeps the path that BeadSpec's other commands get.
///
/// WSL adds the Windows folders to `PATH`. A Windows `npm` or `bd` found there
/// would act on Windows while the wizard says WSL, so those folders are left out.
pub(crate) const TARGET_PATH_SCRIPT: &str = r#"
set -f
base=$PATH
if [ "$1" = wsl ]; then
  kept=
  IFS=:
  for dir in $PATH; do
    case "$dir" in
      /mnt/[A-Za-z]|/mnt/[A-Za-z]/*) ;;
      *) kept="${kept:+$kept:}$dir" ;;
    esac
  done
  unset IFS
  PATH=$kept
fi
shift
PATH="$PATH:$HOME/.bd/bin:$HOME/.local/bin:$HOME/go/bin:/home/linuxbrew/.linuxbrew/bin:/opt/homebrew/bin:/usr/local/bin"
export PATH
"#;

/// Runs once per look at a WSL distribution or SSH host, after the script above.
/// Prints `KEY=VALUE` lines; the last one proves that the script reached its end.
const REMOTE_PROBE_SCRIPT: &str = r#"
printf 'UNAME_S=%s\n' "$(uname -s)"
printf 'UNAME_M=%s\n' "$(uname -m)"
pms=
for pm in brew npm curl; do
  if command -v "$pm" >/dev/null 2>&1; then pms="$pms $pm"; fi
done
printf 'PMS=%s\n' "$pms"

found() {
  printf 'PATH_%s=%s\n' "$1" "$2"
  printf 'REAL_%s=%s\n' "$1" "$(readlink -f "$2" 2>/dev/null)"
  printf 'VER_%s=%s\n' "$1" "$3"
  case ":$base:" in
    *":${2%/*}:"*) ;;
    *) printf 'HIDDEN_%s=%s\n' "$1" "${2%/*}" ;;
  esac
}

for tool in bd openspec gitnexus; do
  file=$(command -v "$tool" 2>/dev/null) || continue
  found "$tool" "$file" "$("$file" --version 2>&1 </dev/null | head -n 1 | tr '\r\n' '  ')"
done

# Graphviz has a different program that is also named gc.
other=
IFS=:
for dir in $PATH; do
  unset IFS
  file=$dir/gc
  if [ -f "$file" ] && [ -x "$file" ]; then
    out=$(DO_NOT_TRACK=1 GC_DISABLE_USAGE_METRICS=1 "$file" version --json 2>/dev/null </dev/null | tr '\r\n' '  ')
    case "$out" in
      *'"version"'*) found gc "$file" "$out"; other=; break ;;
      *) other=$file ;;
    esac
  fi
done
unset IFS
if [ -n "$other" ]; then printf 'OTHER_gc=%s\n' "$other"; fi
echo DONE=1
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
    /// The file behind any links; it shows which installer owns the copy.
    pub real_path: Option<String>,
    pub note: Option<String>,
}

impl ToolProbeResult {
    pub fn copy(&self) -> Option<InstalledCopy<'_>> {
        self.resolved_path.as_deref().map(|path| InstalledCopy {
            path,
            real_path: self.real_path.as_deref(),
        })
    }
}

fn other_gc_note(path: &str) -> String {
    format!("{path} is a different program with the same name. Graphviz also has a gc.")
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

pub(crate) fn local_os() -> TargetOs {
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

/// `PATH` plus the folders where Homebrew lives. Used to look for package
/// managers and to run them.
pub(crate) fn local_path() -> OsString {
    let path = std::env::var_os("PATH").unwrap_or_default();
    let extra: &[&str] = if cfg!(windows) {
        &[]
    } else {
        &[
            "/opt/homebrew/bin",
            "/home/linuxbrew/.linuxbrew/bin",
            "/usr/local/bin",
        ]
    };
    let dirs = std::env::split_paths(&path).chain(extra.iter().map(PathBuf::from));
    std::env::join_paths(dirs).unwrap_or(path)
}

pub(crate) fn is_program(path: &Path) -> bool {
    // winget is an app execution alias, a kind of link that cannot be opened as a file.
    path.is_file() || (cfg!(windows) && path.symlink_metadata().is_ok_and(|meta| !meta.is_dir()))
}

fn detect_local_package_managers(os: TargetOs) -> Vec<String> {
    let candidates: &[(&str, &[&str])] = match os {
        TargetOs::Windows => &[
            ("winget", &["winget.exe"]),
            ("scoop", &["scoop.cmd", "scoop.ps1", "scoop"]),
            ("npm", &["npm.cmd", "npm.exe"]),
        ],
        TargetOs::MacOs => &[("brew", &["brew"]), ("npm", &["npm"]), ("curl", &["curl"])],
        TargetOs::Linux => &[("brew", &["brew"]), ("npm", &["npm"]), ("curl", &["curl"])],
    };

    let dirs: Vec<PathBuf> = std::env::split_paths(&local_path()).collect();

    let mut found = Vec::new();
    for (label, names) in candidates {
        let present = dirs
            .iter()
            .any(|dir| names.iter().any(|name| is_program(&dir.join(name))));
        if present {
            found.push((*label).to_string());
        }
    }
    found
}

async fn probe_local(binary_paths: &BinaryPaths) -> EnvironmentProbe {
    let os = local_os();
    let arch = normalize_arch(std::env::consts::ARCH);
    let label = format!("This computer ({})", os.display_name());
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
        platform: TargetPlatform { os, arch },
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
                            real_path: real_path(&path),
                            resolved_path: Some(path.to_string_lossy().into_owned()),
                            installed_version: ver,
                            note: None,
                        };
                    }
                }
                note = Some(other_gc_note(&path.to_string_lossy()));
            }
            ToolProbeResult {
                note,
                ..ToolProbeResult::default()
            }
        }
    }
}

fn real_path(path: &Path) -> Option<String> {
    dunce::canonicalize(path)
        .ok()
        .map(|path| path.to_string_lossy().into_owned())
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
        real_path: real_path(path),
        resolved_path: Some(resolved),
        installed_version: version,
        note: None,
    }
}

async fn probe_wsl(wsl: &WslWorkspace) -> Result<EnvironmentProbe, String> {
    let script = format!("{TARGET_PATH_SCRIPT}{REMOTE_PROBE_SCRIPT}");
    let output = wsl
        .with_path("/")?
        .run_with_options(
            &["sh", "-c", &script, "beadspec", "wsl"],
            &[],
            REMOTE_PROBE_TIMEOUT,
            PROBE_OUTPUT_LIMIT,
        )
        .await?;
    read_remote_probe(
        &output,
        EnvironmentKind::Wsl,
        format!("WSL: {}", wsl.distro),
    )
}

async fn probe_ssh(ssh: &SshWorkspace) -> Result<EnvironmentProbe, String> {
    let script = format!("{TARGET_PATH_SCRIPT}{REMOTE_PROBE_SCRIPT}");
    let output = ssh
        .with_path("/")?
        .run_with_timeout(
            &["sh", "-c", &script, "beadspec", "ssh"],
            REMOTE_PROBE_TIMEOUT,
        )
        .await?;
    read_remote_probe(
        &output,
        EnvironmentKind::Ssh,
        format!("SSH host: {}", ssh.host_label()),
    )
}

/// A look that broke off half way must not read as "nothing is installed".
fn read_remote_probe(
    output: &ManagedOutput,
    kind: EnvironmentKind,
    label: String,
) -> Result<EnvironmentProbe, String> {
    let stdout = String::from_utf8_lossy(&output.stdout);
    if output.exit_code != Some(0) || !stdout.lines().any(|line| line == "DONE=1") {
        let detail = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "Looking for tools did not finish ({label}). {}",
            detail.trim()
        ));
    }
    Ok(parse_remote_probe_output(&stdout, kind, label))
}

pub fn parse_remote_probe_output(
    stdout: &str,
    environment_kind: EnvironmentKind,
    environment_label: String,
) -> EnvironmentProbe {
    let values: HashMap<&str, &str> = stdout
        .lines()
        .filter_map(|line| line.split_once('='))
        .map(|(key, value)| (key, value.trim()))
        .filter(|(_, value)| !value.is_empty())
        .collect();
    let value = |key: &str| values.get(key).copied();
    let os = match value("UNAME_S") {
        Some(name) if name.eq_ignore_ascii_case("darwin") => TargetOs::MacOs,
        _ => TargetOs::Linux,
    };
    let package_managers = value("PMS")
        .unwrap_or_default()
        .split_whitespace()
        .map(str::to_owned)
        .collect();
    let tools = ToolId::ALL
        .into_iter()
        .map(|id| {
            let tool_value = |kind: &str| value(&format!("{kind}_{}", id.as_str()));
            let note = tool_value("HIDDEN")
                .map(|folder| {
                    format!("BeadSpec cannot use this copy yet: commands it sends to this computer do not look in {folder}. Add that folder to PATH for non-interactive shells there.")
                })
                .or_else(|| tool_value("OTHER").map(other_gc_note));
            let probe = ToolProbeResult {
                installed: tool_value("PATH").is_some(),
                resolved_path: tool_value("PATH").map(str::to_owned),
                real_path: tool_value("REAL").map(str::to_owned),
                installed_version: tool_value("VER")
                    .and_then(parse_version)
                    .map(|version| version.to_string()),
                note,
            };
            (id, probe)
        })
        .collect();

    EnvironmentProbe {
        environment_kind,
        environment_label,
        platform: TargetPlatform {
            os,
            arch: normalize_arch(value("UNAME_M").unwrap_or_default()),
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
PMS= curl npm
PATH_bd=/home/dev/.local/bin/bd
VER_bd=bd version 1.4.2 (abc123)
PATH_openspec=/usr/local/bin/openspec
VER_openspec=@fission-ai/openspec/0.12.0 linux-arm64 node-v22.0.0
HIDDEN_bd=/home/dev/.local/bin
OTHER_gc=/usr/bin/gc
";
        let probe =
            parse_remote_probe_output(output, EnvironmentKind::Ssh, "SSH · build-box".into());
        assert_eq!(probe.environment_kind, EnvironmentKind::Ssh);
        assert_eq!(probe.environment_label, "SSH · build-box");
        assert_eq!(probe.platform.os, TargetOs::Linux);
        assert_eq!(probe.platform.arch, "arm64");
        assert_eq!(probe.package_managers, vec!["curl", "npm"]);

        let bd = &probe.tools[&ToolId::Bd];
        assert!(bd.installed);
        assert_eq!(bd.resolved_path.as_deref(), Some("/home/dev/.local/bin/bd"));
        assert_eq!(bd.installed_version.as_deref(), Some("1.4.2"));
        assert!(bd.note.as_deref().unwrap().contains("/home/dev/.local/bin"));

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

    #[test]
    fn a_look_that_broke_off_is_an_error_not_an_empty_computer() {
        for (stdout, exit_code) in [
            ("", Some(0)),
            ("UNAME_S=Linux\nPMS= npm\n", Some(0)),
            ("DONE=1\n", Some(1)),
        ] {
            let output = ManagedOutput {
                stdout: stdout.into(),
                stderr: b"connection closed".to_vec(),
                exit_code,
                truncated: false,
            };
            let error = read_remote_probe(&output, EnvironmentKind::Ssh, "SSH host: box".into())
                .unwrap_err();
            assert!(error.contains("connection closed"), "{error}");
        }
    }

    /// Runs the real scripts with fake programs in an isolated home folder.
    #[cfg(unix)]
    #[test]
    fn the_probe_script_reads_real_folders_and_ignores_windows_programs_in_wsl() {
        use crate::test_programs::write_program;
        use std::os::unix::fs::symlink;
        let root = tempfile::tempdir().unwrap();
        let program = |path: &str, body: &str| {
            let file = root.path().join(path);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            write_program(&file, format!("#!/bin/sh\n{body}\n"));
        };
        program("home/.local/bin/bd", "echo 'bd version 1.4.2 (abc)'");
        program("graphviz/gc", "echo 'usage: gc [-necCaDUrsv?]' >&2; exit 1");
        program("city/gc", r#"printf '{\n "version": "1.5.3"\n}\n'"#);
        program("lib/node_modules/gitnexus/cli.js", "echo 1.6.12");
        std::fs::create_dir_all(root.path().join("bin")).unwrap();
        symlink(
            "../lib/node_modules/gitnexus/cli.js",
            root.path().join("bin/gitnexus"),
        )
        .unwrap();

        let at = |path: &str| root.path().join(path).display().to_string();
        let path = format!(
            "{}:{}:{}:/usr/bin:/bin:/mnt/c/nodejs",
            at("graphviz"),
            at("city"),
            at("bin")
        );
        let run = |script: &str, kind: &str| {
            let output = std::process::Command::new("sh")
                .args(["-c", script, "beadspec", kind])
                .env_clear()
                .env("PATH", &path)
                .env("HOME", at("home"))
                .output()
                .unwrap();
            assert!(output.status.success(), "{output:?}");
            String::from_utf8(output.stdout).unwrap()
        };
        let output = run(&format!("{TARGET_PATH_SCRIPT}{REMOTE_PROBE_SCRIPT}"), "ssh");
        assert!(output.ends_with("DONE=1\n"), "{output}");
        let probe = parse_remote_probe_output(&output, EnvironmentKind::Ssh, "box".into());

        let bd = &probe.tools[&ToolId::Bd];
        assert_eq!(bd.installed_version.as_deref(), Some("1.4.2"));
        assert!(bd.note.as_deref().unwrap().contains(".local/bin"));
        let gc = &probe.tools[&ToolId::Gc];
        assert_eq!(gc.resolved_path, Some(at("city/gc")));
        assert_eq!(gc.installed_version.as_deref(), Some("1.5.3"));
        assert_eq!(gc.note, None);
        let gitnexus = &probe.tools[&ToolId::Gitnexus];
        assert!(gitnexus
            .real_path
            .as_deref()
            .unwrap()
            .contains("/node_modules/"));

        let show_path = format!("{TARGET_PATH_SCRIPT}printf %s \"$PATH\"");
        assert!(run(&show_path, "ssh").contains("/mnt/c/nodejs"));
        assert!(!run(&show_path, "wsl").contains("/mnt/c"));
        assert!(run(&show_path, "wsl").starts_with(&at("graphviz")));
    }
}

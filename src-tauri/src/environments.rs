//! Unified environment model covering Local, WSL distributions, Remote SSH hosts, and Demo.

use std::collections::{HashMap, HashSet};
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::locations;
use crate::ssh::SshWorkspace;

const HEALTH_TIMEOUT: Duration = Duration::from_secs(12);
const HEALTH_MARK: &str = "BEADSPEC_ENV";

static SSH_LOGIN_PATH_CACHE: LazyLock<Mutex<HashMap<String, String>>> =
    LazyLock::new(Default::default);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum WorkspaceEnvironmentKind {
    Local,
    Wsl,
    RemoteSsh,
    Demo,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct EnvironmentEntry {
    pub id: String,
    pub kind: WorkspaceEnvironmentKind,
    pub label: String,
    pub address: String,
    pub source: String,
    pub default_distro: Option<bool>,
    pub running: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum EnvironmentHealthStatus {
    Reachable,
    Unreachable,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct EnvironmentHealth {
    pub id: String,
    pub status: EnvironmentHealthStatus,
    pub os: Option<String>,
    pub arch: Option<String>,
    pub login_path: Option<String>,
    pub detail: Option<String>,
    pub checked_at: String,
}

pub(crate) fn cached_ssh_login_path(host_label: &str) -> Option<String> {
    SSH_LOGIN_PATH_CACHE
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .get(host_label)
        .cloned()
}

fn cache_ssh_login_path(host_label: &str, path: &str) {
    if !path.is_empty() {
        SSH_LOGIN_PATH_CACHE
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .insert(host_label.to_owned(), path.to_owned());
    }
}

/// Build the unified list of environments from local machine, WSL distros,
/// `~/.ssh/config` hosts, user-saved SSH hosts, and the built-in Demo environment.
pub async fn list_environments(
    saved_hosts: Option<Vec<String>>,
) -> Result<Vec<EnvironmentEntry>, String> {
    let wsl = locations::wsl_distributions()
        .await
        .unwrap_or(locations::WslDistributions {
            supported: cfg!(windows),
            distributions: Vec::new(),
        });
    let ssh_config_hosts = locations::ssh_hosts();
    Ok(assemble_environments(
        wsl.distributions,
        ssh_config_hosts,
        saved_hosts.unwrap_or_default(),
    ))
}

pub(crate) fn assemble_environments(
    wsl_distros: Vec<locations::WslDistribution>,
    ssh_config_hosts: Vec<String>,
    saved_hosts: Vec<String>,
) -> Vec<EnvironmentEntry> {
    let mut entries = vec![EnvironmentEntry {
        id: "local".into(),
        kind: WorkspaceEnvironmentKind::Local,
        label: "This computer".into(),
        address: String::new(),
        source: "local".into(),
        default_distro: None,
        running: Some(true),
    }];

    for distro in wsl_distros {
        entries.push(EnvironmentEntry {
            id: format!("wsl:{}", distro.name),
            kind: WorkspaceEnvironmentKind::Wsl,
            label: format!("WSL · {}", distro.name),
            address: format!("wsl://{}/", distro.name),
            source: "wsl".into(),
            default_distro: Some(distro.is_default),
            running: Some(distro.running),
        });
    }

    let mut seen_ssh = HashSet::new();
    for (host, source) in ssh_config_hosts
        .into_iter()
        .map(|h| (h, "ssh_config"))
        .chain(saved_hosts.into_iter().map(|h| (h, "saved")))
    {
        let trimmed = host.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(Some(parsed)) = SshWorkspace::parse(&format!("ssh://{trimmed}/")) else {
            continue;
        };
        let label = parsed.host_label();
        if !seen_ssh.insert(label.clone()) {
            continue;
        }
        entries.push(EnvironmentEntry {
            id: format!("ssh:{label}"),
            kind: WorkspaceEnvironmentKind::RemoteSsh,
            label: label.clone(),
            address: format!("ssh://{label}/"),
            source: source.into(),
            default_distro: None,
            running: None,
        });
    }

    entries.push(EnvironmentEntry {
        id: "demo".into(),
        kind: WorkspaceEnvironmentKind::Demo,
        label: "Sample project (Demo)".into(),
        address: "demo".into(),
        source: "demo".into(),
        default_distro: None,
        running: Some(true),
    });

    entries
}

fn parse_probe_line(output: &str) -> Option<(Option<String>, Option<String>, Option<String>)> {
    for line in output.lines() {
        let Some(rest) = line.strip_prefix(&format!("{HEALTH_MARK}\t")) else {
            continue;
        };
        let mut parts = rest.splitn(3, '\t');
        let os = parts
            .next()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let arch = parts
            .next()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let login_path = parts
            .next()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        return Some((os, arch, login_path));
    }
    None
}

/// Probe reachability, OS, architecture, and login PATH for an environment ID.
pub async fn check_environment_health(environment_id: &str) -> Result<EnvironmentHealth, String> {
    let checked_at = chrono::Utc::now().to_rfc3339();
    let id = environment_id.trim();
    if id == "local" {
        return Ok(EnvironmentHealth {
            id: "local".into(),
            status: EnvironmentHealthStatus::Reachable,
            os: Some(std::env::consts::OS.to_owned()),
            arch: Some(std::env::consts::ARCH.to_owned()),
            login_path: std::env::var("PATH").ok(),
            detail: None,
            checked_at,
        });
    }
    if id == "demo" {
        return Ok(EnvironmentHealth {
            id: "demo".into(),
            status: EnvironmentHealthStatus::Reachable,
            os: Some("demo".into()),
            arch: Some("virtual".into()),
            login_path: None,
            detail: Some("Built-in sample environment.".into()),
            checked_at,
        });
    }
    if let Some(distro) = id.strip_prefix("wsl:") {
        let wsl = crate::wsl::WslWorkspace::parse(&format!("wsl://{distro}/"))?
            .ok_or_else(|| format!("Invalid WSL environment '{id}'"))?;
        let probe = format!(
            "printf '{HEALTH_MARK}\\t%s\\t%s\\t%s\\n' \"$(uname -s 2>/dev/null)\" \"$(uname -m 2>/dev/null)\" \"$PATH\""
        );
        return match wsl
            .run_with_options(&["/bin/sh", "-c", &probe], &[], HEALTH_TIMEOUT, 64 * 1024)
            .await
        {
            Ok(out) if out.exit_code == Some(0) => {
                let text = String::from_utf8_lossy(&out.stdout);
                let (os, arch, login_path) = parse_probe_line(&text).unwrap_or((None, None, None));
                Ok(EnvironmentHealth {
                    id: id.to_owned(),
                    status: EnvironmentHealthStatus::Reachable,
                    os,
                    arch,
                    login_path,
                    detail: None,
                    checked_at,
                })
            }
            Ok(out) => Ok(EnvironmentHealth {
                id: id.to_owned(),
                status: EnvironmentHealthStatus::Unreachable,
                os: None,
                arch: None,
                login_path: None,
                detail: Some(crate::wsl::decode_wsl_output(&out.stderr).trim().to_owned()),
                checked_at,
            }),
            Err(error) => Ok(EnvironmentHealth {
                id: id.to_owned(),
                status: EnvironmentHealthStatus::Unreachable,
                os: None,
                arch: None,
                login_path: None,
                detail: Some(error),
                checked_at,
            }),
        };
    }
    if let Some(host) = id.strip_prefix("ssh:") {
        let workspace = SshWorkspace::parse(&format!("ssh://{host}/"))?
            .ok_or_else(|| format!("Invalid SSH environment '{id}'"))?;
        let probe = format!(
            "printf '{HEALTH_MARK}\\t%s\\t%s\\t%s\\n' \"$(uname -s 2>/dev/null)\" \"$(uname -m 2>/dev/null)\" \"$PATH\""
        );
        return match workspace
            .run_with_timeout(&["sh", "-c", &probe], HEALTH_TIMEOUT)
            .await
        {
            Ok(out) if out.exit_code == Some(0) => {
                let text = String::from_utf8_lossy(&out.stdout);
                let (os, arch, login_path) = parse_probe_line(&text).unwrap_or((None, None, None));
                if let Some(path) = login_path.as_deref() {
                    cache_ssh_login_path(&workspace.host_label(), path);
                }
                Ok(EnvironmentHealth {
                    id: id.to_owned(),
                    status: EnvironmentHealthStatus::Reachable,
                    os,
                    arch,
                    login_path: login_path
                        .or_else(|| cached_ssh_login_path(&workspace.host_label())),
                    detail: None,
                    checked_at,
                })
            }
            Ok(out) => Ok(EnvironmentHealth {
                id: id.to_owned(),
                status: EnvironmentHealthStatus::Unreachable,
                os: None,
                arch: None,
                login_path: cached_ssh_login_path(&workspace.host_label()),
                detail: Some(String::from_utf8_lossy(&out.stderr).trim().to_owned()),
                checked_at,
            }),
            Err(error) => Ok(EnvironmentHealth {
                id: id.to_owned(),
                status: EnvironmentHealthStatus::Unreachable,
                os: None,
                arch: None,
                login_path: cached_ssh_login_path(&workspace.host_label()),
                detail: Some(error),
                checked_at,
            }),
        };
    }
    Err(format!("Unknown environment '{id}'"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn assemble_environments_merges_and_deduplicates_hosts() {
        let entries = assemble_environments(
            vec![locations::WslDistribution {
                name: "Ubuntu".into(),
                running: true,
                is_default: true,
            }],
            vec!["build-box".into(), "staging".into()],
            vec![
                "staging".into(),
                "gpu-node:2222".into(),
                "-bad-option".into(),
            ],
        );
        let ids: Vec<&str> = entries.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(
            ids,
            vec![
                "local",
                "wsl:Ubuntu",
                "ssh:build-box",
                "ssh:staging",
                "ssh:gpu-node:2222",
                "demo",
            ]
        );
        assert_eq!(entries[3].source, "ssh_config");
        assert_eq!(entries[4].source, "saved");
    }

    #[test]
    fn parses_probe_line_ignoring_shell_motd() {
        let output = "Welcome to Ubuntu\nBEADSPEC_ENV\tLinux\tx86_64\t/usr/local/bin:/usr/bin\n";
        let (os, arch, path) = parse_probe_line(output).unwrap();
        assert_eq!(os.as_deref(), Some("Linux"));
        assert_eq!(arch.as_deref(), Some("x86_64"));
        assert_eq!(path.as_deref(), Some("/usr/local/bin:/usr/bin"));
    }

    #[tokio::test]
    async fn local_and_demo_health_checks_succeed() {
        let local = check_environment_health("local").await.unwrap();
        assert_eq!(local.status, EnvironmentHealthStatus::Reachable);
        assert_eq!(local.os.as_deref(), Some(std::env::consts::OS));

        let demo = check_environment_health("demo").await.unwrap();
        assert_eq!(demo.status, EnvironmentHealthStatus::Reachable);
        assert_eq!(demo.os.as_deref(), Some("demo"));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn ssh_health_check_uses_test_host_and_caches_login_path() {
        let dir = tempfile::tempdir().unwrap();
        let bin = dir.path().join("bin");
        std::fs::create_dir(&bin).unwrap();
        let addr = crate::ssh::test_host::address(&bin, dir.path());
        let host = addr
            .strip_prefix("ssh://")
            .unwrap()
            .split_once('/')
            .unwrap()
            .0;
        let health = check_environment_health(&format!("ssh:{host}"))
            .await
            .unwrap();
        assert_eq!(health.status, EnvironmentHealthStatus::Reachable);
        assert!(health.os.is_some());
        assert!(health.arch.is_some());
        assert!(health.login_path.is_some());
        assert_eq!(
            cached_ssh_login_path(host).as_deref(),
            health.login_path.as_deref()
        );
    }
}

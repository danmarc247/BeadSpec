//! What Gas City keeps on a computer besides its cities: the background service, the accounts of
//! hosted services and the usage reports. Everything here only reads.
use super::host::{Host, GC_TIMEOUT};
use super::read::text;
use super::GasCity;
use serde::Serialize;
use serde_json::Value;
use specta::Type;

/// Used by gc when no other service is named.
const HOSTED: &str = "https://gascity.com";
/// Where `gc supervisor install` puts the service on Linux and on macOS, below the home folder.
const SERVICE_FILES: [&str; 2] = [
    ".local/share/systemd/user/gascity-supervisor.service",
    "Library/LaunchAgents/com.gascity.supervisor.plist",
];

#[derive(Debug, Clone, Serialize, Type)]
pub struct GasCityMachine {
    /// The background service runs. `None` when nothing could tell.
    pub running: Option<bool>,
    pub version: Option<String>,
    /// Where its interface answers.
    pub address: Option<String>,
    /// It is set up to start with the computer. `None` with a settings folder of its own, whose
    /// service has another name.
    pub installed: Option<bool>,
    pub accounts: Vec<HostedAccount>,
    pub metrics: Option<UsageReports>,
    pub problems: Vec<String>,
}

/// A hosted service that has a saved sign-in. The token itself never leaves this module.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct HostedAccount {
    pub service: String,
    pub signed_in_at: Option<String>,
    /// Used when no service is named.
    pub is_default: bool,
}

/// Whether gc reports how it is used to its makers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct UsageReports {
    /// The word of gc, such as `enabled`, `disabled` or `pending-notice`.
    pub state: String,
    pub reason: Option<String>,
    pub receiver: Option<String>,
}

fn accounts(saved: &str) -> Result<Vec<HostedAccount>, String> {
    let saved: Value = serde_json::from_str(saved)
        .map_err(|_| "The saved sign-ins of Gas City could not be read.")?;
    let default = text(&saved, "default_service_url").unwrap_or_else(|| HOSTED.into());
    let services = saved.get("services").and_then(Value::as_object);
    Ok(services
        .into_iter()
        .flatten()
        .filter(|(_, entry)| text(entry, "token").is_some())
        .map(|(service, entry)| HostedAccount {
            service: service.clone(),
            signed_in_at: text(entry, "updated_at"),
            is_default: *service == default,
        })
        .collect())
}

fn usage(status: &Value) -> Option<UsageReports> {
    Some(UsageReports {
        state: text(status, "state")?,
        reason: text(status, "reason"),
        receiver: text(status, "endpoint_hostname"),
    })
}

impl GasCity {
    /// Of the computer of a project, or of this one.
    pub async fn machine(&self, project_path: Option<&str>) -> Result<GasCityMachine, String> {
        let host = match project_path {
            Some(address) => Host::resolve(address, &self.tools)?.0,
            None => Host::Local(self.tools.clone()),
        };
        let (gc, supervisor) = self.running_on(&host).await;
        let mut problems: Vec<String> = Vec::new();
        let home = host.gc_home().await?.replace('\\', "/");
        let saved = match std::env::var("GC_CREDENTIALS_PATH") {
            Ok(path) if !host.is_remote() && !path.is_empty() => path,
            _ => format!("{home}/credentials.json"),
        };
        let mut files = vec![saved];
        let user = home.strip_suffix("/.gc");
        files.extend(
            user.iter()
                .flat_map(|user| SERVICE_FILES.map(|file| format!("{user}/{file}"))),
        );
        let found = host.read_files(&files).await?;
        let accounts = found[0].as_deref().map_or(Ok(vec![]), accounts);
        let status = host
            .gc_output(
                gc.path.as_deref().map(std::path::Path::new),
                None,
                &["metrics", "status", "--json"],
                GC_TIMEOUT,
            )
            .await;
        Ok(GasCityMachine {
            running: supervisor.running,
            version: supervisor.version,
            address: supervisor.api.map(|api| api.base.to_string()),
            installed: user.map(|_| found[1..].iter().any(Option::is_some)),
            accounts: accounts.unwrap_or_else(|problem| {
                problems.push(problem);
                vec![]
            }),
            metrics: status
                .ok()
                .and_then(|out| usage(&serde_json::from_slice(&out.stdout).ok()?)),
            problems,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sign_in_is_listed_without_its_token() {
        let saved = r#"{"default_service_url":"https://b.example","services":{
            "https://a.example":{"token":"secret-a","updated_at":"2026-12-24T10:00:00Z"},
            "https://b.example":{"token":"secret-b"},
            "https://c.example":{"token":""}}}"#;
        let found = accounts(saved).unwrap();
        assert_eq!(found.len(), 2);
        assert_eq!(
            found[0].signed_in_at.as_deref(),
            Some("2026-12-24T10:00:00Z")
        );
        assert!(!found[0].is_default && found[1].is_default);
        assert!(!serde_json::to_string(&found).unwrap().contains("secret"));
        assert!(!accounts("{\"token\": secret")
            .unwrap_err()
            .contains("secret"));
        assert!(accounts("{}").unwrap().is_empty());
        let only = r#"{"services":{"https://gascity.com":{"token":"x"}}}"#;
        assert!(accounts(only).unwrap()[0].is_default);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_computer_shows_its_service_accounts_and_usage_reports() {
        use crate::gascity::LocalTools;
        use std::os::unix::fs::PermissionsExt;
        let temp = tempfile::tempdir().unwrap();
        let at = |name: &str| temp.path().join(name);
        std::fs::create_dir_all(at(".gc")).unwrap();
        // Nothing answers on this port.
        std::fs::write(at(".gc/supervisor.toml"), "[supervisor]\nport = 1\n").unwrap();
        std::fs::write(
            at("gc"),
            "#!/bin/sh\ncase \"$*\" in version*) echo '{\"ok\":true,\"version\":\"1.5.3\"}';;\n\
             supervisor*) echo '{\"ok\":true,\"running\":false}';;\n\
             metrics*) echo \"{\\\"ok\\\":true,\\\"state\\\":\\\"enabled${DO_NOT_TRACK:+-private}\\\",\\\"endpoint_hostname\\\":\\\"events.example\\\"}\";; esac\n",
        )
        .unwrap();
        std::fs::set_permissions(at("gc"), std::fs::Permissions::from_mode(0o755)).unwrap();
        let gas = GasCity::new(LocalTools {
            gc_home: Some(at(".gc")),
            gc: Some(at("gc")),
        });
        let seen = gas.machine(None).await.unwrap();
        assert_eq!((seen.running, seen.installed), (Some(false), Some(false)));
        // The setting of the user, not the one that keeps the calls of the app out of it.
        let expected = if std::env::var_os("DO_NOT_TRACK").is_some_and(|v| !v.is_empty()) {
            "enabled-private"
        } else {
            "enabled"
        };
        assert_eq!(seen.metrics.unwrap().state, expected);

        std::fs::create_dir_all(at(SERVICE_FILES[0]).parent().unwrap()).unwrap();
        std::fs::write(at(SERVICE_FILES[0]), "[Service]\n").unwrap();
        std::fs::write(at(".gc/credentials.json"), "broken").unwrap();
        let seen = gas.machine(None).await.unwrap();
        assert_eq!(seen.installed, Some(true));
        assert!(seen.accounts.is_empty() && seen.problems.len() == 1);
    }
}

//! Verified HTTPS only. Running a saved helper requires a separate confirmed command.
mod auth;
use super::{api::Api, number, GasCity, MAX_ROWS};
use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use specta::Type;
use std::{collections::HashSet, io::ErrorKind, time::Duration};
use tokio::io::AsyncReadExt;

const FILE_LIMIT: u64 = 512 * 1024;

#[derive(Debug, Serialize, Type)]
pub struct RemoteCityContext {
    key: String,
    name: String,
    city: String,
    origin: Option<String>,
    blocked: Option<String>,
    read_only: bool,
    helper: Option<String>,
}

#[derive(Debug, Serialize, Type)]
pub struct RemoteCityStatus {
    paused: bool,
    agents: Option<u32>,
    running: Option<u32>,
    rigs: Option<u32>,
    partial: bool,
}

#[derive(Deserialize)]
struct Registry {
    #[serde(default)]
    context: Vec<Saved>,
}

#[derive(Deserialize)]
struct Saved {
    name: String,
    url: String,
    #[serde(default)]
    city: String,
    #[serde(default)]
    grant_command: String,
    #[serde(default)]
    credential_command: String,
    #[serde(default)]
    insecure_skip_verify: bool,
    #[serde(default)]
    ca_file: String,
    // Any other setting (credential helpers, private CA, TLS override,
    // provider, or a future option) requires gc's own transport.
    #[serde(flatten)]
    other: toml::Table,
}

fn hex_digest(data: impl AsRef<[u8]>) -> String {
    Sha256::digest(data)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn valid_name(name: &str) -> bool {
    name.as_bytes()
        .first()
        .is_some_and(u8::is_ascii_alphanumeric)
        && name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'.' | b'-'))
}

fn origin(raw: &str) -> Option<String> {
    let url = Url::parse(raw).ok()?;
    let origin = url.origin().ascii_serialization();
    let rest = raw.strip_prefix("https://")?;
    let authority = rest.strip_suffix('/').unwrap_or(rest);
    (url.scheme() == "https"
        && !authority.is_empty()
        && !authority.contains(['/', '@', '?', '#', '\\'])
        && !authority
            .chars()
            .any(|c| c.is_whitespace() || c.is_control())
        && url.path() == "/")
        .then_some(origin)
}

fn parse_registry(contents: &str) -> Result<Vec<(RemoteCityContext, Saved)>, String> {
    // TOML diagnostics include the input line, which can contain secrets.
    let registry: Registry =
        toml::from_str(contents).map_err(|_| "Cannot parse Gas City contexts.toml")?;
    if registry.context.len() > MAX_ROWS {
        return Err(format!("More than {MAX_ROWS} Gas City contexts"));
    }
    let mut names = HashSet::new();
    let revision = hex_digest(contents);
    registry
        .context
        .into_iter()
        .map(|saved| {
            let city = if saved.city.is_empty() {
                saved.name.clone()
            } else {
                saved.city.clone()
            };
            if !valid_name(&city) || !valid_name(&saved.name) || !names.insert(saved.name.clone()) {
                return Err("Invalid or duplicate Gas City context name".into());
            }
            let origin = origin(&saved.url);
            let read_only = !saved.grant_command.is_empty();
            let command = if read_only {
                &saved.grant_command
            } else {
                &saved.credential_command
            };
            let helper = auth::executable(command).map(str::to_owned);
            let blocked = if origin.is_none() || saved.insecure_skip_verify {
                Some(
                    "Requires a verified HTTPS origin without a path or embedded credentials."
                        .into(),
                )
            } else if !saved.ca_file.is_empty()
                && (!std::path::Path::new(&saved.ca_file).is_absolute()
                    || saved.ca_file.starts_with(['\\'])
                    || saved.ca_file.starts_with("//"))
            {
                Some("Use an absolute local path for the certificate bundle.".into())
            } else if !command.is_empty() && helper.is_none() {
                Some(
                    "Use an absolute helper path with simple arguments and no shell syntax.".into(),
                )
            } else if !saved.other.is_empty() || (read_only && !saved.credential_command.is_empty())
            {
                Some(
                    "Unsupported authentication or connection settings. Check the context in gc."
                        .into(),
                )
            } else {
                None
            };
            let key = hex_digest(format!("{}|{}", saved.name, revision));
            Ok((
                RemoteCityContext {
                    key,
                    name: saved.name.clone(),
                    city,
                    origin,
                    blocked,
                    read_only,
                    helper,
                },
                saved,
            ))
        })
        .collect()
}

fn status(body: &Value, city: &str) -> Result<RemoteCityStatus, String> {
    if body["name"].as_str() != Some(city) {
        return Err("The remote city name does not match the saved context".into());
    }
    Ok(RemoteCityStatus {
        paused: body["suspended"]
            .as_bool()
            .ok_or("Missing remote city state")?,
        agents: number(body, "agent_count"),
        running: number(body, "running"),
        rigs: number(body, "rig_count"),
        partial: body["partial"].as_bool().unwrap_or_default(),
    })
}

impl GasCity {
    pub(crate) async fn remote_cities(&self) -> Result<Vec<RemoteCityContext>, String> {
        Ok(self
            .saved_contexts()
            .await?
            .into_iter()
            .map(|(row, _)| row)
            .collect())
    }

    async fn saved_contexts(&self) -> Result<Vec<(RemoteCityContext, Saved)>, String> {
        let path = self
            .tools
            .home()
            .ok_or("Cannot find Gas City home")?
            .join("contexts.toml");
        match tokio::fs::metadata(&path).await {
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
            Ok(meta) if meta.is_file() && meta.len() <= FILE_LIMIT => (),
            _ => return Err("Cannot read Gas City contexts.toml or it is too large".into()),
        }
        let mut contents = String::new();
        tokio::fs::File::open(path)
            .await
            .map_err(|_| "Cannot open Gas City contexts.toml")?
            .take(FILE_LIMIT + 1)
            .read_to_string(&mut contents)
            .await
            .map_err(|_| "Cannot read Gas City contexts.toml")?;
        if contents.len() as u64 > FILE_LIMIT {
            return Err("Gas City contexts.toml is too large".into());
        }
        parse_registry(&contents)
    }

    async fn remote(&self, key: &str, write: bool) -> Result<(Api, String), String> {
        let (context, saved) = self
            .saved_contexts()
            .await?
            .into_iter()
            .find(|(row, _)| row.key == key)
            .ok_or("The saved context changed. Reload the context list.")?;
        if let Some(reason) = context.blocked {
            return Err(reason);
        }
        if write && context.read_only {
            return Err("Use gc for writes that require a signed grant".into());
        }
        if context.helper.is_some() && !context.read_only {
            return Err("Confirm the credential helper before connecting.".into());
        }
        Ok((
            context
                .client(reqwest::header::HeaderMap::new(), &saved.ca_file)
                .await?,
            context.city,
        ))
    }

    pub(crate) async fn read_remote(&self, key: &str) -> Result<RemoteCityStatus, String> {
        let (api, city) = self.remote(key, false).await?;
        remote_status(&api, &city).await
    }

    pub(crate) async fn pause_remote(&self, key: &str, paused: bool) -> Result<(), String> {
        let (api, city) = self.remote(key, true).await?;
        if remote_status(&api, &city).await?.paused == paused {
            return Ok(());
        }
        let result = api
            .patch(&city, &json!({"suspended": paused}))
            .await
            .map_err(|_| {
                "Could not confirm the remote change. Check status before trying again."
            })?;
        if result["status"] != "ok" {
            return Err("Unexpected remote response. Check status before trying again.".into());
        }
        Ok(())
    }
}

impl RemoteCityContext {
    async fn client(
        &self,
        headers: reqwest::header::HeaderMap,
        ca_file: &str,
    ) -> Result<Api, String> {
        let base = Url::parse(self.origin.as_deref().ok_or("Invalid HTTPS context")?)
            .map_err(|_| "Invalid HTTPS context")?;
        let mut builder = reqwest::Client::builder()
            .https_only(true)
            .default_headers(headers)
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(12));
        if !ca_file.is_empty() {
            const INVALID: &str =
                "Check the local CA file. Use a PEM certificate bundle up to 1 MiB.";
            const LIMIT: u64 = 1024 * 1024;
            if !tokio::fs::metadata(ca_file)
                .await
                .is_ok_and(|m| m.is_file() && m.len() <= LIMIT)
            {
                return Err(INVALID.into());
            }
            let mut pem = Vec::new();
            tokio::fs::File::open(ca_file)
                .await
                .map_err(|_| INVALID)?
                .take(LIMIT + 1)
                .read_to_end(&mut pem)
                .await
                .map_err(|_| INVALID)?;
            if pem.len() as u64 > LIMIT {
                return Err(INVALID.into());
            }
            let certs = reqwest::Certificate::from_pem_bundle(&pem).map_err(|_| INVALID)?;
            if certs.is_empty() {
                return Err(INVALID.into());
            }
            builder = builder.tls_certs_only(certs);
        }
        let client = builder.build().map_err(|_| "Cannot initialize HTTPS")?;
        Ok(Api::new(client, base))
    }
}

async fn remote_status(api: &Api, city: &str) -> Result<RemoteCityStatus, String> {
    let body = api
        .city(city, &["status"], &[("lite", "true")])
        .await
        .map_err(|_| {
            "Cannot read the remote city. Check its HTTPS endpoint and access requirements."
        })?;
    status(&body, city)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gascity::LocalTools;

    #[test]
    fn rejects_ambiguous_names_and_unverified_urls() {
        let saved = "[[context]]\nname='east'\nurl='https://city.example:443/'\n";
        let rows = parse_registry(saved).unwrap();
        assert_eq!(rows[0].0.city, "east");
        assert_eq!(rows[0].0.origin.as_deref(), Some("https://city.example"));
        assert!(parse_registry(&saved.repeat(2)).is_err());
        assert!(parse_registry(&saved.replace("east", "../east")).is_err());
        for url in [
            "http://localhost",
            "https://user:pass@city.test",
            "https://city.test/?secret",
            "https://city.test/path",
            "https://city.test#frag",
        ] {
            assert!(origin(url).is_none());
        }
    }

    #[tokio::test]
    async fn never_runs_helpers_and_does_not_follow_retargeted_contexts() {
        let home = tempfile::tempdir().unwrap();
        let file = home.path().join("contexts.toml");
        let gas = GasCity::new(LocalTools {
            gc_home: Some(home.path().to_path_buf()),
            gc: None,
        });
        assert!(gas.remote_cities().await.unwrap().is_empty());
        let saved = "[[context]]\nname='prod'\ncity='east'\nurl='https://city.example'\n";
        std::fs::write(&file, saved).unwrap();
        let key = &gas.remote_cities().await.unwrap()[0].key;
        std::fs::write(&file, saved.replace("east", "west")).unwrap();
        assert!(gas.remote(key, true).await.is_err());
        let bundle = home.path().join("invalid.pem");
        std::fs::write(&bundle, "invalid").unwrap();
        std::fs::write(&file, format!("{saved}ca_file='{}'", bundle.display())).unwrap();
        let private = gas.remote_cities().await.unwrap();
        assert!(private[0].blocked.is_none());
        assert!(gas.remote(&private[0].key, false).await.is_err());
        for field in [
            "credential_command='secret'",
            "credential_audience='secret'",
            "insecure_skip_verify=true",
            "ca_file='secret'",
        ] {
            std::fs::write(&file, format!("{saved}{field}")).unwrap();
            let rows = gas.remote_cities().await.unwrap();
            assert!(rows[0].blocked.is_some());
            assert!(!serde_json::to_string(&rows).unwrap().contains("secret"));
            assert!(gas.remote(&rows[0].key, false).await.is_err());
        }
        std::fs::write(&file, format!("{saved}grant_command='secret'")).unwrap();
        let rows = gas.remote_cities().await.unwrap();
        assert!(rows[0].read_only);
        assert!(gas.remote(&rows[0].key, true).await.is_err());
    }

    #[test]
    fn requires_matching_identity_and_explicit_state() {
        let body = json!({"name":"east","suspended":false,"running":2});
        assert!(status(&body, "west").is_err());
        assert!(status(&json!({"name":"east"}), "east").is_err());
        let result = status(&body, "east").unwrap();
        assert!(!result.paused);
        assert_eq!(result.running, Some(2));
        assert_eq!(result.rigs, None);
    }
}

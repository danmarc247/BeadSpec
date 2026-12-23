//! Read-only client for the Gas City supervisor's HTTP API.
use super::host::LocalTools;
use reqwest::Url;
use serde_json::Value;
use std::time::Duration;

const DEFAULT_PORT: u16 = 8372;
const MAX_RESPONSE: usize = 16 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ApiCity {
    pub name: String,
    pub path: String,
    pub running: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone)]
pub(crate) struct Api {
    client: reqwest::Client,
    pub base: Url,
}

impl Api {
    pub(crate) fn new(client: reqwest::Client, base: Url) -> Self {
        Self { client, base }
    }

    /// One GET. Each one adds a line to the supervisor's event log, so callers
    /// ask only for what a visible view needs.
    pub(crate) async fn get(&self, path: &[&str], query: &[(&str, &str)]) -> Result<Value, String> {
        let mut url = self.base.clone();
        url.path_segments_mut()
            .map_err(|()| "Invalid supervisor address")?
            .clear()
            .extend(path);
        if !query.is_empty() {
            url.query_pairs_mut().extend_pairs(query);
        }
        let what = path.last().copied().unwrap_or("supervisor");
        let mut response = self.client.get(url).send().await.map_err(|error| {
            if error.is_timeout() {
                format!("{what}: the supervisor took too long to answer")
            } else {
                format!("{what}: the supervisor did not answer")
            }
        })?;
        let status = response.status();
        let mut body = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|_| format!("{what}: the answer was cut off"))?
        {
            if body.len() + chunk.len() > MAX_RESPONSE {
                return Err(format!("{what}: the answer was too large"));
            }
            body.extend_from_slice(&chunk);
        }
        let value: Option<Value> = serde_json::from_slice(&body).ok();
        if !status.is_success() {
            let reason = value
                .as_ref()
                .and_then(|value| value.get("detail").or_else(|| value.get("title")))
                .and_then(Value::as_str)
                .unwrap_or("request refused");
            return Err(format!("{what}: {reason} ({status})"));
        }
        value.ok_or_else(|| format!("{what}: the answer was not JSON"))
    }

    pub(crate) async fn city(
        &self,
        name: &str,
        path: &[&str],
        query: &[(&str, &str)],
    ) -> Result<Value, String> {
        let mut full = vec!["v0", "city", name];
        full.extend(path);
        self.get(&full, query).await
    }
}

pub(crate) fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(1))
        .timeout(Duration::from_secs(12))
        .build()
        .unwrap_or_default()
}

/// The address in `supervisor.toml`, or gc's default.
pub(crate) fn base_url(tools: &LocalTools) -> Option<Url> {
    let config = tools
        .home()
        .and_then(|home| std::fs::read_to_string(home.join("supervisor.toml")).ok())
        .unwrap_or_default();
    parse_base_url(&config)
}

fn parse_base_url(config: &str) -> Option<Url> {
    let config: toml::Table = config.parse().unwrap_or_default();
    let section = config.get("supervisor").and_then(toml::Value::as_table);
    let port = section
        .and_then(|section| section.get("port")?.as_integer())
        .and_then(|port| u16::try_from(port).ok())
        .filter(|port| *port > 0)
        .unwrap_or(DEFAULT_PORT);
    let bind = section
        .and_then(|section| section.get("bind")?.as_str())
        .unwrap_or("");
    let host = match bind {
        "" | "0.0.0.0" => "127.0.0.1".into(),
        "::" | "[::]" => "[::1]".into(),
        bind if bind.contains(':') && !bind.starts_with('[') => format!("[{bind}]"),
        bind => bind.to_owned(),
    };
    Url::parse(&format!("http://{host}:{port}/")).ok()
}

/// Accepts only an answer that looks like the Gas City supervisor.
pub(crate) fn parse_health(value: &Value) -> Option<Option<String>> {
    (value.get("status")?.is_string() && value.get("cities_total").is_some()).then(|| {
        value
            .get("version")
            .and_then(Value::as_str)
            .map(str::to_owned)
    })
}

pub(crate) fn parse_cities(value: &Value) -> Vec<ApiCity> {
    value
        .get("items")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|city| {
            Some(ApiCity {
                name: city.get("name")?.as_str()?.to_owned(),
                path: city.get("path")?.as_str()?.to_owned(),
                running: city.get("running").and_then(Value::as_bool) == Some(true),
                error: city
                    .get("error")
                    .and_then(Value::as_str)
                    .filter(|error| !error.is_empty())
                    .map(str::to_owned),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn address_follows_supervisor_settings() {
        let url = |config: &str| parse_base_url(config).unwrap().to_string();
        assert_eq!(url(""), "http://127.0.0.1:8372/");
        assert_eq!(url("[supervisor]\nport = 18372"), "http://127.0.0.1:18372/");
        assert_eq!(
            url("[supervisor]\nbind = '0.0.0.0'\nport = 0"),
            "http://127.0.0.1:8372/"
        );
        assert_eq!(url("[supervisor]\nbind = '::1'"), "http://[::1]:8372/");
        assert_eq!(url("not toml ["), "http://127.0.0.1:8372/");
    }

    #[test]
    fn another_service_on_the_port_is_not_mistaken_for_the_supervisor() {
        let health = include_str!("../../tests/fixtures/gascity/api/health.json");
        let version = parse_health(&serde_json::from_str(health).unwrap()).unwrap();
        assert_eq!(version.as_deref(), Some("1.5.3"));
        assert!(parse_health(&serde_json::json!({"status":"ok"})).is_none());
    }
}

//! Client for the Gas City supervisor's HTTP API.
use super::host::LocalTools;
use reqwest::{Method, Request, Url};
use serde_json::Value;
use std::time::Duration;

const DEFAULT_PORT: u16 = 8372;
const TIMEOUT: Duration = Duration::from_secs(12);
/// For the one answer that asks every store about every order. It took 12
/// seconds on a busy computer, and nothing waits for it.
const ORDER_CHECK_TIMEOUT: Duration = Duration::from_secs(45);
/// Changes write to several stores. The slowest recorded ones took 15 seconds, and giving
/// up earlier would leave open whether the change arrived.
const CHANGE_TIMEOUT: Duration = Duration::from_secs(45);
const MAX_RESPONSE: usize = 16 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ApiCity {
    pub name: String,
    pub path: String,
    pub running: bool,
    pub error: Option<String>,
}

/// `status` is missing when no complete answer came back.
#[derive(Debug)]
pub(crate) struct ApiError {
    pub status: Option<u16>,
    pub message: String,
}

impl From<String> for ApiError {
    fn from(message: String) -> Self {
        Self {
            status: None,
            message,
        }
    }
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
        let what = path.last().copied().unwrap_or("supervisor");
        self.send(what, self.request(Method::GET, path, query, None)?)
            .await
            .map_err(|error| error.message)
    }

    /// Reuse supervisor URL escaping, proxy and redirect policy. A stream
    /// outlives the normal JSON timeout, but its headers must arrive promptly.
    pub(super) async fn stream(&self, path: &[&str]) -> Result<reqwest::Response, String> {
        let mut request = self.request(Method::GET, path, &[], None)?;
        *request.timeout_mut() = Some(Duration::from_secs(610));
        request.headers_mut().insert(
            reqwest::header::ACCEPT,
            reqwest::header::HeaderValue::from_static("text/event-stream"),
        );
        let response = tokio::time::timeout(TIMEOUT, self.client.execute(request))
            .await
            .map_err(|_| "The event stream took too long to open")?
            .map_err(|_| "The event stream could not be opened")?;
        let mime = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.split(';').next());
        if !response.status().is_success() || mime != Some("text/event-stream") {
            return Err("The supervisor does not support this event stream".into());
        }
        Ok(response)
    }

    /// One change to a city. Never repeated on its own: after a timeout nobody knows whether
    /// it arrived, and the message says so.
    pub(crate) async fn post(
        &self,
        city: &str,
        path: &[&str],
        query: &[(&str, &str)],
        body: Option<&Value>,
    ) -> Result<Value, ApiError> {
        self.change(Method::POST, city, path, query, body).await
    }

    /// The formula endpoints accept raw TOML. A save validates it before writing.
    async fn send_formula_source(
        &self,
        method: Method,
        path: &[&str],
        source: String,
    ) -> Result<Value, ApiError> {
        let mut request = self
            .request(method, path, &[], None)
            .map_err(ApiError::from)?;
        request.headers_mut().insert(
            reqwest::header::CONTENT_TYPE,
            reqwest::header::HeaderValue::from_static("application/toml"),
        );
        *request.body_mut() = Some(source.into());
        self.send("formula", request).await
    }

    pub(super) async fn save_formula_source(
        &self,
        city: &str,
        name: &str,
        source: String,
    ) -> Result<(), String> {
        let path = ["v0", "city", city, "formulas", name];
        let reply = self
            .send_formula_source(Method::PUT, &path, source)
            .await
            .map_err(|error| {
                if error.status.is_none() {
                    format!(
                        "{}. Check the current formula before retrying.",
                        error.message
                    )
                } else {
                    error.message
                }
            })?;
        if reply.get("status").and_then(Value::as_str) != Some("saved") {
            return Err("The supervisor did not confirm the save. Check the current formula before retrying.".into());
        }
        Ok(())
    }

    /// Checks a formula without writing it.
    pub(super) async fn validate_formula_source(
        &self,
        city: &str,
        name: &str,
        source: String,
    ) -> Result<Value, String> {
        let path = ["v0", "city", city, "formulas", name, "validate"];
        let reply = self.send_formula_source(Method::POST, &path, source);
        reply.await.map_err(|error| error.message)
    }

    /// Changes a setting of the city itself.
    pub(crate) async fn patch(&self, city: &str, body: &Value) -> Result<Value, ApiError> {
        self.change(Method::PATCH, city, &[], &[], Some(body)).await
    }

    pub(super) async fn change(
        &self,
        method: Method,
        city: &str,
        path: &[&str],
        query: &[(&str, &str)],
        body: Option<&Value>,
    ) -> Result<Value, ApiError> {
        let mut full = vec!["v0", "city", city];
        full.extend(path);
        let request = self
            .request(method, &full, query, body)
            .map_err(ApiError::from)?;
        let what = path.last().copied().unwrap_or(city);
        self.send(what, request).await.map_err(|mut error| {
            if error.status.is_none() {
                error
                    .message
                    .push_str(". It may have arrived all the same, so check before you try again.");
            }
            error
        })
    }

    pub(super) fn request(
        &self,
        method: Method,
        path: &[&str],
        query: &[(&str, &str)],
        body: Option<&Value>,
    ) -> Result<Request, String> {
        let mut url = self.base.clone();
        url.path_segments_mut()
            .map_err(|()| "Invalid supervisor address")?
            .clear()
            .extend(path);
        if !query.is_empty() {
            url.query_pairs_mut().extend_pairs(query);
        }
        let changes = method != Method::GET;
        let mut request = self.client.request(method, url);
        if changes {
            // The supervisor answers 403 to a change without this header.
            request = request
                .header("X-GC-Request", "beadspec")
                .timeout(CHANGE_TIMEOUT);
        }
        if path.ends_with(&["orders", "check"]) {
            request = request.timeout(ORDER_CHECK_TIMEOUT);
        }
        if let Some(body) = body {
            request = request.json(body);
        }
        request
            .build()
            .map_err(|error| format!("Invalid supervisor request: {error}"))
    }

    /// Sends a request and reads the answer or the reason in its Problem Details.
    pub(super) async fn send(&self, what: &str, request: Request) -> Result<Value, ApiError> {
        let mut response = self.client.execute(request).await.map_err(|error| {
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
                return Err(format!("{what}: the answer was too large").into());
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
            return Err(ApiError {
                status: Some(status.as_u16()),
                message: format!("{what}: {reason} ({status})"),
            });
        }
        value.ok_or_else(|| format!("{what}: the answer was not JSON").into())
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
        .timeout(TIMEOUT)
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

pub(crate) fn parse_base_url(config: &str) -> Option<Url> {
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
    fn only_changes_carry_the_header_that_allows_them() {
        let api = Api::new(client(), parse_base_url("").unwrap());
        let body = serde_json::json!({ "body": "hi" });
        let path = ["v0", "city", "my city", "mail"];
        let change = api.request(Method::POST, &path, &[], Some(&body)).unwrap();
        assert_eq!(change.url().path(), "/v0/city/my%20city/mail");
        assert_eq!(change.headers()["X-GC-Request"], "beadspec");
        assert_eq!(change.headers()["content-type"], "application/json");
        assert_eq!(change.timeout(), Some(&CHANGE_TIMEOUT));
        let read = api
            .request(Method::GET, &path, &[("limit", "5")], None)
            .unwrap();
        assert_eq!(read.url().query(), Some("limit=5"));
        assert!(!read.headers().contains_key("X-GC-Request"));
    }

    #[tokio::test]
    async fn stream_escapes_the_session_and_rejects_non_sse_answers() {
        use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
        let server = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = Url::parse(&format!("http://{}/", server.local_addr().unwrap())).unwrap();
        let api = Api::new(client(), base);
        let replies = tokio::spawn(async move {
            for mime in ["application/json", "text/event-stream; charset=utf-8"] {
                let (stream, _) = server.accept().await.unwrap();
                let mut reader = BufReader::new(stream);
                let mut line = String::new();
                reader.read_line(&mut line).await.unwrap();
                assert_eq!(line, "GET /v0/city/demo/session/a%2Fb/stream HTTP/1.1\r\n");
                loop {
                    line.clear();
                    assert!(reader.read_line(&mut line).await.unwrap() > 0);
                    if line == "\r\n" {
                        break;
                    }
                }
                let answer = format!("HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nConnection: close\r\n\r\ndata: {{}}\n\n");
                reader.get_mut().write_all(answer.as_bytes()).await.unwrap();
            }
        });
        let path = &["v0", "city", "demo", "session", "a/b", "stream"];
        assert!(api.stream(path).await.is_err());
        let response = api.stream(path).await.unwrap();
        assert_eq!(response.text().await.unwrap(), "data: {}\n\n");
        replies.await.unwrap();
    }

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

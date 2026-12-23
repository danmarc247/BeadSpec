//! Latest release version lookup via GitHub Releases API and npm registry.
//!
//! Uses a short timeout and degrades gracefully when offline or rate-limited —
//! never failing the surrounding `inspect_tools` report.

use std::collections::HashMap;
use std::time::Duration;

use super::version::parse_version;
use super::ToolId;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(5);
const USER_AGENT: &str = concat!("BeadSpec/", env!("CARGO_PKG_VERSION"));

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LatestLookup {
    Version(String),
    Unavailable(String),
}

pub type LatestMap = HashMap<ToolId, LatestLookup>;

#[derive(Debug, Clone)]
pub struct LatestEndpoints {
    pub bd_github: String,
    pub openspec_npm: String,
    pub gc_github: String,
    pub gitnexus_npm: String,
}

impl Default for LatestEndpoints {
    fn default() -> Self {
        Self {
            bd_github: "https://api.github.com/repos/gastownhall/beads/releases/latest".into(),
            openspec_npm: "https://registry.npmjs.org/@fission-ai/openspec/latest".into(),
            gc_github: "https://api.github.com/repos/gastownhall/gascity/releases/latest".into(),
            gitnexus_npm: "https://registry.npmjs.org/gitnexus/latest".into(),
        }
    }
}

pub async fn fetch_latest_versions() -> LatestMap {
    fetch_latest_from_endpoints(&LatestEndpoints::default()).await
}

pub async fn fetch_latest_from_endpoints(endpoints: &LatestEndpoints) -> LatestMap {
    let client = match reqwest::Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(REQUEST_TIMEOUT)
        .user_agent(USER_AGENT)
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            let reason = format!("HTTP client unavailable: {e}");
            return ToolId::ALL
                .into_iter()
                .map(|id| (id, LatestLookup::Unavailable(reason.clone())))
                .collect();
        }
    };

    let (bd, openspec, gc, gitnexus) = tokio::join!(
        fetch_json_version(&client, &endpoints.bd_github, "tag_name"),
        fetch_json_version(&client, &endpoints.openspec_npm, "version"),
        fetch_json_version(&client, &endpoints.gc_github, "tag_name"),
        fetch_json_version(&client, &endpoints.gitnexus_npm, "version"),
    );

    HashMap::from([
        (ToolId::Bd, bd),
        (ToolId::Openspec, openspec),
        (ToolId::Gc, gc),
        (ToolId::Gitnexus, gitnexus),
    ])
}

async fn fetch_json_version(client: &reqwest::Client, url: &str, field: &str) -> LatestLookup {
    let response = match client
        .get(url)
        .header(reqwest::header::ACCEPT, "application/json")
        .send()
        .await
    {
        Ok(resp) => resp,
        Err(err) => {
            let msg = if err.is_timeout() {
                "The download site did not answer in time".to_string()
            } else {
                "No connection to the download site".to_string()
            };
            return LatestLookup::Unavailable(msg);
        }
    };

    let status = response.status();
    if status == reqwest::StatusCode::FORBIDDEN || status == reqwest::StatusCode::TOO_MANY_REQUESTS
    {
        return LatestLookup::Unavailable(
            "GitHub allows no more checks for now. Try again in an hour".into(),
        );
    }
    if !status.is_success() {
        return LatestLookup::Unavailable(format!(
            "Release check returned HTTP {}",
            status.as_u16()
        ));
    }

    let body = match response.json::<serde_json::Value>().await {
        Ok(val) => val,
        Err(_) => return LatestLookup::Unavailable("Invalid release metadata response".into()),
    };

    let Some(raw) = body.get(field).and_then(|v| v.as_str()) else {
        return LatestLookup::Unavailable(format!("Missing '{field}' in release metadata"));
    };

    match parse_version(raw) {
        Some(ver) => LatestLookup::Version(ver.to_string()),
        None => LatestLookup::Unavailable("The newest version number could not be read".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn spawn_mock_server(responses: Vec<(String, String)>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let count = responses.len();
        tokio::spawn(async move {
            for _ in 0..count {
                let Ok((mut stream, _)) = listener.accept().await else {
                    break;
                };
                let responses = responses.clone();
                tokio::spawn(async move {
                    let mut buf = [0u8; 1024];
                    let n = stream.read(&mut buf).await.unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]);
                    let path = req
                        .lines()
                        .next()
                        .and_then(|line| line.split_whitespace().nth(1))
                        .unwrap_or("/");
                    let body = responses
                        .iter()
                        .find(|(p, _)| p == path)
                        .map(|(_, b)| b.as_str())
                        .unwrap_or(r#"{"error":"not found"}"#);
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    let _ = stream.write_all(resp.as_bytes()).await;
                });
            }
        });
        format!("http://{addr}")
    }

    #[tokio::test]
    async fn fetches_versions_from_github_and_npm_payloads() {
        let base = spawn_mock_server(vec![
            ("/bd".into(), r#"{"tag_name":"v1.4.2"}"#.into()),
            ("/openspec".into(), r#"{"version":"0.14.1"}"#.into()),
            ("/gc".into(), r#"{"tag_name":"v1.5.3"}"#.into()),
            ("/gitnexus".into(), r#"{"version":"0.4.0"}"#.into()),
        ])
        .await;

        let endpoints = LatestEndpoints {
            bd_github: format!("{base}/bd"),
            openspec_npm: format!("{base}/openspec"),
            gc_github: format!("{base}/gc"),
            gitnexus_npm: format!("{base}/gitnexus"),
        };

        let results = fetch_latest_from_endpoints(&endpoints).await;
        assert_eq!(
            results.get(&ToolId::Bd),
            Some(&LatestLookup::Version("1.4.2".into()))
        );
        assert_eq!(
            results.get(&ToolId::Openspec),
            Some(&LatestLookup::Version("0.14.1".into()))
        );
        assert_eq!(
            results.get(&ToolId::Gc),
            Some(&LatestLookup::Version("1.5.3".into()))
        );
        assert_eq!(
            results.get(&ToolId::Gitnexus),
            Some(&LatestLookup::Version("0.4.0".into()))
        );
    }

    #[tokio::test]
    async fn offline_or_unreachable_endpoints_degrade_gracefully() {
        // Bind and immediately drop a listener to guarantee a closed loopback port.
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        drop(listener);

        let closed = format!("http://127.0.0.1:{port}/offline");
        let endpoints = LatestEndpoints {
            bd_github: closed.clone(),
            openspec_npm: closed.clone(),
            gc_github: closed.clone(),
            gitnexus_npm: closed,
        };

        let results = fetch_latest_from_endpoints(&endpoints).await;
        assert_eq!(results.len(), 4);
        for id in ToolId::ALL {
            assert!(
                matches!(results.get(&id), Some(LatestLookup::Unavailable(_))),
                "expected Unavailable for {id:?}, got {:?}",
                results.get(&id)
            );
        }
    }
}

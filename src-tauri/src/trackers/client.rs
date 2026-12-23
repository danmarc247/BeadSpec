//! Requests that only read, to one host, with limits on time and size.
use super::connection::Place;
use super::{Token, TrackerError, TrackerErrorKind, TrackerKind};
use reqwest::header::{HeaderMap, HeaderValue};
use reqwest::{Response, StatusCode, Url};
use serde_json::Value;
use std::error::Error;
use std::time::Duration;
use tokio::time::Instant;

#[derive(Debug, Clone)]
pub struct Limits {
    /// For one request.
    pub request_time: Duration,
    /// For the whole reading.
    pub total_time: Duration,
    /// Longest pause that a tracker may ask for. After a longer one the user has to decide.
    pub longest_wait: Duration,
    pub max_answer_bytes: usize,
    pub max_issues: usize,
    pub max_pages: usize,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            request_time: Duration::from_secs(20),
            total_time: Duration::from_secs(180),
            longest_wait: Duration::from_secs(10),
            max_answer_bytes: 16 * 1024 * 1024,
            max_issues: 10_000,
            // More than for the issues alone: GitHub lists pull requests as well.
            max_pages: 300,
        }
    }
}

/// Pauses for a rate limit in one reading.
const MAX_WAITS: u32 = 3;
const USER_AGENT: &str = "BeadSpec";

pub(super) struct Answer {
    pub body: Value,
    pub headers: HeaderMap,
}

pub(super) struct Client {
    http: reqwest::Client,
    base: Url,
    kind: TrackerKind,
    limits: Limits,
    deadline: Instant,
    requests: u32,
    waits: u32,
}

impl Client {
    pub fn new(place: &Place, token: &Token, limits: &Limits) -> Result<Self, TrackerError> {
        let mut headers = HeaderMap::new();
        let (name, value) = authorization(place, token);
        let mut value = HeaderValue::from_str(&value)
            .map_err(|_| TrackerError::invalid("The token or email address is not valid."))?;
        value.set_sensitive(true);
        headers.insert(name, value);
        headers.insert("accept", HeaderValue::from_static("application/json"));
        let mut builder = reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .default_headers(headers)
            // A redirect could lead to another host, or turn into a sign-in page.
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(limits.request_time.min(Duration::from_secs(10)));
        if place.is_local() {
            builder = builder.no_proxy();
        }
        Ok(Self {
            http: builder.build().map_err(|_| {
                TrackerError::new(
                    TrackerErrorKind::Offline,
                    "BeadSpec could not start a connection.",
                )
            })?,
            base: place.base.clone(),
            kind: place.kind,
            limits: limits.clone(),
            deadline: Instant::now() + limits.total_time,
            requests: 0,
            waits: 0,
        })
    }

    pub fn requests(&self) -> u32 {
        self.requests
    }

    pub async fn get(
        &mut self,
        path: &[&str],
        query: &[(&str, &str)],
    ) -> Result<Answer, TrackerError> {
        let mut url = self.url(path);
        url.query_pairs_mut().extend_pairs(query);
        self.send(self.http.get(url)).await
    }

    /// GraphQL sends queries as POST. Takes only constants, so that nothing else than the
    /// queries in this module can be sent.
    pub async fn query(
        &mut self,
        query: &'static str,
        variables: Value,
    ) -> Result<Answer, TrackerError> {
        debug_assert!(query.trim_start().starts_with("query "));
        let url = self.url(&["graphql"]);
        let body = serde_json::json!({ "query": query, "variables": variables });
        let answer = self.send(self.http.post(url).json(&body)).await?;
        // GraphQL can send a part of the data together with errors.
        match answer.body["errors"].as_array() {
            Some(errors) if !errors.is_empty() => {
                Err(self.unexpected("it reports errors for this query"))
            }
            _ => Ok(answer),
        }
    }

    /// Each part becomes one segment, whatever characters it has.
    fn url(&self, path: &[&str]) -> Url {
        let mut url = self.base.clone();
        if let Ok(mut segments) = url.path_segments_mut() {
            segments.pop_if_empty().extend(path);
        }
        url
    }

    async fn send(&mut self, request: reqwest::RequestBuilder) -> Result<Answer, TrackerError> {
        loop {
            let left = self.deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Err(self.timed_out());
            }
            let attempt = request.try_clone().expect("the body is in memory");
            self.requests += 1;
            let reply = async {
                let response = attempt
                    .send()
                    .await
                    .map_err(|error| self.no_answer(&error))?;
                self.read(response).await
            };
            let (status, headers, body) =
                match tokio::time::timeout(self.limits.request_time.min(left), reply).await {
                    Ok(reply) => reply?,
                    Err(_) => return Err(self.timed_out()),
                };
            let body: Option<Value> = serde_json::from_slice(&body).ok();
            let code = body
                .as_ref()
                .and_then(|body| body["errors"][0]["extensions"]["code"].as_str());

            if is_rate_limit(status, &headers, code) {
                let wait = pause(&headers);
                let left = self.deadline.saturating_duration_since(Instant::now());
                if let Some(wait) = wait.filter(|wait| {
                    self.waits < MAX_WAITS && *wait <= self.limits.longest_wait && *wait < left
                }) {
                    self.waits += 1;
                    tokio::time::sleep(wait).await;
                    continue;
                }
                return Err(self.rate_limited(status, wait));
            }
            if matches!(code, Some("AUTHENTICATION_ERROR"))
                || (self.kind == TrackerKind::Jira && is_jira_guest(&headers))
            {
                return Err(self.refused(StatusCode::UNAUTHORIZED));
            }
            if status == StatusCode::FORBIDDEN && headers.contains_key("x-github-sso") {
                return Err(TrackerError::new(
                    TrackerErrorKind::NoAccess,
                    "This organization uses single sign-on. Authorize the token for it on GitHub.",
                )
                .with_detail(format!("{} answered with status 403.", self.host())));
            }
            if !status.is_success() {
                return Err(self.refused(status));
            }
            return match body {
                Some(body) => Ok(Answer { body, headers }),
                None => Err(self.unexpected("the answer is not JSON")),
            };
        }
    }

    async fn read(
        &self,
        mut response: Response,
    ) -> Result<(StatusCode, HeaderMap, Vec<u8>), TrackerError> {
        let limit = self.limits.max_answer_bytes;
        let too_large = || {
            TrackerError::new(
                TrackerErrorKind::TooLarge,
                format!("The answer of {} is too large to read.", self.host()),
            )
        };
        let (status, headers) = (response.status(), response.headers().clone());
        if response
            .content_length()
            .is_some_and(|length| length > limit as u64)
        {
            return Err(too_large());
        }
        let mut body = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|error| self.no_answer(&error))?
        {
            if body.len() + chunk.len() > limit {
                return Err(too_large());
            }
            body.extend_from_slice(&chunk);
        }
        Ok((status, headers, body))
    }

    fn host(&self) -> &str {
        self.base.host_str().unwrap_or_default()
    }

    /// The error itself can hold the address of a proxy with its password, so it is not shown.
    fn no_answer(&self, error: &reqwest::Error) -> TrackerError {
        if error.is_timeout() {
            return self.timed_out();
        }
        let host = self.host();
        if let Some(reason) = refused_certificate(error) {
            return TrackerError::new(
                TrackerErrorKind::Certificate,
                format!("The certificate of {host} is not accepted. {reason}"),
            );
        }
        if proxy_wants_sign_in(error) {
            return TrackerError::new(
                TrackerErrorKind::Offline,
                format!("The proxy of your network asks for a sign-in, so {host} was not reached."),
            );
        }
        TrackerError::new(
            TrackerErrorKind::Offline,
            format!(
                "{host} cannot be reached. Check the internet connection, VPN, proxy and address."
            ),
        )
    }

    fn timed_out(&self) -> TrackerError {
        TrackerError::new(
            TrackerErrorKind::TimedOut,
            format!("{} did not answer in time.", self.host()),
        )
    }

    fn rate_limited(&self, status: StatusCode, wait: Option<Duration>) -> TrackerError {
        let mut error = TrackerError::new(
            TrackerErrorKind::RateLimited,
            format!("{} allows no more requests for now.", self.kind.name()),
        )
        .with_detail(format!(
            "{} answered with status {}.",
            self.host(),
            status.as_u16()
        ));
        error.retry_after_seconds = wait.map(|wait| wait.as_secs().min(u32::MAX.into()) as u32);
        error
    }

    pub fn unexpected(&self, what: &str) -> TrackerError {
        TrackerError::new(
            TrackerErrorKind::Unexpected,
            format!(
                "The answer does not look like {}. A proxy or sign-in page may be in between, or the address is wrong.",
                self.kind.name()
            ),
        )
        .with_detail(format!("{}: {what}.", self.host()))
    }

    pub fn not_found(&self) -> TrackerError {
        TrackerError::new(
            TrackerErrorKind::NotFound,
            format!(
                "{} does not find this project. Check its name, and that the token may read it.",
                self.kind.name()
            ),
        )
    }

    fn refused(&self, status: StatusCode) -> TrackerError {
        let name = self.kind.name();
        let new = TrackerError::new;
        let error = match status.as_u16() {
            300..=399 => new(
                TrackerErrorKind::NotFound,
                format!(
                    "{name} sends BeadSpec to another address, which it does not follow. Check the address and the name of the project. A sign-in page of your company in front of the server has the same effect."
                ),
            ),
            401 => new(
                TrackerErrorKind::WrongToken,
                format!("{name} does not accept the token. It may be wrong or expired."),
            ),
            403 => new(
                TrackerErrorKind::NoAccess,
                format!("The token may not read the issues of this project in {name}."),
            ),
            404 | 410 => self.not_found(),
            // Jira answers a search in an unknown project this way.
            400 if self.kind == TrackerKind::Jira => self.not_found(),
            500..=599 => new(
                TrackerErrorKind::Unavailable,
                format!("{name} has a problem at the moment. Try again later."),
            ),
            _ => return self.unexpected(&format!("status {}", status.as_u16())),
        };
        error.with_detail(format!(
            "{} answered with status {}.",
            self.host(),
            status.as_u16()
        ))
    }
}

/// The errors below `error`, from the outside in. An I/O error hides the one that it holds.
fn causes(error: &reqwest::Error) -> impl Iterator<Item = &(dyn Error + 'static)> {
    std::iter::successors(error.source(), |&cause| {
        match cause.downcast_ref::<std::io::Error>() {
            Some(io) => io.get_ref().map(|inner| inner as &(dyn Error + 'static)),
            None => cause.source(),
        }
    })
}

/// Why the certificate was refused, if that was the problem.
fn refused_certificate(error: &reqwest::Error) -> Option<&'static str> {
    use rustls::{CertificateError as Reason, Error::InvalidCertificate};
    causes(error).find_map(|cause| match cause.downcast_ref::<rustls::Error>()? {
        InvalidCertificate(Reason::Expired | Reason::ExpiredContext { .. }) => {
            Some("It has expired, or the clock of this computer is wrong.")
        }
        InvalidCertificate(Reason::NotValidForName | Reason::NotValidForNameContext { .. }) => {
            Some("It belongs to another host name.")
        }
        InvalidCertificate(_) => Some("This computer does not trust the authority that issued it."),
        _ => None,
    })
}

fn proxy_wants_sign_in(error: &reqwest::Error) -> bool {
    // The type of this error is not public.
    causes(error).any(|cause| cause.to_string() == "proxy authorization required")
}

fn authorization(place: &Place, token: &Token) -> (&'static str, String) {
    let token = token.reveal();
    match (place.kind, &place.account) {
        // Personal keys are sent as they are, OAuth tokens with "Bearer".
        (TrackerKind::Linear, _) if token.starts_with("lin_oauth_") => {
            ("authorization", format!("Bearer {token}"))
        }
        (TrackerKind::Linear, _) => ("authorization", token.to_owned()),
        (TrackerKind::Jira, Some(account)) => (
            "authorization",
            format!("Basic {}", base64(format!("{account}:{token}").as_bytes())),
        ),
        (TrackerKind::Gitlab, _) => ("private-token", token.to_owned()),
        _ => ("authorization", format!("Bearer {token}")),
    }
}

fn base64(bytes: &[u8]) -> String {
    const LETTERS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut text = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for group in bytes.chunks(3) {
        let bits = group.iter().enumerate().fold(0u32, |bits, (i, byte)| {
            bits | u32::from(*byte) << (16 - 8 * i)
        });
        for i in 0..4 {
            if i <= group.len() {
                text.push(char::from(LETTERS[(bits >> (18 - 6 * i) & 63) as usize]));
            } else {
                text.push('=');
            }
        }
    }
    text
}

fn number(headers: &HeaderMap, name: &str) -> Option<u64> {
    headers.get(name)?.to_str().ok()?.trim().parse().ok()
}

fn is_rate_limit(status: StatusCode, headers: &HeaderMap, code: Option<&str>) -> bool {
    status == StatusCode::TOO_MANY_REQUESTS
        || code == Some("RATELIMITED")
        // GitHub also uses 403, which otherwise means that access is denied.
        || (status == StatusCode::FORBIDDEN
            && (headers.contains_key("retry-after")
                || number(headers, "x-ratelimit-remaining") == Some(0)))
}

/// Jira can answer a refused token as if nobody had signed in, with a list of no issues.
fn is_jira_guest(headers: &HeaderMap) -> bool {
    headers
        .get_all("x-seraph-loginreason")
        .iter()
        .any(|reason| {
            matches!(
                reason.as_bytes(),
                b"AUTHENTICATED_FAILED" | b"AUTHENTICATION_DENIED"
            )
        })
}

/// How long the tracker wants us to wait.
fn pause(headers: &HeaderMap) -> Option<Duration> {
    if let Some(seconds) = number(headers, "retry-after") {
        return Some(Duration::from_secs(seconds));
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?
        .as_secs();
    let reset = number(headers, "x-ratelimit-reset")
        .or_else(|| number(headers, "ratelimit-reset"))
        // Linear counts in milliseconds.
        .or_else(|| number(headers, "x-ratelimit-requests-reset").map(|time| time / 1000))?;
    Some(Duration::from_secs(reset.saturating_sub(now).max(1)))
}

#[cfg(test)]
#[test]
fn encodes_base64() {
    for (text, encoded) in [
        ("", ""),
        ("f", "Zg=="),
        ("fo", "Zm8="),
        ("foo", "Zm9v"),
        ("a:b?~\u{ff}", "YTpiP37Dvw=="),
    ] {
        assert_eq!(base64(text.as_bytes()), encoded);
    }
}

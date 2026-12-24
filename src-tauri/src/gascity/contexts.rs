//! Cities on other computers, reached with the settings of `gc`. Running a saved helper
//! requires a separate confirmed command.
mod auth;
use super::{api::Api, number, GasCity, MAX_ROWS};
use reqwest::{
    header::{HeaderMap, HOST},
    Method, Request, Url,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use specta::Type;
use std::{collections::HashSet, io::ErrorKind, net::IpAddr, time::Duration};
use tokio::io::AsyncReadExt;

const FILE_LIMIT: u64 = 512 * 1024;

#[derive(Debug, Serialize, Type)]
pub struct RemoteCityContext {
    key: String,
    name: String,
    city: String,
    /// `gc` uses this one in folders without a city.
    default: bool,
    origin: Option<String>,
    /// The setting that BeadSpec+ cannot follow, with the reason.
    blocked: Option<String>,
    /// The certificate of the city is not checked.
    insecure: bool,
    read_only: bool,
    /// The program that gives access, without its arguments.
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
    default: String,
    #[serde(default)]
    context: Vec<Saved>,
}

/// All settings of Gas City 1.5. An empty value counts as missing, as in `gc`.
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
    credential_audience: String,
    #[serde(default)]
    credential_required_scopes: Vec<String>,
    #[serde(default)]
    credential_org: String,
    #[serde(default)]
    ca_file: String,
    #[serde(default)]
    tls_server_name: String,
    #[serde(default)]
    insecure_skip_verify: bool,
    #[serde(default)]
    timeout: String,
    // A setting of a newer gc can change how the city is reached.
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

fn is_loopback(url: &Url) -> bool {
    let host = url.host_str().unwrap_or_default();
    host == "localhost" || address(host).is_some_and(|address| address.is_loopback())
}

fn address(host: &str) -> Option<IpAddr> {
    host.trim_matches(['[', ']']).parse().ok()
}

/// Whether a certificate can be issued for this host name.
fn is_host_name(name: &str) -> bool {
    let url = origin(&format!("https://{name}")).and_then(|origin| Url::parse(&origin).ok());
    url.is_some_and(|url| {
        url.port().is_none() && url.host_str().is_some_and(|host| address(host).is_none())
    })
}

/// HTTPS, or HTTP to this computer, for example through a tunnel.
fn origin(raw: &str) -> Option<String> {
    let url = Url::parse(raw).ok()?;
    let rest = match url.scheme() {
        "https" => raw.strip_prefix("https://")?,
        "http" if is_loopback(&url) => raw.strip_prefix("http://")?,
        _ => return None,
    };
    let authority = rest.strip_suffix('/').unwrap_or(rest);
    (!authority.is_empty()
        && !authority.contains(['/', '@', '?', '#', '\\'])
        && !authority
            .chars()
            .any(|c| c.is_whitespace() || c.is_control())
        && url.path() == "/")
        .then(|| url.origin().ascii_serialization())
}

/// A duration of Go such as `1m30s`. Zero and less mean that `gc` uses its own limit.
fn duration(raw: &str) -> Option<Duration> {
    let (is_negative, mut rest) = match raw.strip_prefix('-') {
        Some(rest) => (true, rest),
        None => (false, raw.strip_prefix('+').unwrap_or(raw)),
    };
    if rest == "0" {
        return Some(Duration::ZERO);
    }
    let mut seconds = 0.0;
    loop {
        let is_number = |c: char| c.is_ascii_digit() || c == '.';
        let unit = rest.find(|c| !is_number(c))?;
        let number: f64 = rest[..unit].parse().ok()?;
        rest = &rest[unit..];
        let next = rest.find(is_number).unwrap_or(rest.len());
        seconds += number
            * match &rest[..next] {
                "h" => 3600.0,
                "m" => 60.0,
                "s" => 1.0,
                "ms" => 1e-3,
                "us" | "µs" | "μs" => 1e-6,
                "ns" => 1e-9,
                _ => return None,
            };
        rest = &rest[next..];
        if rest.is_empty() {
            break;
        }
    }
    if is_negative {
        return Some(Duration::ZERO);
    }
    Duration::try_from_secs_f64(seconds).ok()
}

impl Saved {
    fn has_provider(&self) -> bool {
        !self.credential_audience.is_empty()
            || !self.credential_required_scopes.is_empty()
            || !self.credential_org.is_empty()
    }

    /// None leaves the limits of BeadSpec+ in place.
    fn time_limit(&self) -> Option<Duration> {
        duration(&self.timeout).filter(|limit| !limit.is_zero())
    }

    /// The first setting that cannot be followed. Names the setting and never its value.
    fn blocked(&self) -> Option<String> {
        let credential = !self.credential_command.is_empty();
        let grant = !self.grant_command.is_empty();
        let reason = if origin(&self.url).is_none() {
            "url: Use an HTTPS address without a path, user name or query. HTTP is only possible for this computer."
        } else if !self.timeout.is_empty() && duration(&self.timeout).is_none() {
            "timeout: Use a duration such as 120s or 2m."
        } else if !self.ca_file.is_empty()
            && (!std::path::Path::new(&self.ca_file).is_absolute()
                || self.ca_file.starts_with('\\')
                || self.ca_file.starts_with("//"))
        {
            "ca_file: Use an absolute path on this computer."
        } else if !self.tls_server_name.is_empty() && !is_host_name(&self.tls_server_name) {
            "tls_server_name: BeadSpec+ can only use a host name here, not an IP address."
        } else if self.has_provider() && credential {
            "credential_command: Gas City does not allow it together with credential_audience, credential_required_scopes or credential_org."
        } else if self.has_provider() && !auth::valid_request(self) {
            "credential_audience and credential_required_scopes: Both are needed, without spaces and without repeated scopes."
        } else if grant && (credential || self.has_provider()) {
            "grant_command: BeadSpec+ cannot use it together with a credential. Use gc for this city."
        } else if (credential && auth::program(&self.credential_command).is_none())
            || (grant && auth::program(&self.grant_command).is_none())
        {
            "credential_command or grant_command: Use the absolute path of an .exe file with simple arguments."
        } else {
            let name = self.other.keys().next()?;
            return Some(format!(
                "{name}: BeadSpec+ does not support this setting. Use gc for this city."
            ));
        };
        Some(reason.into())
    }

    fn helper(&self) -> Option<String> {
        if self.has_provider() {
            return auth::provider().ok()?.into_iter().next();
        }
        [&self.grant_command, &self.credential_command]
            .into_iter()
            .find(|command| !command.is_empty())
            .and_then(|command| auth::program(command))
    }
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
            let row = RemoteCityContext {
                key: hex_digest(format!("{}|{}", saved.name, revision)),
                default: saved.name == registry.default,
                name: saved.name.clone(),
                city,
                origin: origin(&saved.url),
                blocked: saved.blocked(),
                insecure: saved.insecure_skip_verify,
                read_only: !saved.grant_command.is_empty(),
                helper: saved.helper(),
            };
            Ok((row, saved))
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

    /// The context as it was shown, if it can be used.
    async fn saved_context(&self, key: &str) -> Result<(RemoteCityContext, Saved), String> {
        let (context, saved) = self
            .saved_contexts()
            .await?
            .into_iter()
            .find(|(row, _)| row.key == key)
            .ok_or("The saved context changed. Reload the context list.")?;
        match context.blocked {
            Some(reason) => Err(reason),
            None => Ok((context, saved)),
        }
    }

    async fn remote(&self, key: &str, write: bool) -> Result<Remote, String> {
        let (context, saved) = self.saved_context(key).await?;
        if write && context.read_only {
            return Err("Use gc for writes that require a signed grant".into());
        }
        if context.helper.is_some() && !context.read_only {
            return Err("Confirm the credential helper before connecting.".into());
        }
        Remote::connect(context.city, &saved, HeaderMap::new()).await
    }

    pub(crate) async fn read_remote(&self, key: &str) -> Result<RemoteCityStatus, String> {
        self.remote(key, false).await?.status().await
    }

    pub(crate) async fn pause_remote(&self, key: &str, paused: bool) -> Result<(), String> {
        let remote = self.remote(key, true).await?;
        if remote.status().await?.paused == paused {
            return Ok(());
        }
        remote.change(remote.pause_request(paused)?).await
    }
}

/// A city that is reached with the settings of its context.
struct Remote {
    api: Api,
    city: String,
    time_limit: Option<Duration>,
}

impl Remote {
    async fn connect(city: String, saved: &Saved, mut headers: HeaderMap) -> Result<Self, String> {
        const INVALID: &str = "The address of the context is not valid";
        let mut base = Url::parse(&origin(&saved.url).ok_or(INVALID)?).map_err(|_| INVALID)?;
        let mut builder = reqwest::Client::builder()
            .https_only(base.scheme() == "https")
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(12));
        if !saved.tls_server_name.is_empty() && base.scheme() == "https" {
            // The other name is only for the certificate. The connection and the Host header
            // keep the address, which HTTP/2 could not express.
            let host = base.host_str().ok_or(INVALID)?.to_owned();
            let port = base.port_or_known_default().ok_or(INVALID)?;
            let authority = base
                .port()
                .map_or(host.clone(), |port| format!("{host}:{port}"));
            headers.insert(HOST, authority.parse().map_err(|_| INVALID)?);
            let addresses: Vec<_> = tokio::net::lookup_host((host.trim_matches(['[', ']']), port))
                .await
                .map_err(|_| "Cannot find the address of the remote city")?
                .collect();
            base.set_host(Some(&saved.tls_server_name))
                .map_err(|_| INVALID)?;
            builder = builder
                .http1_only()
                .resolve_to_addrs(base.host_str().ok_or(INVALID)?, &addresses);
        }
        if !saved.ca_file.is_empty() {
            builder = builder.tls_certs_only(certificates(&saved.ca_file).await?);
        }
        let client = builder
            .danger_accept_invalid_certs(saved.insecure_skip_verify)
            .default_headers(headers)
            .build()
            .map_err(|_| "Cannot initialize HTTPS")?;
        Ok(Self {
            api: Api::new(client, base),
            city,
            time_limit: saved.time_limit(),
        })
    }

    fn request(
        &self,
        method: Method,
        path: &[&str],
        query: &[(&str, &str)],
        body: Option<&Value>,
    ) -> Result<Request, String> {
        let full = [&["v0", "city", self.city.as_str()], path].concat();
        let mut request = self.api.request(method, &full, query, body)?;
        if self.time_limit.is_some() {
            *request.timeout_mut() = self.time_limit;
        }
        Ok(request)
    }

    async fn status(&self) -> Result<RemoteCityStatus, String> {
        let request = self.request(Method::GET, &["status"], &[("lite", "true")], None)?;
        let body = self.api.send("status", request).await.map_err(|error| {
            match error.status {
                Some(401 | 403) => "The remote city refused access. Check the credentials of this context.",
                _ => "Cannot read the remote city. Check its address, its certificate and whether it runs.",
            }
        })?;
        status(&body, &self.city)
    }

    fn pause_request(&self, paused: bool) -> Result<Request, String> {
        self.request(Method::PATCH, &[], &[], Some(&json!({"suspended": paused})))
    }

    async fn change(&self, request: Request) -> Result<(), String> {
        let result = self.api.send("remote city", request).await.map_err(|_| {
            "Could not confirm the remote change. Check status before trying again."
        })?;
        if result["status"] != "ok" {
            return Err("Unexpected remote response. Check status before trying again.".into());
        }
        Ok(())
    }
}

async fn certificates(path: &str) -> Result<Vec<reqwest::Certificate>, String> {
    const INVALID: &str =
        "ca_file: Check the file. It must be a PEM certificate bundle of up to 1 MiB.";
    const LIMIT: u64 = 1024 * 1024;
    if !tokio::fs::metadata(path)
        .await
        .is_ok_and(|m| m.is_file() && m.len() <= LIMIT)
    {
        return Err(INVALID.into());
    }
    let mut pem = Vec::new();
    tokio::fs::File::open(path)
        .await
        .map_err(|_| INVALID)?
        .take(LIMIT + 1)
        .read_to_end(&mut pem)
        .await
        .map_err(|_| INVALID)?;
    if pem.len() as u64 > LIMIT {
        return Err(INVALID.into());
    }
    let certificates = reqwest::Certificate::from_pem_bundle(&pem).map_err(|_| INVALID)?;
    if certificates.is_empty() {
        return Err(INVALID.into());
    }
    Ok(certificates)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A folder that is absolute on this system.
    const OPT: &str = if cfg!(windows) { "C:/opt" } else { "/opt" };
    use crate::gascity::LocalTools;

    #[test]
    fn rejects_ambiguous_names_and_unverified_urls() {
        let saved = "[[context]]\nname='east'\nurl='https://city.example:443/'\n";
        let rows = parse_registry(saved).unwrap();
        assert_eq!(rows[0].0.city, "east");
        assert_eq!(rows[0].0.origin.as_deref(), Some("https://city.example"));
        assert!(parse_registry(&saved.repeat(2)).is_err());
        assert!(parse_registry(&saved.replace("east", "../east")).is_err());
        assert!(!rows[0].0.default);
        let chosen = parse_registry(&format!("default = 'east'\n{saved}")).unwrap();
        assert!(chosen[0].0.default);
        for url in [
            "http://city.test",
            "http://10.0.0.1:8372",
            "https://user:pass@city.test",
            "https://city.test/?secret",
            "https://city.test/path",
            "https://city.test#frag",
        ] {
            assert!(origin(url).is_none(), "{url}");
        }
        for url in [
            "http://localhost:8372",
            "http://127.0.0.2:1",
            "http://[::1]:8372/",
        ] {
            assert_eq!(origin(url).as_deref(), Some(url.trim_end_matches('/')));
        }
    }

    #[test]
    fn reads_durations_of_go() {
        for (raw, seconds) in [
            ("120s", 120.0),
            ("1m30s", 90.0),
            ("1.5h", 5400.0),
            (".5s", 0.5),
            ("250ms", 0.25),
            ("0", 0.0),
            ("-5s", 0.0),
        ] {
            assert_eq!(
                duration(raw).map(|d| d.as_secs_f64()),
                Some(seconds),
                "{raw}"
            );
        }
        for raw in ["", "120", "s", "1x", "1 s", "."] {
            assert!(duration(raw).is_none(), "{raw}");
        }
    }

    #[test]
    fn follows_every_setting_of_gc_and_names_one_that_it_cannot_follow() {
        let row = |settings: &str| {
            let text = format!("[[context]]\nname='east'\nurl='https://city.example'\n{settings}");
            parse_registry(&text).unwrap().remove(0).0
        };
        let provider = "credential_audience='city'\ncredential_required_scopes=['city:read']";
        for settings in [
            "timeout='120s'",
            "tls_server_name='inner.example'",
            &format!("ca_file='{OPT}/city.pem'"),
            "insecure_skip_verify=true",
            "credential_command=''",
            provider,
            &format!("{provider}\ncredential_org='harbor'"),
        ] {
            assert_eq!(row(settings).blocked, None, "{settings}");
        }
        assert!(row("insecure_skip_verify=true").insecure);
        assert!(row(provider).helper.is_some());
        for (settings, field) in [
            ("timeout='secret'", "timeout"),
            ("tls_server_name='10.0.0.1'", "tls_server_name"),
            ("tls_server_name='secret/name'", "tls_server_name"),
            ("ca_file='secret'", "ca_file"),
            ("credential_audience='secret'", "credential_audience"),
            ("credential_org='secret'", "credential_audience"),
            (
                &format!("{provider}\ncredential_command='{OPT}/secret'"),
                "credential_command",
            ),
            (
                &format!("grant_command='{OPT}/a.exe'\ncredential_command='{OPT}/b.exe'"),
                "grant_command",
            ),
            ("proxy_url='secret'", "proxy_url"),
        ] {
            let reason = row(settings).blocked.unwrap();
            assert!(reason.starts_with(field), "{reason}");
            assert!(!reason.contains("secret"), "{reason}");
        }
    }

    #[tokio::test]
    async fn never_runs_helpers_and_does_not_follow_retargeted_contexts() {
        let home = tempfile::tempdir().unwrap();
        let file = home.path().join("contexts.toml");
        let gas = city_home(home.path());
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
        let error = gas.remote(&private[0].key, false).await.err().unwrap();
        assert!(error.starts_with("ca_file"), "{error}");
        for field in ["proxy='secret'", "ca_file='secret'"] {
            std::fs::write(&file, format!("{saved}{field}")).unwrap();
            let rows = gas.remote_cities().await.unwrap();
            assert!(rows[0].blocked.is_some());
            assert!(!serde_json::to_string(&rows).unwrap().contains("secret"));
            assert!(gas.remote(&rows[0].key, false).await.is_err());
        }
        std::fs::write(
            &file,
            format!("{saved}credential_command='{OPT}/mint.exe secret'"),
        )
        .unwrap();
        let rows = gas.remote_cities().await.unwrap();
        assert_eq!(rows[0].helper.as_deref(), Some(&*format!("{OPT}/mint.exe")));
        assert!(!serde_json::to_string(&rows).unwrap().contains("secret"));
        assert!(gas.remote(&rows[0].key, false).await.is_err());
        std::fs::write(
            &file,
            format!("{saved}grant_command='{OPT}/sign.exe secret'"),
        )
        .unwrap();
        let rows = gas.remote_cities().await.unwrap();
        assert!(rows[0].read_only);
        assert!(gas.remote(&rows[0].key, true).await.is_err());
    }

    pub(super) fn city_home(home: &std::path::Path) -> GasCity {
        GasCity::new(LocalTools {
            gc_home: Some(home.to_path_buf()),
            gc: None,
        })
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

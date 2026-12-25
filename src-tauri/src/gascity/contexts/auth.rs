//! Gas City 1.5 clientauth and clientgrant exec contracts. Only local
//! contexts.toml can name the helper. No stdout or stderr via IPC.
use super::*;
use crate::process::HideConsole;
use crate::tool_privacy::WithoutStatistics;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use reqwest::header::{HeaderValue, AUTHORIZATION};
use std::{path::Path, process::Stdio};
use tokio::{io::AsyncWriteExt, process::Command};

const FAILURE: &str = "The saved helper failed. Check its configuration and try again.";
const PROVIDER: &str = "gascity.dev/credential-provider/v1";

/// The program at the start of a saved command. `gc` gives the whole command to a shell, so it
/// can start with anything; text that is not a program name can hold a secret and is not shown.
#[cfg(not(windows))]
pub(super) fn program(command: &str) -> Option<String> {
    let first = command.split_whitespace().next()?;
    let is_name = |c: char| c.is_alphanumeric() || "/._-+~".contains(c);
    Some(if first.chars().all(is_name) {
        first.to_owned()
    } else {
        "a shell command".to_owned()
    })
}

/// Windows has no `sh`, which `gc` needs for these commands. A program with simple arguments
/// can be started without one.
#[cfg(windows)]
pub(super) fn program(command: &str) -> Option<String> {
    let path = command.split_ascii_whitespace().next()?;
    (Path::new(path).is_absolute()
        && path.to_ascii_lowercase().ends_with(".exe")
        && !command
            .chars()
            .any(|c| c.is_control() || "$;`<>&|\"'*?[]~#%".contains(c)))
    .then(|| path.to_owned())
}

#[cfg(not(windows))]
fn shell(command: &str) -> Command {
    let mut process = Command::new("sh");
    process.args(["-c", command]);
    process
}

#[cfg(windows)]
fn shell(command: &str) -> Command {
    let mut words = command.split_ascii_whitespace();
    let mut process = Command::new(words.next().unwrap_or_default());
    process.args(words);
    process
}

/// Runs a helper and returns what it printed. Its messages are dropped, because they can
/// contain credentials.
async fn run(
    mut process: Command,
    input: &str,
    cwd: &Path,
    limit: Duration,
) -> Result<(String, bool), String> {
    let mut child = process
        .current_dir(cwd)
        .stdin(Stdio::piped())
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .kill_on_drop(true)
        .hide_console()
        .spawn()
        .map_err(|_| FAILURE)?;
    let mut stdin = child.stdin.take().ok_or(FAILURE)?;
    let stdout = child.stdout.take().ok_or(FAILURE)?;
    let mut output = String::new();
    let succeeded = tokio::time::timeout(limit, async {
        // A helper can end without reading.
        let _ = stdin.write_all(input.as_bytes()).await;
        drop(stdin);
        stdout
            .take(65537)
            .read_to_string(&mut output)
            .await
            .map_err(|_| FAILURE)?;
        if output.len() > 65536 {
            return Err(FAILURE);
        }
        Ok(child.wait().await.map_err(|_| FAILURE)?.success())
    })
    .await
    .map_err(|_| "The saved helper took too long. Check its configuration and try again.")??;
    Ok((output, succeeded))
}

/// A saved command gets its request in `variable`.
async fn command(
    command: &str,
    variable: &str,
    info: Value,
    cwd: &Path,
    limit: Duration,
) -> Result<String, String> {
    let mut process = shell(command);
    process.without_statistics();
    for (name, _) in std::env::vars_os() {
        let key = name.to_string_lossy().to_ascii_uppercase();
        if key.starts_with("GC_") && key.ends_with("_INFO") {
            process.env_remove(name);
        }
    }
    process.env(variable, info.to_string());
    match run(process, "", cwd, limit).await? {
        (output, true) => Ok(output),
        _ => Err(FAILURE.into()),
    }
}

/// The credential provider that `gc` uses, as program and arguments.
pub(super) fn provider() -> Result<Vec<String>, String> {
    const INVALID: &str = "GC_CREDENTIAL_PROVIDER must be a JSON list of a program and arguments.";
    let Some(raw) = std::env::var_os("GC_CREDENTIAL_PROVIDER") else {
        return Ok(vec!["gasworks".into(), "credential-provider".into()]);
    };
    let argv: Vec<String> =
        serde_json::from_str(raw.to_str().ok_or(INVALID)?).map_err(|_| INVALID)?;
    match argv.first() {
        Some(program) if !program.trim().is_empty() => Ok(argv),
        _ => Err(INVALID.into()),
    }
}

/// Whether the provider can be asked with these settings.
pub(super) fn valid_request(saved: &Saved) -> bool {
    let valid = |value: &String| {
        !value.is_empty()
            && value.len() <= 512
            && !value.chars().any(|c| c.is_whitespace() || c.is_control())
    };
    let scopes = &saved.credential_required_scopes;
    valid(&saved.credential_audience)
        && (saved.credential_org.is_empty() || valid(&saved.credential_org))
        && (1..=64).contains(&scopes.len())
        && scopes.iter().all(valid)
        && scopes.iter().collect::<HashSet<_>>().len() == scopes.len()
}

async fn provider_token(saved: &Saved, argv: &[String], cwd: &Path) -> Result<HeaderValue, String> {
    let (program, arguments) = argv.split_first().ok_or(FAILURE)?;
    let mut process = Command::new(program);
    // The provider gets as little of the environment as from gc.
    const KEPT: [&str; 23] = [
        "PATH",
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "NO_PROXY",
        "http_proxy",
        "https_proxy",
        "no_proxy",
        "SSL_CERT_FILE",
        "SSL_CERT_DIR",
        "GASWORKS_CONFIG_DIR",
        "GASWORKS_STS_URL",
        "GASWORKS_OIDC_ISSUER",
        "GASWORKS_CLIENT_ID",
        "HOME",
        "XDG_CONFIG_HOME",
        "USERPROFILE",
        "HOMEDRIVE",
        "HOMEPATH",
        "APPDATA",
        "SYSTEMROOT",
        "COMSPEC",
        "PATHEXT",
        "TEMP",
    ];
    process.args(arguments).env_clear();
    process.envs(
        KEPT.iter()
            .filter_map(|name| Some((name, std::env::var_os(name)?))),
    );
    let mut scopes = saved.credential_required_scopes.clone();
    scopes.sort();
    let request = json!({
        "version": PROVIDER, "audience": saved.credential_audience, "required_scopes": scopes,
        "org": saved.credential_org, "force_refresh": false, "interactive": false,
    });
    let limit = Duration::from_secs(10);
    let (output, succeeded) = run(process, &request.to_string(), cwd, limit)
        .await
        .map_err(|reason| format!("Credential provider {program}: {reason}"))?;
    let answer: Value = serde_json::from_str(&output).map_err(|_| INVALID)?;
    if answer["version"] == PROVIDER && answer["kind"] == "Error" {
        return Err(match answer["code"].as_str() {
            Some("interaction_required") => format!("Sign in with {program} in a terminal first."),
            Some("access_denied") => format!("{program} denied access to this city."),
            Some("temporarily_unavailable") => {
                format!("{program} is not available at the moment. Try again later.")
            }
            _ => format!("{program} refused the request of this context."),
        });
    }
    let mut granted: Vec<&str> = answer["scopes"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    granted.sort_unstable();
    if !succeeded
        || answer["version"] != PROVIDER
        || answer["kind"] != "Credential"
        || answer["authorization_scheme"] != "Bearer"
        || answer["audience"] != saved.credential_audience
        || granted != scopes
    {
        return Err(INVALID.into());
    }
    bearer(&answer["access_token"], &answer["expires_at"])
}

const INVALID: &str = "The helper returned an invalid or expired credential.";

fn bearer(credential: &Value, expiry: &Value) -> Result<HeaderValue, String> {
    let credential = credential.as_str().ok_or(INVALID)?;
    let expiry = chrono::DateTime::parse_from_rfc3339(expiry.as_str().ok_or(INVALID)?)
        .map_err(|_| INVALID)?;
    if expiry <= chrono::Utc::now()
        || credential.is_empty()
        || credential.chars().any(char::is_whitespace)
    {
        return Err(INVALID.into());
    }
    let mut value = HeaderValue::from_str(&format!("Bearer {credential}")).map_err(|_| INVALID)?;
    value.set_sensitive(true);
    Ok(value)
}

fn grant(output: &str) -> Result<HeaderValue, String> {
    let raw = output.trim();
    let (body, signature) = raw.split_once('.').ok_or(INVALID)?;
    if body.is_empty()
        || URL_SAFE_NO_PAD.decode(body).is_err()
        || URL_SAFE_NO_PAD
            .decode(signature)
            .map_err(|_| INVALID)?
            .len()
            != 64
    {
        return Err(INVALID.into());
    }
    let mut value = HeaderValue::from_str(raw).map_err(|_| INVALID)?;
    value.set_sensitive(true);
    Ok(value)
}

fn binding(city: &str, request: &reqwest::Request) -> Result<Value, String> {
    let body = request
        .body()
        .and_then(reqwest::Body::as_bytes)
        .ok_or("Missing city update")?;
    let hash = hex_digest(body);
    let path = request.url().path();
    let digest = hex_digest(format!("PATCH\n{path}\n{hash}"));
    Ok(
        json!({"version":"gascity.dev/city-write-grant/v1", "aud":"gc-city-write", "city":city,
        "method":"PATCH", "path":path, "canonical_query":"", "body_sha256": hash, "req_digest":digest}),
    )
}

impl GasCity {
    pub(crate) async fn access_remote(
        &self,
        key: &str,
        paused: Option<bool>,
    ) -> Result<Option<RemoteCityStatus>, String> {
        let (context, saved) = self.saved_context(key).await?;
        if context.helper.is_none() {
            return Err("Select a saved context with a helper.".into());
        }
        let cwd = self.tools.home().ok_or("Missing Gas City home")?;
        let mut headers = HeaderMap::new();
        if saved.has_provider() {
            let token = provider_token(&saved, &provider()?, &cwd).await?;
            headers.insert(AUTHORIZATION, token);
        } else if !saved.credential_command.is_empty() {
            let info = json!({"version":"gascity.dev/client-auth/v1","spec":{"server_url":saved.url,"city":context.city,"interactive":false}});
            let limit = Duration::from_secs(120);
            let output =
                command(&saved.credential_command, "GC_EXEC_INFO", info, &cwd, limit).await?;
            let answer: Value = serde_json::from_str(&output).map_err(|_| INVALID)?;
            let token = bearer(&answer["token"], &answer["expiration_timestamp"])?;
            headers.insert(AUTHORIZATION, token);
        }
        let remote = Remote::connect(context.city, &saved, headers).await?;
        let current = remote.status().await?;
        let Some(paused) = paused else {
            return Ok(Some(current));
        };
        if current.paused == paused {
            return Ok(None);
        }
        let mut request = remote.pause_request(paused)?;
        if !saved.grant_command.is_empty() {
            let info = binding(&remote.city, &request)?;
            let limit = Duration::from_secs(30);
            let output = command(&saved.grant_command, "GC_GRANT_INFO", info, &cwd, limit).await?;
            request
                .headers_mut()
                .insert("X-GC-City-Write", grant(&output)?);
        }
        remote.change(request).await.map(|()| None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_invalid_credentials_and_hides_secrets() {
        let expiry = json!("2099-01-01T00:00:00Z");
        let good = bearer(&json!("private"), &expiry).unwrap();
        assert_eq!(good, "Bearer private");
        assert!(good.is_sensitive());
        assert!(bearer(&json!("private"), &json!("2000-01-01T00:00:00Z")).is_err());
        assert!(bearer(&json!("bad token"), &expiry).is_err());
        assert!(bearer(&Value::Null, &expiry).is_err());
        assert!(grant("private").is_err());
        assert!(grant("e30.YQ").is_err());
        let signed = format!("e30.{}", URL_SAFE_NO_PAD.encode([1; 64]));
        assert!(grant(&signed).unwrap().is_sensitive());
    }

    #[test]
    fn binds_exact_patch_payload_and_city() {
        let request = reqwest::Client::new()
            .patch("https://city.example/v0/city/east")
            .json(&json!({"suspended":true}))
            .build()
            .unwrap();
        let info = binding("east", &request).unwrap();
        assert_eq!(info["city"], "east");
        assert_eq!(
            info["req_digest"],
            "8c07c3206e9dd9bed46fa951d315f810c90c3db81331aca9c279d4ffba62682f"
        );
    }

    #[cfg(unix)]
    #[test]
    fn only_the_program_is_shown_and_argument_changes_invalidate_confirmation() {
        let original = "[[context]]\nname='east'\nurl='https://city.example'\ncredential_command='/opt/mint --account private'";
        let contexts = parse_registry(original).unwrap();
        let row = &contexts[0].0;
        assert_eq!(row.helper.as_deref(), Some("/opt/mint"));
        assert!(row.blocked.is_none());
        assert!(!serde_json::to_string(row).unwrap().contains("private"));
        let changed = parse_registry(&original.replace("private", "another")).unwrap();
        assert_ne!(row.key, changed[0].0.key);
        for (saved, shown) in [
            ("mint --quiet", "mint"),
            ("~/bin/mint | tail -1", "~/bin/mint"),
            ("TOKEN=private mint", "a shell command"),
            ("$(cat private)", "a shell command"),
        ] {
            assert_eq!(program(saved).as_deref(), Some(shown));
        }
    }

    #[cfg(windows)]
    #[test]
    fn windows_starts_only_programs_without_a_shell() {
        assert!(program(r"C:\tools\mint.exe --quiet").is_some());
        for bad in ["mint", r"C:\tools\mint.cmd", r"C:\mint.exe | more"] {
            assert!(program(bad).is_none(), "{bad}");
        }
    }

    #[cfg(unix)]
    mod with_programs {
        use super::super::super::tests::city_home;
        use super::*;
        use crate::test_programs::write_program;
        use rcgen::{CertificateParams, KeyPair};
        use std::sync::{Arc, Mutex};
        use tokio::net::TcpListener;
        use tokio_rustls::rustls::{
            crypto::aws_lc_rs::default_provider, pki_types::PrivateKeyDer, ServerConfig,
        };

        const SECOND: Duration = Duration::from_secs(5);

        async fn answer(mut stream: impl AsyncReadExt + AsyncWriteExt + Unpin) -> String {
            let mut head = Vec::new();
            while !head.ends_with(b"\r\n\r\n") {
                match stream.read_u8().await {
                    Ok(byte) => head.push(byte),
                    Err(_) => return String::new(),
                }
            }
            let body = r#"{"name":"east","suspended":false,"running":2}"#;
            let answer = format!(
                "HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(answer.as_bytes()).await.ok();
            stream.shutdown().await.ok();
            String::from_utf8(head).unwrap().to_lowercase()
        }

        /// A city that keeps the requests it gets, with a certificate for `name`.
        async fn city(name: Option<&str>) -> (u16, String, Arc<Mutex<Vec<String>>>) {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let port = listener.local_addr().unwrap().port();
            let heads = Arc::new(Mutex::new(Vec::new()));
            let kept = heads.clone();
            let mut pem = String::new();
            let acceptor = name.map(|name| {
                let key = KeyPair::generate().unwrap();
                let certificate = CertificateParams::new(vec![name.to_owned()])
                    .unwrap()
                    .self_signed(&key)
                    .unwrap();
                pem = certificate.pem();
                let config = ServerConfig::builder_with_provider(Arc::new(default_provider()))
                    .with_safe_default_protocol_versions()
                    .unwrap()
                    .with_no_client_auth()
                    .with_single_cert(
                        vec![certificate.der().clone()],
                        PrivateKeyDer::Pkcs8(key.serialize_der().into()),
                    )
                    .unwrap();
                tokio_rustls::TlsAcceptor::from(Arc::new(config))
            });
            tokio::spawn(async move {
                while let Ok((stream, _)) = listener.accept().await {
                    let head = match &acceptor {
                        None => answer(stream).await,
                        Some(acceptor) => match acceptor.accept(stream).await {
                            Ok(stream) => answer(stream).await,
                            // The client does not trust the certificate.
                            Err(_) => continue,
                        },
                    };
                    kept.lock().unwrap().push(head);
                }
            });
            (port, pem, heads)
        }

        #[tokio::test]
        async fn a_certificate_for_another_name_needs_the_setting_for_it() {
            let (port, pem, heads) = city(Some("inner.example")).await;
            let home = tempfile::tempdir().unwrap();
            let bundle = home.path().join("city.pem");
            std::fs::write(&bundle, pem).unwrap();
            let gas = city_home(home.path());
            let ca = format!("ca_file='{}'", bundle.display());
            for (settings, works) in [
                (String::new(), false),
                (ca.clone(), false),
                (format!("{ca}\ntls_server_name='other.example'"), false),
                (format!("{ca}\ntls_server_name='inner.example'"), true),
                ("insecure_skip_verify=true".into(), true),
            ] {
                std::fs::write(
                    home.path().join("contexts.toml"),
                    format!("[[context]]\nname='east'\nurl='https://127.0.0.1:{port}'\ntimeout='5s'\n{settings}"),
                )
                .unwrap();
                let key = &gas.remote_cities().await.unwrap()[0].key;
                let result = gas.read_remote(key).await;
                assert_eq!(result.is_ok(), works, "{settings}: {result:?}");
            }
            let heads = heads.lock().unwrap();
            assert_eq!(heads.len(), 2);
            for head in heads.iter() {
                assert!(
                    head.contains(&format!("host: 127.0.0.1:{port}\r\n")),
                    "{head}"
                );
            }
        }

        #[tokio::test]
        async fn a_helper_from_the_search_path_with_shell_syntax_gives_access() {
            let (port, _, heads) = city(None).await;
            let home = tempfile::tempdir().unwrap();
            write_program(
                &home.path().join("mint"),
                "#!/bin/sh\ncase $GC_EXEC_INFO in *'\"city\":\"east\"'*) ;; *) exit 1;; esac\n\
                 echo '{\"token\":\"from-helper\",\"expiration_timestamp\":\"2099-01-01T00:00:00Z\"}'\n",
            );
            std::fs::write(
                home.path().join("contexts.toml"),
                format!("[[context]]\nname='east'\nurl='http://127.0.0.1:{port}'\ncredential_command='PATH=.:$PATH; mint | cat'"),
            )
            .unwrap();
            let gas = city_home(home.path());
            let key = gas.remote_cities().await.unwrap().remove(0).key;
            assert!(gas.read_remote(&key).await.is_err());
            assert!(heads.lock().unwrap().is_empty());
            let status = gas.access_remote(&key, None).await.unwrap().unwrap();
            assert_eq!(status.running, Some(2));
            assert!(heads.lock().unwrap()[0].contains("authorization: bearer from-helper"));
        }

        #[tokio::test]
        async fn a_helper_that_hangs_is_stopped() {
            let home = tempfile::tempdir().unwrap();
            let limit = Duration::from_millis(100);
            let error = command("sleep 60", "GC_EXEC_INFO", json!({}), home.path(), limit)
                .await
                .unwrap_err();
            assert!(error.contains("too long"), "{error}");
        }

        #[tokio::test]
        async fn the_provider_gets_its_request_as_input_and_the_answer_must_fit() {
            let home = tempfile::tempdir().unwrap();
            let tool = home.path().join("provider");
            let saved = parse_registry(
                "[[context]]\nname='east'\nurl='https://city.example'\ncredential_audience='city'\ncredential_required_scopes=['write','read']",
            )
            .unwrap()
            .remove(0)
            .1;
            let ask = |answer: String| {
                write_program(
                    &tool,
                    format!(
                        "#!/bin/sh\ncat > \"$1\"\nenv > \"$1.env\"\ncat <<'END'\n{answer}\nEND\n"
                    ),
                );
                let request = home.path().join("request").display().to_string();
                let argv = [tool.display().to_string(), request];
                let saved = &saved;
                let home = home.path();
                async move { provider_token(saved, &argv, home).await }
            };
            let good = json!({
                "version": PROVIDER, "kind": "Credential", "access_token": "private",
                "authorization_scheme": "Bearer", "expires_at": "2099-01-01T00:00:00Z",
                "audience": "city", "scopes": ["read", "write"],
            })
            .to_string();
            assert_eq!(ask(good.clone()).await.unwrap(), "Bearer private");
            let request: Value =
                serde_json::from_slice(&std::fs::read(home.path().join("request")).unwrap())
                    .unwrap();
            assert_eq!(request["required_scopes"], json!(["read", "write"]));
            assert_eq!(request["interactive"], false);
            let environment = std::fs::read_to_string(home.path().join("request.env")).unwrap();
            assert!(!environment.contains("CARGO"), "{environment}");
            for (from, to) in [
                ("\"city\"", "\"other\""),
                ("\"write\"", "\"admin\""),
                ("2099", "2000"),
            ] {
                assert!(ask(good.replace(from, to)).await.is_err(), "{to}");
            }
            let refused = json!({"version": PROVIDER, "kind": "Error", "code": "interaction_required", "message": "private"});
            let error = ask(refused.to_string()).await.unwrap_err();
            assert!(
                error.contains("Sign in") && !error.contains("private"),
                "{error}"
            );
        }

        #[tokio::test]
        async fn a_failed_helper_gives_no_credential() {
            let home = tempfile::tempdir().unwrap();
            let run = |line| {
                command(
                    line,
                    "GC_GRANT_INFO",
                    json!({"city":"east"}),
                    home.path(),
                    SECOND,
                )
            };
            assert!(run("echo private; exit 1").await.is_err());
            assert_eq!(
                run("printenv GC_GRANT_INFO").await.unwrap().trim(),
                r#"{"city":"east"}"#
            );
        }
    }
}

//! Gas City 1.5 clientauth and clientgrant exec contracts. Only local
//! contexts.toml can name the helper. No shell, no stdout or stderr via IPC.
use super::*;
use crate::process::HideConsole;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use reqwest::{header::HeaderValue, Method};
use std::{path::Path, process::Stdio};

pub(super) fn executable(command: &str) -> Option<&str> {
    let path = command.split_ascii_whitespace().next()?;
    if !Path::new(path).is_absolute()
        || command.chars().any(|c| {
            c.is_control()
                || matches!(
                    c,
                    '$' | ';'
                        | '\x60'
                        | '<'
                        | '>'
                        | '&'
                        | '|'
                        | '"'
                        | '\''
                        | '*'
                        | '?'
                        | '['
                        | ']'
                        | '~'
                        | '#'
                )
        })
        || (!cfg!(windows) && command.contains('\\'))
        || (cfg!(windows) && !path.to_ascii_lowercase().ends_with(".exe"))
    {
        return None;
    }
    Some(path)
}

async fn run(command: &str, variable: &str, info: Value, cwd: &Path) -> Result<String, String> {
    const FAILURE: &str = "The saved helper failed. Check its configuration and try again.";
    let mut process = tokio::process::Command::new(executable(command).ok_or(FAILURE)?);
    for (name, _) in std::env::vars_os() {
        let key = name.to_string_lossy().to_ascii_uppercase();
        if key.starts_with("GC_") && key.ends_with("_INFO") {
            process.env_remove(name);
        }
    }
    let mut child = process
        .args(command.split_ascii_whitespace().skip(1))
        .env(variable, info.to_string())
        .current_dir(cwd)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .kill_on_drop(true)
        .hide_console()
        .spawn()
        .map_err(|_| FAILURE)?;
    let mut output = String::new();
    tokio::time::timeout(Duration::from_secs(30), async {
        child
            .stdout
            .take()
            .ok_or(FAILURE)?
            .take(65537)
            .read_to_string(&mut output)
            .await
            .map_err(|_| FAILURE)?;
        if output.len() > 65536 || !child.wait().await.map_err(|_| FAILURE)?.success() {
            return Err(FAILURE);
        }
        Ok(())
    })
    .await
    .map_err(|_| FAILURE)??;
    Ok(output)
}

fn token(output: &str, signed: bool) -> Result<HeaderValue, String> {
    const INVALID: &str = "The helper returned an invalid or expired credential.";
    let mut value = if signed {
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
        HeaderValue::from_str(raw)
    } else {
        let parsed: Value = serde_json::from_str(output).map_err(|_| INVALID)?;
        let credential = parsed["token"].as_str().ok_or(INVALID)?;
        let expiry = chrono::DateTime::parse_from_rfc3339(
            parsed["expiration_timestamp"].as_str().ok_or(INVALID)?,
        )
        .map_err(|_| INVALID)?;
        if expiry <= chrono::Utc::now()
            || credential.is_empty()
            || credential.chars().any(char::is_whitespace)
        {
            return Err(INVALID.into());
        }
        HeaderValue::from_str(&format!("Bearer {credential}"))
    }
    .map_err(|_| INVALID)?;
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
        let (context, saved) = self
            .saved_contexts()
            .await?
            .into_iter()
            .find(|(row, _)| row.key == key)
            .ok_or("The saved context changed. Reload the context list.")?;
        if context.blocked.is_some() || context.helper.is_none() {
            return Err("Select a trusted saved context with a supported helper.".into());
        }
        let cwd = self.tools.home().ok_or("Missing Gas City home")?;
        let city = &context.city;
        let signed = !saved.grant_command.is_empty();
        let mut headers = reqwest::header::HeaderMap::new();
        if !signed {
            let info = json!({"version":"gascity.dev/client-auth/v1","spec":{"server_url":saved.url,"city":city,"interactive":false}});
            let output = run(&saved.credential_command, "GC_EXEC_INFO", info, &cwd).await?;
            headers.insert(reqwest::header::AUTHORIZATION, token(&output, false)?);
        }
        let api = context.client(headers, &saved.ca_file).await?;
        let current = remote_status(&api, city).await?;
        let Some(paused) = paused else {
            return Ok(Some(current));
        };
        if current.paused == paused {
            return Ok(None);
        }
        let mut request = api.request(
            Method::PATCH,
            &["v0", "city", city],
            &[],
            Some(&json!({"suspended":paused})),
        )?;
        if signed {
            let output = run(
                &saved.grant_command,
                "GC_GRANT_INFO",
                binding(city, &request)?,
                &cwd,
            )
            .await?;
            request
                .headers_mut()
                .insert("X-GC-City-Write", token(&output, true)?);
        }
        let result = api.send("remote city", request).await.map_err(|_| {
            "Could not confirm the remote change. Check status before trying again."
        })?;
        if result["status"] != "ok" {
            return Err("Unexpected remote response. Check status before trying again.".into());
        }
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_invalid_credentials_and_hides_secrets() {
        let good = r#"{"token":"private","expiration_timestamp":"2099-01-01T00:00:00Z"}"#;
        let bearer = token(good, false).unwrap();
        assert_eq!(bearer, "Bearer private");
        assert!(bearer.is_sensitive());
        assert!(token(&good.replace("2099", "2000"), false).is_err());
        assert!(token(&good.replace("private", "bad token"), false).is_err());
        assert!(token("private", true).is_err());
        assert!(token("e30.YQ", true).is_err());
        let grant = format!("e30.{}", URL_SAFE_NO_PAD.encode([1; 64]));
        assert!(token(&grant, true).unwrap().is_sensitive());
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
    fn only_a_saved_executable_is_shown_and_argument_changes_invalidate_confirmation() {
        let original = "[[context]]\nname='east'\nurl='https://city.example'\ncredential_command='/opt/mint --account private'";
        let contexts = parse_registry(original).unwrap();
        let row = &contexts[0].0;
        assert_eq!(row.helper.as_deref(), Some("/opt/mint"));
        assert!(row.blocked.is_none());
        assert!(!serde_json::to_string(row).unwrap().contains("private"));
        let changed = parse_registry(&original.replace("private", "another")).unwrap();
        assert_ne!(row.key, changed[0].0.key);
        for bad in ["mint", "./mint", "/bin/mint | cat", "/bin/mint; true"] {
            assert!(executable(bad).is_none());
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn local_helper_gets_the_expected_contract_by_environment() {
        let home = tempfile::tempdir().unwrap();
        let result = run(
            "/usr/bin/printenv GC_EXEC_INFO",
            "GC_EXEC_INFO",
            json!({"city":"east"}),
            home.path(),
        )
        .await
        .unwrap();
        assert_eq!(result.trim(), r#"{"city":"east"}"#);
    }
}

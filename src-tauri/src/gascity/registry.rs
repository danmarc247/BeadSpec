//! User-wide pack registry management on this computer. Submission requires a matching preview.
use super::{GasCity, Host, GC_TIMEOUT};
use reqwest::Url;
use serde::Serialize;
use serde_json::Value;
use specta::Type;
use std::path::Path;

#[derive(Debug, Serialize, Type)]
pub struct PackRegistryEntry {
    pub name: String,
    pub source: String,
}

fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && !name.starts_with('-')
        && name
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
}

/// Never display or save embedded credentials, query tokens or signed URLs.
fn safe_source(source: &str) -> bool {
    if source.len() > 2048
        || source.contains(['?', '#', '@', '\\'])
        || source.chars().any(char::is_control)
    {
        return false;
    }
    if source.starts_with('/') && !source.starts_with("//") {
        return true;
    }
    source.starts_with("https://")
        && Url::parse(source).is_ok_and(|url| {
            url.host_str().is_some() && url.username().is_empty() && url.password().is_none()
        })
}

fn entry(value: &Value) -> Result<PackRegistryEntry, String> {
    let name = value["name"]
        .as_str()
        .filter(|n| valid_name(n))
        .ok_or("Malformed registry name.")?;
    let source = value["source"].as_str().ok_or("Missing registry source.")?;
    Ok(PackRegistryEntry {
        name: name.into(),
        source: if safe_source(source) {
            source.into()
        } else {
            "Source hidden".into()
        },
    })
}

impl GasCity {
    async fn registry_json(&self, args: &[&str]) -> Result<Value, String> {
        let gc = self
            .install()
            .await
            .path
            .ok_or("Gas City is not installed.")?;
        let host = Host::Local(self.tools.clone());
        // gc diagnostics can include existing private registry URLs.
        host.gc_json(Some(Path::new(&gc)), None, args)
            .await
            .map_err(|_| "Check the registry name and local gc configuration.".into())
    }

    pub async fn pack_registries(&self) -> Result<Vec<PackRegistryEntry>, String> {
        let value = self
            .registry_json(&["pack", "registry", "list", "--json"])
            .await?;
        value["registries"]
            .as_array()
            .ok_or("Unexpected registry list from gc.")?
            .iter()
            .map(entry)
            .collect()
    }

    pub async fn change_registry(&self, name: &str, source: Option<&str>) -> Result<(), String> {
        if !valid_name(name) {
            return Err(
                "Use up to 64 lowercase letters, digits and dashes. Start with a letter or digit."
                    .into(),
            );
        }
        let result = if let Some(source) = source {
            if !safe_source(source) {
                return Err("Use an HTTPS address without credentials or parameters, or an absolute local path.".into());
            }
            let result = self
                .registry_json(&[
                    "pack",
                    "registry",
                    "add",
                    name,
                    source,
                    "--no-validate",
                    "--json",
                ])
                .await?;
            result["name"] == name && result["validated"] == false && result["cached"] == false
        } else {
            let result = self
                .registry_json(&["pack", "registry", "remove", name, "--json"])
                .await?;
            result["name"] == name && result["removed"] == true
        };
        if !result {
            return Err(
                "Gas City did not confirm the change. Reload the list before trying again.".into(),
            );
        }
        Ok(())
    }

    pub async fn publish_preview(&self, path: &str) -> Result<String, String> {
        let root = Path::new(path);
        if !root.is_absolute()
            || path.starts_with('\\')
            || path.starts_with("//")
            || path.chars().any(char::is_control)
            || !root.join("pack.toml").is_file()
        {
            return Err("Choose the absolute path of a local folder containing pack.toml.".into());
        }
        let gc = self
            .install()
            .await
            .path
            .ok_or("Gas City is not installed.")?;
        let host = Host::Local(self.tools.clone());
        let output = host
            .gc_output(
                Some(Path::new(&gc)),
                None,
                &["pack", "registry", "publish", "--dry-run", "--", path],
                GC_TIMEOUT,
            )
            .await
            .map_err(|_| "Gas City could not start a publish preview.")?;
        if output.exit_code != Some(0) {
            return Err("Preview failed. Check pack.toml, the GitHub owner, and that your Git checkout is clean and pushed.".into());
        }
        let preview = String::from_utf8_lossy(&output.stdout);
        let registry = preview
            .lines()
            .next()
            .and_then(|line| line.strip_prefix("Registry: "));
        if !registry.is_some_and(|url| url.starts_with("https://") && safe_source(url)) {
            return Err("Gas City did not report a safe HTTPS registry address.".into());
        }
        if !preview
            .trim_end()
            .ends_with("Dry run: publish request was not submitted.")
            || preview.len() > 65536
        {
            return Err("Unexpected publish preview from gc.".into());
        }
        Ok(preview.into_owned())
    }
}

impl GasCity {
    pub async fn submit_publish(&self, path: &str, reviewed: &str) -> Result<String, String> {
        let current = self.publish_preview(path).await?;
        if current != reviewed {
            return Err("The request changed. Preview the pack again before submitting.".into());
        }
        let registry = current
            .lines()
            .next()
            .and_then(|line| line.strip_prefix("Registry: "))
            .ok_or("Missing registry.")?;
        let gc = self
            .install()
            .await
            .path
            .ok_or("Gas City is not installed.")?;
        let uncertain =
            "Submission could not be confirmed. Check registry requests before trying again.";
        let output = Host::Local(self.tools.clone())
            .gc_output(
                Some(Path::new(&gc)),
                None,
                &[
                    "pack",
                    "registry",
                    "publish",
                    "--registry-url",
                    registry,
                    "--",
                    path,
                ],
                GC_TIMEOUT,
            )
            .await
            .map_err(|_| uncertain)?;
        let result = String::from_utf8_lossy(&output.stdout);
        if output.exit_code != Some(0)
            || !result.starts_with("Submitted publish request ")
            || result.len() > 65536
        {
            return Err(uncertain.into());
        }
        Ok(result.into_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn registry_settings_reject_flags_and_hide_credentials() {
        for name in ["-team", "--help", "Bad", "t/a", "a_b", ""] {
            assert!(!valid_name(name));
        }
        assert!(valid_name("team-2"));
        assert!(!valid_name(&"n".repeat(65)));
        for source in [
            "--refresh",
            "http://example.org",
            "https://api:token@example.org",
            "https://example.org/?token=secret",
            "//server/share",
            "../other",
        ] {
            assert!(!safe_source(source));
            let row = entry(&json!({"name":"team","source":source})).unwrap();
            assert_eq!(row.source, "Source hidden");
        }
        assert!(safe_source("/home/me/catalogue"));
        assert!(safe_source(
            "https://registry.example.org/catalogue/registry.toml"
        ));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn registry_commands_never_validate_or_submit() {
        use crate::gascity::LocalTools;
        let temp = tempfile::tempdir().unwrap();
        let program = temp.path().join("gc");
        std::fs::write(temp.path().join("pack.toml"), "[pack]").unwrap();
        crate::test_programs::write_program(
            &program,
            r#"#!/bin/sh
case "$*" in
  "version --json") echo '{"version":"1.5.3"}' ;;
  "pack registry list --json") echo '{"registries":[{"name":"team","source":"https://example.org/registry.toml"}]}' ;;
  "pack registry add team https://example.org/registry.toml --no-validate --json") echo '{"name":"team","validated":false,"cached":false}' ;;
  "pack registry remove team --json") echo '{"name":"team","removed":true}' ;;
  "pack registry publish --dry-run -- $GC_HOME") echo 'Registry: https://registry.gascity.com'
      echo 'Dry run: publish request was not submitted.' ;;
  *) exit 9 ;;
esac
"#,
        );
        let gas = GasCity::new(LocalTools {
            gc_home: Some(temp.path().to_owned()),
            gc: Some(program),
        });
        let list = gas.pack_registries().await.unwrap();
        assert_eq!(list.len(), 1);
        let row = &list[0];
        gas.change_registry(&row.name, Some(&row.source))
            .await
            .unwrap();
        gas.change_registry(&row.name, None).await.unwrap();
        let result = gas
            .publish_preview(temp.path().to_str().unwrap())
            .await
            .unwrap();
        assert!(result.contains("not submitted"));
        assert!(gas.publish_preview("--help").await.is_err());
    }
}

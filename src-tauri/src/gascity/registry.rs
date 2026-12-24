//! User-wide pack registry management on this computer.
use super::{GasCity, GcFailure, Host};
use reqwest::Url;
use serde_json::Value;
use std::path::{Path, PathBuf};

/// The registry that Gas City uses before another one is added.
const PRESET: &str =
    "https://raw.githubusercontent.com/gastownhall/gascity-packs/main/registry.toml";

/// One entry of `registries.toml`. The source can contain a secret and is not shown unchecked.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Configured {
    pub name: String,
    pub source: String,
}

#[derive(Debug, PartialEq, Eq)]
pub(super) enum Place {
    Url(String),
    /// A `registry.toml`, or the folder it is in.
    File(PathBuf),
}

impl Configured {
    pub fn is_preset(&self) -> bool {
        self.source == PRESET
    }

    /// Where the list is, by the rules of Gas City 1.5.3.
    pub fn place(&self) -> Result<Place, String> {
        let source = self.source.trim();
        if let Some(path) = source.strip_prefix("file://") {
            return Ok(Place::File(path.into()));
        }
        if source.starts_with('/') || cfg!(windows) && on_a_drive(source) {
            return Ok(Place::File(source.into()));
        }
        let wrong = "Gas City takes only https addresses and full paths for a registry";
        let mut url = Url::parse(source).map_err(|_| wrong)?;
        if url.scheme() != "https" {
            return Err(wrong.into());
        }
        let last = url.path().rsplit('/').next().unwrap_or_default();
        if last.is_empty() || !last.contains('.') {
            let path = format!("{}/registry.toml", url.path().trim_end_matches('/'));
            url.set_path(&path);
        }
        Ok(Place::Url(url.into()))
    }
}

/// The registries in the settings of Gas City. Without a file, there is only the preset one.
pub(super) fn configured(gc_home: Option<&Path>) -> Result<Vec<Configured>, String> {
    let home = gc_home.ok_or("The folder with the settings of Gas City is not known")?;
    let text = match std::fs::read_to_string(home.join("registries.toml")) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(vec![Configured {
                name: "main".into(),
                source: PRESET.into(),
            }]);
        }
        Err(error) => return Err(format!("registries.toml cannot be read: {error}")),
    };
    // The error of the parser shows the line, which can contain a secret.
    let unreadable = "registries.toml of Gas City has a mistake and cannot be read";
    let table: toml::Table = text.parse().map_err(|_| unreadable)?;
    let entries = table.get("registry").and_then(toml::Value::as_array);
    let entries = entries.into_iter().flatten().map(|entry| {
        let text = |key: &str| Some(entry.get(key)?.as_str()?.to_owned());
        let name = text("name").filter(|name| valid_name(name))?;
        let source = text("source")?;
        Some(Configured { name, source })
    });
    let entries: Option<Vec<_>> = entries.collect();
    entries.ok_or_else(|| unreadable.into())
}

fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && !name.starts_with('-')
        && name
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
}

/// Such as `C:\packs`. A folder on a server is left out, because Windows signs in there by itself.
fn on_a_drive(path: &str) -> bool {
    matches!(path.as_bytes(), [drive, b':', b'\\' | b'/', ..] if drive.is_ascii_alphabetic())
}

/// Never display or save embedded credentials, query tokens or signed URLs.
pub(super) fn safe_source(source: &str) -> bool {
    if source.len() > 2048
        || source.contains(['?', '#', '@'])
        || source.chars().any(char::is_control)
    {
        return false;
    }
    if cfg!(windows) && on_a_drive(source) {
        return true;
    }
    if source.contains('\\') {
        return false;
    }
    let path = source.strip_prefix("file://").unwrap_or(source);
    if path.starts_with('/') && !path.starts_with("//") {
        return true;
    }
    source.starts_with("https://")
        && Url::parse(source).is_ok_and(|url| {
            url.host_str().is_some() && url.username().is_empty() && url.password().is_none()
        })
}

/// Only messages about the new list are passed on. Others can include the address of a private
/// registry that is already saved.
fn add_problem(GcFailure { message }: GcFailure) -> String {
    let start = [
        "validating catalog",
        "fetching registry catalog",
        "reading local registry catalog",
        "opening local registry catalog",
        "parsing registry catalog",
        "Gas City is not installed",
    ];
    let start = start.iter().filter_map(|words| message.find(words)).min();
    match start {
        Some(at) => format!("The list cannot be used: {}", &message[at..]),
        None => "Check the registry name and local gc configuration.".into(),
    }
}

impl GasCity {
    pub(super) async fn registry_json(&self, args: &[&str]) -> Result<Value, GcFailure> {
        let missing = || GcFailure {
            message: "Gas City is not installed.".into(),
        };
        let gc = self.install().await.path.ok_or_else(missing)?;
        let host = Host::Local(self.tools.clone());
        host.gc_json(Some(Path::new(&gc)), None, args).await
    }

    /// Adds a registry, or removes it without a source. `check` lets Gas City read the list first,
    /// and saves nothing when it cannot be used.
    pub async fn change_registry(
        &self,
        name: &str,
        source: Option<&str>,
        check: bool,
    ) -> Result<(), String> {
        if !valid_name(name) {
            return Err(
                "Use up to 64 lowercase letters, digits and dashes. Start with a letter or digit."
                    .into(),
            );
        }
        let done = if let Some(source) = source {
            if !safe_source(source) {
                return Err("Use an HTTPS address without credentials or parameters, or an absolute local path.".into());
            }
            let mut args = vec!["pack", "registry", "add", name, source, "--json"];
            if !check {
                args.push("--no-validate");
            }
            let result = self.registry_json(&args).await.map_err(add_problem)?;
            result["name"] == name && result["validated"] == check && result["cached"] == check
        } else {
            let args = ["pack", "registry", "remove", name, "--json"];
            // The words of gc can include the address of another registry.
            let result = self.registry_json(&args).await;
            let result = result.map_err(|_| "Gas City did not remove the registry.")?;
            result["name"] == name && result["removed"] == true
        };
        if !done {
            return Err(
                "Gas City did not confirm the change. Reload the list before trying again.".into(),
            );
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
            "file://server/share",
            "../other",
        ] {
            assert!(!safe_source(source));
        }
        for path in ["C:\\packs", "d:/packs/registry.toml"] {
            assert!(on_a_drive(path));
            assert_eq!(safe_source(path), cfg!(windows));
        }
        for path in ["\\\\server\\share", "C:packs", "1:\\packs", "packs"] {
            assert!(!on_a_drive(path) && !safe_source(path));
        }
        assert!(safe_source("/home/me/catalogue"));
        assert!(safe_source("file:///home/me/registry.toml"));
        assert!(safe_source(
            "https://registry.example.org/catalogue/registry.toml"
        ));
    }

    #[test]
    fn the_settings_of_gas_city_are_read_from_their_file() {
        let home = tempfile::tempdir().unwrap();
        let read = || configured(Some(home.path()));
        let preset = read().unwrap();
        assert_eq!((preset.len(), preset[0].is_preset()), (1, true));
        let file = home.path().join("registries.toml");
        let entry = |source: &str| format!("[[registry]]\nname = 'own'\nsource = '{source}'\n");
        for (source, place) in [
            (
                "https://example.org",
                Place::Url("https://example.org/registry.toml".into()),
            ),
            (
                "https://example.org/a/",
                Place::Url("https://example.org/a/registry.toml".into()),
            ),
            (
                "https://example.org/a/registry.toml",
                Place::Url("https://example.org/a/registry.toml".into()),
            ),
            ("/srv/packs", Place::File("/srv/packs".into())),
            ("file:///srv/packs", Place::File("/srv/packs".into())),
        ] {
            std::fs::write(&file, entry(source)).unwrap();
            let own = read().unwrap();
            assert_eq!((own.len(), own[0].place()), (1, Ok(place)));
        }
        std::fs::write(&file, entry("http://example.org")).unwrap();
        assert!(read().unwrap()[0].place().is_err());
        std::fs::write(&file, "secret").unwrap();
        assert!(!read().unwrap_err().contains("secret"));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn registries_are_checked_when_asked() {
        use crate::gascity::LocalTools;
        let temp = tempfile::tempdir().unwrap();
        let program = temp.path().join("gc");
        crate::test_programs::write_program(
            &program,
            r#"#!/bin/sh
case "$*" in
  "version --json") echo '{"version":"1.5.3"}' ;;
  "pack registry add team https://example.org/registry.toml --json --no-validate") echo '{"name":"team","validated":false,"cached":false}' ;;
  "pack registry add team https://example.org/registry.toml --json") echo '{"name":"team","validated":true,"cached":true}' ;;
  "pack registry add gone https://example.org/registry.toml --json") echo 'gc pack registry add: fetching registry catalog: HTTP 404' >&2; exit 1 ;;
  "pack registry add old https://example.org/registry.toml --json") echo 'gc pack registry add: registry "x" source: https://a:secret@example.org' >&2; exit 1 ;;
  "pack registry remove team --json") echo '{"name":"team","removed":true}' ;;
  *) exit 9 ;;
esac
"#,
        );
        let gas = GasCity::new(LocalTools {
            gc_home: Some(temp.path().to_owned()),
            gc: Some(program),
        });
        let source = Some("https://example.org/registry.toml");
        gas.change_registry("team", source, false).await.unwrap();
        gas.change_registry("team", source, true).await.unwrap();
        let gone = gas.change_registry("gone", source, true).await;
        assert!(gone.unwrap_err().ends_with("HTTP 404"));
        let old = gas.change_registry("old", source, true).await;
        assert!(!old.unwrap_err().contains("secret"));
        gas.change_registry("team", None, false).await.unwrap();
    }
}

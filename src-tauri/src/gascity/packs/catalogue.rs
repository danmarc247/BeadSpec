//! The registry of packs, https://registry.gascity.com. It is one public TOML file.
//! It is read when the page is open, and a copy is kept for the time without a network.
use super::model::{CataloguePack, PackCatalogue, PackRelease};
use crate::tools::version::parse_version;
use chrono::{DateTime, Utc};
use std::path::PathBuf;
use std::time::Duration;

pub(super) const REGISTRY: &str = "https://registry.gascity.com/registry.toml";
const FILE_NAME: &str = "registry.toml";
const MAX_AGE: chrono::Duration = chrono::Duration::hours(1);
const MAX_BYTES: usize = 8 * 1024 * 1024;
const TIMEOUT: Duration = Duration::from_secs(20);
const USER_AGENT: &str = concat!("BeadSpec/", env!("CARGO_PKG_VERSION"));

pub(super) struct Catalogue {
    pub url: String,
    /// Where the copy is kept.
    pub folder: Option<PathBuf>,
}

impl Catalogue {
    /// `refresh` asks the registry even when the copy is less than an hour old.
    pub async fn read(&self, refresh: bool) -> PackCatalogue {
        let saved = self.saved();
        let fresh = |at: &DateTime<Utc>| Utc::now().signed_duration_since(*at) < MAX_AGE;
        if let Some((packs, at)) = saved.as_ref().filter(|(_, at)| !refresh && fresh(at)) {
            return known(packs.clone(), Some(*at), None);
        }
        match self.download().await {
            Ok(packs) => known(packs, Some(Utc::now()), None),
            Err(problem) => match saved {
                Some((packs, at)) => known(packs, Some(at), Some(problem)),
                None => known(Vec::new(), None, Some(problem)),
            },
        }
    }

    fn saved(&self) -> Option<(Vec<CataloguePack>, DateTime<Utc>)> {
        let file = self.folder.as_ref()?.join(FILE_NAME);
        let at = std::fs::metadata(&file).ok()?.modified().ok()?;
        let packs = parse(&std::fs::read_to_string(file).ok()?).ok()?;
        Some((packs, at.into()))
    }

    async fn download(&self) -> Result<Vec<CataloguePack>, String> {
        let client = reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .timeout(TIMEOUT)
            .build()
            .map_err(|error| error.to_string())?;
        let answer = client.get(&self.url).send().await;
        let mut answer = answer
            .and_then(reqwest::Response::error_for_status)
            .map_err(|error| reason(&error))?;
        let mut body = Vec::new();
        while let Some(part) = answer.chunk().await.map_err(|error| reason(&error))? {
            body.extend_from_slice(&part);
            if body.len() > MAX_BYTES {
                return Err("The answer of the registry is too long".into());
            }
        }
        let text = String::from_utf8(body).map_err(|_| "The registry did not answer with text")?;
        let packs = parse(&text)?;
        if let Some(folder) = &self.folder {
            // Without the copy the next start only asks again.
            let part = folder.join("registry.toml.part");
            let _ = std::fs::create_dir_all(folder)
                .and_then(|()| std::fs::write(&part, text))
                .and_then(|()| std::fs::rename(&part, folder.join(FILE_NAME)));
        }
        Ok(packs)
    }
}

fn known(
    packs: Vec<CataloguePack>,
    at: Option<DateTime<Utc>>,
    problem: Option<String>,
) -> PackCatalogue {
    PackCatalogue {
        packs,
        read_at: at.map(|at| at.to_rfc3339()),
        problem,
    }
}

fn reason(error: &reqwest::Error) -> String {
    match error.status() {
        Some(status) => format!("The registry answered with {status}"),
        None if error.is_timeout() => "The registry did not answer in time".into(),
        None => "There is no connection to the registry".into(),
    }
}

/// The packs of a `registry.toml`. An entry without a usable release is left out.
pub(super) fn parse(text: &str) -> Result<Vec<CataloguePack>, String> {
    let unreadable = || "The registry answered with something else than a list of packs".to_owned();
    let table: toml::Table = text.parse().map_err(|_| unreadable())?;
    let entries = table
        .get("pack")
        .and_then(toml::Value::as_array)
        .ok_or_else(unreadable)?;
    let featured = table
        .get("featured_pack_keys")
        .and_then(toml::Value::as_array);
    let is_featured = |key: Option<&toml::Value>| {
        key.is_some() && featured.is_some_and(|keys| keys.iter().any(|one| Some(one) == key))
    };
    Ok(entries
        .iter()
        .filter_map(|entry| {
            let text = |key: &str| entry.get(key).and_then(toml::Value::as_str);
            let name = text("name")?.to_owned();
            let source = text("source")?.to_owned();
            let releases = entry.get("release")?.as_array()?;
            let mut releases: Vec<_> = releases.iter().rev().filter_map(release).collect();
            releases.sort_by_key(|one| std::cmp::Reverse(parse_version(&one.version)));
            if releases.is_empty() {
                return None;
            }
            Some(CataloguePack {
                import_name: import_name(&name),
                description: text("description").unwrap_or_default().to_owned(),
                publisher: text("publisher").map(str::to_owned),
                maintained: text("tier") == Some("maintained"),
                featured: is_featured(entry.get("pack_key")),
                name,
                source,
                releases,
            })
        })
        .collect())
}

fn release(entry: &toml::Value) -> Option<PackRelease> {
    let text = |key: &str| {
        let value = entry.get(key).and_then(toml::Value::as_str);
        value.map(str::to_owned)
    };
    if entry.get("withdrawn").and_then(toml::Value::as_bool) == Some(true) {
        return None;
    }
    Some(PackRelease {
        version: text("version")?,
        commit: text("commit").filter(|commit| super::git::is_commit(commit))?,
        hash: text("hash"),
        description: text("description"),
    })
}

/// The texts and commands of `gascity` expect the name `gc`. A name with a slash is not
/// allowed in a city, so `someone/their-pack` becomes `their-pack`.
fn import_name(name: &str) -> String {
    match name.rsplit('/').next() {
        Some("gascity") => "gc".into(),
        last => last.unwrap_or(name).into(),
    }
}

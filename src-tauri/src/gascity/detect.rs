//! Finds cities and rigs from files alone. Nothing here starts a process on
//! this machine or changes a file.
use super::host::Host;
use super::model::{BeadLink, CityMatch, CityRig, ProjectRole};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// More registered cities than this are left out and reported.
pub(crate) const MAX_CITIES: usize = 50;
pub(crate) const MAX_RIGS: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct RigFiles {
    pub name: String,
    /// `None` when `site.toml` has no folder for the rig on this machine.
    pub path: Option<String>,
    pub prefix: Option<String>,
    pub default_branch: Option<String>,
    pub suspended: bool,
    pub exists: bool,
    pub has_beads: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct CityFiles {
    pub name: String,
    pub path: String,
    pub registered: bool,
    /// `city.toml` is there. Without it, gc must not be pointed at the folder.
    pub exists: bool,
    pub prefix: Option<String>,
    pub rigs: Vec<RigFiles>,
    pub problems: Vec<String>,
}

#[derive(Debug, Default)]
pub(crate) struct Registry {
    pub cities: Vec<CityFiles>,
    pub truncated: bool,
    pub problems: Vec<String>,
}

#[derive(Debug)]
pub(crate) struct Detection {
    pub role: ProjectRole,
    pub matches: Vec<CityMatch>,
    pub problems: Vec<String>,
}

pub(crate) fn join(folder: &str, name: &str) -> String {
    // Remote paths are always POSIX paths, whatever this machine uses.
    if folder.starts_with('/') {
        format!(
            "{}/{}",
            folder.trim_end_matches('/'),
            name.trim_start_matches('/')
        )
    } else {
        let mut path = PathBuf::from(folder);
        for part in name.split('/') {
            if !part.is_empty() {
                path.push(part);
            }
        }
        path.to_string_lossy().into_owned()
    }
}

fn text(table: &toml::Table, key: &str) -> Option<String> {
    table
        .get(key)?
        .as_str()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
}

fn tables<'a>(table: &'a toml::Table, key: &str) -> impl Iterator<Item = &'a toml::Table> {
    table
        .get(key)
        .and_then(toml::Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(toml::Value::as_table)
}

fn parse(content: &str, file: &str, problems: &mut Vec<String>) -> toml::Table {
    content.parse().unwrap_or_else(|_| {
        problems.push(format!("Could not read {file}: it is not valid TOML"));
        toml::Table::new()
    })
}

/// `(name, path)` of each registered city.
fn parse_registry(content: &str, problems: &mut Vec<String>) -> Vec<(Option<String>, String)> {
    let table = parse(content, "cities.toml", problems);
    tables(&table, "cities")
        .filter_map(|city| Some((text(city, "name"), text(city, "path")?)))
        .collect()
}

fn parse_routes(content: &str) -> Vec<(String, String)> {
    content
        .lines()
        .filter_map(|line| {
            let route: serde_json::Value = serde_json::from_str(line).ok()?;
            Some((
                route.get("path")?.as_str()?.to_owned(),
                route.get("prefix")?.as_str()?.to_owned(),
            ))
        })
        .collect()
}

/// Resolves `.` and `..` by text, because the folder may not exist any more.
fn resolve(base: &str, relative: &str) -> String {
    let start = if relative.starts_with('/') || Path::new(relative).is_absolute() {
        relative.to_owned()
    } else {
        join(base, relative)
    };
    let mut resolved = PathBuf::new();
    for part in Path::new(&start).components() {
        match part {
            std::path::Component::ParentDir => {
                resolved.pop();
            }
            std::path::Component::CurDir => {}
            part => resolved.push(part),
        }
    }
    let resolved = resolved.to_string_lossy().into_owned();
    if start.starts_with('/') {
        resolved.replace('\\', "/")
    } else {
        resolved
    }
}

fn name_of(
    registered_name: Option<String>,
    path: &str,
    site: &toml::Table,
    config: &toml::Table,
) -> String {
    registered_name
        .or_else(|| text(site, "workspace_name"))
        .or_else(|| text(config.get("workspace")?.as_table()?, "name"))
        .or_else(|| {
            path.rsplit(['/', '\\'])
                .find(|part| !part.is_empty())
                .map(str::to_owned)
        })
        .unwrap_or_else(|| path.to_owned())
}

/// The name that gc's API uses for the city in this folder, from the text of its files.
pub(crate) fn city_name(path: &str, cities: &str, site: &str, city: &str) -> String {
    let registered = parse_registry(cities, &mut Vec::new())
        .into_iter()
        .find(|(_, folder)| folder.trim_end_matches('/') == path)
        .and_then(|(name, _)| name);
    let table = |text: &str| text.parse().unwrap_or_default();
    name_of(registered, path, &table(site), &table(city))
}

fn city_from_files(
    registered_name: Option<String>,
    path: String,
    registered: bool,
    city: Option<&str>,
    site: Option<&str>,
    routes: Option<&str>,
) -> CityFiles {
    let mut problems = Vec::new();
    let config = city.map_or_else(toml::Table::new, |text| {
        parse(text, "city.toml", &mut problems)
    });
    let site = site.map_or_else(toml::Table::new, |text| {
        parse(text, "site.toml", &mut problems)
    });
    let routes: Vec<_> = parse_routes(routes.unwrap_or_default())
        .into_iter()
        .map(|(route, prefix)| (resolve(&path, &route), prefix))
        .collect();
    let route_prefix = |folder: &str| {
        routes
            .iter()
            .find(|(route, _)| route == folder)
            .map(|(_, prefix)| prefix.clone())
    };

    let folders: BTreeMap<String, String> = tables(&site, "rig")
        .filter_map(|rig| Some((text(rig, "name")?, resolve(&path, &text(rig, "path")?))))
        .collect();
    let mut rigs: Vec<RigFiles> = tables(&config, "rigs")
        .filter_map(|rig| {
            let name = text(rig, "name")?;
            // Older cities keep the folder in city.toml itself.
            let folder = folders
                .get(&name)
                .cloned()
                .or_else(|| text(rig, "path").map(|folder| resolve(&path, &folder)));
            Some(RigFiles {
                prefix: text(rig, "prefix").or_else(|| folder.as_deref().and_then(route_prefix)),
                default_branch: text(rig, "default_branch"),
                suspended: rig.get("suspended").and_then(toml::Value::as_bool) == Some(true),
                name,
                path: folder,
                exists: false,
                has_beads: false,
            })
        })
        .collect();
    for (name, folder) in folders {
        if !rigs.iter().any(|rig| rig.name == name) {
            rigs.push(RigFiles {
                prefix: route_prefix(&folder),
                name,
                path: Some(folder),
                default_branch: None,
                suspended: false,
                exists: false,
                has_beads: false,
            });
        }
    }

    let name = name_of(registered_name, &path, &site, &config);
    CityFiles {
        name,
        registered,
        exists: city.is_some(),
        prefix: route_prefix(&path),
        path,
        rigs,
        problems,
    }
}

/// Reads the given city folders, in order.
async fn load(
    host: &Host,
    entries: Vec<(Option<String>, String, bool)>,
) -> Result<Vec<CityFiles>, String> {
    let paths: Vec<String> = entries.iter().map(|(_, path, _)| path.clone()).collect();
    let real = host.canonical(&paths).await?;
    let entries: Vec<_> = entries
        .into_iter()
        .zip(real)
        .map(|((name, path, registered), real)| (name, real.unwrap_or(path), registered))
        .collect();
    let files: Vec<String> = entries
        .iter()
        .flat_map(|(_, path, _)| {
            [
                join(path, "city.toml"),
                join(path, ".gc/site.toml"),
                join(path, ".beads/routes.jsonl"),
            ]
        })
        .collect();
    let contents = host.read_files(&files).await?;
    let mut cities: Vec<CityFiles> = entries
        .into_iter()
        .zip(contents.chunks(3))
        .map(|((name, path, registered), files)| {
            city_from_files(
                name,
                path,
                registered,
                files[0].as_deref(),
                files[1].as_deref(),
                files[2].as_deref(),
            )
        })
        .collect();

    let folders: Vec<String> = cities
        .iter()
        .flat_map(|city| city.rigs.iter().filter_map(|rig| rig.path.clone()))
        .flat_map(|path| [join(&path, ".beads"), path])
        .collect();
    let mut found = host.canonical(&folders).await?.into_iter();
    for rig in cities
        .iter_mut()
        .flat_map(|city| city.rigs.iter_mut())
        .filter(|rig| rig.path.is_some())
    {
        rig.has_beads = found.next().flatten().is_some();
        if let Some(real) = found.next().flatten() {
            rig.exists = true;
            rig.path = Some(real);
        }
    }
    Ok(cities)
}

/// Every city in the machine's registry.
pub(crate) async fn registry(host: &Host) -> Result<Registry, String> {
    let home = host.gc_home().await?;
    let content = host.read_files(&[join(&home, "cities.toml")]).await?;
    let mut registry = Registry::default();
    let Some(content) = content.into_iter().next().flatten() else {
        return Ok(registry);
    };
    let mut entries = parse_registry(&content, &mut registry.problems);
    registry.truncated = entries.len() > MAX_CITIES;
    entries.truncate(MAX_CITIES);
    registry.cities = load(
        host,
        entries
            .into_iter()
            .map(|(name, path)| (name, path, true))
            .collect(),
    )
    .await?;
    dedup_cities(&mut registry.cities);
    Ok(registry)
}

fn dedup_cities(cities: &mut Vec<CityFiles>) {
    let mut seen = std::collections::HashSet::new();
    cities.retain(|city| seen.insert(city.path.clone()));
}

/// One city by folder, with its registered name if it has one.
pub(crate) async fn city(host: &Host, path: &str) -> Result<CityFiles, String> {
    let home = host.gc_home().await?;
    let content = host.read_files(&[join(&home, "cities.toml")]).await?;
    let entries = parse_registry(
        content.first().and_then(Option::as_deref).unwrap_or(""),
        &mut Vec::new(),
    );
    let mut folders = vec![path.to_owned()];
    folders.extend(entries.iter().map(|(_, path)| path.clone()));
    let real = host.canonical(&folders).await?;
    let wanted = real[0].clone().unwrap_or_else(|| path.to_owned());
    let known = entries
        .into_iter()
        .zip(&real[1..])
        .find(|((_, path), real)| real.as_deref().unwrap_or(path) == wanted);
    let entry = match known {
        Some(((name, _), _)) => (name, wanted, true),
        None => (None, wanted, false),
    };
    Ok(load(host, vec![entry]).await?.remove(0))
}

fn contains(folder: &str, path: &str) -> bool {
    Path::new(path).starts_with(folder)
}

fn depth(path: &str) -> usize {
    Path::new(path).components().count()
}

fn city_match(city: &CityFiles, rig: Option<&RigFiles>, host: &Host) -> CityMatch {
    CityMatch {
        city_name: city.name.clone(),
        city_path: host.address(&city.path),
        rig_name: rig.map(|rig| rig.name.clone()),
        registered: city.registered,
    }
}

/// The deepest rig folder that holds the project, as gc resolves it.
fn rig_matches(cities: &[CityFiles], project: &str) -> Vec<(usize, usize, usize)> {
    let found: Vec<_> = cities
        .iter()
        .enumerate()
        .flat_map(|(c, city)| {
            city.rigs.iter().enumerate().filter_map(move |(r, rig)| {
                let path = rig.path.as_deref()?;
                contains(path, project).then(|| (depth(path), c, r))
            })
        })
        .collect();
    let deepest = found.iter().map(|(depth, ..)| *depth).max();
    found
        .into_iter()
        .filter(|(depth, ..)| Some(*depth) == deepest)
        .collect()
}

/// Which city, if any, a project folder belongs to.
pub(crate) async fn detect(host: &Host, project: &str) -> Result<Detection, String> {
    let project = host
        .canonical(&[project.to_owned()])
        .await?
        .remove(0)
        .unwrap_or_else(|| project.to_owned());
    let registry = registry(host).await?;
    let mut cities = registry.cities;
    let mut problems = registry.problems;

    let ancestors: Vec<String> = Path::new(&project)
        .ancestors()
        .map(|path| path.to_string_lossy().into_owned())
        .filter(|path| !path.is_empty())
        .collect();
    let files: Vec<String> = ancestors
        .iter()
        .flat_map(|path| [join(path, "city.toml"), join(path, ".beads/.env")])
        .collect();
    let contents = host.read_files(&files).await?;

    // `gc stop` unregisters a city, so also follow what the folders say.
    let mut hinted: Vec<String> = Vec::new();
    if let Some(at) = contents.chunks(2).position(|files| files[0].is_some()) {
        hinted.push(ancestors[at].clone());
    }
    if rig_matches(&cities, &project).is_empty() {
        hinted.extend(
            contents
                .chunks(2)
                .find_map(|files| gt_root(files[1].as_deref()?)),
        );
    }
    hinted.retain(|path| !cities.iter().any(|city| &city.path == path));
    hinted.dedup();
    let hinted = hinted.into_iter().map(|path| (None, path, false)).collect();
    cities.extend(load(host, hinted).await?);
    dedup_cities(&mut cities);

    let rigs = rig_matches(&cities, &project);
    let rig_depth = rigs.first().map_or(0, |(depth, ..)| *depth);
    let city = cities
        .iter()
        .filter(|city| city.exists && contains(&city.path, &project))
        .max_by_key(|city| depth(&city.path));

    let (role, matches) = match city {
        Some(city) if city.path == project => {
            (ProjectRole::City, vec![city_match(city, None, host)])
        }
        Some(city) if depth(&city.path) >= rig_depth => {
            (ProjectRole::InsideCity, vec![city_match(city, None, host)])
        }
        _ if !rigs.is_empty() => {
            for (_, c, _) in &rigs {
                problems.extend(cities[*c].problems.iter().cloned());
            }
            (
                ProjectRole::Rig,
                rigs.iter()
                    .map(|(_, c, r)| city_match(&cities[*c], Some(&cities[*c].rigs[*r]), host))
                    .collect(),
            )
        }
        _ => (ProjectRole::None, Vec::new()),
    };
    Ok(Detection {
        role,
        matches,
        problems,
    })
}

fn gt_root(env: &str) -> Option<String> {
    env.lines()
        .filter_map(|line| line.trim().strip_prefix("GT_ROOT="))
        .map(|value| value.trim().trim_matches(['"', '\'']).to_owned())
        .find(|value| !value.is_empty())
}

impl CityFiles {
    /// Finds the project an issue lives in by its ID prefix.
    pub(crate) fn bead(&self, host: &Host, id: &str) -> BeadLink {
        let fits = |prefix: Option<&String>| {
            prefix
                .filter(|prefix| {
                    id.strip_prefix(prefix.as_str())
                        .is_some_and(|rest| rest.starts_with('-'))
                })
                .map(String::len)
        };
        let rig = self
            .rigs
            .iter()
            .filter_map(|rig| Some((fits(rig.prefix.as_ref())?, rig)))
            .max_by_key(|(length, _)| *length);
        let own = fits(self.prefix.as_ref());
        let (project_path, rig) = match rig {
            Some((length, rig)) if own.is_none_or(|own| length >= own) => (
                rig.path
                    .as_deref()
                    .filter(|_| rig.exists)
                    .map(|path| host.address(path)),
                Some(rig.name.clone()),
            ),
            _ if own.is_some() => (Some(host.address(&self.path)), None),
            _ => (None, None),
        };
        BeadLink {
            id: id.to_owned(),
            title: None,
            status: None,
            issue_type: None,
            project_path,
            rig,
        }
    }

    pub(crate) fn rig_summaries(&self, host: &Host) -> Vec<CityRig> {
        self.rigs
            .iter()
            .take(MAX_RIGS)
            .map(|rig| CityRig {
                name: rig.name.clone(),
                path: rig.path.as_deref().map(|path| host.address(path)),
                exists: rig.exists,
                has_beads: rig.has_beads,
            })
            .collect()
    }
}

#[cfg(test)]
#[path = "detect_tests.rs"]
mod tests;

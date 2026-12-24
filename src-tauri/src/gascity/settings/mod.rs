//! The settings of a city: what applies, which file it comes from, and what patches change.
//! `gc config` only reads files, so nothing is started. Values of environment variables stay here.
pub(crate) mod edit;
mod fields;
pub mod model;

use super::packs::PackChanges;
use super::{City, GasCity, Gather};
use fields::GROUPS;
use model::*;
use serde_json::Value as Json;
use std::collections::BTreeSet;
use std::path::Path;
use toml::{Table, Value};

/// A file that Gas City reads, with its text.
struct Source {
    path: String,
    /// `city.toml` and `pack.toml` have their short name.
    name: String,
    table: Table,
}

impl GasCity {
    pub async fn city_settings(
        &self,
        city_path: &str,
        changes: &PackChanges,
    ) -> Result<CitySettings, String> {
        let city = self.open(city_path).await?;
        let (shown, explained) = tokio::join!(
            answer(&city, &["config", "show", "--json", "--provenance"]),
            answer(&city, &["config", "explain"]),
        );
        let shown = shown.and_then(|text| {
            serde_json::from_str::<Json>(&text)
                .map_err(|_| "gc config show gave no readable answer".to_owned())
        });
        let check = checked(&shown);
        let shown = shown.unwrap_or_default();
        let sources = sources(&city, &shown).await?;
        let patches = sources.iter().flat_map(patches).collect::<Vec<_>>();
        let origins = origins(&shown, &explained.unwrap_or_default(), &sources, &patches);
        Ok(CitySettings {
            check,
            groups: groups(&sources),
            storage: storage(&sources),
            offers: offers(&shown, &origins),
            origins,
            patches,
            files: sources.into_iter().map(|source| source.path).collect(),
            undo: changes.last(city_path),
            info: Gather::new(&city).finish(&city),
        })
    }
}

async fn answer(city: &City, args: &[&str]) -> Result<String, String> {
    let output = city.gc_text(args).await.map_err(|error| error.message)?;
    if output.exit_code == Some(0) {
        return Ok(String::from_utf8_lossy(&output.stdout).into_owned());
    }
    let errors = String::from_utf8_lossy(&output.stderr);
    let mut lines = errors.lines().map(str::trim);
    let reason = lines.rfind(|line| !line.is_empty() && !line.contains(": warning: "));
    Err(reason.unwrap_or("gc gave no reason").to_owned())
}

fn checked(shown: &Result<Json, String>) -> SettingsCheck {
    let texts = |json: &Json, at: &str| -> Vec<String> {
        let list = json.pointer(at).and_then(Json::as_array);
        let texts = list.into_iter().flatten().filter_map(Json::as_str);
        texts.map(str::to_owned).collect()
    };
    match shown {
        Ok(json) => SettingsCheck {
            ok: json.pointer("/validation/ok").and_then(Json::as_bool) == Some(true),
            problems: texts(json, "/validation/errors"),
            warnings: [
                texts(json, "/warnings"),
                texts(json, "/validation/warnings"),
            ]
            .concat(),
        },
        Err(reason) => SettingsCheck {
            ok: false,
            problems: vec![reason.clone()],
            warnings: Vec::new(),
        },
    }
}

/// `city.toml` first, then the files it includes, then `pack.toml`.
async fn sources(city: &City, shown: &Json) -> Result<Vec<Source>, String> {
    let folder = city.files.path.trim_end_matches('/');
    let mut paths = vec![format!("{folder}/city.toml"), format!("{folder}/pack.toml")];
    let more = shown
        .pointer("/provenance/Sources")
        .and_then(Json::as_array);
    for path in more.into_iter().flatten().filter_map(Json::as_str) {
        if !paths
            .iter()
            .any(|known| Path::new(known) == Path::new(path))
        {
            paths.insert(paths.len() - 1, path.to_owned());
        }
    }
    let texts = city.host.read_files(&paths).await?;
    let read = paths.into_iter().zip(texts).filter_map(|(path, text)| {
        let name = path.strip_prefix(&format!("{folder}/")).unwrap_or(&path);
        Some(Source {
            name: name.to_owned(),
            table: text?.parse().ok()?,
            path,
        })
    });
    Ok(read.collect())
}

fn find<'a>(table: &'a Table, key: &str) -> Option<&'a Value> {
    let mut parts = key.split('.');
    let first = table.get(parts.next()?)?;
    parts.try_fold(first, |value, part| value.get(part))
}

/// The value as the form shows it. Of environment variables only the names.
fn text(kind: SettingKind, value: &Value) -> Option<String> {
    let plain = |value: &Value| match value {
        Value::String(text) => Some(text.clone()),
        Value::Integer(number) => Some(number.to_string()),
        Value::Float(number) => Some(number.to_string()),
        Value::Boolean(on) => Some(on.to_string()),
        _ => None,
    };
    match (kind, value) {
        (SettingKind::Names, Value::Table(table)) => {
            Some(table.keys().cloned().collect::<Vec<_>>().join("\n"))
        }
        (SettingKind::Names, _) => None,
        (SettingKind::Map, Value::Table(table)) => {
            let line = |(key, value): (&String, &Value)| Some(format!("{key}={}", plain(value)?));
            Some(table.iter().filter_map(line).collect::<Vec<_>>().join("\n"))
        }
        (_, Value::Array(list)) => {
            Some(list.iter().filter_map(plain).collect::<Vec<_>>().join("\n"))
        }
        _ => plain(value),
    }
}

/// Lists have one entry per line in the form, so an entry with several lines stays in the file.
fn fits_form(kind: SettingKind, value: &Value) -> bool {
    let one_line = |value: &Value| match value {
        Value::String(text) => !text.contains('\n'),
        Value::Array(_) | Value::Table(_) => false,
        _ => true,
    };
    match (kind, value) {
        (SettingKind::Names, Value::Table(_)) => true,
        (SettingKind::List, Value::Array(list)) => list.iter().all(one_line),
        (SettingKind::Map, Value::Table(table)) => table.values().all(one_line),
        (SettingKind::List | SettingKind::Map | SettingKind::Names, _) => false,
        _ => one_line(value),
    }
}

fn groups(sources: &[Source]) -> Vec<SettingGroup> {
    let show = |field: &fields::Field| {
        let found = sources
            .iter()
            .find_map(|source| Some((find(&source.table, field.key)?, &source.name)));
        let value = found.and_then(|(value, _)| text(field.kind, value));
        field.show(value, found.map(|(_, name)| name.clone()))
    };
    GROUPS
        .iter()
        .map(|(id, fields)| SettingGroup {
            id: (*id).into(),
            settings: fields.iter().map(show).collect(),
        })
        .collect()
}

fn storage(sources: &[Source]) -> CityStorage {
    let source = sources.iter().find(|one| one.table.contains_key("storage"));
    let part = |key: &str| {
        let table = source.and_then(|source| find(&source.table, key)?.as_table());
        table.into_iter().flatten()
    };
    let string = |value: &Value, key: &str| Some(value.get(key)?.as_str()?.to_owned());
    CityStorage {
        classes: part("storage.classes")
            .map(|(name, store)| StorageClass {
                name: name.clone(),
                store: store.as_str().unwrap_or_default().to_owned(),
            })
            .collect(),
        stores: part("storage.bindings")
            .map(|(name, store)| StorageStore {
                name: name.clone(),
                provider: string(store, "provider").unwrap_or_default(),
                path: string(store, "path"),
            })
            .collect(),
        file: source.map(|source| source.name.clone()),
    }
}

/// Only `city.toml` and `pack.toml` are changed, so only their patches can be edited.
fn patches(source: &Source) -> Vec<CityPatch> {
    let mut found = Vec::new();
    for kind in PatchKind::ALL {
        let list = find(&source.table, &format!("patches.{}", kind.table()));
        let list = list.and_then(Value::as_array);
        for (at, patch) in list.into_iter().flatten().enumerate() {
            let Some(patch) = patch.as_table() else {
                continue;
            };
            let string = |key: &str| Some(patch.get(key)?.as_str()?.to_owned());
            let Some((name, rig)) = edit::target(kind, string) else {
                continue;
            };
            let fields = kind.fields().iter().filter(|field| {
                let value = find(patch, field.key);
                value.is_none_or(|value| fits_form(field.kind, value))
            });
            let known = |key: &str| {
                kind.target().contains(&key)
                    || fields
                        .clone()
                        .any(|field| field.key.split('.').next() == Some(key))
            };
            let settings = fields.clone().map(|field| {
                let value = find(patch, field.key).and_then(|value| text(field.kind, value));
                field.show(value, None)
            });
            found.push(CityPatch {
                place: PatchPlace {
                    file: source.name.clone(),
                    kind,
                    at: Some(at as u32),
                    name,
                    rig,
                },
                settings: settings.collect(),
                others: patch.keys().filter(|key| !known(key)).cloned().collect(),
            });
        }
    }
    found
}

fn offers(shown: &Json, origins: &[SettingOrigin]) -> Vec<PatchOffer> {
    let list = |at: &str| shown.pointer(at).and_then(Json::as_array);
    let string = |value: &Json, key: &str| {
        let text = value.get(key).and_then(Json::as_str);
        text.filter(|text| !text.is_empty()).map(str::to_owned)
    };
    let target = |name: String| PatchTarget { name, rig: None };
    PatchKind::ALL
        .into_iter()
        .map(|kind| PatchOffer {
            kind,
            settings: kind.fields().iter().map(|f| f.show(None, None)).collect(),
            targets: match kind {
                PatchKind::Agent => {
                    let agents = origins.iter().filter(|one| one.kind == OriginKind::Agent);
                    let split = |name: &str| match name.rsplit_once('/') {
                        Some((rig, name)) => (name.to_owned(), Some(rig.to_owned())),
                        None => (name.to_owned(), None),
                    };
                    let mut targets: Vec<_> = agents
                        .map(|agent| split(&agent.name))
                        .map(|(name, rig)| PatchTarget { name, rig })
                        .collect();
                    // `*` is the agent of this name in the city and in every rig.
                    let in_rigs = targets.iter().filter(|one| one.rig.is_some());
                    let names: BTreeSet<_> = in_rigs.map(|one| one.name.clone()).collect();
                    targets.extend(names.into_iter().map(|name| PatchTarget {
                        name,
                        rig: Some("*".into()),
                    }));
                    targets
                }
                PatchKind::Rig => {
                    let rigs = list("/config/Rigs").into_iter().flatten();
                    rigs.filter_map(|rig| string(rig, "Name"))
                        .map(target)
                        .collect()
                }
                PatchKind::Provider => {
                    let all = shown.pointer("/config/Providers").and_then(Json::as_object);
                    let names = all.into_iter().flatten().map(|(name, _)| name.clone());
                    names.map(target).collect()
                }
                PatchKind::NamedSession => {
                    let all = list("/config/NamedSessions").into_iter().flatten();
                    all.filter_map(|one| {
                        Some(PatchTarget {
                            name: string(one, "Template")?,
                            rig: string(one, "Dir"),
                        })
                    })
                    .collect()
                }
                PatchKind::GithubMonitor => {
                    let all = list("/config/GitHub/PRMonitors").into_iter().flatten();
                    all.filter_map(|one| string(one, "Name"))
                        .map(target)
                        .collect()
                }
            },
        })
        .collect()
}

fn origins(
    shown: &Json,
    explained: &str,
    sources: &[Source],
    patches: &[CityPatch],
) -> Vec<SettingOrigin> {
    let short = |path: &str| {
        let known = sources.iter().find(|source| source.path == path);
        known.map_or_else(|| path.to_owned(), |source| source.name.clone())
    };
    let mut found = Vec::new();
    let map = |at: &str| shown.pointer(at).and_then(Json::as_object);
    if let Some(workspace) = map("/provenance/Workspace") {
        let values: Vec<_> = workspace
            .iter()
            .map(|(key, from)| OriginValue {
                key: key.clone(),
                value: sources.iter().find_map(|source| {
                    let value = find(&source.table, "workspace")?.get(key)?;
                    text(SettingKind::Text, value).filter(|_| key != "env")
                }),
                from: short(from.as_str().unwrap_or_default()),
                patched: false,
            })
            .collect();
        if !values.is_empty() {
            found.push(SettingOrigin {
                kind: OriginKind::City,
                name: "workspace".into(),
                from: "city.toml".into(),
                values,
            });
        }
    }
    found.extend(agents(explained, &short, patches));
    for (name, from) in map("/provenance/Rigs").into_iter().flatten() {
        let patched = patches
            .iter()
            .filter(|patch| patch.place.kind == PatchKind::Rig && patch.place.name == *name);
        found.push(SettingOrigin {
            kind: OriginKind::Rig,
            name: name.clone(),
            from: short(from.as_str().unwrap_or_default()),
            values: patched.flat_map(patched_values).collect(),
        });
    }
    for source in sources {
        let providers = find(&source.table, "providers").and_then(Value::as_table);
        for (name, provider) in providers.into_iter().flatten() {
            let values = provider.as_table().into_iter().flatten();
            let own = values.map(|(key, value)| OriginValue {
                key: key.clone(),
                value: text(SettingKind::Text, value).filter(|_| key != "env"),
                from: source.name.clone(),
                patched: false,
            });
            let changed = patches.iter().filter(|patch| {
                patch.place.kind == PatchKind::Provider && patch.place.name == *name
            });
            found.push(SettingOrigin {
                kind: OriginKind::Provider,
                name: name.clone(),
                from: source.name.clone(),
                values: merged(own.collect(), changed),
            });
        }
    }
    found
}

fn patched_values(patch: &CityPatch) -> Vec<OriginValue> {
    let set = patch.settings.iter().filter_map(|setting| {
        Some(OriginValue {
            key: setting.key.clone(),
            value: (setting.kind != SettingKind::Names).then_some(setting.value.clone()?),
            from: patch.place.file.clone(),
            patched: true,
        })
    });
    set.collect()
}

/// The patches win over the values that were there before.
fn merged<'a>(
    mut own: Vec<OriginValue>,
    patches: impl Iterator<Item = &'a CityPatch>,
) -> Vec<OriginValue> {
    for value in patches.flat_map(patched_values) {
        own.retain(|one| one.key != value.key);
        own.push(value);
    }
    own
}

/// Reads `gc config explain`. It names the file with the agent as the origin of each value, also
/// when a patch set it, and the city for an agent of a pack. Both are corrected here.
fn agents(
    explained: &str,
    short: &impl Fn(&str) -> String,
    patches: &[CityPatch],
) -> Vec<SettingOrigin> {
    let mut found: Vec<SettingOrigin> = Vec::new();
    for line in explained.lines() {
        if let Some(name) = line.strip_prefix("Agent: ") {
            found.push(SettingOrigin {
                kind: OriginKind::Agent,
                name: name.trim().to_owned(),
                from: String::new(),
                values: Vec::new(),
            });
            continue;
        }
        let Some(agent) = found.last_mut() else {
            continue;
        };
        if let Some(path) = line.strip_prefix("  source: ") {
            agent.from = match pack_of(&agent.name) {
                Some(pack) => pack.to_owned(),
                None => short(path.trim()),
            };
        } else if let Some((key, rest)) = line.split_once(" = ") {
            let key = key.trim();
            let value = rest.rsplit_once("  # ").map_or(rest, |(value, _)| value);
            let value = (!key.starts_with("env.")).then_some(value.trim().to_owned());
            agent.values.push(OriginValue {
                key: key.to_owned(),
                value,
                from: agent.from.clone(),
                patched: false,
            });
        }
    }
    for agent in &mut found {
        let (rig, name) = match agent.name.rsplit_once('/') {
            Some((rig, name)) => (Some(rig), name),
            None => (None, agent.name.as_str()),
        };
        let bare = name.rsplit('.').next().unwrap_or(name);
        for patch in patches {
            let place = &patch.place;
            let same_rig = place.rig.as_deref() == rig || place.rig.as_deref() == Some("*");
            if place.kind != PatchKind::Agent
                || !same_rig
                || (place.name != name && place.name != bare)
            {
                continue;
            }
            for value in patched_values(patch) {
                let is_same =
                    |key: &str| key == value.key || (value.key == "env" && key.starts_with("env."));
                for one in agent.values.iter_mut().filter(|one| is_same(&one.key)) {
                    one.from.clone_from(&value.from);
                    one.patched = true;
                }
            }
        }
    }
    found
}

/// The name that the pack of an agent has in the city: `tide` of `web/tide.reviewer`.
fn pack_of(agent: &str) -> Option<&str> {
    let name = agent.rsplit('/').next().unwrap_or(agent);
    name.rsplit_once('.').map(|(pack, _)| pack)
}

#[cfg(all(test, unix))]
mod tests;

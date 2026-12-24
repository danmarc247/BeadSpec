//! Changes single values in `city.toml` and `pack.toml`. Comments and everything else stay.
use super::fields::{check, Field, GROUPS};
use super::model::*;
use toml_edit::{Array, ArrayOfTables, DocumentMut, InlineTable, Item, Table, TableLike, Value};

/// The classes of Gas City that can be kept apart from the beads.
const CLASSES: [&str; 5] = ["graph", "sessions", "messaging", "orders", "nudges"];
const STORE: &str = "infra";
const DEFAULT_PATH: &str = ".gc/store";

/// `pack.toml` and `city.toml` after the edits. `None` for a file that does not exist.
pub(crate) fn apply(
    [pack, city]: [Option<&str>; 2],
    edits: &[CityEdit],
) -> Result<[Option<String>; 2], String> {
    let mut documents = [("pack.toml", pack), ("city.toml", city)]
        .map(|(name, text)| (name, text.map(|text| text.parse::<DocumentMut>())));
    for edit in edits {
        let file = match edit {
            CityEdit::Patch { place, .. } | CityEdit::RemovePatch { place } => place.file.as_str(),
            CityEdit::Values { .. } | CityEdit::Storage { .. } => "city.toml",
        };
        let found = documents.iter_mut().find(|(name, _)| *name == file);
        let document = match found {
            Some((_, Some(Ok(document)))) => document,
            Some((_, Some(Err(_)))) => {
                return Err(format!("{file} has a mistake and cannot be read"))
            }
            _ => return Err(format!("The city has no {file}")),
        };
        match edit {
            CityEdit::Values { values } => {
                for one in values {
                    let field = GROUPS.iter().flat_map(|(_, fields)| fields.iter());
                    set(document.as_table_mut(), field, one)?;
                }
            }
            CityEdit::Storage { path } => storage(document, path.as_deref())?,
            CityEdit::Patch { place, values } => {
                let patch = patch(document, place)?;
                for one in values {
                    set(patch, place.kind.fields().iter(), one)?;
                }
            }
            CityEdit::RemovePatch { place } => remove_patch(document, place)?,
        }
    }
    Ok(documents.map(|(_, document)| Some(document?.ok()?.to_string())))
}

fn set<'a>(
    table: &mut Table,
    mut fields: impl Iterator<Item = &'a Field>,
    one: &SettingValue,
) -> Result<(), String> {
    let unknown = || format!("BeadSpec+ does not change the setting {}", one.key);
    let variable = one.key.strip_prefix("env.");
    let key = if variable.is_some() { "env" } else { &one.key };
    let field = fields.find(|field| field.key == key).ok_or_else(unknown)?;
    let path: Vec<&str> = match variable {
        // A variable can only be taken out.
        Some(name) if field.kind == SettingKind::Names && one.value.is_none() => vec!["env", name],
        Some(_) => return Err(unknown()),
        None => field.key.split('.').collect(),
    };
    match &one.value {
        None => {
            remove(table, &path);
            Ok(())
        }
        Some(value) => {
            check(field, value)?;
            insert(table, &path, item(field.kind, value))
        }
    }
}

fn item(kind: SettingKind, value: &str) -> Value {
    match kind {
        SettingKind::Number => value
            .parse::<i64>()
            .map_or_else(|_| value.into(), Value::from),
        SettingKind::Switch => (value == "true").into(),
        SettingKind::List => {
            let lines = value.lines().filter(|line| !line.trim().is_empty());
            Value::Array(lines.collect::<Array>())
        }
        SettingKind::Map => {
            let pairs = value.lines().filter_map(|line| line.split_once('='));
            Value::InlineTable(pairs.collect::<InlineTable>())
        }
        _ => value.into(),
    }
}

fn insert(table: &mut dyn TableLike, path: &[&str], mut value: Value) -> Result<(), String> {
    let [key, rest @ ..] = path else {
        return Ok(());
    };
    if rest.is_empty() {
        // The space and the comment behind the old value stay.
        if let Some(old) = table.get(key).and_then(Item::as_value) {
            *value.decor_mut() = old.decor().clone();
        }
        if let Some(item) = table.get_mut(key) {
            *item = Item::Value(value);
        } else {
            table.insert(key, Item::Value(value));
        }
        return Ok(());
    }
    let next = table.entry(key).or_insert_with(|| {
        let mut table = Table::new();
        table.set_implicit(true);
        Item::Table(table)
    });
    let next = next.as_table_like_mut();
    insert(
        next.ok_or_else(|| format!("{key} is not a table in this file"))?,
        rest,
        value,
    )
}

/// Also takes out the tables that are empty afterwards.
fn remove(table: &mut dyn TableLike, path: &[&str]) {
    let [key, rest @ ..] = path else { return };
    if rest.is_empty() {
        table.remove(key);
        return;
    }
    if let Some(next) = table.get_mut(key).and_then(Item::as_table_like_mut) {
        remove(next, rest);
        if next.is_empty() {
            table.remove(key);
        }
    }
}

fn storage(document: &mut DocumentMut, path: Option<&str>) -> Result<(), String> {
    let Some(path) = path else {
        document.remove("storage");
        return Ok(());
    };
    let path = path.trim();
    let path = if path.is_empty() { DEFAULT_PATH } else { path };
    if path.chars().any(char::is_control) || path.split(['/', '\\']).any(|part| part == "..") {
        return Err("This folder cannot be used for the store".into());
    }
    let root = document.as_table_mut();
    if root.contains_key("storage") {
        return Err("The storage of this city is already set".into());
    }
    insert(root, &["storage", "classes", "work"], "work".into())?;
    for class in CLASSES {
        insert(root, &["storage", "classes", class], STORE.into())?;
    }
    let store = ["storage", "bindings", STORE];
    insert(
        root,
        &[&store[..], &["provider"]].concat(),
        "sqlite-beads".into(),
    )?;
    insert(root, &[&store[..], &["path"]].concat(), path.into())
}

/// The table of an existing patch, or a new one with its target.
fn patch<'a>(document: &'a mut DocumentMut, place: &PatchPlace) -> Result<&'a mut Table, String> {
    if place.name.trim().is_empty() {
        return Err("Choose what the patch is about".into());
    }
    let patches = document.entry("patches").or_insert_with(|| {
        let mut table = Table::new();
        table.set_implicit(true);
        Item::Table(table)
    });
    let list = patches
        .as_table_mut()
        .map(|patches| {
            let empty = || Item::ArrayOfTables(ArrayOfTables::new());
            patches.entry(place.kind.table()).or_insert_with(empty)
        })
        .and_then(Item::as_array_of_tables_mut)
        .ok_or("The patches in this file are written in a form that BeadSpec+ does not change")?;
    let at = match place.at {
        Some(at) => at as usize,
        None => {
            let mut new = Table::new();
            new.insert(place.kind.target()[0], toml_edit::value(&place.name));
            if let Some(rig) = &place.rig {
                let key = match place.kind {
                    PatchKind::Agent => "rig",
                    _ => "dir",
                };
                new.insert(key, toml_edit::value(rig));
            }
            list.push(new);
            list.len() - 1
        }
    };
    list.get_mut(at)
        .filter(|table| place.at.is_none() || is_about(table, place))
        .ok_or_else(changed)
}

fn remove_patch(document: &mut DocumentMut, place: &PatchPlace) -> Result<(), String> {
    let patches = document.get_mut("patches").and_then(Item::as_table_mut);
    let patches = patches.ok_or_else(changed)?;
    let list = patches.get_mut(place.kind.table());
    let list = list.and_then(Item::as_array_of_tables_mut);
    let list = list.ok_or_else(changed)?;
    let at = place.at.ok_or_else(changed)? as usize;
    if !list.get(at).is_some_and(|table| is_about(table, place)) {
        return Err(changed());
    }
    list.remove(at);
    if list.is_empty() {
        patches.remove(place.kind.table());
        if patches.is_empty() {
            document.remove("patches");
        }
    }
    Ok(())
}

fn is_about(table: &Table, place: &PatchPlace) -> bool {
    let text = |key: &str| Some(table.get(key)?.as_str()?.to_owned());
    target(place.kind, text) == Some((place.name.clone(), place.rig.clone()))
}

fn changed() -> String {
    "The patches of the city were changed in the meantime. Look at them again".into()
}

/// Name and rig of a patch.
pub(super) fn target(
    kind: PatchKind,
    text: impl Fn(&str) -> Option<String>,
) -> Option<(String, Option<String>)> {
    let filled = |key: &str| text(key).filter(|text| !text.is_empty());
    match kind {
        PatchKind::Agent => Some((filled("name")?, filled("rig").or_else(|| filled("dir")))),
        PatchKind::NamedSession => Some((
            filled("template").or_else(|| filled("name"))?,
            filled("dir"),
        )),
        _ => Some((filled("name")?, None)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const CITY: &str = r#"# The city of the harbor
[workspace]
provider = "claude" # the usual one

[session]
startup_timeout = "60s"   # slow disk

[[patches.agent]]
name = "mayor"
suspended = true
env = { TOKEN = "secret", MODE = "a" }

[[patches.agent]]
name = "polecat"
rig = "web"
idle_timeout = "1h"
"#;

    fn value(key: &str, value: Option<&str>) -> SettingValue {
        SettingValue {
            key: key.into(),
            value: value.map(str::to_owned),
        }
    }

    fn city(text: &str, edit: CityEdit) -> Result<String, String> {
        let [pack, city] = apply([None, Some(text)], &[edit])?;
        assert_eq!(pack, None);
        Ok(city.unwrap())
    }

    fn place(at: Option<u32>, name: &str, rig: Option<&str>) -> PatchPlace {
        PatchPlace {
            file: "city.toml".into(),
            kind: PatchKind::Agent,
            at,
            name: name.into(),
            rig: rig.map(str::to_owned),
        }
    }

    #[test]
    fn a_value_is_changed_added_and_taken_out_and_the_rest_stays() {
        let edit = |values| city(CITY, CityEdit::Values { values });
        let new = edit(vec![
            value("session.startup_timeout", Some("90s")),
            value("session.provider", Some("subprocess")),
            value("events.rotation.enabled", Some("false")),
            value("events.rotation.max_size_bytes", Some("1000")),
        ])
        .unwrap();
        assert!(new.contains("# The city of the harbor"));
        assert!(new.contains("startup_timeout = \"90s\"   # slow disk\n"));
        assert!(new.contains("provider = \"claude\" # the usual one"));
        let table: toml::Table = new.parse().unwrap();
        assert_eq!(table["session"]["provider"].as_str(), Some("subprocess"));
        let rotation = &table["events"]["rotation"];
        assert_eq!(rotation["enabled"].as_bool(), Some(false));
        assert_eq!(rotation["max_size_bytes"].as_integer(), Some(1000));
        assert!(!new.contains("[events]\n"), "{new}");

        let without = city(
            &new,
            CityEdit::Values {
                values: vec![
                    value("events.rotation.enabled", None),
                    value("events.rotation.max_size_bytes", None),
                    value("session.provider", None),
                    value("session.startup_timeout", Some("60s")),
                    value("session.socket", None),
                ],
            },
        );
        assert_eq!(without.unwrap(), CITY);

        assert!(edit(vec![value("workspace.start_command", Some("x"))]).is_err());
        assert!(edit(vec![value("session.startup_timeout", Some("soon"))]).is_err());
        assert!(city("[session", CityEdit::Values { values: vec![] }).is_err());
    }

    #[test]
    fn the_state_of_the_city_gets_its_own_store_and_comes_back() {
        let split = |path: &str| CityEdit::Storage {
            path: Some(path.into()),
        };
        let new = city(CITY, split("")).unwrap();
        let table: toml::Table = new.parse().unwrap();
        let classes = table["storage"]["classes"].as_table().unwrap();
        assert_eq!(classes.len(), 6);
        assert_eq!(classes["work"].as_str(), Some("work"));
        assert_eq!(classes["nudges"].as_str(), Some("infra"));
        let store = &table["storage"]["bindings"]["infra"];
        assert_eq!(store["provider"].as_str(), Some("sqlite-beads"));
        assert_eq!(store["path"].as_str(), Some(".gc/store"));
        assert!(city(&new, split("")).is_err());
        assert!(city(CITY, split("../other")).is_err());
        assert_eq!(city(&new, CityEdit::Storage { path: None }).unwrap(), CITY);
    }

    #[test]
    fn a_patch_is_edited_added_and_removed() {
        let edit = |place, values| city(CITY, CityEdit::Patch { place, values });
        let new = edit(
            place(Some(1), "polecat", Some("web")),
            vec![
                value("idle_timeout", None),
                value("args", Some("--fast\n--model=x")),
                value("option_defaults", Some("effort=max")),
                value("pool.max", Some("3")),
            ],
        )
        .unwrap();
        let table: toml::Table = new.parse().unwrap();
        let patch = &table["patches"]["agent"][1];
        assert_eq!(patch["args"].as_array().unwrap().len(), 2);
        assert_eq!(patch["option_defaults"]["effort"].as_str(), Some("max"));
        assert_eq!(patch["pool"]["max"].as_integer(), Some(3));
        assert!(patch.get("idle_timeout").is_none());

        // The value of a variable is never entered, but the variable can go.
        let mayor = || place(Some(0), "mayor", None);
        let without = edit(mayor(), vec![value("env.TOKEN", None)]).unwrap();
        assert!(!without.contains("TOKEN") && without.contains("MODE"));
        assert!(edit(mayor(), vec![value("env.TOKEN", Some("x"))]).is_err());
        assert!(edit(mayor(), vec![value("env", Some("A=x"))]).is_err());

        let added = edit(
            place(None, "deacon", Some("web")),
            vec![value("suspended", Some("true"))],
        );
        let table: toml::Table = added.unwrap().parse().unwrap();
        let patch = &table["patches"]["agent"][2];
        assert_eq!(patch["name"].as_str(), Some("deacon"));
        assert_eq!(patch["rig"].as_str(), Some("web"));
        assert_eq!(patch["suspended"].as_bool(), Some(true));

        let remove = |text: &str, place| city(text, CityEdit::RemovePatch { place });
        // Another patch stands at this position now.
        assert!(remove(CITY, place(Some(0), "polecat", Some("web"))).is_err());
        let one = remove(CITY, mayor()).unwrap();
        assert!(!one.contains("mayor"));
        let none = remove(&one, place(Some(0), "polecat", Some("web"))).unwrap();
        assert!(!none.contains("patches"), "{none}");
    }

    #[test]
    fn a_first_patch_works_without_the_table() {
        let edit = CityEdit::Patch {
            place: PatchPlace {
                kind: PatchKind::NamedSession,
                ..place(None, "mayor", None)
            },
            values: vec![value("mode", Some("on_demand"))],
        };
        let new = city("[workspace]\n", edit).unwrap();
        assert!(
            new.contains("[[patches.named_session]]\ntemplate = \"mayor\"\nmode = \"on_demand\"\n")
        );
        assert!(!new.contains("[patches]\n"));
    }
}

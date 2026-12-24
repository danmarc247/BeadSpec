//! Reads and changes the one entry BeadSpec+ has in a configuration file of a coding agent.
//!
//! These files belong to the person and can hold secrets. So nothing here returns text of
//! other entries, errors name only a line, and everything outside our entry must be the same
//! after a change.
use jsonc_parser::cst::{CstInputValue, CstObject, CstRootNode};
use jsonc_parser::ParseOptions;
use serde_json::{Map, Value};
use toml_edit::{DocumentMut, Item, Table, TableLike};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    /// Plain JSON. A comment is an error, because the agent would refuse the file.
    Json,
    /// JSON with comments and trailing commas.
    Jsonc,
    Toml,
}

/// The settings that say how to start the server. BeadSpec+ owns these. Everything else in
/// the entry, such as time limits and permissions, stays with the person.
const OUR_KEYS: [&str; 6] = ["type", "command", "args", "url", "serverUrl", "httpUrl"];
const URL_KEYS: [&str; 3] = ["url", "serverUrl", "httpUrl"];

/// Settings in the order in which they are written.
pub type Fields = Vec<(&'static str, Value)>;

#[derive(Debug, Clone, PartialEq)]
pub struct Entry {
    /// Our settings, in a form that can be compared.
    pub ours: Value,
    /// The whole entry. It can hold secrets: only for handing it back to the agent.
    pub whole: Value,
    /// The person switched the server off.
    pub off: bool,
    /// Whether the entry leads to a web address instead of a program.
    pub remote: bool,
}

/// Leaves out what means the same as nothing.
fn comparable<'a>(settings: impl Iterator<Item = (&'a str, &'a Value)>) -> Value {
    settings
        .filter(|(key, _)| OUR_KEYS.contains(key))
        .filter(|(key, value)| match *key {
            "type" => *value != "stdio",
            "args" => value.as_array().is_none_or(|args| !args.is_empty()),
            _ => true,
        })
        .map(|(key, value)| (key.to_owned(), value.clone()))
        .collect::<Map<_, _>>()
        .into()
}

pub fn comparable_fields(fields: &Fields) -> Value {
    comparable(fields.iter().map(|(key, value)| (*key, value)))
}

fn unusual(what: &str) -> String {
    format!("{what} has a form that BeadSpec+ does not support")
}

fn bad_line(line: usize) -> String {
    format!("it has an error in line {line}")
}

fn parse_json(format: Format, text: &str) -> Result<CstRootNode, String> {
    let relaxed = format == Format::Jsonc;
    if !relaxed && !text.trim().is_empty() {
        // The parser below keeps comments, and does not report them.
        serde_json::from_str::<serde::de::IgnoredAny>(text)
            .map_err(|error| bad_line(error.line()))?;
    }
    let options = ParseOptions {
        allow_comments: relaxed,
        allow_trailing_commas: relaxed,
        allow_loose_object_property_names: false,
        allow_missing_commas: false,
        allow_single_quoted_strings: false,
        allow_hexadecimal_numbers: false,
        allow_unary_plus_numbers: false,
        allow_bare_decimal_point_numbers: false,
        allow_non_finite_numbers: false,
        allow_extended_string_escapes: false,
    };
    CstRootNode::parse(text, &options).map_err(|error| bad_line(error.line_display()))
}

fn parse_toml(text: &str) -> Result<DocumentMut, String> {
    text.parse::<DocumentMut>().map_err(|error| {
        let start = error.span().map_or(0, |span| span.start.min(text.len()));
        bad_line(
            text.as_bytes()[..start]
                .iter()
                .filter(|b| **b == b'\n')
                .count()
                + 1,
        )
    })
}

/// The file as plain values, to look things up and to compare before and after.
fn values(format: Format, text: &str) -> Result<Value, String> {
    if format == Format::Toml {
        let document = parse_toml(text)?;
        let plain: toml::Value = toml::from_str(&document.to_string())
            .map_err(|_| "it cannot be read as TOML".to_owned())?;
        return serde_json::to_value(plain).map_err(|_| "it cannot be read as TOML".into());
    }
    match parse_json(format, text)?.value() {
        None => Ok(Value::Object(Map::new())),
        Some(value) => value
            .to_serde_value()
            .ok_or_else(|| "it cannot be read as JSON".into()),
    }
}

/// Refuses a name that is written twice: which one counts differs between programs.
fn check_names(object: &CstObject, place: &[&str]) -> Result<(), String> {
    let Some((name, rest)) = place.split_first() else {
        return Ok(());
    };
    let mut found = object
        .properties()
        .into_iter()
        .filter(|property| property.decoded_name().as_deref() == Some(name));
    let first = found.next();
    if found.next().is_some() {
        return Err(format!("it has “{name}” twice"));
    }
    match first.and_then(|property| property.object_value()) {
        Some(inner) => check_names(&inner, rest),
        None => Ok(()),
    }
}

/// The entry at `place`, whose last part is its name.
pub fn read(format: Format, text: &str, place: &[&str]) -> Result<Option<Entry>, String> {
    let (_, text) = split_bom(text);
    let mut value = &values(format, text)?;
    if format != Format::Toml {
        if let Some(root) = parse_json(format, text)?.object_value() {
            check_names(&root, place)?;
        }
    }
    for (depth, name) in place.iter().enumerate() {
        let Value::Object(object) = value else {
            return Err(match depth {
                0 => unusual("it"),
                _ => unusual(&format!("“{}” in it", place[depth - 1])),
            });
        };
        match object.get(*name) {
            Some(inner) => value = inner,
            None => return Ok(None),
        }
    }
    let Value::Object(entry) = value else {
        return Err(unusual(&format!("“{}” in it", place[place.len() - 1])));
    };
    Ok(Some(Entry {
        ours: comparable(entry.iter().map(|(key, value)| (key.as_str(), value))),
        whole: value.clone(),
        off: entry.get("enabled") == Some(&Value::Bool(false))
            || entry.get("disabled") == Some(&Value::Bool(true)),
        remote: URL_KEYS.iter().any(|key| entry.contains_key(*key)),
    }))
}

fn split_bom(text: &str) -> (&str, &str) {
    match text.strip_prefix('\u{feff}') {
        Some(rest) => ("\u{feff}", rest),
        None => ("", text),
    }
}

fn json_input(value: &Value) -> CstInputValue {
    match value {
        Value::Null => CstInputValue::Null,
        Value::Bool(value) => (*value).into(),
        Value::Number(number) => CstInputValue::Number(number.to_string()),
        Value::String(text) => text.as_str().into(),
        Value::Array(items) => CstInputValue::Array(items.iter().map(json_input).collect()),
        Value::Object(fields) => CstInputValue::Object(
            fields
                .iter()
                .map(|(key, value)| (key.clone(), json_input(value)))
                .collect(),
        ),
    }
}

fn json_object(fields: &Fields) -> CstInputValue {
    let fields = fields.iter();
    CstInputValue::Object(
        fields
            .map(|(key, value)| ((*key).to_owned(), json_input(value)))
            .collect(),
    )
}

fn toml_input(value: &Value) -> toml_edit::Value {
    match value {
        Value::Bool(value) => (*value).into(),
        Value::Array(items) => {
            toml_edit::Value::Array(items.iter().map(toml_input).collect::<toml_edit::Array>())
        }
        Value::String(text) => text.as_str().into(),
        // Our settings are texts, lists and switches.
        other => other.to_string().into(),
    }
}

/// What a change did, so that it can be undone later without leaving anything behind.
#[derive(Debug, Clone, PartialEq)]
pub struct Written {
    pub text: String,
    /// How many of the groups around the entry did not exist before.
    pub new_groups: usize,
}

/// Writes `ours` into the entry. `fresh` is added only when the entry is new, or is replaced
/// as a whole because it led to a web address.
pub fn write(
    format: Format,
    text: &str,
    place: &[&str],
    ours: &Fields,
    fresh: &Fields,
) -> Result<Written, String> {
    let before = read(format, text, place)?;
    let (bom, body) = split_bom(text);
    let update = before.as_ref().is_some_and(|entry| !entry.remote);
    let all: Fields = if update {
        ours.clone()
    } else {
        ours.iter().chain(fresh).cloned().collect()
    };
    let (new, new_groups) = if format == Format::Toml {
        write_toml(body, place, &all, update)?
    } else {
        write_json(format, body, place, &all, update)?
    };
    let text = format!("{bom}{new}");
    check_untouched(format, body, &new, place)?;
    let after = read(format, &text, place)?;
    if after.is_none_or(|entry| entry.ours != comparable_fields(ours)) {
        return Err("the change did not give the expected result".into());
    }
    Ok(Written { text, new_groups })
}

fn write_json(
    format: Format,
    body: &str,
    place: &[&str],
    fields: &Fields,
    update: bool,
) -> Result<(String, usize), String> {
    let (name, groups) = place.split_last().ok_or("no place given")?;
    let root = parse_json(format, if body.trim().is_empty() { "{}\n" } else { body })?;
    let mut object = root.object_value_or_create().ok_or_else(|| unusual("it"))?;
    let mut new_groups = 0;
    for group in groups {
        new_groups += usize::from(object.get(group).is_none());
        object = object
            .object_value_or_create(group)
            .ok_or_else(|| unusual(&format!("“{group}” in it")))?;
    }
    match object.get(name) {
        Some(entry) if update => {
            let entry = entry.object_value().ok_or_else(|| unusual("the entry"))?;
            for (key, value) in fields {
                match entry.get(key) {
                    Some(setting)
                        if setting.value().and_then(|v| v.to_serde_value()).as_ref()
                            == Some(value) => {}
                    Some(setting) => setting.set_value(json_input(value)),
                    None => {
                        entry.append(key, json_input(value));
                    }
                }
            }
        }
        Some(entry) => entry.set_value(json_object(fields)),
        None => {
            object.append(name, json_object(fields));
        }
    }
    Ok((root.to_string(), new_groups))
}

fn write_toml(
    body: &str,
    place: &[&str],
    fields: &Fields,
    update: bool,
) -> Result<(String, usize), String> {
    let mut document = parse_toml(body)?;
    let [group, name] = place else {
        return Err("no place given".into());
    };
    let new_groups = usize::from(document.get(group).is_none());
    let mut table = Table::new();
    for (key, value) in fields {
        table.insert(key, Item::Value(toml_input(value)));
    }
    if !update
        && document
            .get(group)
            .and_then(|servers| servers.get(name))
            .is_none()
    {
        // Adding at the end leaves every byte before it as it is.
        let newline = if body.contains("\r\n") { "\r\n" } else { "\n" };
        let gap = match body {
            "" => "",
            _ if body.ends_with('\n') => newline,
            _ => &newline.repeat(2),
        };
        let lines = table.to_string().replace('\n', newline);
        let text = format!("{body}{gap}[{group}.{name}]{newline}{lines}");
        if read(Format::Toml, &text, place).is_ok_and(|entry| entry.is_some()) {
            return Ok((text, new_groups));
        }
    }
    let servers = document
        .entry(group)
        .or_insert_with(|| {
            let mut table = Table::new();
            table.set_implicit(true);
            Item::Table(table)
        })
        .as_table_like_mut()
        .ok_or_else(|| unusual(&format!("“{group}” in it")))?;
    match servers.get_mut(name).and_then(Item::as_table_like_mut) {
        Some(entry) if update => {
            for (key, value) in fields {
                let mut value = toml_input(value);
                match entry.get_mut(key).and_then(Item::as_value_mut) {
                    Some(old) => {
                        *value.decor_mut() = old.decor().clone();
                        *old = value;
                    }
                    None => {
                        entry.insert(key, Item::Value(value));
                    }
                }
            }
        }
        _ => {
            let inline =
                servers.get(name).is_some_and(Item::is_inline_table) || document_is_inline(servers);
            let item = if inline {
                Item::Value(table.into_inline_table().into())
            } else {
                Item::Table(table)
            };
            servers.insert(name, item);
        }
    }
    Ok((toml_text(&document, body), new_groups))
}

/// The parser turns line ends into `\n`, except in texts of more than one line. So every line
/// gets the line end back that it had, and new ones that of the first line.
fn toml_text(document: &DocumentMut, original: &str) -> String {
    let text = document.to_string();
    if !original.contains("\r\n") {
        return text;
    }
    let bare = |line: &str| line.trim_end_matches(['\r', '\n']).to_owned();
    let old: Vec<&str> = original.split_inclusive('\n').collect();
    let new: Vec<&str> = text.split_inclusive('\n').collect();
    let shorter = old.len().min(new.len());
    let same = |(a, b): &(&&str, &&str)| bare(a) == bare(b);
    let start = old.iter().zip(&new).take_while(same).count();
    let end = (old.iter().rev().zip(new.iter().rev()))
        .take(shorter - start)
        .take_while(same)
        .count();
    let newline = if old[0].ends_with("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    let changed = new[start..new.len() - end].iter().enumerate();
    let changed = changed.map(|(index, line)| {
        let before = old.get(start + index).filter(|old| old.ends_with('\n'));
        let ending = match before {
            _ if !line.ends_with('\n') => "",
            Some(before) if before.ends_with("\r\n") => "\r\n",
            Some(_) => "\n",
            None => newline,
        };
        bare(line) + ending
    });
    let mut text = old[..start].concat();
    text.extend(changed);
    text + &old[old.len() - end..].concat()
}

fn document_is_inline(table: &dyn TableLike) -> bool {
    table
        .iter()
        .next()
        .is_some_and(|(_, item)| item.is_inline_table())
        || table.is_dotted()
}

/// Takes the entry out, and up to `our_groups` groups around it that are empty then.
pub fn remove(
    format: Format,
    text: &str,
    place: &[&str],
    our_groups: usize,
) -> Result<String, String> {
    if read(format, text, place)?.is_none() {
        return Ok(text.to_owned());
    }
    let (bom, body) = split_bom(text);
    let new = if format == Format::Toml {
        remove_toml(body, place, our_groups)?
    } else {
        remove_json(format, body, place, our_groups)?
    };
    check_untouched(format, body, &new, place)?;
    let text = format!("{bom}{new}");
    match read(format, &text, place)? {
        None => Ok(text),
        Some(_) => Err("the change did not give the expected result".into()),
    }
}

fn remove_json(
    format: Format,
    body: &str,
    place: &[&str],
    our_groups: usize,
) -> Result<String, String> {
    let root = parse_json(format, body)?;
    let mut objects = vec![root.object_value().ok_or_else(|| unusual("it"))?];
    for group in &place[..place.len() - 1] {
        let inner = objects[objects.len() - 1].object_value(group);
        objects.push(inner.ok_or_else(|| unusual("it"))?);
    }
    for (step, (object, name)) in objects.iter().zip(place).rev().enumerate() {
        let empty = step == 0
            || objects[place.len() - step]
                .children()
                .iter()
                .all(|child| child.is_token() || child.is_whitespace() || child.is_newline());
        if step > our_groups || !empty {
            break;
        }
        if let Some(property) = object.get(name) {
            property.remove();
        }
    }
    Ok(root.to_string())
}

fn remove_toml(body: &str, place: &[&str], our_groups: usize) -> Result<String, String> {
    let [group, name] = place else {
        return Err("no place given".into());
    };
    let mut document = parse_toml(body)?;
    let servers = document
        .get_mut(group)
        .and_then(Item::as_table_like_mut)
        .ok_or_else(|| unusual("it"))?;
    let removed = servers.remove(name);
    let empty = servers.is_empty();
    if empty && our_groups > 0 {
        document.remove(group);
    }
    // Comments above our entry are the person's: they were there first, or were put there.
    if let Some(Item::Table(table)) = removed {
        let above = table.decor().prefix().and_then(|text| text.as_str());
        if let (Some(above), Some(position)) = (above, table.position()) {
            if above.contains('#') {
                let above = above
                    .strip_suffix("\r\n")
                    .or(above.strip_suffix('\n'))
                    .unwrap_or(above);
                let above = if above.ends_with('\n') {
                    above.to_owned()
                } else {
                    format!("{above}\n")
                };
                keep_comment(&mut document, &above, position);
            }
        }
    }
    Ok(toml_text(&document, body))
}

/// Puts a comment in front of whatever follows `position` in the file.
fn keep_comment(document: &mut DocumentMut, comment: &str, position: isize) {
    fn next_position(table: &Table, after: isize) -> Option<isize> {
        table
            .iter()
            .filter_map(|(_, item)| item.as_table())
            .flat_map(|inner| {
                [
                    inner
                        .position()
                        .filter(|p| *p > after && !inner.is_implicit()),
                    next_position(inner, after),
                ]
            })
            .flatten()
            .min()
    }
    fn at(table: &mut Table, position: isize) -> Option<&mut Table> {
        for (_, item) in table.iter_mut() {
            if let Some(inner) = item.as_table_mut() {
                if inner.position() == Some(position) && !inner.is_implicit() {
                    return Some(inner);
                }
                if let Some(found) = at(inner, position) {
                    return Some(found);
                }
            }
        }
        None
    }
    let next = next_position(document.as_table(), position);
    if let Some(table) = next.and_then(|next| at(document.as_table_mut(), next)) {
        let old = table
            .decor()
            .prefix()
            .and_then(|text| text.as_str())
            .unwrap_or_default();
        let new = format!("{comment}{old}");
        table.decor_mut().set_prefix(new);
    } else {
        let old = document.trailing().as_str().unwrap_or_default().to_owned();
        document.set_trailing(format!("{comment}{old}"));
    }
}

/// The last guard before a file is written: other settings must be exactly the same.
fn check_untouched(
    format: Format,
    before: &str,
    after: &str,
    place: &[&str],
) -> Result<(), String> {
    fn without(value: &mut Value, place: &[&str]) {
        let (Value::Object(object), Some((name, rest))) = (value, place.split_first()) else {
            return;
        };
        if rest.is_empty() {
            object.remove(*name);
        } else if let Some(inner) = object.get_mut(*name) {
            without(inner, rest);
            if inner.as_object().is_some_and(Map::is_empty) {
                object.remove(*name);
            }
        }
    }
    let [mut before, mut after] = [values(format, before)?, values(format, after)?];
    without(&mut before, place);
    without(&mut after, place);
    if before == after {
        Ok(())
    } else {
        Err("the change would have touched other settings".into())
    }
}

/// How the entry looks in the file, for a person to read.
pub fn show(format: Format, place: &[&str], fields: &Fields) -> Vec<String> {
    let name = place.last().copied().unwrap_or_default();
    if format == Format::Toml {
        let settings = fields
            .iter()
            .map(|(key, value)| format!("{key} = {}", toml_input(value)));
        return std::iter::once(format!("[{}]", place.join(".")))
            .chain(settings)
            .collect();
    }
    let last = fields.len().saturating_sub(1);
    let settings = fields.iter().enumerate().map(|(index, (key, value))| {
        let comma = if index == last { "" } else { "," };
        format!("  \"{key}\": {value}{comma}")
    });
    std::iter::once(format!("\"{name}\": {{"))
        .chain(settings)
        .chain(std::iter::once("}".to_owned()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use Format::{Json, Jsonc, Toml};

    const JSON_PLACE: [&str; 2] = ["mcpServers", "beadspec"];
    const TOML_PLACE: [&str; 2] = ["mcp_servers", "beadspec"];

    fn fields(command: &str) -> Fields {
        vec![("command", json!(command)), ("args", json!([]))]
    }

    fn add(format: Format, text: &str) -> Written {
        let place = if format == Toml {
            TOML_PLACE
        } else {
            JSON_PLACE
        };
        write(format, text, &place, &fields("/opt/beadspec-mcp"), &vec![]).unwrap()
    }

    fn undo(format: Format, written: &Written) -> String {
        let place = if format == Toml {
            TOML_PLACE
        } else {
            JSON_PLACE
        };
        remove(format, &written.text, &place, written.new_groups).unwrap()
    }

    #[test]
    fn a_new_file_holds_only_our_entry() {
        let text = add(Json, "").text;
        assert_eq!(
            text,
            "{\n  \"mcpServers\": {\n    \"beadspec\": {\n      \"command\": \"/opt/beadspec-mcp\",\n      \"args\": []\n    }\n  }\n}\n"
        );
        let text = add(Toml, "").text;
        assert_eq!(
            text,
            "[mcp_servers.beadspec]\ncommand = \"/opt/beadspec-mcp\"\nargs = []\n"
        );
    }

    /// Everything a person wrote is still there afterwards, and is as before once our entry
    /// is taken out again.
    #[test]
    fn adding_and_removing_leaves_a_file_as_it_was() {
        let json = [
            "{\n  \"theme\": \"dark\"\n}\n",
            "{\n\t\"mcpServers\": {\n\t\t\"other\": {\n\t\t\t\"command\": \"x\",\n\t\t\t\"env\": { \"KEY\": \"s3cret\" }\n\t\t}\n\t}\n}",
            "{\r\n  \"b\": 1,\r\n  \"a\": \"ü\"\r\n}\r\n",
            "\u{feff}{\n  \"a\": 1\n}\n",
        ];
        let jsonc = [
            "// mine\n{\n  // servers\n  \"mcpServers\": {\n    /* one */\n    \"other\": { \"url\": \"https://x\" }, // two\n  },\n  \"z\": [1, 2,],\n}\n// end\n",
            "{\n  \"mcpServers\": {\n    \"other\": {\n      \"command\": \"x\"\n    } // no comma\n  }\n}\n",
        ];
        let toml = [
            "# top\nmodel = \"m\" # why\n\n[mcp_servers.other]\ncommand = \"x\"\nenv = { KEY = \"s3cret\" }\n",
            "model = \"m\"\r\n\r\n[tui]\r\nx = 1\r\n",
            "a = 1\n# the end of my file\n",
            "[mcp_servers.other]\ncommand = \"x\"\n\n[tui]\nx = 1\n\n# last words\n",
        ];
        let cases = (json.map(|text| (Json, text)).into_iter())
            .chain(jsonc.map(|text| (Jsonc, text)))
            .chain(toml.map(|text| (Toml, text)));
        for (format, text) in cases {
            let written = add(format, text);
            let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
            for line in text.split(newline) {
                let [line, all] = [line, &written.text].map(|text| text.replace(',', ""));
                assert!(all.contains(&line), "{line:?} in {all}");
            }
            if text.contains("\r\n") {
                assert_eq!(
                    written.text.matches('\n').count(),
                    written.text.matches("\r\n").count()
                );
            }
            assert_eq!(undo(format, &written), text);
            assert_eq!(add(format, &written.text).text, written.text, "twice");
        }
    }

    #[test]
    fn an_update_keeps_what_the_person_set() {
        let text = "{\n  \"mcpServers\": {\n    \"beadspec\": {\n      // slow disk\n      \"timeout\": 9,\n      \"command\": \"/old\", // here\n      \"env\": { \"A\": \"b\" }\n    }\n  }\n}\n";
        let new = add(Jsonc, text).text;
        assert_eq!(
            new.replace("/opt/beadspec-mcp", "/old")
                .replace(",\n      \"args\": []", ""),
            text
        );
        let text = "[mcp_servers.beadspec]\ncommand = \"/old\" # here\ndefault_tools_approval_mode = \"prompt\"\nargs = []\n\n[mcp_servers.beadspec.tools.issue_list]\napproval_mode = \"approve\"\n";
        let new = add(Toml, text).text;
        assert_eq!(new.replace("/opt/beadspec-mcp", "/old"), text);
    }

    #[test]
    fn unusual_but_valid_toml_works() {
        for text in [
            "mcp_servers = { other = { command = \"x\" } }\n",
            "mcp_servers.other.command = \"x\"\n",
            "[mcp_servers]\nother = { command = \"x\" }\n",
            "[mcp_servers]\n",
            "[mcp_servers.beadspec]\nurl = \"https://x\"\nbearer_token_env_var = \"T\"\n",
        ] {
            let new = add(Toml, text).text;
            let entry = read(Toml, &new, &TOML_PLACE).unwrap().unwrap();
            assert_eq!(entry.ours, json!({"command": "/opt/beadspec-mcp"}));
            assert!(!entry.remote && !new.contains("bearer"), "{new}");
        }
    }

    #[test]
    fn a_comment_above_our_entry_survives_its_removal() {
        let text = "[a]\nx = 1\n\n# about servers\n[mcp_servers.beadspec]\ncommand = \"x\"\n\n# about b\n[b]\ny = 2\n";
        let new = remove(Toml, text, &TOML_PLACE, 0).unwrap();
        assert!(
            new.contains("# about servers\n") && new.contains("# about b\n[b]"),
            "{new}"
        );
        assert!(!new.contains("beadspec"));
    }

    #[test]
    fn mixed_line_ends_stay_as_they_are() {
        let text = "a = 1\r\nb = 2\n\n[mcp_servers.beadspec]\r\ncommand = \"/old\"\nargs = []\n\n[tui]\r\nx = \"\"\"\r\ny\nz\"\"\"\n";
        let new = add(Toml, text).text;
        assert_eq!(new, text.replace("/old", "/opt/beadspec-mcp"));
        let new = remove(Toml, text, &TOML_PLACE, 0).unwrap();
        assert!(new.starts_with("a = 1\r\nb = 2\n"), "{new:?}");
        assert!(
            new.ends_with("[tui]\r\nx = \"\"\"\r\ny\nz\"\"\"\n"),
            "{new:?}"
        );
    }

    #[test]
    fn long_texts_with_windows_line_ends_do_not_stop_an_update() {
        let text = "[mcp_servers.beadspec]\r\ncommand = \"/old\"\r\nargs = []\r\n\r\n[tui]\r\nx = \"\"\"\r\ny\r\n\"\"\"\r\n";
        let new = add(Toml, text).text;
        assert_eq!(new, text.replace("/old", "/opt/beadspec-mcp"));
        assert!(remove(Toml, text, &TOML_PLACE, 1)
            .unwrap()
            .ends_with("\r\ny\r\n\"\"\"\r\n"));
    }

    #[test]
    fn comments_around_our_entry_stay_when_it_goes() {
        let text = "{\n  \"mcpServers\": {\n    // one\n    \"a\": {}, // two\n    // three\n    \"beadspec\": { \"command\": \"x\" }, // four\n    // five\n    \"b\": {} // six\n    // seven\n  }\n}\n";
        let last = text.replace("\"b\": {} ", "");
        let only = last.replace("\"a\": {}, ", "");
        for text in [text, &last, &only] {
            let new = remove(Jsonc, text, &JSON_PLACE, 1).unwrap();
            for word in ["one", "two", "three", "five", "six", "seven"] {
                assert!(new.contains(&format!("// {word}\n")), "{word}: {new}");
            }
        }
    }

    #[test]
    fn a_group_that_was_there_before_stays() {
        let text = "{\n  \"mcpServers\": {}\n}\n";
        let written = add(Json, text);
        assert_eq!(written.new_groups, 0);
        assert_eq!(
            values(Json, &undo(Json, &written)).unwrap(),
            json!({"mcpServers": {}})
        );
    }

    #[test]
    fn a_file_that_cannot_be_understood_is_refused_without_its_content() {
        for (format, text) in [
            (Json, "{\n  \"token\": \"s3cret\"\n  \"b\": 1\n}"),
            (Json, "{ // s3cret\n}"),
            (Jsonc, "{ s3cret: 1 }"),
            (Jsonc, "[\"s3cret\"]"),
            (Json, "{\"mcpServers\": [\"s3cret\"]}"),
            (Json, "{\"mcpServers\": null}"),
            (Json, "{\"mcpServers\": {\"beadspec\": \"s3cret\"}}"),
            (
                Json,
                "{\"mcpServers\": {}, \"mcpServers\": {\"a\": \"s3cret\"}}",
            ),
            (Toml, "token = s3cret\n"),
            (Toml, "mcp_servers = \"s3cret\"\n"),
        ] {
            let place = if format == Toml {
                TOML_PLACE
            } else {
                JSON_PLACE
            };
            let error = write(format, text, &place, &fields("/x"), &vec![]).unwrap_err();
            assert!(!error.contains("s3cret"), "{error}");
        }
        let error = read(Json, "{\n  \"a\": 1\n  \"b\": 1\n}", &JSON_PLACE).unwrap_err();
        assert!(error.contains("line"), "{error}");
        assert!(read(Toml, "a = 1\nb = \n", &TOML_PLACE)
            .unwrap_err()
            .contains("line 2"));
    }

    #[test]
    fn entries_that_mean_the_same_are_equal() {
        let text = r#"{"mcpServers": {"beadspec": {"type": "stdio", "command": "/x", "env": {}}}}"#;
        let entry = read(Json, text, &JSON_PLACE).unwrap().unwrap();
        assert_eq!(entry.ours, comparable_fields(&fields("/x")));
        assert!(!entry.off);
        let text = r#"{"mcpServers": {"beadspec": {"command": "/x", "disabled": true}}}"#;
        assert!(read(Json, text, &JSON_PLACE).unwrap().unwrap().off);
    }

    #[test]
    fn windows_paths_are_written_correctly() {
        let path = r"C:\Program Files\BeadSpec\beadspec-mcp.exe";
        for (format, place) in [(Json, JSON_PLACE), (Toml, TOML_PLACE)] {
            let new = write(format, "", &place, &fields(path), &vec![]).unwrap();
            let entry = read(format, &new.text, &place).unwrap().unwrap();
            assert_eq!(entry.ours, json!({ "command": path }));
        }
    }
}

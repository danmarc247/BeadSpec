//! Reads and replaces settings in `openspec/config.yaml`.
//!
//! Understands what people and OpenSpec write there: mappings, lists, plain and quoted text,
//! `[a, b]`, `{a: b}` and text blocks. Everything else, such as an anchor or a tag, is an error
//! and never a wrong value.
use serde_json::{Map, Value};
use std::ops::Range;

type Read<T> = Result<T, String>;

/// Where a top-level setting stands, from its key to the end of its value.
pub(super) fn find_setting(text: &str, key: &str) -> Read<Option<Range<usize>>> {
    let mut found: Option<Range<usize>> = None;
    let mut is_inside = false;
    let mut at = 0;
    for line in text.split_inclusive('\n') {
        let start = at;
        at += line.len();
        let content = line.trim_end();
        if content.is_empty() || content.starts_with('#') || content == "---" {
            continue;
        }
        let setting = if content.starts_with([' ', '\t']) || is_item(content) {
            None
        } else {
            split_key(content)?
        };
        let Some((name, _)) = setting else {
            // Comments between two settings belong to the second one, so the end moves only here.
            if let (true, Some(range)) = (is_inside, &mut found) {
                range.end = at;
            }
            continue;
        };
        is_inside = name == key;
        if is_inside && found.replace(start..at).is_some() {
            return Err(format!("“{key}” is there twice"));
        }
    }
    Ok(found)
}

/// The value of a top-level setting, or `None` when the file does not have it.
pub(super) fn read_setting(text: &str, key: &str) -> Read<Option<Value>> {
    let Some(range) = find_setting(text, key)? else {
        return Ok(None);
    };
    Ok(parse(&text[range])?.get(key).cloned())
}

/// The file with another value for one top-level setting, or without it. Everything else,
/// also comments, stays as it is. The value is written as JSON, which is YAML too.
pub(super) fn replace_setting(text: &str, key: &str, value: Option<&Value>) -> Read<String> {
    let block = value.map_or_else(String::new, |value| format!("{key}: {}\n", pretty(value)));
    Ok(match find_setting(text, key)? {
        Some(range) => format!("{}{block}{}", &text[..range.start], &text[range.end..]),
        None if text.is_empty() || text.ends_with('\n') => format!("{text}{block}"),
        None => format!("{text}\n{block}"),
    })
}

/// Indented, because a line at the start would look like the next setting.
fn pretty(value: &Value) -> String {
    let text = serde_json::to_string_pretty(value).expect("JSON values can be written");
    text.replace('\n', "\n  ")
}

pub(super) fn parse(text: &str) -> Read<Value> {
    let mut reader = Reader {
        lines: text.lines().map(str::to_owned).collect(),
        at: 0,
    };
    let value = reader.block(0)?;
    match reader.peek()? {
        None => Ok(value),
        Some(_) => Err(reader.problem("is not indented like the lines above it")),
    }
}

struct Reader {
    lines: Vec<String>,
    at: usize,
}

fn is_item(text: &str) -> bool {
    text == "-" || text.starts_with("- ")
}

fn is_blank(text: &str) -> bool {
    let text = text.trim_start();
    text.is_empty() || text.starts_with('#')
}

/// `key: value`, with or without a value. `None` when the text is no key.
fn split_key(text: &str) -> Read<Option<(String, &str)>> {
    let (key, rest) = if text.starts_with(['"', '\'']) {
        let mut flow = Flow::new(text);
        let Ok(key) = flow.quoted() else {
            return Ok(None);
        };
        match flow.rest().trim_start().strip_prefix(':') {
            Some(rest) => (key, rest),
            None => return Ok(None),
        }
    } else if text.starts_with(['[', '{']) {
        return Ok(None);
    } else {
        let end = text.char_indices().find(|&(i, c)| {
            c == ':' && text[i + 1..].chars().next().is_none_or(char::is_whitespace)
        });
        let Some((end, _)) = end else {
            return Ok(None);
        };
        let key = text[..end].trim_end();
        if key.starts_with(['&', '*', '!', '?', '%', '@', '`']) {
            return Err(format!(
                "“{key}” uses a part of YAML that BeadSpec+ does not read"
            ));
        }
        if key.contains(" #") {
            return Ok(None);
        }
        (key.to_owned(), &text[end + 1..])
    };
    if rest.starts_with(|c: char| !c.is_whitespace()) {
        return Ok(None);
    }
    Ok(Some((key, rest.trim_start())))
}

impl Reader {
    fn problem(&self, what: &str) -> String {
        let line = self.lines.get(self.at).map_or("", |line| line.trim());
        format!("“{line}” {what}")
    }

    /// The next line with content: how far it is indented, and its text.
    fn peek(&mut self) -> Read<Option<(usize, String)>> {
        while let Some(line) = self.lines.get(self.at) {
            if is_blank(line) || line.trim_end() == "---" {
                self.at += 1;
                continue;
            }
            let text = line.trim_start_matches(' ');
            if text.starts_with('\t') {
                return Err(self.problem("is indented with a tab"));
            }
            return Ok(Some((line.len() - text.len(), text.trim_end().to_owned())));
        }
        Ok(None)
    }

    fn block(&mut self, least: usize) -> Read<Value> {
        match self.peek()? {
            Some((indent, text)) if indent >= least => {
                if is_item(&text) {
                    self.list(indent)
                } else if split_key(&text)?.is_some() {
                    self.mapping(indent)
                } else {
                    self.at += 1;
                    self.inline(&text, least.saturating_sub(1))
                }
            }
            _ => Ok(Value::Null),
        }
    }

    fn list(&mut self, indent: usize) -> Read<Value> {
        let mut items = vec![];
        while let Some((next, text)) = self.peek()? {
            if next < indent || (next == indent && !is_item(&text)) {
                break;
            }
            if next > indent {
                return Err(self.problem("is not indented like the lines above it"));
            }
            // What follows the hyphen stands there like a block of its own.
            self.lines[self.at].replace_range(indent..=indent, " ");
            items.push(self.block(indent + 1)?);
        }
        Ok(Value::Array(items))
    }

    fn mapping(&mut self, indent: usize) -> Read<Value> {
        let mut entries = Map::new();
        while let Some((next, text)) = self.peek()? {
            if next < indent || (next == indent && is_item(&text)) {
                break;
            }
            let entry = if next == indent {
                split_key(&text)?
            } else {
                None
            };
            let Some((key, rest)) = entry else {
                return Err(self.problem("is not a setting"));
            };
            self.at += 1;
            let value = if rest.is_empty() || rest.starts_with('#') {
                match self.peek()? {
                    Some((below, text))
                        if below > indent || (below == indent && is_item(&text)) =>
                    {
                        self.block(below)?
                    }
                    _ => Value::Null,
                }
            } else if rest.starts_with(['|', '>']) {
                Value::String(self.text_block(indent, rest)?)
            } else {
                self.inline(rest, indent)?
            };
            if entries.insert(key.clone(), value).is_some() {
                return Err(format!("“{key}” is there twice"));
            }
        }
        Ok(Value::Object(entries))
    }

    /// A value that starts on this line. It can go on in lines that are indented further.
    fn inline(&mut self, first: &str, parent: usize) -> Read<Value> {
        if first.starts_with(['&', '*', '!', '%', '@', '`', '|', '>']) {
            return Err(format!(
                "“{first}” uses a part of YAML that BeadSpec+ does not read"
            ));
        }
        let mut text = first.to_owned();
        if !first.starts_with(['[', '{', '"', '\'']) {
            text = without_comment(&text).to_owned();
            while let Some(line) = self.lines.get(self.at) {
                let indent = line.len() - line.trim_start().len();
                if is_blank(line) || indent <= parent {
                    break;
                }
                if split_key(line.trim())?.is_some() {
                    return Err(self.problem("is not indented like the lines above it"));
                }
                text = format!("{text} {}", without_comment(line.trim()));
                self.at += 1;
            }
            return Ok(plain(&text));
        }
        loop {
            let mut flow = Flow::new(&text);
            match flow.value() {
                Ok(value) if is_blank(flow.rest()) => return Ok(value),
                Ok(_) => return Err(format!("“{first}” has text after its end")),
                Err(Some(problem)) => return Err(problem),
                Err(None) => {}
            }
            let Some(line) = self.lines.get(self.at) else {
                return Err(format!("“{first}” has no end"));
            };
            text = format!("{text}\n{line}");
            self.at += 1;
        }
    }

    /// The lines below `|` (kept as they are) or `>` (joined).
    fn text_block(&mut self, parent: usize, header: &str) -> Read<String> {
        let header = without_comment(header);
        let is_folded = header.starts_with('>');
        let options = &header[1..];
        if options.chars().any(|c| !matches!(c, '+' | '-' | '1'..='9')) {
            return Err(format!("“{header}” is not the start of a text block"));
        }
        let given = options
            .chars()
            .find_map(|c| c.to_digit(10))
            .map(|digits| parent + digits as usize);
        let depth = |line: &str| line.len() - line.trim_start_matches(' ').len();
        let first = self.lines[self.at..]
            .iter()
            .find(|line| !line.trim().is_empty());
        let indent = given.unwrap_or_else(|| first.map_or(0, |line| depth(line)));
        let mut lines = vec![];
        while let Some(line) = self.lines.get(self.at) {
            if !line.trim().is_empty() && (depth(line) < indent || indent <= parent) {
                break;
            }
            lines.push(line.get(indent..).unwrap_or_default().to_owned());
            self.at += 1;
        }
        let content = lines.iter().rposition(|line| !line.is_empty());
        let blank = lines.split_off(content.map_or(0, |last| last + 1)).len();
        let mut text = if is_folded {
            folded(&lines)
        } else {
            lines.join("\n")
        };
        if options.contains('+') {
            text.push_str(&"\n".repeat(blank + usize::from(content.is_some())));
        } else if !options.contains('-') && content.is_some() {
            text.push('\n');
        }
        Ok(text)
    }
}

/// Joins lines with a space. Blank lines and lines that are indented further keep their breaks.
fn folded(lines: &[String]) -> String {
    let mut text = String::new();
    let mut breaks = 0;
    let mut was_indented = false;
    for line in lines {
        if line.is_empty() {
            breaks += 1;
            continue;
        }
        let is_indented = line.starts_with([' ', '\t']);
        let is_first = text.is_empty() && !was_indented;
        if is_first {
            text.push_str(&"\n".repeat(breaks));
        } else if is_indented || was_indented {
            text.push_str(&"\n".repeat(breaks + 1));
        } else if breaks == 0 {
            text.push(' ');
        } else {
            text.push_str(&"\n".repeat(breaks));
        }
        text.push_str(line);
        breaks = 0;
        was_indented = is_indented;
    }
    text
}

/// Text without quotes over several lines, as one.
fn joined(text: &str) -> String {
    let lines: Vec<String> = text.lines().map(|line| line.trim().to_owned()).collect();
    folded(&lines)
}

fn without_comment(text: &str) -> &str {
    let end = text
        .char_indices()
        .find(|&(i, c)| c == '#' && text[..i].ends_with([' ', '\t']));
    end.map_or(text, |(i, _)| &text[..i]).trim_end()
}

fn plain(text: &str) -> Value {
    match text {
        "" | "~" | "null" | "Null" | "NULL" => Value::Null,
        "true" | "True" | "TRUE" => Value::Bool(true),
        "false" | "False" | "FALSE" => Value::Bool(false),
        _ if text.contains(|c: char| c.is_ascii_digit())
            && text
                .chars()
                .all(|c| matches!(c, '0'..='9' | '.' | '-' | '+' | 'e' | 'E')) =>
        {
            text.parse::<i64>()
                .map(Value::from)
                .or_else(|_| text.parse::<f64>().map(Value::from))
                .unwrap_or_else(|_| text.into())
        }
        _ => text.into(),
    }
}

/// `[…]`, `{…}` and quoted text. An error without a text means that the end is on a later line.
struct Flow<'a> {
    text: &'a str,
    at: usize,
}

impl<'a> Flow<'a> {
    fn new(text: &'a str) -> Self {
        Self { text, at: 0 }
    }

    fn rest(&self) -> &'a str {
        &self.text[self.at..]
    }

    fn next(&mut self) -> Result<char, Option<String>> {
        let c = self.rest().chars().next().ok_or(None)?;
        self.at += c.len_utf8();
        Ok(c)
    }

    /// The next character that is neither space nor comment.
    fn look(&mut self) -> Result<char, Option<String>> {
        loop {
            let rest = self.rest();
            let c = rest.chars().next().ok_or(None)?;
            if c.is_whitespace() {
                self.at += c.len_utf8();
            } else if c == '#' {
                self.at += rest.find('\n').ok_or(None)?;
            } else {
                return Ok(c);
            }
        }
    }

    fn value(&mut self) -> Result<Value, Option<String>> {
        match self.look()? {
            '[' => self.sequence(),
            '{' => self.entries(),
            '"' | '\'' => self.quoted().map(Value::String),
            '&' | '*' | '!' | '%' | '@' | '`' | '|' | '>' => Err(Some(format!(
                "“{}” uses a part of YAML that BeadSpec+ does not read",
                self.rest()
            ))),
            _ => self.word().map(|text| plain(&text)),
        }
    }

    fn sequence(&mut self) -> Result<Value, Option<String>> {
        self.next()?;
        let mut items = vec![];
        while self.look()? != ']' {
            items.push(self.value()?);
            if self.look()? == ':' {
                return Err(Some(format!("“{}” is not a list", self.text)));
            }
            self.separator(']')?;
        }
        self.next()?;
        Ok(Value::Array(items))
    }

    fn entries(&mut self) -> Result<Value, Option<String>> {
        self.next()?;
        let mut entries = Map::new();
        while self.look()? != '}' {
            let key = match self.look()? {
                '"' | '\'' => self.quoted()?,
                _ => self.word()?,
            };
            let value = if self.look()? == ':' {
                self.next()?;
                match self.look()? {
                    ',' | '}' => Value::Null,
                    _ => self.value()?,
                }
            } else {
                Value::Null
            };
            if entries.insert(key.clone(), value).is_some() {
                return Err(Some(format!("“{key}” is there twice")));
            }
            self.separator('}')?;
        }
        self.next()?;
        Ok(Value::Object(entries))
    }

    fn separator(&mut self, end: char) -> Result<(), Option<String>> {
        match self.look()? {
            ',' => self.next().map(|_| ()),
            c if c == end => Ok(()),
            _ => Err(Some(format!("“{}” misses a comma", self.text))),
        }
    }

    /// Text without quotes, up to the end of the entry.
    fn word(&mut self) -> Result<String, Option<String>> {
        let rest = self.rest();
        let end = rest
            .char_indices()
            .find(|&(i, c)| match c {
                ',' | '[' | ']' | '{' | '}' => true,
                ':' => rest[i + 1..]
                    .chars()
                    .next()
                    .is_none_or(|c| c.is_whitespace() || ",[]{}".contains(c)),
                '#' => rest[..i].ends_with(char::is_whitespace),
                _ => false,
            })
            .ok_or(None)?
            .0;
        if end == 0 {
            return Err(Some(format!("“{}” cannot be read", self.text)));
        }
        self.at += end;
        Ok(joined(rest[..end].trim_end()))
    }

    fn quoted(&mut self) -> Result<String, Option<String>> {
        let quote = self.next()?;
        let mut text = String::new();
        loop {
            match self.next()? {
                '\'' if quote == '\'' && self.rest().starts_with('\'') => {
                    self.next()?;
                    text.push('\'');
                }
                c if c == quote => return Ok(text),
                '\\' if quote == '"' => self.escape(&mut text)?,
                '\n' => {
                    text.truncate(text.trim_end_matches([' ', '\t']).len());
                    text.push_str(&self.line_break());
                }
                c => text.push(c),
            }
        }
    }

    /// What a line break inside a text means: a space, or the blank lines after it.
    fn line_break(&mut self) -> String {
        let rest = self.rest();
        let blank = &rest[..rest.len() - rest.trim_start().len()];
        self.at += blank.len();
        match blank.matches('\n').count() {
            0 => " ".into(),
            breaks => "\n".repeat(breaks),
        }
    }

    fn escape(&mut self, text: &mut String) -> Result<(), Option<String>> {
        let c = self.next()?;
        let digits = match c {
            'x' => 2,
            'u' => 4,
            'U' => 8,
            _ => 0,
        };
        if digits > 0 {
            let code = self.rest().get(..digits).ok_or(None)?;
            let known = u32::from_str_radix(code, 16).ok().and_then(char::from_u32);
            let known = known.ok_or_else(|| Some(format!("“\\{c}{code}” is not a character")))?;
            self.at += digits;
            text.push(known);
            return Ok(());
        }
        text.push(match c {
            'n' => '\n',
            't' => '\t',
            'r' => '\r',
            '0' => '\0',
            'b' => '\u{8}',
            'e' => '\u{1b}',
            '"' | '\\' | '/' | ' ' => c,
            '\n' => {
                self.at += self.rest().len() - self.rest().trim_start().len();
                return Ok(());
            }
            _ => return Err(Some(format!("“\\{c}” is not known"))),
        });
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const CONFIG: &str = "# Our rules
schema: spec-driven # the default
context: |
  Tech: Rust
  presets: not a setting

    - deeper
presets:
  # shared by all teams
  - path: ../openspec-presets
    use: [quality, \"docs\"]
  - repo: https://github.com/acme/presets
    sha: '0123456789012345678901234567890123456789'
    use:
    - security

# About tasks
rules:
  tasks:
    - Two hours: at most
    - keep them small
      and clear
";

    #[test]
    fn reads_the_settings_that_openspec_writes() {
        assert_eq!(
            read_setting(CONFIG, "presets").unwrap().unwrap(),
            json!([
                {"path": "../openspec-presets", "use": ["quality", "docs"]},
                {
                    "repo": "https://github.com/acme/presets",
                    "sha": "0123456789012345678901234567890123456789",
                    "use": ["security"],
                },
            ])
        );
        assert_eq!(
            parse(CONFIG).unwrap()["context"],
            "Tech: Rust\npresets: not a setting\n\n  - deeper\n"
        );
        assert_eq!(
            read_setting(CONFIG, "schema").unwrap(),
            Some(json!("spec-driven"))
        );
        assert_eq!(read_setting(CONFIG, "lifecycle").unwrap(), None);
    }

    #[test]
    fn reads_the_other_ways_to_write_the_same() {
        for text in [
            "presets: [{path: ./a b, use: [x]}]",
            "presets: [\n  { \"path\": \"./a b\", # why\n    use: [ x, ] },\n]",
            "\"presets\":\n- path: ./a\n    b\n  use:\n    - x\n",
            "presets:\n  -\n    path: './a b'\n    use: [x]",
        ] {
            let expected = json!([{"path": "./a b", "use": ["x"]}]);
            assert_eq!(
                read_setting(text, "presets").unwrap(),
                Some(expected),
                "{text}"
            );
        }
        let text = "a: >-\n  one\n  two\n\n  three\nb: \"q: \\\"x\\\" \\u00fc\"\nc: 'it''s'\nd: http://x/#y\ne:\nf: 12\n";
        assert_eq!(
            parse(text).unwrap(),
            json!({"a": "one two\nthree", "b": "q: \"x\" ü", "c": "it's", "d": "http://x/#y", "e": null, "f": 12})
        );
    }

    #[test]
    fn what_it_does_not_understand_is_an_error() {
        for text in [
            "a: *other",
            "a: &x 1",
            "a: !tag x",
            "a:\n\t- x",
            "a: [x",
            "a: \"x",
            "a: 1\na: 2",
            "a: x: y\n b: z",
            "- x\n  y: z",
            "a: \"x\" y",
        ] {
            assert!(parse(text).is_err(), "{text}: {:?}", parse(text));
        }
    }

    #[test]
    fn replaces_one_setting_and_leaves_the_rest() {
        let value = json!([{"path": "/a", "use": ["quality"]}]);
        let changed = replace_setting(CONFIG, "presets", Some(&value)).unwrap();
        assert_eq!(read_setting(&changed, "presets").unwrap(), Some(value));
        assert!(changed.starts_with("# Our rules\nschema: spec-driven # the default\n"));
        assert!(
            changed.contains("]\n\n# About tasks\nrules:\n"),
            "{changed}"
        );
        assert_eq!(
            parse(&changed).unwrap()["rules"],
            parse(CONFIG).unwrap()["rules"]
        );

        let removed = replace_setting(CONFIG, "presets", None).unwrap();
        assert_eq!(read_setting(&removed, "presets").unwrap(), None);
        assert!(removed.contains("- deeper\n\n# About tasks"), "{removed}");
        assert_eq!(
            replace_setting("a: 1", "b", Some(&json!(2))).unwrap(),
            "a: 1\nb: 2\n"
        );
    }
}

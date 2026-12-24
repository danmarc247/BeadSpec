//! Reads and changes the settings files of OpenSpec: `config.yaml`, `schema.yaml` and
//! `.openspec.yaml`.
//!
//! This is the part of YAML that such files use: mappings, lists, plain, quoted and block text,
//! and `[a, b]` or `{a: b}` on one line. Anchors, tags and other rare forms are an error with a
//! line number, and the file can then only be edited as text. A change replaces the lines of one
//! top-level key, so that comments and the order of the rest stay. OpenSpec itself decides
//! whether the result is valid.
use std::fmt::Write;

#[derive(Debug, Clone, PartialEq)]
pub enum Node {
    Text(String),
    /// A number, `true`, `false` or nothing, as written.
    Plain(String),
    List(Vec<Node>),
    Map(Vec<(String, Node)>),
}

impl Node {
    pub fn text(&self) -> Option<&str> {
        match self {
            Self::Text(text) => Some(text),
            _ => None,
        }
    }
    pub fn get(&self, key: &str) -> Option<&Node> {
        match self {
            Self::Map(entries) => entries.iter().find(|(name, _)| name == key).map(|(_, v)| v),
            _ => None,
        }
    }
    pub fn list(&self) -> &[Node] {
        match self {
            Self::List(items) => items,
            _ => &[],
        }
    }
    pub fn is_nothing(&self) -> bool {
        matches!(self, Self::Plain(text) if matches!(text.as_str(), "" | "~" | "null" | "Null" | "NULL"))
    }
    pub fn texts<'a>(items: impl IntoIterator<Item = &'a String>) -> Self {
        Self::List(items.into_iter().cloned().map(Self::Text).collect())
    }
    /// Sets or removes the value below these keys. A mapping that gets empty is removed too.
    #[must_use]
    pub fn with(self, path: &[&str], value: Option<Node>) -> Self {
        let Some((key, rest)) = path.split_first() else {
            return value.unwrap_or(self);
        };
        let mut entries = match self {
            Self::Map(entries) => entries,
            _ => Vec::new(),
        };
        let at = entries.iter().position(|(name, _)| name == key);
        let value = if rest.is_empty() {
            value
        } else {
            let old = at.map_or(Self::Map(Vec::new()), |at| entries[at].1.clone());
            Some(old.with(rest, value)).filter(|node| *node != Self::Map(Vec::new()))
        };
        match (at, value) {
            (Some(at), Some(value)) => entries[at].1 = value,
            (Some(at), None) => {
                entries.remove(at);
            }
            (None, Some(value)) => entries.push(((*key).to_owned(), value)),
            (None, None) => {}
        }
        Self::Map(entries)
    }
}

// ── Reading ───────────────────────────────────────────────────────────────────

struct Line<'a> {
    indent: usize,
    /// Without the indentation and the line end.
    text: &'a str,
    raw: &'a str,
}

impl Line<'_> {
    fn has_content(&self) -> bool {
        !self.text.is_empty() && !self.text.starts_with('#')
    }
    fn is_item(&self) -> bool {
        self.text == "-" || self.text.starts_with("- ")
    }
}

struct Reader<'a> {
    lines: Vec<Line<'a>>,
    at: usize,
    /// The line after the last one that was used.
    end: usize,
    depth: usize,
}

/// Deeper nesting than this is not a settings file.
const MAX_DEPTH: usize = 32;

/// The mapping of a file, and the lines of each top-level key.
struct Document {
    root: Vec<(String, Node)>,
    spans: Vec<std::ops::Range<usize>>,
}

pub fn parse(text: &str) -> Result<Node, String> {
    read(text).map(|document| Node::Map(document.root))
}

/// One top-level key. A file that never names it is not read, so rare forms do no harm there.
pub fn setting(text: &str, key: &str) -> Result<Option<Node>, String> {
    if !text.contains(key) {
        return Ok(None);
    }
    Ok(parse(text)?.get(key).cloned())
}

fn read(text: &str) -> Result<Document, String> {
    let lines = text
        .strip_prefix('\u{feff}')
        .unwrap_or(text)
        .split('\n')
        .map(|raw| {
            let raw = raw.strip_suffix('\r').unwrap_or(raw);
            let text = raw.trim_start_matches(' ');
            let indent = raw.len() - text.len();
            Line {
                indent,
                text: text.trim_end_matches([' ', '\t']),
                raw,
            }
        })
        .collect();
    let mut reader = Reader {
        lines,
        at: 0,
        end: 0,
        depth: 0,
    };
    if let Some(first) = reader.peek() {
        if first.raw.trim_end() == "---" {
            reader.at += 1;
        }
    }
    let mut document = Document {
        root: Vec::new(),
        spans: Vec::new(),
    };
    let Some(first) = reader.peek() else {
        return Ok(document);
    };
    if first.indent > 0 {
        return reader.fail("The first setting must start at the beginning of the line");
    }
    while let Some(line) = reader.peek() {
        if line.indent > 0 {
            return reader.fail("This line is indented too far");
        }
        if line.is_item() {
            return reader.fail("A list item cannot stand between settings");
        }
        let start = reader.at;
        let entry = reader.entry(0, &document.root)?;
        document.root.push(entry);
        document.spans.push(start..reader.end);
    }
    Ok(document)
}

impl<'a> Reader<'a> {
    fn fail<T>(&self, reason: &str) -> Result<T, String> {
        let line = self.at.min(self.lines.len().saturating_sub(1)) + 1;
        Err(format!("Line {line}: {reason}."))
    }

    /// The next line that is not empty and not a comment.
    fn peek(&mut self) -> Option<&Line<'a>> {
        while self.at < self.lines.len() && !self.lines[self.at].has_content() {
            self.at += 1;
        }
        self.lines.get(self.at)
    }

    fn advance(&mut self) {
        self.at += 1;
        self.end = self.at;
    }

    fn block(&mut self, indent: usize) -> Result<Node, String> {
        self.depth += 1;
        if self.depth > MAX_DEPTH {
            return self.fail("The settings are nested too deeply");
        }
        let line = &self.lines[self.at];
        let node = if line.is_item() {
            self.list(indent)?
        } else if key_of(line.text).is_some_and(|key| key.is_ok()) {
            self.map(indent)?
        } else {
            let text = line.text;
            if text.starts_with(['|', '>']) {
                return self.fail("The start of a text must stand behind its name");
            }
            self.value(text, indent.saturating_sub(1), false)?
        };
        self.depth -= 1;
        Ok(node)
    }

    fn map(&mut self, indent: usize) -> Result<Node, String> {
        let mut entries = Vec::new();
        while let Some(line) = self.peek() {
            if line.indent < indent {
                break;
            }
            if line.indent > indent {
                return self.fail("This line is indented too far");
            }
            if line.is_item() {
                return self.fail("A list item cannot stand between settings");
            }
            let entry = self.entry(indent, &entries)?;
            entries.push(entry);
        }
        Ok(Node::Map(entries))
    }

    fn entry(
        &mut self,
        indent: usize,
        before: &[(String, Node)],
    ) -> Result<(String, Node), String> {
        let text = self.lines[self.at].text;
        if indent == 0 && (text.starts_with("---") || text == "..." || text.starts_with('%')) {
            return self.fail("Several documents in one file cannot be read here");
        }
        let (key, rest) = match key_of(text) {
            Some(Ok(found)) => found,
            Some(Err(reason)) => return self.fail(reason),
            None => return self.fail("A name with a colon was expected"),
        };
        if before.iter().any(|(name, _)| *name == key) {
            return self.fail(&format!("“{key}” is there twice"));
        }
        let value = self.value(rest, indent, true)?;
        Ok((key, value))
    }

    fn list(&mut self, indent: usize) -> Result<Node, String> {
        let mut items = Vec::new();
        while let Some(line) = self.peek() {
            if line.indent < indent || (line.indent == indent && !line.is_item()) {
                break;
            }
            if line.indent > indent {
                return self.fail("This line is indented too far");
            }
            let after = &line.text[1..];
            let rest = after.trim_start();
            let is_nested = rest == "-"
                || rest.starts_with("- ")
                || key_of(rest).is_some_and(|key| key.is_ok());
            if is_nested {
                // `- id: a` starts a mapping that is indented to the `i`.
                let inner = indent + 1 + (after.len() - rest.len());
                self.lines[self.at].indent = inner;
                self.lines[self.at].text = rest;
                items.push(self.block(inner)?);
            } else {
                items.push(self.value(rest, indent, false)?);
            }
        }
        Ok(Node::List(items))
    }

    /// The value that starts with `rest` on this line and may go on in lines with more
    /// indentation than `parent`.
    fn value(&mut self, rest: &'a str, parent: usize, in_map: bool) -> Result<Node, String> {
        match rest.chars().next() {
            None | Some('#') => {
                self.advance();
                let end = self.end;
                let next = self.peek().map(|line| (line.indent, line.is_item()));
                match next {
                    Some((indent, _)) if indent > parent => self.block(indent),
                    // A list may stand below its name without indentation.
                    Some((indent, true)) if in_map && indent == parent => self.list(indent),
                    _ => {
                        self.end = end;
                        Ok(Node::Plain(String::new()))
                    }
                }
            }
            Some('|' | '>') => self.block_text(rest, parent),
            Some('"' | '\'' | '[' | '{') => {
                let mut flow = Flow { rest };
                let node = match flow.value(0) {
                    Ok(node) => node,
                    Err(reason) => return self.fail(reason),
                };
                let after = flow.rest;
                if !(after.trim().is_empty() || after.trim_start().starts_with('#') && after.starts_with(' ')) {
                    return self.fail("There is text after the end of the value");
                }
                self.advance();
                Ok(node)
            }
            Some('&' | '*' | '!' | '%' | '@' | '`' | '?' | ']' | '}' | ',') => {
                self.fail("A value that starts with this character needs quotation marks, or cannot be read here")
            }
            Some(_) => self.plain(rest, parent),
        }
    }

    fn plain(&mut self, rest: &str, parent: usize) -> Result<Node, String> {
        let (first, has_comment) = without_comment(rest);
        if first == "-"
            || first.starts_with("- ")
            || first.starts_with("-\t")
            || first.contains(":\t")
        {
            return self.fail("This value needs quotation marks");
        }
        if is_mapping(first) {
            return self.fail("A text with a colon and a space needs quotation marks");
        }
        self.advance();
        let mut text = first.to_owned();
        let mut goes_on = !has_comment;
        let mut empty = 0;
        let mut at = self.at;
        while goes_on && at < self.lines.len() {
            let line = &self.lines[at];
            if line.text.is_empty() {
                empty += 1;
                at += 1;
                continue;
            }
            if line.indent <= parent || line.text.starts_with('#') {
                break;
            }
            let (more, has_comment) = without_comment(line.text);
            if is_mapping(more) || more.contains(":\t") {
                self.at = at;
                return self.fail("A setting was not expected inside a text");
            }
            if empty == 0 {
                text.push(' ');
            } else {
                text.extend(std::iter::repeat_n('\n', empty));
            }
            text.push_str(more);
            empty = 0;
            at += 1;
            self.at = at;
            self.end = at;
            goes_on = !has_comment;
        }
        if text == first && is_typed(first) {
            return Ok(Node::Plain(text));
        }
        Ok(Node::Text(text))
    }

    /// `|` keeps the line ends, `>` joins lines.
    fn block_text(&mut self, header: &str, parent: usize) -> Result<Node, String> {
        let (header, _) = without_comment(header);
        let folds = header.starts_with('>');
        let mut ends = ' ';
        let mut indent = None;
        for sign in header[1..].chars() {
            match sign {
                '+' | '-' if ends == ' ' => ends = sign,
                '1'..='9' if indent.is_none() => {
                    indent = Some(parent + sign.to_digit(10).unwrap_or(1) as usize);
                }
                _ => return self.fail("The start of this text cannot be read"),
            }
        }
        self.advance();
        let first = self.lines[self.at..]
            .iter()
            .find(|line| !line.text.is_empty());
        let indent = match (indent, first) {
            (Some(indent), _) => indent,
            (None, Some(line)) if line.indent > parent => line.indent,
            _ => usize::MAX,
        };
        let mut before = self.lines[self.at..]
            .iter()
            .take_while(|line| line.text.is_empty());
        if first.is_some() && before.any(|line| line.raw.len() > indent) {
            return self.fail("An empty line is indented further than the text");
        }
        let mut lines: Vec<&str> = Vec::new();
        while let Some(line) = self.lines.get(self.at) {
            if line.raw.trim_matches(' ').is_empty() {
                lines.push(line.raw.get(indent..).unwrap_or(""));
                self.at += 1;
            } else if line.indent >= indent {
                lines.push(&line.raw[indent..]);
                self.advance();
            } else {
                break;
            }
        }
        let filled = lines
            .iter()
            .rposition(|line| !line.is_empty())
            .map_or(0, |at| at + 1);
        let is_blank = |line: &&str| line.trim().is_empty();
        if lines[..filled].last().is_some_and(is_blank) || (filled == 0 && ends == '+') {
            return self.fail("A text that ends with spaces cannot be read here");
        }
        let trailing = lines.len() - filled;
        // The file ends with a line end, which is not a line of its own.
        let trailing = trailing - usize::from(trailing > 0 && self.at == self.lines.len());
        let lines = &lines[..filled];
        let mut text = if folds { fold(lines) } else { lines.join("\n") };
        match ends {
            '+' => text.extend(std::iter::repeat_n(
                '\n',
                trailing + usize::from(filled > 0),
            )),
            '-' => {}
            _ if filled > 0 => text.push('\n'),
            _ => {}
        }
        Ok(Node::Text(text))
    }
}

fn fold(lines: &[&str]) -> String {
    let is_indented = |line: &str| line.starts_with([' ', '\t']);
    let mut text = String::new();
    let mut last: Option<&str> = None;
    let mut empty = 0;
    for line in lines {
        if line.is_empty() {
            empty += 1;
            continue;
        }
        match last {
            None => text.extend(std::iter::repeat_n('\n', empty)),
            Some(before) => {
                let keeps = is_indented(before) || is_indented(line);
                if empty == 0 && !keeps {
                    text.push(' ');
                } else {
                    text.extend(std::iter::repeat_n('\n', empty + usize::from(keeps)));
                }
            }
        }
        text.push_str(line);
        last = Some(line);
        empty = 0;
    }
    text
}

/// The text before ` #`, and whether there was a comment.
fn without_comment(text: &str) -> (&str, bool) {
    let comment = text
        .char_indices()
        .find(|&(at, c)| c == '#' && (at == 0 || text[..at].ends_with([' ', '\t'])));
    match comment {
        Some((at, _)) => (text[..at].trim_end(), true),
        None => (text.trim_end(), false),
    }
}

fn is_mapping(text: &str) -> bool {
    text.contains(": ") || text.ends_with(':')
}

/// `name: rest` as name and rest. `None` when the line does not start with a name.
fn key_of(text: &str) -> Option<Result<(String, &str), &'static str>> {
    if text.starts_with(['"', '\'']) {
        let mut flow = Flow { rest: text };
        let Ok(Node::Text(key)) = flow.value(0) else {
            return None;
        };
        let rest = flow.rest.trim_start().strip_prefix(':')?;
        return (rest.is_empty() || rest.starts_with(' ')).then(|| Ok((key, rest.trim_start())));
    }
    if text.starts_with(['[', '{', '|', '>', '#']) {
        return None;
    }
    let (plain, _) = without_comment(text);
    let at = match plain.find(": ") {
        Some(at) => at,
        None => plain.strip_suffix(':')?.len(),
    };
    let key = plain[..at].trim_end();
    let is_nothing = Node::Plain(key.to_owned()).is_nothing();
    if is_nothing || key.starts_with(['&', '*', '!', '?', '%', '@', '`', ',', ']', '}']) {
        return Some(Err(
            "This name needs quotation marks, or cannot be read here",
        ));
    }
    Some(Ok((key.to_owned(), text[at + 1..].trim_start())))
}

/// Whether YAML reads this plain text as a number, a yes or no, or nothing.
fn is_typed(text: &str) -> bool {
    if matches!(
        text,
        "" | "~"
            | "null"
            | "Null"
            | "NULL"
            | "true"
            | "True"
            | "TRUE"
            | "false"
            | "False"
            | "FALSE"
    ) {
        return true;
    }
    let number = text.strip_prefix(['-', '+']).unwrap_or(text);
    if matches!(number, ".inf" | ".Inf" | ".INF") || matches!(text, ".nan" | ".NaN" | ".NAN") {
        return true;
    }
    if let Some(digits) = text.strip_prefix("0x") {
        return !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_hexdigit());
    }
    if let Some(digits) = text.strip_prefix("0o") {
        return !digits.is_empty() && digits.bytes().all(|b| (b'0'..=b'7').contains(&b));
    }
    number.starts_with(|c: char| c.is_ascii_digit() || c == '.')
        && number.bytes().any(|b| b.is_ascii_digit())
        && number
            .bytes()
            .all(|b| b.is_ascii_digit() || matches!(b, b'.' | b'e' | b'E' | b'+' | b'-'))
        && number.parse::<f64>().is_ok()
}

/// Quoted texts, and lists and mappings on one line.
struct Flow<'a> {
    rest: &'a str,
}

const NOT_CLOSED: &str = "The value does not end on this line";

impl Flow<'_> {
    fn skip(&mut self, count: usize) {
        self.rest = &self.rest[count..];
    }

    fn value(&mut self, depth: usize) -> Result<Node, &'static str> {
        if depth > MAX_DEPTH {
            return Err("The settings are nested too deeply");
        }
        match self.rest.chars().next() {
            Some('"') => self.double().map(Node::Text),
            Some('\'') => self.single().map(Node::Text),
            Some('[') => {
                self.skip(1);
                let mut items = Vec::new();
                while !self.closes(']')? {
                    let item = self.value(depth + 1)?;
                    if self.rest.trim_start().starts_with(':') {
                        return Err("This list cannot be read here");
                    }
                    items.push(item);
                    self.comma(']')?;
                }
                Ok(Node::List(items))
            }
            Some('{') => {
                self.skip(1);
                let mut entries: Vec<(String, Node)> = Vec::new();
                while !self.closes('}')? {
                    let key = match self.value(depth + 1)? {
                        Node::Text(key) | Node::Plain(key) => key,
                        _ => return Err("This name cannot be read here"),
                    };
                    if entries.iter().any(|(name, _)| *name == key) {
                        return Err("A name is there twice");
                    }
                    self.rest = self.rest.trim_start();
                    let value = if self.rest.starts_with(':') {
                        self.skip(1);
                        self.rest = self.rest.trim_start();
                        if self.rest.starts_with([',', '}']) {
                            Node::Plain(String::new())
                        } else {
                            self.value(depth + 1)?
                        }
                    } else {
                        Node::Plain(String::new())
                    };
                    entries.push((key, value));
                    self.comma('}')?;
                }
                Ok(Node::Map(entries))
            }
            None => Err(NOT_CLOSED),
            Some(
                '&' | '*' | '!' | '%' | '@' | '`' | '?' | '|' | '>' | '#' | ',' | ']' | '}' | ':',
            ) => Err("This value needs quotation marks, or cannot be read here"),
            Some(_) => {
                let bytes = self.rest.as_bytes();
                let ends = |at: usize| match bytes[at] {
                    b',' | b'[' | b']' | b'{' | b'}' => true,
                    b':' => bytes
                        .get(at + 1)
                        .is_none_or(|next| matches!(next, b' ' | b',' | b']' | b'}')),
                    b'#' => at > 0 && bytes[at - 1] == b' ',
                    _ => false,
                };
                let end = (0..bytes.len()).find(|&at| ends(at)).ok_or(NOT_CLOSED)?;
                if matches!(bytes[end], b'[' | b'{' | b'#') {
                    return Err("This value needs quotation marks");
                }
                let text = self.rest[..end].trim_end().to_owned();
                self.skip(end);
                Ok(if is_typed(&text) {
                    Node::Plain(text)
                } else {
                    Node::Text(text)
                })
            }
        }
    }

    fn closes(&mut self, end: char) -> Result<bool, &'static str> {
        self.rest = self.rest.trim_start();
        if self.rest.is_empty() || self.rest.starts_with('#') {
            return Err(NOT_CLOSED);
        }
        let closes = self.rest.starts_with(end);
        if closes {
            self.skip(1);
        }
        Ok(closes)
    }

    fn comma(&mut self, end: char) -> Result<(), &'static str> {
        self.rest = self.rest.trim_start();
        if self.rest.starts_with(',') {
            self.skip(1);
            return Ok(());
        }
        if self.rest.starts_with(end) {
            return Ok(());
        }
        Err(NOT_CLOSED)
    }

    fn single(&mut self) -> Result<String, &'static str> {
        let mut text = String::new();
        self.skip(1);
        loop {
            let at = self.rest.find('\'').ok_or(NOT_CLOSED)?;
            text.push_str(&self.rest[..at]);
            self.skip(at + 1);
            if !self.rest.starts_with('\'') {
                return Ok(text);
            }
            text.push('\'');
            self.skip(1);
        }
    }

    fn double(&mut self) -> Result<String, &'static str> {
        const UNKNOWN: &str = "The text has a character after \\ that cannot be read";
        let mut text = String::new();
        self.skip(1);
        loop {
            let at = self.rest.find(['"', '\\']).ok_or(NOT_CLOSED)?;
            text.push_str(&self.rest[..at]);
            let ends = self.rest[at..].starts_with('"');
            self.skip(at + 1);
            if ends {
                return Ok(text);
            }
            let sign = self.rest.chars().next().ok_or(NOT_CLOSED)?;
            self.skip(sign.len_utf8());
            let digits = match sign {
                'x' => 2,
                'u' => 4,
                'U' => 8,
                _ => 0,
            };
            text.push(match sign {
                'n' => '\n',
                't' => '\t',
                'r' => '\r',
                '0' => '\0',
                'a' => '\u{7}',
                'b' => '\u{8}',
                'e' => '\u{1b}',
                'f' => '\u{c}',
                'v' => '\u{b}',
                'N' => '\u{85}',
                '_' => '\u{a0}',
                'L' => '\u{2028}',
                'P' => '\u{2029}',
                ' ' | '"' | '/' | '\\' => sign,
                _ if digits > 0 => {
                    let code = self.rest.get(..digits).ok_or(UNKNOWN)?;
                    let code = u32::from_str_radix(code, 16).map_err(|_| UNKNOWN)?;
                    self.skip(digits);
                    char::from_u32(code).ok_or(UNKNOWN)?
                }
                _ => return Err(UNKNOWN),
            });
        }
    }
}

// ── Changing ──────────────────────────────────────────────────────────────────

/// A changed file.
#[derive(Debug, PartialEq)]
pub struct Changed {
    pub text: String,
    /// Comments between the replaced lines are gone.
    pub lost_comments: bool,
}

/// Replaces, adds or removes one top-level key. Everything else stays as it is.
pub fn set(text: &str, key: &str, value: Option<&Node>) -> Result<Changed, String> {
    let document = read(text)?;
    let eol = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let mut lines: Vec<&str> = text.split_inclusive('\n').collect();
    let mut block = String::new();
    if let Some(value) = value {
        write_entry(&mut block, key, value, 0);
    }
    let block = block.replace('\n', eol);
    let at = document.root.iter().position(|(name, _)| name == key);
    let mut lost_comments = false;
    let updated = if let Some(at) = at {
        let span = document.spans[at].clone();
        // The first line can hold a comment behind the value, the others comments of their own.
        lost_comments = lines[span.clone()].iter().any(|line| {
            let line = line.trim();
            line.starts_with('#') || (!line.starts_with(['"', '\'']) && without_comment(line).1)
        });
        lines.splice(span, [block.as_str()]);
        lines.concat()
    } else {
        let mut updated = text.to_owned();
        if !block.is_empty() && !updated.is_empty() && !updated.ends_with('\n') {
            updated.push_str(eol);
        }
        updated + &block
    };
    let expected = Node::Map(document.root).with(&[key], value.cloned());
    if parse(&updated).as_ref() != Ok(&expected) {
        return Err(format!(
            "“{key}” cannot be changed here. Edit the file as text."
        ));
    }
    Ok(Changed {
        text: updated,
        lost_comments,
    })
}

fn write_entry(out: &mut String, key: &str, value: &Node, indent: usize) {
    let _ = write!(out, "{:indent$}{}:", "", scalar(key));
    write_value(out, value, indent);
}

fn write_value(out: &mut String, value: &Node, indent: usize) {
    match value {
        Node::Plain(text) if text.is_empty() => out.push('\n'),
        Node::Plain(text) => {
            let _ = writeln!(out, " {text}");
        }
        Node::Text(text) => write_text(out, text, indent),
        Node::List(items) if items.is_empty() => out.push_str(" []\n"),
        Node::Map(entries) if entries.is_empty() => out.push_str(" {}\n"),
        Node::List(items) => {
            out.push('\n');
            for item in items {
                let _ = write!(out, "{:1$}-", "", indent + 2);
                if let Node::Map(entries) = item {
                    let mut inner = String::new();
                    for (key, value) in entries {
                        write_entry(&mut inner, key, value, indent + 4);
                    }
                    let _ = write!(out, " {}", inner.trim_start_matches(' '));
                } else {
                    write_value(out, item, indent + 2);
                }
            }
        }
        Node::Map(entries) => {
            out.push('\n');
            for (key, value) in entries {
                write_entry(out, key, value, indent + 2);
            }
        }
    }
}

fn write_text(out: &mut String, text: &str, indent: usize) {
    let body = text.strip_suffix('\n').unwrap_or(text);
    let is_block = body.contains('\n')
        && !body.ends_with(['\n', ' '])
        && !body.starts_with([' ', '\n', '\t'])
        && !text
            .chars()
            .any(|c| c.is_control() && c != '\n' && c != '\t');
    if !is_block {
        let _ = writeln!(out, " {}", scalar(text));
        return;
    }
    out.push_str(if body.len() == text.len() {
        " |-\n"
    } else {
        " |\n"
    });
    for line in body.split('\n') {
        if line.is_empty() {
            out.push('\n');
        } else {
            let _ = writeln!(out, "{:1$}{line}", "", indent + 2);
        }
    }
}

/// Text on one line, in quotation marks where YAML would read it as something else.
fn scalar(text: &str) -> String {
    let is_plain = text.starts_with(char::is_alphanumeric)
        && !text.ends_with(' ')
        && !text.contains(char::is_control)
        && !text.contains('\u{feff}')
        && !without_comment(text).1
        && !is_mapping(text)
        && !is_typed(text);
    if is_plain {
        text.to_owned()
    } else {
        // Quoted text in JSON is quoted text in YAML.
        serde_json::Value::from(text).to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn json(node: &Node) -> serde_json::Value {
        match node {
            Node::Text(text) => text.as_str().into(),
            Node::Plain(text) => serde_json::json!({ "plain": text }),
            Node::List(items) => items.iter().map(json).collect(),
            Node::Map(entries) => entries
                .iter()
                .map(|(key, value)| (key.clone(), json(value)))
                .collect::<serde_json::Map<_, _>>()
                .into(),
        }
    }

    #[test]
    fn reads_the_forms_that_settings_files_use() {
        let node = parse(
            "\u{feff}# Top\nschema: 'team''s' # why\r\ncontext: |\n  One\n\n    two\n  # three\nrules:\n  proposal:\n  - Keep it short\n  - \"Say: \\\"no\\\"\"\n  specs: [a, 'b, c']\n\nempty:\nversion: 1\n\
             folded: >-\n  a\n  b\n\n  c\nitems:\n  - id: x\n    requires: []\n  -\n    id: y\nstore: {id: team, checkout: dedicated}\nlong: one\n  two\n\n  three\n",
        )
        .unwrap();
        assert_eq!(
            json(&node),
            serde_json::json!({
                "schema": "team's",
                "context": "One\n\n  two\n# three\n",
                "rules": {"proposal": ["Keep it short", "Say: \"no\""], "specs": ["a", "b, c"]},
                "empty": {"plain": ""},
                "version": {"plain": "1"},
                "folded": "a b\nc",
                "items": [{"id": "x", "requires": []}, {"id": "y"}],
                "store": {"id": "team", "checkout": "dedicated"},
                "long": "one two\nthree",
            })
        );
        assert_eq!(parse("# Only a comment\n"), Ok(Node::Map(vec![])));
    }

    #[test]
    fn what_cannot_be_read_names_the_line() {
        for (text, line) in [
            ("a: 1\na: 2\n", 2),
            ("a: b: c\n", 1),
            ("a: &x 1\nb: *x\n", 1),
            ("a:\n  - 1\n b: 2\n", 3),
            ("a: [1,\n  2]\n", 1),
            ("a: \"b\n  c\"\n", 1),
            ("- a\n", 1),
            ("a: 1\n---\nb: 2\n", 2),
            ("just text\n", 1),
            ("a: 1\n  b: 2\n", 2),
        ] {
            let error = parse(text).unwrap_err();
            assert!(
                error.starts_with(&format!("Line {line}: ")),
                "{text:?}: {error}"
            );
        }
    }

    #[test]
    fn a_change_touches_only_the_lines_of_its_key() {
        let before = "# My settings\nschema: spec-driven\n\n# Rules of the team\nrules:\n  specs:\n    - Old\n\n# The end\ncontext: Hi\n";
        let rules = Node::Map(vec![(
            "specs".into(),
            Node::texts(&["New: with a colon".to_owned(), "# not a comment".to_owned()]),
        )]);
        let after = set(before, "rules", Some(&rules)).unwrap();
        assert_eq!(
            after.text,
            "# My settings\nschema: spec-driven\n\n# Rules of the team\nrules:\n  specs:\n    - \"New: with a colon\"\n    - \"# not a comment\"\n\n# The end\ncontext: Hi\n"
        );
        assert!(!after.lost_comments);
        let removed = set(before, "rules", None).unwrap().text;
        assert_eq!(
            removed,
            "# My settings\nschema: spec-driven\n\n# Rules of the team\n\n# The end\ncontext: Hi\n"
        );
        let added = set("schema: a", "context", Some(&Node::Text("One\nTwo".into())));
        assert_eq!(
            added.unwrap().text,
            "schema: a\ncontext: |-\n  One\n  Two\n"
        );
        let windows = set(
            "schema: a\r\n",
            "goal",
            Some(&Node::Text("One\nTwo\n".into())),
        );
        assert_eq!(
            windows.unwrap().text,
            "schema: a\r\ngoal: |\r\n  One\r\n  Two\r\n"
        );
        assert!(set("a: 1 # why\n", "a", None).unwrap().lost_comments);
        assert!(set("a: &x 1\n", "b", None).is_err());
    }

    #[test]
    fn every_text_comes_back_as_it_was() {
        for text in [
            "",
            " ",
            "true",
            "12",
            "1.5e3",
            "null",
            "~",
            "yes",
            "- a",
            "a: b",
            "a:",
            "a #b",
            "#a",
            "'a'",
            "\"a\"",
            "[a]",
            "{a}",
            "a\n",
            "a\n\n",
            "\na",
            " a\nb",
            "a\nb ",
            "a\n b\n\nc\n",
            "tab\there",
            "a\tb\nc",
            "Grüße 🙂",
            "\u{feff}x",
            "a\r\nb",
            "2026-12-24",
            "---",
            "...",
            "| a",
            "> a",
            "&a",
            "*a",
            "!a",
            "%a",
            "@a",
            "`a`",
            "? a",
            "0x1F",
            ".5",
            "a\n  \nb",
        ] {
            for node in [
                Node::Text(text.into()),
                Node::List(vec![Node::Text(text.into()), Node::Text("x".into())]),
                Node::Map(vec![(
                    "k".into(),
                    Node::Map(vec![("l".into(), Node::Text(text.into()))]),
                )]),
                Node::List(vec![Node::Map(vec![("k".into(), Node::Text(text.into()))])]),
            ] {
                let changed = set("before: 1\nkey: old\nafter: 2\n", "key", Some(&node));
                let changed = changed.unwrap_or_else(|error| panic!("{text:?}: {error}"));
                assert_eq!(
                    parse(&changed.text).unwrap().get("key"),
                    Some(&node),
                    "{}",
                    changed.text
                );
            }
        }
    }

    #[test]
    fn a_value_is_set_below_other_values_and_empty_mappings_go() {
        let node = parse("operations:\n  apply:\n    guidance: [a]\n    other: 1\n").unwrap();
        let path = ["operations", "apply", "guidance"];
        let changed = node.clone().with(&path, None);
        assert_eq!(changed, parse("operations: {apply: {other: 1}}").unwrap());
        assert_eq!(
            changed.with(&["operations", "apply", "other"], None),
            Node::Map(vec![])
        );
        assert_eq!(
            Node::Map(vec![]).with(&path, Some(Node::texts(&["b".to_owned()]))),
            parse("operations: {apply: {guidance: [b]}}").unwrap()
        );
    }
}

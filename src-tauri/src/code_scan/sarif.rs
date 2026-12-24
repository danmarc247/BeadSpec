//! Reads SARIF 2.1.0, the format in which most code scanners can write their results.
//! https://docs.oasis-open.org/sarif/sarif/v2.1.0/sarif-v2.1.0.html
use super::{one_line, CodeFinding, FindingLevel, Findings, Found, MAX_FINDINGS, MAX_LINE};
use regex::Regex;
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap};
use std::sync::LazyLock;

pub(crate) const MAX_FILE: u64 = 64 * 1024 * 1024;
const MAX_MESSAGE: usize = 2_000;

#[derive(Deserialize)]
struct Log {
    runs: Option<Vec<Run>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Run {
    tool: Tool,
    /// Null when the scan failed before it had results.
    results: Option<Vec<Outcome>>,
    #[serde(default)]
    artifacts: Vec<Artifact>,
    #[serde(default)]
    original_uri_base_ids: HashMap<String, Location>,
}

#[derive(Deserialize)]
struct Tool {
    driver: Component,
    #[serde(default)]
    extensions: Vec<Component>,
}

#[derive(Deserialize)]
struct Component {
    #[serde(default)]
    name: String,
    guid: Option<String>,
    #[serde(default)]
    rules: Vec<Rule>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Rule {
    #[serde(default)]
    id: String,
    name: Option<String>,
    short_description: Option<Text>,
    full_description: Option<Text>,
    help_uri: Option<String>,
    default_configuration: Option<Configuration>,
    #[serde(default)]
    message_strings: HashMap<String, Text>,
    properties: Option<serde_json::Value>,
}

#[derive(Deserialize)]
struct Configuration {
    level: Option<String>,
}

#[derive(Deserialize)]
struct Text {
    text: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Outcome {
    rule_id: Option<String>,
    rule_index: Option<i64>,
    rule: Option<RuleReference>,
    kind: Option<String>,
    level: Option<String>,
    message: Option<Message>,
    #[serde(default)]
    locations: Vec<Place>,
    #[serde(default)]
    fingerprints: BTreeMap<String, String>,
    #[serde(default)]
    partial_fingerprints: BTreeMap<String, String>,
    #[serde(default)]
    suppressions: Vec<Suppression>,
    baseline_state: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RuleReference {
    id: Option<String>,
    index: Option<i64>,
    tool_component: Option<ComponentReference>,
}

#[derive(Deserialize)]
struct ComponentReference {
    name: Option<String>,
    guid: Option<String>,
    index: Option<i64>,
}

#[derive(Deserialize)]
struct Message {
    text: Option<String>,
    id: Option<String>,
    #[serde(default)]
    arguments: Vec<String>,
}

#[derive(Deserialize)]
struct Suppression {
    status: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Place {
    physical_location: Option<PhysicalLocation>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PhysicalLocation {
    artifact_location: Option<Location>,
    region: Option<Region>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Region {
    start_line: Option<u32>,
    snippet: Option<Text>,
}

#[derive(Deserialize)]
struct Artifact {
    location: Option<Location>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Location {
    uri: Option<String>,
    uri_base_id: Option<String>,
    index: Option<i64>,
}

/// Where the project is on its computer, for paths that start at the root of the disk.
#[derive(Debug, Clone, Default)]
pub(crate) struct ProjectPlace {
    /// The folder of the project.
    pub root: String,
    /// The folder of the project in its repository, such as `apps/web/`. Scanners give paths
    /// from the repository.
    pub in_repository: String,
}

pub(crate) fn read(bytes: &[u8], project: &ProjectPlace) -> Result<Findings, String> {
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    let log: Log = serde_json::from_slice(bytes).map_err(|error| {
        if error.is_data() {
            format!("This is not a SARIF file: {error}")
        } else {
            format!("This file is not complete or not JSON: {error}")
        }
    })?;
    let runs = log
        .runs
        .ok_or("This is not a SARIF file: it has no \"runs\"")?;
    let mut findings = Findings::default();
    for run in &runs {
        if !findings.tools.contains(&run.tool.driver.name) {
            findings.tools.push(run.tool.driver.name.clone());
        }
        for outcome in run.results.iter().flatten() {
            if outcome.is_settled() {
                findings.settled += 1;
                continue;
            }
            findings.total += 1;
            if findings.found.len() < MAX_FINDINGS {
                findings.found.push(run.finding(outcome, project));
            }
        }
    }
    Ok(findings)
}

impl Outcome {
    /// Whether nobody has to do anything: it passed, is fixed, or was accepted in the code.
    fn is_settled(&self) -> bool {
        let passed = matches!(
            self.kind.as_deref(),
            Some("pass" | "notApplicable" | "informational")
        );
        let is_accepted = |suppression: &Suppression| {
            matches!(suppression.status.as_deref(), None | Some("accepted"))
        };
        let suppressed = !self.suppressions.is_empty() && self.suppressions.iter().all(is_accepted);
        passed || suppressed || self.baseline_state.as_deref() == Some("absent")
    }
}

/// An index in SARIF is -1 when it is not known.
fn at<T>(list: &[T], index: Option<i64>) -> Option<&T> {
    list.get(usize::try_from(index?).ok()?)
}

fn filled(text: Option<&str>) -> Option<&str> {
    text.map(str::trim).filter(|text| !text.is_empty())
}

impl Run {
    fn rule(&self, outcome: &Outcome) -> Option<&Rule> {
        let reference = outcome.rule.as_ref();
        let component = reference
            .and_then(|rule| rule.tool_component.as_ref())
            .and_then(|wanted| {
                at(&self.tool.extensions, wanted.index).or_else(|| {
                    self.tool.extensions.iter().find(|component| {
                        (wanted.guid.is_some() && component.guid == wanted.guid)
                            || wanted.name.as_ref() == Some(&component.name)
                    })
                })
            })
            .unwrap_or(&self.tool.driver);
        let index = reference.and_then(|rule| rule.index).or(outcome.rule_index);
        at(&component.rules, index).or_else(|| {
            let id = outcome.rule_name()?;
            let all = std::iter::once(&self.tool.driver).chain(&self.tool.extensions);
            // "CA1000/1" is a part of the rule "CA1000".
            let is = |rule: &&Rule| {
                !rule.id.is_empty()
                    && id
                        .strip_prefix(rule.id.as_str())
                        .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
            };
            all.flat_map(|component| &component.rules).find(is)
        })
    }

    fn finding(&self, outcome: &Outcome, project: &ProjectPlace) -> Found {
        let rule = self.rule(outcome);
        let id = outcome
            .rule_name()
            .or_else(|| filled(rule.map(|rule| rule.id.as_str())))
            .unwrap_or("No rule");
        let level = outcome
            .level
            .as_deref()
            .or_else(|| rule?.default_configuration.as_ref()?.level.as_deref());
        let level = match level {
            Some("error") => FindingLevel::Error,
            Some("note" | "none") => FindingLevel::Note,
            _ => FindingLevel::Warning,
        };
        let place = outcome
            .locations
            .iter()
            .find_map(|place| place.physical_location.as_ref());
        let region = place.and_then(|place| place.region.as_ref());
        let code = region
            .and_then(|region| filled(region.snippet.as_ref()?.text.as_deref()))
            .and_then(|text| text.lines().find(|line| !line.trim().is_empty()))
            .map(|line| one_line(line, MAX_LINE));
        let text = |text: &Option<Text>| {
            let text = filled(text.as_ref()?.text.as_deref())?;
            Some(one_line(text, MAX_LINE))
        };
        let message = self.message(outcome, rule);
        let identity = outcome.identity(&message, code.as_deref());
        Found {
            finding: CodeFinding {
                key: String::new(),
                tool: self.tool.driver.name.clone(),
                rule: id.to_owned(),
                rule_text: rule.and_then(|rule| {
                    text(&rule.short_description)
                        .or_else(|| text(&rule.full_description))
                        .or_else(|| rule.name.clone())
                        .filter(|text| text != id)
                }),
                help_url: rule
                    .and_then(|rule| rule.help_uri.clone())
                    .filter(|url| url.starts_with("https://") || url.starts_with("http://")),
                level,
                priority: priority(rule, level),
                message,
                file: place.and_then(|place| self.file(place.artifact_location.as_ref()?, project)),
                line: region
                    .and_then(|region| region.start_line)
                    .filter(|line| *line > 0),
                code,
            },
            identity,
        }
    }

    fn message(&self, outcome: &Outcome, rule: Option<&Rule>) -> String {
        /// `[the variable](1)` refers to another place in the file, which is not shown here.
        static PLACE: LazyLock<Regex> =
            LazyLock::new(|| Regex::new(r"\[([^\]]*)\]\(\d+\)").unwrap());
        let message = outcome.message.as_ref();
        let own = message.and_then(|message| filled(message.text.as_deref()));
        let text = own.map(str::to_owned).or_else(|| {
            let message = message?;
            let shared = rule?.message_strings.get(message.id.as_ref()?)?;
            let mut text = filled(shared.text.as_deref())?.to_owned();
            for (i, argument) in message.arguments.iter().enumerate() {
                text = text.replace(&format!("{{{i}}}"), argument);
            }
            Some(text)
        });
        match text {
            Some(text) => {
                let text = PLACE.replace_all(&text, "$1");
                text.chars().take(MAX_MESSAGE).collect()
            }
            None => "No message".to_owned(),
        }
    }

    /// The path with the named folder that it starts from, which can start from another one.
    fn below_its_base(&self, location: &Location, project: &ProjectPlace) -> Option<String> {
        let mut path = decoded_path(filled(location.uri.as_deref())?);
        let mut next = location.uri_base_id.as_ref();
        // Each folder at most once, also when they name each other.
        for _ in 0..self.original_uri_base_ids.len() {
            if is_absolute(&path) {
                break;
            }
            let Some(base) = next.and_then(|id| self.original_uri_base_ids.get(id)) else {
                break;
            };
            if let Some(folder) = filled(base.uri.as_deref()).map(decoded_path) {
                let joined = format!("{}/{path}", folder.trim_end_matches('/'));
                // The root of the disk or of another computer says nothing about the project.
                if is_absolute(&folder)
                    && below(&joined, &project.root.replace('\\', "/")).is_none()
                {
                    break;
                }
                path = joined;
            }
            next = base.uri_base_id.as_ref();
        }
        Some(path)
    }

    /// The path in the project. Paths elsewhere stay as they are.
    fn file(&self, location: &Location, project: &ProjectPlace) -> Option<String> {
        let location = match (&location.uri, at(&self.artifacts, location.index)) {
            (None, Some(artifact)) => artifact.location.as_ref()?,
            _ => location,
        };
        let path = self.below_its_base(location, project)?;
        if !is_absolute(&path) {
            let path = tidy(&path);
            let own = path.strip_prefix(project.in_repository.as_str());
            return filled(Some(own.unwrap_or(&path))).map(str::to_owned);
        }
        // A scan on another computer says where the sources were there.
        let bases = self.original_uri_base_ids.values();
        let bases = bases
            .filter_map(|base| base.uri.as_deref())
            .map(decoded_path)
            .filter(|base| is_absolute(base) && base.trim_matches('/').contains('/'));
        std::iter::once(project.root.replace('\\', "/"))
            .chain(bases)
            .find_map(|root| below(&path, &root))
            .map(|path| {
                let own = path.strip_prefix(project.in_repository.as_str());
                own.unwrap_or(&path).to_owned()
            })
            .or(Some(path))
    }
}

impl Outcome {
    fn rule_name(&self) -> Option<&str> {
        let reference = self.rule.as_ref().and_then(|rule| rule.id.as_deref());
        filled(self.rule_id.as_deref()).or_else(|| filled(reference))
    }

    /// What tells this result from others of the same rule in the same file, without the line.
    fn identity(&self, message: &str, code: Option<&str>) -> String {
        for prints in [&self.fingerprints, &self.partial_fingerprints] {
            // Semgrep writes "requires login" in place of a fingerprint.
            let prints: Vec<_> = prints
                .iter()
                .filter(|(_, print)| !print.contains(' '))
                .map(|(name, print)| format!("{name}={print}"))
                .collect();
            if !prints.is_empty() {
                return prints.join("\n");
            }
        }
        // Many messages name a line, such as "declared on line 12". A whole number becomes one
        // sign, because line 9 can move to line 30.
        let mut text = String::with_capacity(message.len());
        let mut in_number = false;
        for c in message.chars() {
            let is_digit = c.is_ascii_digit();
            if !is_digit {
                text.push(c);
            } else if !in_number {
                text.push('#');
            }
            in_number = is_digit;
        }
        format!("{text}\n{}", code.unwrap_or(""))
    }
}

/// From the score that GitHub and others use for security rules, or from the level.
fn priority(rule: Option<&Rule>, level: FindingLevel) -> u8 {
    let score = rule
        .and_then(|rule| rule.properties.as_ref()?.get("security-severity"))
        .and_then(|score| score.as_f64().or_else(|| score.as_str()?.parse().ok()));
    match (score, level) {
        (Some(9.0..), _) => 0,
        (Some(7.0..), _) => 1,
        (Some(4.0..), _) => 2,
        (Some(_), _) => 3,
        (None, FindingLevel::Error) => 1,
        (None, FindingLevel::Warning) => 2,
        (None, FindingLevel::Note) => 3,
    }
}

/// The path of an address, with `%20` and the like as characters.
fn decoded_path(uri: &str) -> String {
    let path = match uri.strip_prefix("file:") {
        Some(rest) => match rest.strip_prefix("//") {
            // Between the slashes is the name of a computer, which is mostly left out.
            Some(rest) => rest.find('/').map_or("", |at| &rest[at..]),
            None => rest,
        },
        None => uri,
    };
    let hex = |byte: Option<&u8>| char::from(*byte?).to_digit(16);
    let bytes = path.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match (bytes[i], hex(bytes.get(i + 1)), hex(bytes.get(i + 2))) {
            (b'%', Some(high), Some(low)) => {
                decoded.push((high * 16 + low) as u8);
                i += 3;
            }
            (byte, ..) => {
                decoded.push(byte);
                i += 1;
            }
        }
    }
    let path = String::from_utf8_lossy(&decoded).replace('\\', "/");
    // "/C:/work" is a Windows path.
    match path.strip_prefix('/') {
        Some(rest) if has_drive(rest) => rest.to_owned(),
        _ => path,
    }
}

fn has_drive(path: &str) -> bool {
    let bytes = path.as_bytes();
    bytes.len() > 1 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

/// Also true for an address on the web.
fn is_absolute(path: &str) -> bool {
    path.starts_with('/') || has_drive(path) || path.contains("://")
}

/// Without `.` and `..`, as far as they stay in the folder.
fn tidy(path: &str) -> String {
    let mut parts: Vec<&str> = Vec::new();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." if parts.last().is_some_and(|last| *last != "..") => {
                parts.pop();
            }
            part => parts.push(part),
        }
    }
    parts.join("/")
}

/// The part of `path` below `root`. Windows ignores upper and lower case.
fn below(path: &str, root: &str) -> Option<String> {
    let root = root.trim_end_matches('/');
    if root.is_empty() {
        return None;
    }
    let start = path.get(..root.len())?;
    let same = if has_drive(root) {
        start.eq_ignore_ascii_case(root)
    } else {
        start == root
    };
    let rest = path[root.len()..].strip_prefix('/')?;
    (same && !rest.is_empty()).then(|| tidy(rest))
}

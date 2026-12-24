//! Which files of a change hold its tasks, and their texts as one list.
//!
//! That is `tasks.md`, unless the workflow of the change names another file. OpenSpec looks for the
//! document that `apply.tracks` in `schema.yaml` names, or else for the document `tasks`, and counts
//! every file that belongs to it. A change without such a file falls back to `tasks.md`.
use std::collections::HashMap;
use std::path::{Path, PathBuf};

use regex::Regex;
use sha2::{Digest, Sha256};

use crate::openspec_yaml::{self as yaml, Node};

pub const TASKS: &str = "tasks.md";
const DEFAULT_WORKFLOW: &str = "spec-driven";

// ── Workflows ─────────────────────────────────────────────────────────────────

/// The file or pattern that holds the tasks of a workflow.
pub fn tracked(schema: &Node) -> Option<&str> {
    let text = |node: &'_ Node, key| node.get(key).and_then(Node::text).map(str::to_owned);
    let tracks = schema.get("apply").and_then(|apply| text(apply, "tracks"));
    schema
        .get("artifacts")?
        .list()
        .iter()
        .find(|artifact| match &tracks {
            Some(tracks) => text(artifact, "generates").as_ref() == Some(tracks),
            None => text(artifact, "id").as_deref() == Some("tasks"),
        })?
        .get("generates")?
        .text()
}

/// The task files that each workflow of a project names. Read once for all changes.
#[derive(Debug, Default)]
pub struct TaskRules {
    /// The workflow for changes that name none.
    default: Option<String>,
    /// Patterns by workflow.
    workflows: HashMap<String, String>,
    /// Patterns by preset. A preset can bring a workflow of its own.
    presets: HashMap<String, String>,
}

fn setting(text: Option<&str>, key: &str) -> Option<String> {
    let root = yaml::parse(text?).ok()?;
    Some(root.get(key)?.text()?.to_owned())
}

impl TaskRules {
    /// `schemas` are the names and texts of the workflows. The first one of a name counts.
    pub fn new(config: Option<&str>, schemas: impl IntoIterator<Item = (String, String)>) -> Self {
        let mut workflows = HashMap::new();
        for (name, text) in schemas {
            let pattern = yaml::parse(&text)
                .ok()
                .and_then(|schema| tracked(&schema).map(str::to_owned))
                .unwrap_or_else(|| TASKS.into());
            workflows.entry(name).or_insert(pattern);
        }
        Self {
            default: setting(config, "schema"),
            workflows,
            presets: HashMap::new(),
        }
    }

    /// Reads the rules of a project on this computer.
    pub fn here(project: &Path) -> Self {
        let openspec = project.join("openspec");
        let config = ["config.yaml", "config.yml"]
            .iter()
            .find_map(|name| std::fs::read_to_string(openspec.join(name)).ok());
        let data = data_dir();
        let mut schemas = schemas_in(&openspec);
        schemas.extend(data.iter().flat_map(|data| schemas_in(data)));
        let mut rules = Self::new(config.as_deref(), schemas);
        for link in preset_links(config.as_deref()) {
            let folder = match (&data, link.is_download) {
                (_, false) => openspec.join(&link.folder),
                (Some(data), true) => data.join(&link.folder),
                (None, true) => continue,
            };
            for name in link.names {
                let file = folder.join(format!("presets/{name}.yaml"));
                if let Ok(text) = std::fs::read_to_string(file) {
                    rules.add_preset(name, &text, schemas_in(&folder));
                }
            }
        }
        rules
    }

    /// Adds a linked preset with the workflows of its collection.
    pub fn add_preset(&mut self, name: String, text: &str, schemas: Vec<(String, String)>) {
        let Some(workflow) = setting(Some(text), "schema") else {
            return;
        };
        if let Some(pattern) = Self::new(None, schemas).workflows.remove(&workflow) {
            self.presets.insert(name, pattern);
        }
    }

    /// The pattern for a change with this `.openspec.yaml`.
    fn pattern(&self, details: Option<&str>) -> &str {
        let pattern = match setting(details, "preset") {
            Some(preset) => self.presets.get(&preset),
            None => {
                let schema = setting(details, "schema").or_else(|| self.default.clone());
                self.workflows
                    .get(schema.as_deref().unwrap_or(DEFAULT_WORKFLOW))
            }
        };
        pattern.map_or(TASKS, String::as_str)
    }

    /// The task files among `files`, which are all files of the change, from its folder.
    pub fn select(&self, details: Option<&str>, files: &[String]) -> Vec<String> {
        let pattern = self.pattern(details);
        let matches = glob(pattern);
        let is_hidden = |file: &str| file.split('/').any(|part| part.starts_with('.'));
        let mut found: Vec<String> = files
            .iter()
            .filter(|file| match &matches {
                Some(matches) => matches.is_match(file) && !is_hidden(file),
                None => *file == pattern,
            })
            .cloned()
            .collect();
        if found.is_empty() {
            found.extend(files.iter().find(|file| *file == TASKS).cloned());
        }
        found.sort();
        found
    }
}

/// Where OpenSpec keeps the workflows and presets of a person.
fn data_dir() -> Option<PathBuf> {
    let folder = |name| std::env::var_os(name).filter(|value| !value.is_empty());
    let base = match folder("XDG_DATA_HOME") {
        Some(base) => PathBuf::from(base),
        None if cfg!(windows) => match folder("LOCALAPPDATA") {
            Some(base) => base.into(),
            None => crate::paths::home_dir()?.join("AppData/Local"),
        },
        None => crate::paths::home_dir()?.join(".local/share"),
    };
    Some(base.join("openspec"))
}

fn schemas_in(folder: &Path) -> Vec<(String, String)> {
    std::fs::read_dir(folder.join("schemas"))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let text = std::fs::read_to_string(entry.path().join("schema.yaml")).ok()?;
            Some((entry.file_name().into_string().ok()?, text))
        })
        .collect()
}

/// One collection of presets that `config.yaml` links.
#[derive(Debug, PartialEq)]
pub struct PresetLink {
    /// From `openspec`, or from the data folder of OpenSpec for a downloaded one.
    pub folder: String,
    pub is_download: bool,
    /// The presets that the project uses.
    pub names: Vec<String>,
}

pub fn preset_links(config: Option<&str>) -> Vec<PresetLink> {
    let root = config.and_then(|config| yaml::parse(config).ok());
    let links = root.as_ref().and_then(|root| root.get("presets"));
    let text = |node: &Node, key: &str| node.get(key).and_then(Node::text).map(str::to_owned);
    links
        .map_or(&[][..], Node::list)
        .iter()
        .filter_map(|link| {
            let (folder, is_download) = match text(link, "path") {
                Some(path) => (path.replace('\\', "/"), false),
                None => {
                    let folder = download_folder(&text(link, "repo")?, &text(link, "sha")?);
                    (folder, true)
                }
            };
            let used = link.get("use").map_or(&[][..], Node::list);
            let names = used
                .iter()
                .filter_map(Node::text)
                .filter(|name| !name.contains(['/', '\\', ':']) && !name.starts_with('.'))
                .map(str::to_owned)
                .collect();
            Some(PresetLink {
                folder,
                is_download,
                names,
            })
        })
        .collect()
}

/// The folder of a downloaded preset collection, as OpenSpec names it.
fn download_folder(repo: &str, sha: &str) -> String {
    let repo = repo.trim();
    let end = repo.trim_end_matches('/');
    let name = end.rsplit(['/', ':']).next().unwrap_or_default();
    let name = name.strip_suffix(".git").unwrap_or(name);
    let name: String = if name.is_empty() { "presets" } else { name }
        .chars()
        .map(|c| match c {
            '.' | '-' | '_' => c,
            c if c.is_ascii_alphanumeric() => c,
            _ => '-',
        })
        .take(40)
        .collect();
    let hash: String = Sha256::digest(repo.as_bytes())[..6]
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    format!("presets/{name}-{hash}/{}", sha.to_lowercase())
}

// ── Patterns ──────────────────────────────────────────────────────────────────

/// `None` when the text is the name of one file. Knows `*`, `**`, `?`, `[ab]` and `{a,b}`.
fn glob(pattern: &str) -> Option<Regex> {
    if !pattern.contains(['*', '?', '[', '{']) {
        return None;
    }
    let mut regex = String::from("^");
    // For each open brace, whether it is a choice.
    let mut braces = Vec::new();
    let mut rest = pattern;
    while let Some(c) = rest.chars().next() {
        let after = &rest[c.len_utf8()..];
        let at_start = regex == "^" || regex.ends_with('/') || regex.ends_with(")?");
        rest = match c {
            '*' if after.starts_with('*') => {
                let after = after.trim_start_matches('*');
                match after.strip_prefix('/') {
                    Some(after) if at_start => {
                        regex.push_str("(?:.*/)?");
                        after
                    }
                    _ => {
                        regex.push_str(".*");
                        after
                    }
                }
            }
            '*' => {
                regex.push_str("[^/]*");
                after
            }
            '?' => {
                regex.push_str("[^/]");
                after
            }
            '[' => match after.find(']').filter(|end| *end > 0) {
                Some(end) => {
                    let (class, after) = (&after[..end], &after[end + 1..]);
                    let not = class.strip_prefix(['!', '^']);
                    let class = not.unwrap_or(class);
                    regex.push_str(if not.is_some() { "[^/" } else { "[" });
                    for c in class.chars() {
                        if !(c.is_alphanumeric() || c == '-') {
                            regex.push('\\');
                        }
                        regex.push(c);
                    }
                    regex.push(']');
                    after
                }
                None => {
                    regex.push_str(r"\[");
                    after
                }
            },
            '{' => {
                braces.push(is_choice(after));
                regex.push_str(if is_choice(after) { "(?:" } else { r"\{" });
                after
            }
            '}' => {
                regex.push_str(if braces.pop() == Some(true) {
                    ")"
                } else {
                    r"\}"
                });
                after
            }
            ',' if braces.last() == Some(&true) => {
                regex.push('|');
                after
            }
            c => {
                regex.push_str(&regex::escape(c.encode_utf8(&mut [0; 4])));
                after
            }
        };
    }
    regex.push('$');
    Regex::new(&regex).ok()
}

/// Whether the braces that were just opened hold several texts.
fn is_choice(after: &str) -> bool {
    let mut depth = 0;
    for c in after.chars() {
        match c {
            '{' => depth += 1,
            '}' if depth == 0 => return false,
            '}' => depth -= 1,
            ',' if depth == 0 => return true,
            _ => {}
        }
    }
    false
}

// ── Files ─────────────────────────────────────────────────────────────────────

/// Every file below a folder, with `/` between the names. Leaves out hidden and linked folders.
pub fn files_below(folder: &Path) -> Vec<String> {
    let mut files = Vec::new();
    let mut pending = vec![String::new()];
    while let Some(dir) = pending.pop() {
        for entry in std::fs::read_dir(folder.join(&dir))
            .into_iter()
            .flatten()
            .flatten()
        {
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            let path = if dir.is_empty() {
                name.clone()
            } else {
                format!("{dir}/{name}")
            };
            match entry.file_type() {
                _ if name.starts_with('.') => {}
                Ok(kind) if kind.is_dir() => pending.push(path),
                Ok(_) if entry.path().is_file() => files.push(path),
                _ => {}
            }
        }
    }
    files.sort();
    files
}

/// The task files of a change as one text. Lines are counted from its start.
#[derive(Debug, Default)]
pub struct TaskText {
    pub text: String,
    parts: Vec<Part>,
}

#[derive(Debug)]
struct Part {
    file: String,
    start: usize,
    end: usize,
    /// Lines before this file.
    lines: u32,
}

impl TaskText {
    /// Joins files, given with their paths from the change folder.
    pub fn new(files: impl IntoIterator<Item = (String, String)>) -> Self {
        let mut all = Self::default();
        for (file, text) in files {
            if !all.text.is_empty() && !all.text.ends_with('\n') {
                all.text.push('\n');
            }
            let start = all.text.len();
            let lines = u32::try_from(all.text.matches('\n').count()).unwrap_or(u32::MAX);
            all.text.push_str(&text);
            all.parts.push(Part {
                file,
                start,
                end: all.text.len(),
                lines,
            });
        }
        all
    }

    /// The files, with their paths from the change folder.
    pub fn names(&self) -> impl Iterator<Item = &str> {
        self.parts.iter().map(|part| part.file.as_str())
    }

    /// The file of a line, and the line in that file.
    pub fn place(&self, line: u32) -> (&str, u32) {
        self.parts
            .iter()
            .rev()
            .find(|part| part.lines < line)
            .map_or((TASKS, line), |part| (&part.file, line - part.lines))
    }

    /// The files with one of these offsets: name, old text and the offsets in it.
    pub fn split<'a>(
        &'a self,
        markers: &'a [usize],
    ) -> impl Iterator<Item = (&'a str, &'a str, Vec<usize>)> + 'a {
        self.parts.iter().filter_map(|part| {
            let inside: Vec<usize> = markers
                .iter()
                .filter(|marker| (part.start..part.end).contains(marker))
                .map(|marker| marker - part.start)
                .collect();
            let text = &self.text[part.start..part.end];
            (!inside.is_empty()).then_some((part.file.as_str(), text, inside))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const CUSTOM: &str = "name: quick\nartifacts:\n  - id: plan\n    generates: plan/*.md\n  - id: tasks\n    generates: other.md\napply:\n  tracks: plan/*.md\n";

    fn files(names: &[&str]) -> Vec<String> {
        names.iter().map(|&name| name.to_owned()).collect()
    }

    fn rules(config: Option<&str>) -> TaskRules {
        TaskRules::new(config, [("quick".to_owned(), CUSTOM.to_owned())])
    }

    #[test]
    fn a_workflow_names_its_task_files() {
        let all = files(&["plan/a.md", "plan/b.md", "plan/deep/c.md", "tasks.md"]);
        let quick = Some("schema: quick\n");
        assert_eq!(
            rules(None).select(quick, &all),
            files(&["plan/a.md", "plan/b.md"])
        );
        // The configuration counts for a change that names no workflow.
        assert_eq!(rules(quick).select(None, &all).len(), 2);
        assert_eq!(
            rules(quick).select(Some("schema: spec-driven\n"), &all),
            files(&["tasks.md"])
        );
        // Without a file of the workflow, OpenSpec reads tasks.md.
        assert_eq!(
            rules(quick).select(None, &files(&["design.md", "tasks.md"])),
            files(&["tasks.md"])
        );
        assert!(rules(quick).select(None, &files(&["design.md"])).is_empty());
    }

    #[test]
    fn a_workflow_without_tracking_uses_the_document_tasks() {
        let schema = |text: &str| yaml::parse(text).unwrap();
        let documents = "artifacts:\n  - id: tasks\n    generates: \"**/tasks.md\"\n";
        assert_eq!(tracked(&schema(documents)), Some("**/tasks.md"));
        let unknown = format!("{documents}apply:\n  tracks: gone.md\n");
        assert_eq!(tracked(&schema(&unknown)), None);
        let none = format!("{documents}apply:\n  tracks: null\n");
        assert_eq!(tracked(&schema(&none)), Some("**/tasks.md"));
    }

    #[test]
    fn patterns_follow_the_rules_of_openspec() {
        for (pattern, matching, other) in [
            (
                "**/tasks.md",
                &["tasks.md", "a/tasks.md", "a/b/tasks.md"][..],
                &["a/mytasks.md"][..],
            ),
            (
                "work/**/*.md",
                &["work/a.md", "work/x/y/a.md"],
                &["a.md", "work/a.txt"],
            ),
            ("*.md", &["a.md"], &["a/b.md"]),
            ("t?.md", &["t1.md"], &["t12.md", "t/.md"]),
            (
                "{plan,todo}.md",
                &["plan.md", "todo.md"],
                &["{plan,todo}.md"],
            ),
            ("t[12].md", &["t1.md"], &["t3.md"]),
            ("t[!1].md", &["t2.md"], &["t1.md", "t/.md"]),
            ("a.b*", &["a.b"], &["aXb"]),
        ] {
            let regex = glob(pattern).unwrap();
            for name in matching {
                assert!(regex.is_match(name), "{pattern} should match {name}");
            }
            for name in other {
                assert!(!regex.is_match(name), "{pattern} should not match {name}");
            }
        }
        assert!(glob("tasks.md").is_none());
        assert!(glob("{draft}*.md").unwrap().is_match("{draft}1.md"));
    }

    #[test]
    fn hidden_files_only_count_by_name() {
        let all = files(&[".notes/tasks.md", "a/tasks.md"]);
        let schema = "artifacts:\n  - id: tasks\n    generates: \"**/tasks.md\"\n";
        let rules = TaskRules::new(
            Some("schema: deep\n"),
            [("deep".to_owned(), schema.to_owned())],
        );
        assert_eq!(rules.select(None, &all), files(&["a/tasks.md"]));
    }

    #[test]
    fn reads_the_rules_of_a_project_and_its_presets() {
        let dir = tempfile::tempdir().unwrap();
        let write = |path: &str, text: &str| {
            let path = dir.path().join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        };
        write(
            "openspec/config.yaml",
            "schema: quick\npresets:\n  - path: ../shared\n    use: [web]\n",
        );
        write("openspec/schemas/quick/schema.yaml", CUSTOM);
        write("shared/presets/web.yaml", "schema: site\n");
        write(
            "shared/schemas/site/schema.yaml",
            "artifacts:\n  - id: tasks\n    generates: todo.md\n",
        );
        let rules = TaskRules::here(dir.path());
        assert_eq!(rules.pattern(None), "plan/*.md");
        assert_eq!(rules.pattern(Some("preset: web\n")), "todo.md");
        assert_eq!(rules.pattern(Some("preset: gone\n")), TASKS);
    }

    #[test]
    fn a_downloaded_preset_has_the_folder_of_openspec() {
        assert_eq!(
            download_folder("https://example.com/team/web presets.git", "ABC"),
            "presets/web-presets-472677caa001/abc"
        );
    }

    #[test]
    fn several_files_make_one_list() {
        let first = "# One\n- [ ] 1.1 A";
        let second = "- [ ] 2.1 B\n- [ ] 2.2 C\n";
        let all = TaskText::new([
            ("a.md".to_owned(), first.to_owned()),
            ("b.md".to_owned(), second.to_owned()),
        ]);
        let tasks = super::super::parse_tasks(&all.text);
        let places: Vec<_> = tasks.iter().map(|task| all.place(task.line)).collect();
        assert_eq!(places, [("a.md", 2), ("b.md", 1), ("b.md", 2)]);
        let markers = [tasks[0].marker, tasks[2].marker];
        let split: Vec<_> = all.split(&markers).collect();
        assert_eq!(
            split,
            [("a.md", first, vec![9]), ("b.md", second, vec![15])]
        );
        assert_eq!(TaskText::default().place(3), (TASKS, 3));
    }
}

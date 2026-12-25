//! Runs the `ruflo` command line tool and reads its notes.
//!
//! Ruflo keeps notes per project, in `.swarm/memory.db` of the Git root around the folder it
//! runs in. So every call that reads or writes notes has to run in the project itself.

use crate::bd::runner::lacks_node;
use crate::commands::external::find_ruflo_with_override;
use crate::settings::AppSettings;
use crate::wsl::WslWorkspace;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

const TIMEOUT: Duration = Duration::from_secs(30);
const MAX_OUTPUT: usize = 32 * 1024 * 1024;
/// Without this, every command leaves a daemon behind that scans the project.
const ENV: &[(&str, &str)] = &[("RUFLO_DAEMON_AUTOSTART", "0")];
/// How many notes to look through. Ruflo lists the newest first.
const MAX_NOTES: usize = 5000;
/// Ruflo adds the texts to at most this many notes of a list.
const MAX_NOTES_WITH_TEXT: usize = 500;

pub(crate) const NOT_FOUND: &str = "ruflo CLI not found";
const NOT_FOR_SSH: &str = "Ruflo notes are not available for SSH projects.";

/// Whose notes to use.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum NotesPlace {
    Project,
    /// Where BeadSpec+ 0.3 and older kept all notes.
    Home,
}

#[derive(Debug, Clone, PartialEq)]
enum Place {
    Local { program: PathBuf, folder: PathBuf },
    Wsl { wsl: WslWorkspace, program: String },
}

/// The `ruflo` command in one folder.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Ruflo(Place);

/// A note without its text, which `ruflo memory list` leaves out.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct MemoryEntry {
    pub key: String,
    /// Ruflo's own namespace, which is not part of the key.
    pub namespace: String,
    /// Milliseconds since 1970.
    pub updated_at: Option<f64>,
}

/// The first line of a note's text.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct MemoryLine {
    pub key: String,
    pub namespace: String,
    pub line: String,
}

/// A note that Ruflo found, with the start of its text.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct MemoryHit {
    pub key: String,
    pub namespace: String,
    pub preview: String,
}

impl Ruflo {
    pub(crate) fn for_project(
        project_path: &str,
        settings: &Arc<Mutex<AppSettings>>,
    ) -> Result<Self, String> {
        if crate::ssh::SshWorkspace::parse(project_path)?.is_some() {
            return Err(NOT_FOR_SSH.into());
        }
        if let Some(wsl) = WslWorkspace::parse(project_path)? {
            let configured = settings
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .binary_paths
                .ruflo
                .clone();
            let program = wsl_program(&configured);
            return Ok(Self(Place::Wsl { wsl, program }));
        }
        Self::local(PathBuf::from(project_path), settings)
    }

    pub(crate) fn for_home(settings: &Arc<Mutex<AppSettings>>) -> Result<Self, String> {
        let home = crate::paths::home_dir().unwrap_or_else(std::env::temp_dir);
        Self::local(home, settings)
    }

    pub(crate) fn for_place(
        place: NotesPlace,
        project_path: &str,
        settings: &Arc<Mutex<AppSettings>>,
    ) -> Result<Self, String> {
        match place {
            NotesPlace::Project => Self::for_project(project_path, settings),
            NotesPlace::Home => Self::for_home(settings),
        }
    }

    fn local(folder: PathBuf, settings: &Arc<Mutex<AppSettings>>) -> Result<Self, String> {
        let configured = settings
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .binary_paths
            .ruflo
            .clone();
        let program = find_ruflo_with_override(&configured).ok_or(NOT_FOUND)?;
        Ok(Self(Place::Local { program, folder }))
    }

    /// Runs Ruflo and returns what it printed. A failure carries Ruflo's own reason.
    pub(crate) async fn run(&self, args: &[&str]) -> Result<String, String> {
        let output = match &self.0 {
            Place::Local { program, folder } => crate::bd::runner::spawn_managed_with_limit(
                &program.to_string_lossy(),
                args,
                folder,
                TIMEOUT,
                ENV,
                MAX_OUTPUT,
            )
            .await
            .map_err(|error| error.to_string())?,
            Place::Wsl { wsl, program } => {
                let mut command = vec![program.as_str()];
                command.extend(args);
                wsl.run_with_options(&command, ENV, TIMEOUT, MAX_OUTPUT)
                    .await?
            }
        };
        let reason = String::from_utf8_lossy(&output.stderr);
        match output.exit_code {
            Some(0) => Ok(String::from_utf8_lossy(&output.stdout).into_owned()),
            _ if lacks_node(&reason) => {
                Err("Ruflo needs Node.js, which was not found on your PATH".into())
            }
            // The shell inside WSL does not know the command.
            Some(127) => Err(NOT_FOUND.into()),
            _ => Err(failure(&reason)),
        }
    }

    /// The newest notes first.
    pub(crate) async fn list(&self, limit: usize) -> Result<Vec<MemoryEntry>, String> {
        let limit = format!("--limit={limit}");
        let output = self
            .run(&["memory", "list", "--format=json", &limit])
            .await?;
        Ok(items(&output)?.iter().filter_map(entry).collect())
    }

    pub(crate) async fn text(&self, key: &str, namespace: &str) -> Result<String, String> {
        let output = self
            .run(&[
                "memory",
                "retrieve",
                &format!("--key={key}"),
                &format!("--namespace={namespace}"),
                "--format=json",
            ])
            .await?;
        text(&json(&output)?).ok_or_else(|| "Ruflo returned no text for this note".into())
    }

    /// The first lines of the newest notes, in one call. Notes without a readable line are left
    /// out, and an older Ruflo that lists no texts gives none.
    pub(crate) async fn first_lines(&self) -> Result<Vec<MemoryLine>, String> {
        let limit = format!("--limit={MAX_NOTES_WITH_TEXT}");
        let output = self
            .run(&["memory", "list", "--format=json", "--embeddings", &limit])
            .await?;
        Ok(items(&output)?
            .iter()
            .filter_map(|item| {
                let MemoryEntry { key, namespace, .. } = entry(item)?;
                let line = first_line(&text(item)?)?;
                Some(MemoryLine {
                    key,
                    namespace,
                    line,
                })
            })
            .collect())
    }

    /// The newest `limit` notes that `wanted` accepts, with their texts.
    pub(crate) async fn notes_with_text(
        &self,
        limit: usize,
        wanted: impl Fn(&MemoryEntry) -> bool,
    ) -> Result<Vec<(MemoryEntry, String)>, String> {
        let mut entries = self.list(MAX_NOTES).await?;
        entries.retain(|entry| wanted(entry));
        entries.truncate(limit);
        // One call for all texts beats a call per note, which takes about a second each.
        let mut texts = std::collections::HashMap::new();
        if entries.len() > 1 {
            let limit = format!("--limit={MAX_NOTES_WITH_TEXT}");
            let output = self
                .run(&["memory", "list", "--format=json", "--embeddings", &limit])
                .await?;
            for item in items(&output)? {
                if let (Some(entry), Some(text)) = (entry(&item), text(&item)) {
                    texts.insert((entry.namespace, entry.key), text);
                }
            }
        }
        let mut notes = Vec::with_capacity(entries.len());
        for entry in entries {
            // Older versions of Ruflo leave the texts out of a list.
            let text = match texts.remove(&(entry.namespace.clone(), entry.key.clone())) {
                Some(text) => text,
                None => self.text(&entry.key, &entry.namespace).await?,
            };
            notes.push((entry, text));
        }
        Ok(notes)
    }

    pub(crate) async fn search(&self, query: &str) -> Result<Vec<MemoryHit>, String> {
        let query = format!("--query={query}");
        let output = self
            .run(&["memory", "search", &query, "--format=json"])
            .await?;
        Ok(items(&output)?
            .iter()
            .filter_map(|item| {
                let MemoryEntry { key, namespace, .. } = entry(item)?;
                let preview = item.get("preview").and_then(Value::as_str);
                Some(MemoryHit {
                    key,
                    namespace,
                    preview: preview.unwrap_or_default().into(),
                })
            })
            .collect())
    }

    pub(crate) async fn store(&self, key: &str, value: &str) -> Result<(), String> {
        check_new_key(key)?;
        // With "-v", a text that starts with a dash would be read as an option.
        self.run(&[
            "memory",
            "store",
            &format!("--key={key}"),
            &format!("--value={value}"),
        ])
        .await
        .map(drop)
    }

    pub(crate) async fn delete(&self, key: &str, namespace: &str) -> Result<(), String> {
        self.run(&[
            "memory",
            "delete",
            &format!("--key={key}"),
            &format!("--namespace={namespace}"),
        ])
        .await
        .map(drop)
    }
}

/// Linux paths set in Binary Paths are forwarded into WSL so custom memory adapters work there too.
fn wsl_program(configured: &str) -> String {
    let trimmed = configured.trim();
    if trimmed.starts_with('/') {
        trimmed.to_string()
    } else {
        "ruflo".to_string()
    }
}

/// The reason among Ruflo's debug lines and warnings.
fn failure(stderr: &str) -> String {
    let lines = || {
        stderr
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
    };
    let marked = |mark: &str| lines().find_map(|line| line.strip_prefix(mark));
    let reason = marked("[ERROR]")
        .or_else(|| marked("[WARN]"))
        .or_else(|| lines().next_back())
        .unwrap_or("it gave no reason");
    format!("Ruflo failed: {}", reason.trim())
}

fn json(output: &str) -> Result<Value, String> {
    serde_json::from_str(output).map_err(|error| format!("Ruflo's answer is not JSON: {error}"))
}

fn items(output: &str) -> Result<Vec<Value>, String> {
    let list = match json(output)? {
        Value::Array(list) => Some(list),
        Value::Object(mut answer) => ["entries", "results"]
            .iter()
            .find_map(|name| answer.remove(*name))
            .and_then(|list| match list {
                Value::Array(list) => Some(list),
                _ => None,
            }),
        _ => None,
    };
    list.ok_or_else(|| "Ruflo's answer has no list of notes".into())
}

fn entry(item: &Value) -> Option<MemoryEntry> {
    Some(MemoryEntry {
        key: item.get("key")?.as_str()?.to_owned(),
        namespace: item
            .get("namespace")
            .and_then(Value::as_str)
            .unwrap_or("default")
            .to_owned(),
        updated_at: ["updatedAt", "createdAt"]
            .iter()
            .find_map(|name| item.get(*name).and_then(Value::as_f64)),
    })
}

/// The first line with words, without the marks of a Markdown heading or list. Some notes are
/// data for a program, and their first line says nothing.
fn first_line(text: &str) -> Option<String> {
    const MAX_CHARS: usize = 200;
    let is_data = text.trim_start().starts_with(['{', '['])
        && serde_json::from_str::<serde::de::IgnoredAny>(text).is_ok();
    if is_data {
        return None;
    }
    text.lines()
        .map(|line| {
            line.trim_start_matches(['#', '-', '*', '>', ' ', '\t'])
                .trim()
        })
        .find(|line| line.chars().any(char::is_alphanumeric))
        .map(|line| line.chars().take(MAX_CHARS).collect())
}

fn text(item: &Value) -> Option<String> {
    ["content", "value", "body"]
        .iter()
        .find_map(|name| item.get(*name).and_then(Value::as_str))
        .map(ToOwned::to_owned)
}

// ── Keys ─────────────────────────────────────────────────────────────────────

/// Between the parts of a new key. Ruflo used to accept `|` and now refuses it.
const SEPARATOR: &str = ",";
const REFUSED: &[char] = &[
    ';', '&', '|', '`', '$', '(', ')', '{', '}', '[', ']', '<', '>', '!', '#', '\\', '\0',
];

/// The parts of a key such as `branch:main,type:note`, or of an older one with `|`.
pub(crate) fn key_parts(key: &str) -> impl Iterator<Item = &str> {
    key.split(if key.contains('|') { "|" } else { SEPARATOR })
}

/// The value of the last part with this name. Reviews name their own branch after the current one.
pub(crate) fn key_part<'a>(key: &'a str, name: &str) -> Option<&'a str> {
    key_parts(key)
        .filter_map(|part| part.split_once(':'))
        .filter(|(part, _)| *part == name)
        .map(|(_, value)| value)
        .last()
}

/// Joins parts into a key that Ruflo accepts: a branch may be called `fix/#12,b`.
pub(crate) fn join_key(parts: &[&str]) -> String {
    parts
        .iter()
        .map(|part| {
            part.replace(|c| REFUSED.contains(&c) || c == ',', "-")
                .replace("../", "--/")
        })
        .collect::<Vec<_>>()
        .join(SEPARATOR)
}

fn check_new_key(key: &str) -> Result<(), String> {
    if key.trim().is_empty() || key.len() > 1024 || key.chars().any(char::is_control) {
        return Err("Enter a key of 1 to 1024 characters on one line.".into());
    }
    match key.chars().find(|c| REFUSED.contains(c)) {
        Some('|') => {
            Err("Ruflo does not accept | in a key. Put a comma between the parts instead.".into())
        }
        Some(refused) => Err(format!("Ruflo does not accept {refused} in a key.")),
        None => Ok(()),
    }
}

#[cfg(all(test, unix))]
pub(crate) mod fake {
    use super::*;

    /// A disposable folder whose `ruflo` is `tests/fixtures/fake-ruflo.sh`.
    pub(crate) struct FakeRuflo {
        folder: tempfile::TempDir,
        pub(crate) ruflo: Ruflo,
    }

    impl FakeRuflo {
        pub(crate) fn new() -> Self {
            let folder = tempfile::tempdir().unwrap();
            std::fs::create_dir(folder.path().join(".fake-ruflo")).unwrap();
            let settings = settings();
            let ruflo = Ruflo::for_project(&folder.path().to_string_lossy(), &settings).unwrap();
            let fake = Self { folder, ruflo };
            fake.answer("calls", "");
            fake.answer("list", "[]");
            fake
        }

        pub(crate) fn answer(&self, name: &str, text: &str) {
            std::fs::write(self.folder.path().join(".fake-ruflo").join(name), text).unwrap();
        }

        /// Notes as Ruflo lists them, newest first.
        pub(crate) fn notes(&self, notes: &[(&str, &str)]) {
            let list = |texts: bool| {
                let list: Vec<Value> = notes
                    .iter()
                    .map(|(key, text)| {
                        let mut note = serde_json::json!({"key": key, "namespace": "default",
                            "size": text.len(), "createdAt": 1_798_046_000_000_u64,
                            "updatedAt": 1_798_046_856_990_u64, "tags": []});
                        if texts {
                            note["content"] = (*text).into();
                        }
                        note
                    })
                    .collect();
                Value::Array(list).to_string()
            };
            self.answer("list", &list(false));
            self.answer("list-texts", &list(true));
        }

        /// The arguments of each call so far. All of them must have the daemon switched off.
        pub(crate) fn calls(&self) -> Vec<String> {
            std::fs::read_to_string(self.folder.path().join(".fake-ruflo/calls"))
                .unwrap()
                .lines()
                .map(|line| {
                    line.strip_prefix("autostart=0|")
                        .expect("the daemon must stay off")
                        .trim_end_matches('|')
                        .to_owned()
                })
                .collect()
        }
    }

    pub(crate) fn settings() -> Arc<Mutex<AppSettings>> {
        let mut settings = AppSettings::default();
        settings.binary_paths.ruflo =
            concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/fake-ruflo.sh").into();
        Arc::new(Mutex::new(settings))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn projects_run_where_they_are_and_ssh_projects_say_no() {
        let settings = Arc::new(Mutex::new(AppSettings::default()));
        let wsl = Ruflo::for_project(r"\\wsl.localhost\Ubuntu\home\dev\harbor", &settings).unwrap();
        assert!(
            matches!(&wsl.0, Place::Wsl { wsl, program } if wsl.linux_path == "/home/dev/harbor" && program == "ruflo")
        );
        let ssh = Ruflo::for_project("ssh://dev-box/srv/harbor", &settings).unwrap_err();
        assert_eq!(ssh, NOT_FOR_SSH);
    }

    #[test]
    fn keys_split_at_both_separators() {
        let old = "branch:main|title:a,b|ts:10";
        assert_eq!(
            key_parts(old).collect::<Vec<_>>(),
            ["branch:main", "title:a,b", "ts:10"]
        );
        assert_eq!(key_part("branch:main,type:note", "type"), Some("note"));
        assert_eq!(
            key_part("branch:main,review:code,branch:feat/x", "branch"),
            Some("feat/x")
        );
        assert_eq!(key_part("type:note", "ts"), None);
    }

    #[test]
    fn new_keys_have_only_characters_that_ruflo_accepts() {
        let key = join_key(&["branch:fix/#12,(b)", "type:note"]);
        assert_eq!(key, "branch:fix/-12--b-,type:note");
        assert_eq!(check_new_key(&key), Ok(()));
        assert!(check_new_key("branch:a|type:note")
            .unwrap_err()
            .contains("comma"));
        assert!(check_new_key("a$b").unwrap_err().contains('$'));
        assert!(check_new_key(" ").is_err());
        assert!(check_new_key(&"x".repeat(1025)).is_err());
    }

    #[test]
    fn a_failure_shows_the_reason_and_not_the_debug_lines() {
        let recorded = "AgentDB: falling back to sql.js\n[DEBUG] Command: memory store\n[ERROR] Key contains disallowed characters\n[DEBUG] Completed in 0ms\n";
        assert_eq!(
            failure(recorded),
            "Ruflo failed: Key contains disallowed characters"
        );
        assert_eq!(
            failure("AgentDB: x\n[WARN] Key not found: a"),
            "Ruflo failed: Key not found: a"
        );
        assert_eq!(failure(""), "Ruflo failed: it gave no reason");
    }

    #[test]
    fn the_first_line_is_the_first_one_with_words() {
        let line = |text: &str| first_line(text);
        assert_eq!(line("Fixed it\nMore"), Some("Fixed it".into()));
        assert_eq!(line("---\n\n## Decision \r\nx"), Some("Decision".into()));
        assert_eq!(line("- a list\n- b"), Some("a list".into()));
        assert_eq!(line("[wip] Half done"), Some("[wip] Half done".into()));
        assert_eq!(line(" \n***\n"), None);
        assert_eq!(line(r#"{"passed": true}"#), None);
        assert_eq!(line(&"é".repeat(5000)), Some("é".repeat(200)));
    }

    #[test]
    fn an_answer_that_is_no_list_is_an_error() {
        assert!(items("[INFO] hello").unwrap_err().contains("not JSON"));
        assert!(items("{}").is_err());
        assert!(items("[]").unwrap().is_empty());
    }

    #[cfg(unix)]
    mod with_fake {
        use super::super::{fake::FakeRuflo, *};

        #[tokio::test]
        async fn lists_the_notes_of_the_project_folder() {
            let fake = FakeRuflo::new();
            fake.notes(&[("type:note,ts:1", "One")]);
            let notes = fake.ruflo.list(7).await.unwrap();
            assert_eq!(
                notes,
                [MemoryEntry {
                    key: "type:note,ts:1".into(),
                    namespace: "default".into(),
                    updated_at: Some(1_798_046_856_990.0),
                }]
            );
            assert_eq!(fake.calls(), ["memory|list|--format=json|--limit=7"]);
        }

        #[tokio::test]
        async fn a_missing_ruflo_is_told_from_a_failing_one() {
            let folder = tempfile::tempdir().unwrap();
            let program = folder.path().join("ruflo");
            let ruflo = Ruflo(Place::Local {
                program: program.clone(),
                folder: folder.path().into(),
            });
            for (body, reason) in [
                // A shell, such as the one inside WSL, ends like this without the program.
                ("exit 127", NOT_FOUND),
                (
                    "echo \"env: 'node': No such file or directory\" >&2; exit 127",
                    "Ruflo needs Node.js, which was not found on your PATH",
                ),
                (
                    "echo '[ERROR] Database is locked' >&2; exit 1",
                    "Ruflo failed: Database is locked",
                ),
            ] {
                crate::test_programs::write_program(&program, format!("#!/bin/sh\n{body}\n"));
                assert_eq!(ruflo.list(7).await.unwrap_err(), reason);
            }
            std::fs::remove_file(&program).unwrap();
            assert!(ruflo.list(7).await.is_err());
        }

        #[tokio::test]
        async fn reads_and_deletes_a_note_in_its_own_namespace() {
            let fake = FakeRuflo::new();
            let text = fake.ruflo.text("a|b", "patterns").await.unwrap();
            assert_eq!(text, "Text of a|b");
            fake.ruflo.delete("a|b", "patterns").await.unwrap();
            assert_eq!(
                fake.calls(),
                [
                    "memory|retrieve|--key=a|b|--namespace=patterns|--format=json",
                    "memory|delete|--key=a|b|--namespace=patterns",
                ]
            );
        }

        #[tokio::test]
        async fn stores_texts_that_look_like_options() {
            let fake = FakeRuflo::new();
            fake.ruflo.store("type:note", "- a list").await.unwrap();
            assert_eq!(
                fake.calls(),
                ["memory|store|--key=type:note|--value=- a list"]
            );
        }

        #[tokio::test]
        async fn a_refused_key_never_counts_as_stored() {
            let fake = FakeRuflo::new();
            assert!(fake.ruflo.store("a|b", "x").await.is_err());
            assert!(fake.calls().is_empty());

            fake.answer("store.error", "[ERROR] Key contains disallowed characters");
            let error = fake.ruflo.store("a~b", "x").await.unwrap_err();
            assert_eq!(error, "Ruflo failed: Key contains disallowed characters");
        }

        #[tokio::test]
        async fn texts_of_several_notes_take_one_call() {
            let fake = FakeRuflo::new();
            fake.notes(&[("a:1", "One"), ("b:2", "Other"), ("a:3", "Three")]);
            let wanted = |entry: &MemoryEntry| entry.key.starts_with("a:");
            let notes = fake.ruflo.notes_with_text(10, wanted).await.unwrap();
            let texts: Vec<_> = notes.iter().map(|(_, text)| text.as_str()).collect();
            assert_eq!(texts, ["One", "Three"]);
            assert_eq!(fake.calls().len(), 2);
        }

        #[tokio::test]
        async fn first_lines_of_all_notes_take_one_call() {
            let fake = FakeRuflo::new();
            fake.notes(&[
                ("a:1", "One\nmore"),
                ("b:2", r#"{"ok":true}"#),
                ("c:3", "Three"),
            ]);
            let lines = fake.ruflo.first_lines().await.unwrap();
            let lines: Vec<_> = lines.iter().map(|l| (&*l.key, &*l.line)).collect();
            assert_eq!(lines, [("a:1", "One"), ("c:3", "Three")]);
            assert_eq!(
                fake.calls(),
                ["memory|list|--format=json|--embeddings|--limit=500"]
            );
            fake.answer("list-texts", r#"[{"key":"a:1"}]"#);
            assert!(fake.ruflo.first_lines().await.unwrap().is_empty());
        }

        #[tokio::test]
        async fn texts_come_one_by_one_from_a_ruflo_that_cannot_list_them() {
            let fake = FakeRuflo::new();
            fake.notes(&[("a:1", "One"), ("a:2", "Two")]);
            fake.answer("list-texts", r#"[{"key":"a:1"},{"key":"a:2"}]"#);
            let notes = fake.ruflo.notes_with_text(10, |_| true).await.unwrap();
            assert_eq!(notes[1].1, "Text of a:2");
        }

        #[tokio::test]
        async fn search_keeps_the_excerpt_of_ruflo() {
            let fake = FakeRuflo::new();
            fake.answer("search", r#"{"query":"x","results":[{"key":"a","score":0.2,"namespace":"default","preview":"Used an..."}]}"#);
            let hits = fake.ruflo.search("--x").await.unwrap();
            assert_eq!(hits[0].preview, "Used an...");
            assert_eq!(fake.calls(), ["memory|search|--query=--x|--format=json"]);
        }

        #[test]
        fn wsl_program_uses_linux_override_or_falls_back_to_ruflo() {
            assert_eq!(wsl_program(""), "ruflo");
            assert_eq!(wsl_program("C:\\Tools\\ruflo.exe"), "ruflo");
            assert_eq!(
                wsl_program(" /usr/local/bin/my-memory-adapter "),
                "/usr/local/bin/my-memory-adapter"
            );
        }
    }

    /// `BEADSPEC_TEST_RUFLO=/path/to/ruflo HOME=<a temporary folder> cargo test --lib real_ruflo -- --ignored`
    #[tokio::test]
    #[ignore = "needs an installed Ruflo, given by BEADSPEC_TEST_RUFLO"]
    async fn real_ruflo_keeps_notes_in_the_project() {
        let program = std::env::var("BEADSPEC_TEST_RUFLO").expect("BEADSPEC_TEST_RUFLO");
        let folder = tempfile::tempdir().unwrap();
        let inside = folder.path().join("src");
        std::fs::create_dir(&inside).unwrap();
        let git = std::process::Command::new("git")
            .args(["init", "-q"])
            .current_dir(folder.path())
            .status();
        assert!(git.unwrap().success());
        let mut settings = AppSettings::default();
        settings.binary_paths.ruflo = program;
        let settings = Arc::new(Mutex::new(settings));
        let project = Ruflo::for_project(&folder.path().to_string_lossy(), &settings).unwrap();

        assert!(project.list(10).await.unwrap().is_empty());
        let key = join_key(&["branch:fix/#1", "type:note", "ts:1"]);
        let value = "- a list\n- with `code`, $HOME and \"quotes\"";
        project.store(&key, value).await.unwrap();
        project.store("type:other", "--second").await.unwrap();
        assert!(folder.path().join(".swarm/memory.db").is_file());

        // A folder inside the project has the same notes.
        let inside = Ruflo::for_project(&inside.to_string_lossy(), &settings).unwrap();
        let notes = inside.notes_with_text(10, |_| true).await.unwrap();
        assert_eq!(notes.len(), 2);
        let (entry, text) = notes.iter().find(|(entry, _)| entry.key == key).unwrap();
        assert_eq!(text, value);
        assert!(entry.updated_at.unwrap() > 1.7e12);
        assert_eq!(project.text(&key, "default").await.unwrap(), value);
        assert!(!project.search("list with code").await.unwrap().is_empty());

        // Ruflo itself refuses the old separator, and says so with its exit code.
        let refused = project
            .run(&["memory", "store", "--key=a|b", "--value=x"])
            .await;
        assert!(refused.unwrap_err().contains("disallowed characters"));

        project.delete(&key, "default").await.unwrap();
        assert_eq!(project.list(10).await.unwrap().len(), 1);
        assert!(project.text(&key, "default").await.is_err());
    }
}

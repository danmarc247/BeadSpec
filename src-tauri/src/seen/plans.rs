//! The plans of a project as `Seen` compares them: a hash of their texts and the ticked tasks.

use crate::bd::snapshot::{stable_hash, IssueSnapshot};
use crate::commands::openspec::{list_changes, ChangeInfo};
use crate::openspec_tasks::files::TASKS;
use crate::progress::checklist;
use crate::ssh::SshWorkspace;
use crate::wsl::WslWorkspace;
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use std::time::SystemTime;

const CHANGES: &str = "openspec/changes";
/// Folders inside a plan are `specs/<capability>`, or one deeper.
const MAX_DEPTH: usize = 6;
/// A larger file is not a text that a person reads.
const MAX_BYTES: u64 = 2_000_000;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct PlanState {
    /// Of all its Markdown files, without the ticks. `None` when they could not be read.
    pub text: Option<u64>,
    /// Ticked tasks. `None` for a plan whose tasks are issues, and without a list of tasks.
    pub done: Option<u32>,
    pub closed: bool,
}

/// One Markdown file: a hash of its text, and its ticked tasks if it is a list of tasks.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Text {
    hash: u64,
    done: Option<u32>,
}

/// The texts of each active plan, by path.
type Texts = HashMap<String, BTreeMap<String, Text>>;

/// Texts of files that did not change since they were read, so that a refresh only asks for
/// their time and size.
#[derive(Default)]
pub struct TextCache(Mutex<HashMap<PathBuf, (SystemTime, u64, Text)>>);

fn read_text(is_tasks: bool, text: &str) -> Text {
    if !is_tasks {
        return Text {
            hash: stable_hash(text.lines()),
            done: None,
        };
    }
    let without_ticks = text.lines().flat_map(|line| {
        let (before, box_and_text) = match checklist::step(line) {
            Some(_) => line.split_once('[').unwrap_or((line, "")),
            None => (line, ""),
        };
        let after = box_and_text.split_once(']').map_or("", |(_, after)| after);
        [before, after]
    });
    Text {
        hash: stable_hash(without_ticks),
        done: Some(checklist::count(text).done),
    }
}

/// Adds the Markdown files below `folder`. Links are not followed, as everywhere in OpenSpec.
fn read_folder(
    folder: &Path,
    prefix: &str,
    task_files: &[String],
    cache: &mut HashMap<PathBuf, (SystemTime, u64, Text)>,
    texts: &mut BTreeMap<String, Text>,
) {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        let (Ok(kind), Some(name)) = (
            entry.file_type(),
            entry.file_name().to_str().map(str::to_owned),
        ) else {
            continue;
        };
        let path = entry.path();
        if name.starts_with('.') {
            continue;
        }
        if kind.is_dir() && prefix.matches('/').count() < MAX_DEPTH {
            let prefix = format!("{prefix}{name}/");
            read_folder(&path, &prefix, task_files, cache, texts);
        } else if kind.is_file() && name.ends_with(".md") {
            let Ok(metadata) = entry.metadata() else {
                continue;
            };
            let (Ok(modified), size) = (metadata.modified(), metadata.len()) else {
                continue;
            };
            if size > MAX_BYTES {
                continue;
            }
            let is_tasks = task_files.contains(&format!("{prefix}{name}"));
            let known = cache
                .get(&path)
                .filter(|(at, length, _)| (*at, *length) == (modified, size))
                .filter(|(_, _, text)| text.done.is_some() == is_tasks)
                .map(|(_, _, text)| *text);
            let text = known.or_else(|| {
                let content = std::fs::read(&path).ok()?;
                Some(read_text(is_tasks, &String::from_utf8_lossy(&content)))
            });
            if let Some(text) = text {
                cache.insert(path, (modified, size, text));
                texts.insert(format!("{prefix}{name}"), text);
            }
        }
    }
}

fn read_local(project: &Path, plans: &[&ChangeInfo], cache: &TextCache) -> Texts {
    let base = project.join("openspec").join("changes");
    let mut known = cache.0.lock().unwrap_or_else(PoisonError::into_inner);
    let texts: Texts = plans
        .iter()
        .map(|plan| {
            let mut texts = BTreeMap::new();
            let folder = base.join(&plan.name);
            read_folder(&folder, "", &plan.task_files, &mut known, &mut texts);
            (plan.name.clone(), texts)
        })
        .collect();
    // Files of other projects stay known, and those of this one while they exist.
    known.retain(|path, _| {
        let Ok(inside) = path.strip_prefix(&base) else {
            return true;
        };
        let mut parts = inside.components();
        let plan = parts.next().and_then(|part| part.as_os_str().to_str());
        let rest: Vec<_> = parts.filter_map(|part| part.as_os_str().to_str()).collect();
        plan.and_then(|plan| texts.get(plan))
            .is_some_and(|texts| texts.contains_key(&rest.join("/")))
    });
    texts
}

/// One command for all plans of a WSL or SSH project. Prints a checksum line for each file,
/// except the lists of tasks, which follow whole, because their ticks do not count as text. These
/// are every `tasks.md` and the files that are given.
const REMOTE_TEXTS: &str = r#"
[ ! -L openspec ] && [ ! -L openspec/changes ] && [ -d openspec/changes ] || exit 0
find openspec/changes -path openspec/changes/archive -prune -o -type f -name '*.md' ! -name tasks.md -exec cksum {} +
for file in openspec/changes/*/tasks.md "$@"; do
    part=$file
    while [ "$part" != openspec/changes ] && [ ! -L "$part" ]; do part=${part%/*}; done
    [ "$part" = openspec/changes ] && [ -f "$file" ] && [ -r "$file" ] || continue
    printf '\000%s\000' "$file"
    LC_ALL=C tr -d '\000' < "$file"
done
exit 0
"#;

fn parse_remote(output: &str) -> Texts {
    let mut texts = Texts::new();
    let mut add = |path: &str, text: Text| {
        let inside = path.strip_prefix(CHANGES).and_then(|p| p.strip_prefix('/'));
        if let Some((plan, file)) = inside.and_then(|path| path.split_once('/')) {
            let plan = texts.entry(plan.to_owned()).or_default();
            plan.insert(file.to_owned(), text);
        }
    };
    let mut parts = output.split('\0');
    for line in parts.next().unwrap_or("").lines() {
        let mut fields = line.splitn(3, ' ');
        if let (Some(sum), Some(size), Some(path)) = (fields.next(), fields.next(), fields.next()) {
            let hash = stable_hash([sum, size]);
            add(path, Text { hash, done: None });
        }
    }
    while let (Some(path), Some(content)) = (parts.next(), parts.next()) {
        add(path, read_text(true, content));
    }
    texts
}

async fn read_texts(
    project_path: &str,
    plans: Vec<ChangeInfo>,
    cache: &std::sync::Arc<TextCache>,
) -> Result<Texts, String> {
    let project_path = &crate::openspec_home::folder(project_path).await?;
    let others: Vec<String> = plans
        .iter()
        .flat_map(|plan| {
            let others = plan.task_files.iter().filter(|file| *file != TASKS);
            others.map(|file| format!("{CHANGES}/{}/{file}", plan.name))
        })
        .collect();
    let mut args = vec!["sh", "-c", REMOTE_TEXTS, "openspec-texts"];
    args.extend(others.iter().map(String::as_str));
    if let Some(remote) = SshWorkspace::parse(project_path)? {
        return Ok(parse_remote(&remote.text(&args).await?));
    }
    if let Some(wsl) = WslWorkspace::parse(project_path)? {
        return Ok(parse_remote(&wsl.text(&args).await?));
    }
    let (project, cache) = (PathBuf::from(project_path), cache.clone());
    tokio::task::spawn_blocking(move || {
        read_local(&project, &plans.iter().collect::<Vec<_>>(), &cache)
    })
    .await
    .map_err(|error| format!("The plans could not be read: {error}"))
}

/// Every plan of the project by its slug. `snapshot` says which ones have their tasks in Beads.
pub async fn read_plans(
    project_path: &str,
    snapshot: Option<&IssueSnapshot>,
    cache: &std::sync::Arc<TextCache>,
) -> Result<BTreeMap<String, PlanState>, String> {
    let changes = list_changes(project_path.to_owned()).await?;
    let (closed, active): (Vec<_>, Vec<_>) =
        changes.into_iter().partition(|change| change.is_archived);
    let mut plans: BTreeMap<String, PlanState> = closed
        .into_iter()
        .map(|change| {
            let state = PlanState {
                closed: true,
                ..PlanState::default()
            };
            (change.slug, state)
        })
        .collect();
    if active.is_empty() {
        return Ok(plans);
    }
    let names: Vec<(String, Vec<String>)> = active
        .iter()
        .map(|change| (change.name.clone(), change.task_files.clone()))
        .collect();
    let texts = read_texts(project_path, active, cache).await?;
    for (name, task_files) in names {
        let has_issues =
            snapshot.is_some_and(|snapshot| snapshot.change_issues(&name).next().is_some());
        let files = texts.get(&name).filter(|files| !files.is_empty());
        let state = PlanState {
            text: files.map(|files| {
                let parts: Vec<String> = files
                    .iter()
                    .map(|(path, text)| format!("{path} {:x}", text.hash))
                    .collect();
                stable_hash(parts.iter().map(String::as_str))
            }),
            done: files.filter(|_| !has_issues).and_then(|files| {
                let done = task_files.iter().filter_map(|file| files.get(file)?.done);
                done.reduce(|sum, done| sum + done)
            }),
            closed: false,
        };
        plans.insert(name, state);
    }
    Ok(plans)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::Arc;

    fn write(project: &Path, file: &str, text: &str) {
        let path = project.join(CHANGES).join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    async fn read(project: &Path, snapshot: Option<&IssueSnapshot>) -> BTreeMap<String, PlanState> {
        read_plans(
            project.to_str().unwrap(),
            snapshot,
            &Arc::new(TextCache::default()),
        )
        .await
        .unwrap()
    }

    #[tokio::test]
    async fn ticks_are_progress_and_everything_else_is_text() {
        let project = tempfile::tempdir().unwrap();
        let project = project.path();
        write(project, "berths/proposal.md", "# Berths\n");
        write(project, "berths/specs/berths/spec.md", "## ADDED\n");
        write(project, "berths/tasks.md", "- [ ] 1.1 One\n- [ ] 1.2 Two\n");
        write(project, "archive/2026-12-20-old/proposal.md", "# Old\n");
        let before = read(project, None).await;
        assert_eq!(before["berths"].done, Some(0));
        assert!(before["old"].closed && !before["berths"].closed);

        write(
            project,
            "berths/tasks.md",
            "- [x] 1.1 One\r\n- [ ] 1.2 Two\r\n",
        );
        let ticked = read(project, None).await;
        assert_eq!(ticked["berths"].text, before["berths"].text);
        assert_eq!(ticked["berths"].done, Some(1));

        write(project, "berths/specs/berths/spec.md", "## CHANGED\n");
        let edited = read(project, None).await;
        assert_ne!(edited["berths"].text, before["berths"].text);

        let issue = json!({"id": "a", "status": "open", "labels": ["openspec:berths"]});
        let snapshot = IssueSnapshot::from_values(&[issue]);
        let imported = read(project, Some(&snapshot)).await;
        assert_eq!(
            imported["berths"].done, None,
            "its issues show the progress"
        );
    }

    #[tokio::test]
    async fn an_unchanged_file_is_not_read_again_and_a_deleted_one_is_forgotten() {
        let project = tempfile::tempdir().unwrap();
        write(project.path(), "a/proposal.md", "one");
        write(project.path(), "b/proposal.md", "two");
        let cache = Arc::new(TextCache::default());
        let path = project.path().to_str().unwrap();
        let first = read_plans(path, None, &cache).await.unwrap();
        let size = || cache.0.lock().unwrap().len();
        assert_eq!(size(), 2);
        for entry in cache.0.lock().unwrap().values_mut() {
            entry.2.hash = 7;
        }
        let cached = read_plans(path, None, &cache).await.unwrap();
        assert_ne!(cached["a"].text, first["a"].text, "comes from the cache");
        std::fs::remove_dir_all(project.path().join(CHANGES).join("b")).unwrap();
        read_plans(path, None, &cache).await.unwrap();
        assert_eq!(size(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn a_remote_project_gives_the_same_kind_of_answer() {
        let project = tempfile::tempdir().unwrap();
        let project = project.path();
        write(project, "two words/proposal.md", "# Berths\n");
        write(
            project,
            "two words/tasks.md",
            "- [x] 1.1 One\n- [ ] 1.2 Two\n",
        );
        write(project, "archive/2026-12-20-old/proposal.md", "# Old\n");
        let run = || {
            let output = std::process::Command::new("sh")
                .args(["-c", REMOTE_TEXTS])
                .current_dir(project)
                .output()
                .unwrap();
            assert!(output.status.success());
            parse_remote(&String::from_utf8(output.stdout).unwrap())
        };
        let before = run();
        assert_eq!(before.len(), 1, "closed plans are left out: {before:?}");
        let files = &before["two words"];
        assert_eq!(files["tasks.md"].done, Some(1));
        write(project, "two words/proposal.md", "# Bertha\n");
        let after = run();
        assert_ne!(after["two words"]["proposal.md"], files["proposal.md"]);
        assert_eq!(after["two words"]["tasks.md"], files["tasks.md"]);
    }
}

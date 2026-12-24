//! Reads folders of public repositories at one commit. Nothing is checked out and nothing of
//! it is run. `git` gets an empty home folder, so it sends no name, password or token.
use super::model::PackProblem;
use crate::bd::runner::{spawn_managed_full, ManagedOutput, SpawnError};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::time::Duration;

const TIMEOUT: Duration = Duration::from_secs(120);
const MAX_OUTPUT: usize = 128 * 1024 * 1024;

/// A folder in a repository, such as `https://github.com/a/b/tree/main/folder`.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(super) struct Place {
    pub repository: String,
    /// Empty for the whole repository.
    pub folder: String,
}

impl Place {
    /// `None` for anything that is not in a public repository.
    pub fn parse(source: &str) -> Option<Self> {
        let rest = source.strip_prefix("https://")?;
        let plain = |text: &str| {
            !text.is_empty()
                && !text.contains(['?', '#', '@', '\\', ' '])
                && !text.chars().any(char::is_control)
        };
        if !plain(rest) {
            return None;
        }
        let (repository, folder) = if let Some((repository, folder)) = rest.split_once("//") {
            (repository, folder)
        } else if let Some((repository, branch)) = rest.split_once("/tree/") {
            (repository, branch.split_once('/').map_or("", |(_, at)| at))
        } else {
            (rest, "")
        };
        let folder = folder.trim_matches('/');
        if folder.split('/').any(|part| part == "..") {
            return None;
        }
        Some(Self {
            repository: format!("https://{}", repository.trim_end_matches(['/'])),
            folder: folder.to_owned(),
        })
    }
}

pub(super) fn is_commit(text: &str) -> bool {
    text.len() == 40 && text.bytes().all(|byte| byte.is_ascii_hexdigit())
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct File {
    /// Such as `100755`.
    pub mode: String,
    pub content: Vec<u8>,
}

/// Files by their path in the folder.
pub(super) type Files = BTreeMap<String, File>;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Failure {
    pub problem: PackProblem,
    pub detail: String,
}

#[derive(Debug, Clone)]
pub(super) struct Git {
    pub program: PathBuf,
    /// The one way to reach repositories, as in `GIT_ALLOW_PROTOCOL`.
    pub protocol: &'static str,
}

impl Default for Git {
    fn default() -> Self {
        Self {
            program: "git".into(),
            protocol: "https",
        }
    }
}

impl Git {
    /// Reads folders of one repository with two requests, however many there are.
    pub async fn read(
        &self,
        repository: &str,
        wanted: &[(String, String)],
    ) -> Result<Vec<Result<Files, Failure>>, Failure> {
        let home = tempfile::tempdir().map_err(|error| unreadable(error.to_string()))?;
        let store = Store {
            git: self,
            repository,
            home: home.path(),
        };
        store.start().await?;
        let commits: BTreeSet<&str> = wanted.iter().map(|(commit, _)| commit.as_str()).collect();
        let commits: Vec<&str> = commits.into_iter().collect();
        let mut missing = HashMap::new();
        if let Err(failure) = store.fetch(&commits).await {
            // One commit that is gone makes the whole request fail.
            if failure.problem != PackProblem::Gone || commits.len() == 1 {
                return Err(failure);
            }
            for commit in &commits {
                if let Err(failure) = store.fetch(&[commit]).await {
                    if failure.problem != PackProblem::Gone {
                        return Err(failure);
                    }
                    missing.insert(*commit, failure);
                }
            }
        }
        let mut lists = Vec::new();
        for (commit, folder) in wanted {
            lists.push(match missing.get(commit.as_str()) {
                Some(failure) => Err(failure.clone()),
                None => store.list(commit, folder).await,
            });
        }
        let objects: BTreeSet<&str> = lists
            .iter()
            .flatten()
            .flat_map(|files| files.values().map(|(_, object)| object.as_str()))
            .collect();
        let objects: Vec<&str> = objects.into_iter().collect();
        let contents = if objects.is_empty() {
            HashMap::new()
        } else {
            store.fetch(&objects).await?;
            store.contents(&objects).await?
        };
        Ok(lists
            .into_iter()
            .map(|files| {
                files?
                    .into_iter()
                    .map(|(path, (mode, object))| {
                        let content = contents
                            .get(&object)
                            .cloned()
                            .ok_or_else(|| unreadable(format!("{path} is missing")))?;
                        Ok((path, File { mode, content }))
                    })
                    .collect()
            })
            .collect())
    }
}

fn unreadable(detail: String) -> Failure {
    Failure {
        problem: PackProblem::Unreadable,
        detail,
    }
}

/// A repository in a temporary folder, which holds only what was asked for.
struct Store<'a> {
    git: &'a Git,
    repository: &'a str,
    home: &'a Path,
}

impl Store<'_> {
    async fn run(&self, args: &[&str], input: Option<&[u8]>) -> Result<ManagedOutput, Failure> {
        let home = self.home.to_string_lossy();
        let folder = self.home.join("objects.git");
        let folder = folder.to_string_lossy();
        let mut full = vec![
            "-c",
            "credential.helper=",
            "-c",
            "core.hooksPath=/dev/null",
            "-c",
            "gc.auto=0",
            "-c",
            "fetch.negotiationAlgorithm=noop",
            "--git-dir",
            &folder,
        ];
        full.extend(args);
        let env = [
            ("HOME", home.as_ref()),
            ("XDG_CONFIG_HOME", home.as_ref()),
            ("GIT_TERMINAL_PROMPT", "0"),
            ("GIT_ALLOW_PROTOCOL", self.git.protocol),
            ("LC_ALL", "C"),
        ];
        let program = self.git.program.to_string_lossy();
        let output =
            spawn_managed_full(&program, &full, self.home, TIMEOUT, &env, MAX_OUTPUT, input).await;
        let output = output.map_err(|error| Failure {
            problem: match &error {
                SpawnError::Io(error) if error.kind() == std::io::ErrorKind::NotFound => {
                    PackProblem::NoGit
                }
                SpawnError::Timeout { .. } => PackProblem::Unreachable,
                SpawnError::Io(_) => PackProblem::Unreadable,
            },
            detail: error.to_string(),
        })?;
        if output.exit_code == Some(0) && !output.truncated {
            return Ok(output);
        }
        let text = String::from_utf8_lossy(&output.stderr).trim().to_owned();
        Err(Failure {
            problem: kind_of(&text),
            detail: text,
        })
    }

    async fn start(&self) -> Result<(), Failure> {
        self.run(&["init", "--quiet", "--bare"], None).await?;
        Ok(())
    }

    /// Commits come without the contents of their files, and files as they are.
    async fn fetch(&self, objects: &[&str]) -> Result<(), Failure> {
        let args = [
            "fetch",
            "--quiet",
            "--depth=1",
            "--no-tags",
            "--no-write-fetch-head",
            "--no-recurse-submodules",
            "--filter=blob:none",
            "--stdin",
            self.repository,
        ];
        self.run(&args, Some(objects.join("\n").as_bytes())).await?;
        Ok(())
    }

    /// Mode and object of each file, by its path in the folder.
    async fn list(
        &self,
        commit: &str,
        folder: &str,
    ) -> Result<BTreeMap<String, (String, String)>, Failure> {
        let mut args = vec!["ls-tree", "-r", "-z", "--full-tree", commit];
        if !folder.is_empty() {
            args.extend(["--", folder]);
        }
        let output = self.run(&args, None).await?;
        let prefix = if folder.is_empty() {
            String::new()
        } else {
            format!("{folder}/")
        };
        let text = String::from_utf8_lossy(&output.stdout);
        let files: BTreeMap<_, _> = text
            .split('\0')
            .filter_map(|line| {
                let (about, path) = line.split_once('\t')?;
                let mut about = about.split(' ');
                let (mode, kind, object) = (about.next()?, about.next()?, about.next()?);
                (kind == "blob").then_some(())?;
                Some((
                    path.strip_prefix(&prefix)?.to_owned(),
                    (mode.to_owned(), object.to_owned()),
                ))
            })
            .collect();
        if files.is_empty() {
            return Err(Failure {
                problem: PackProblem::Gone,
                detail: format!("{folder} is not in {commit}"),
            });
        }
        Ok(files)
    }

    async fn contents(&self, objects: &[&str]) -> Result<HashMap<String, Vec<u8>>, Failure> {
        let input = objects.join("\n");
        let output = self
            .run(&["cat-file", "--batch"], Some(input.as_bytes()))
            .await?;
        parse_batch(&output.stdout).ok_or_else(|| unreadable("git cat-file was cut off".into()))
    }
}

/// `<object> blob <size>`, a line end, the content and a line end, for each object.
fn parse_batch(mut rest: &[u8]) -> Option<HashMap<String, Vec<u8>>> {
    let mut found = HashMap::new();
    while !rest.is_empty() {
        let end = rest.iter().position(|byte| *byte == b'\n')?;
        let mut header = std::str::from_utf8(&rest[..end]).ok()?.split(' ');
        let object = header.next()?;
        let size: usize = header.nth(1)?.parse().ok()?;
        rest = &rest[end + 1..];
        found.insert(object.to_owned(), rest.get(..size)?.to_vec());
        rest = rest.get(size + 1..)?;
    }
    Some(found)
}

fn kind_of(message: &str) -> PackProblem {
    let gone = [
        "not our ref",
        "unable to read tree",
        "not a tree object",
        "Repository not found",
        "repository not found",
        // GitHub asks for a password when there is no public repository of that name.
        "could not read Username",
        "does not exist",
        "returned error: 404",
    ];
    if gone.iter().any(|part| message.contains(part)) {
        PackProblem::Gone
    } else if message.contains("unable to access") || message.contains("Could not resolve") {
        PackProblem::Unreachable
    } else {
        PackProblem::Unreadable
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_source_names_a_repository_and_a_folder() {
        let place = |repository: &str, folder: &str| {
            Some(Place {
                repository: repository.into(),
                folder: folder.into(),
            })
        };
        let packs = "https://github.com/gastownhall/gascity-packs";
        for (source, expected) in [
            (format!("{packs}/tree/main/bmad"), place(packs, "bmad")),
            (
                format!("{packs}/tree/main/gascity/roles"),
                place(packs, "gascity/roles"),
            ),
            (
                format!("{packs}.git//bmad"),
                place(&format!("{packs}.git"), "bmad"),
            ),
            (format!("{packs}/tree/0123abc"), place(packs, "")),
            (packs.to_owned(), place(packs, "")),
            (format!("{packs}/tree/main/../other"), None),
            ("https://name:secret@example.com/a".into(), None),
            ("http://github.com/a/b".into(), None),
            ("file:///work/packs//tide".into(), None),
            ("/work/packs".into(), None),
            ("--upload-pack=x".into(), None),
        ] {
            assert_eq!(Place::parse(&source), expected, "{source}");
        }
    }

    #[test]
    fn messages_of_git_say_whether_a_pack_is_gone_or_out_of_reach() {
        for (message, problem) in [
            (
                "fatal: remote error: upload-pack: not our ref 6e089ef4",
                PackProblem::Gone,
            ),
            (
                "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
                PackProblem::Gone,
            ),
            (
                "fatal: unable to access 'https://github.com/a/b/': Could not resolve host: github.com",
                PackProblem::Unreachable,
            ),
            ("fatal: something else", PackProblem::Unreadable),
        ] {
            assert_eq!(kind_of(message), problem, "{message}");
        }
    }
}

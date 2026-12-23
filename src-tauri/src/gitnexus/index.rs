//! Where a project's index is, how old it is, and whether it can be read.
use super::error::{GitnexusError, GitnexusErrorKind};
use super::{analyze, runner, session};
use crate::bd::runner::{spawn_managed, SpawnError};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, SystemTime};

const GIT_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Debug, Clone, Copy, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum GitnexusState {
    NotInstalled,
    Remote,
    NotARepository,
    NotIndexed,
    Unreadable,
    /// The index was built from another commit than the one checked out.
    Stale,
    Fresh,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct GitnexusStatus {
    pub state: GitnexusState,
    pub repo_root: Option<String>,
    /// A linked git worktree, which needs an index of its own.
    pub worktree: bool,
    pub indexed_at: Option<String>,
    /// Commits made since the index. None when git cannot relate the two.
    pub commits_behind: Option<u32>,
    pub symbols: Option<u32>,
    pub flows: Option<u32>,
    pub analyzing: bool,
    /// Why the last indexing run in this session failed.
    pub analyze_error: Option<GitnexusError>,
}

impl GitnexusStatus {
    fn new(state: GitnexusState) -> Self {
        Self {
            state,
            repo_root: None,
            worktree: false,
            indexed_at: None,
            commits_behind: None,
            symbols: None,
            flows: None,
            analyzing: false,
            analyze_error: None,
        }
    }
}

/// The git checkout GitNexus knows a project by.
#[derive(Debug, Clone)]
pub(super) struct Repo {
    pub root: PathBuf,
    pub worktree: bool,
}

impl Repo {
    /// GitNexus rejects a subfolder for `-r`, so find the checkout's root.
    pub async fn resolve(project_path: &str) -> Result<Self, GitnexusError> {
        reject_remote(project_path)?;
        let project = Path::new(project_path);
        if !project.is_dir() {
            return Err(GitnexusError::other(format!(
                "Project folder not found: {project_path}"
            )));
        }
        let output = git(
            project,
            &[
                "rev-parse",
                "--show-toplevel",
                "--git-dir",
                "--git-common-dir",
            ],
        )
        .await?
        .map_err(|stderr| {
            if stderr.contains("not a git repository") {
                GitnexusError::new(
                    GitnexusErrorKind::NotARepository,
                    "GitNexus needs a git repository.",
                )
            } else {
                GitnexusError::other(format!("git failed: {}", stderr.trim()))
            }
        })?;
        let mut lines = output.lines();
        let (Some(root), Some(git_dir), Some(common_dir)) =
            (lines.next(), lines.next(), lines.next())
        else {
            return Err(GitnexusError::other("git returned no repository root."));
        };
        let absolute = |dir: &str| std::fs::canonicalize(project.join(dir)).ok();
        Ok(Self {
            root: PathBuf::from(root),
            worktree: absolute(git_dir) != absolute(common_dir),
        })
    }

    pub fn root_arg(&self) -> String {
        self.root.to_string_lossy().into_owned()
    }

    pub fn index_dir(&self) -> PathBuf {
        registry_file()
            .and_then(|file| std::fs::read(file).ok())
            .and_then(|bytes| registered_index_dir(&bytes, &self.root))
            .unwrap_or_else(|| self.root.join(".gitnexus"))
    }
}

pub(super) fn reject_remote(project_path: &str) -> Result<(), GitnexusError> {
    if project_path.starts_with("ssh://") {
        return Err(GitnexusError::new(
            GitnexusErrorKind::Remote,
            "GitNexus is not available for SSH projects.",
        ));
    }
    Ok(())
}

/// Run git. The outer error means git did not run; the inner one is its stderr,
/// in English whatever the user's language, so it can be matched.
async fn git(cwd: &Path, args: &[&str]) -> Result<Result<String, String>, GitnexusError> {
    let output = spawn_managed("git", args, cwd, GIT_TIMEOUT, &[("LC_ALL", "C")])
        .await
        .map_err(|error| match error {
            SpawnError::Io(error) if error.kind() == std::io::ErrorKind::NotFound => {
                GitnexusError::other("git was not found on your PATH.")
            }
            error => GitnexusError::other(format!("git failed: {error}")),
        })?;
    if output.exit_code == Some(0) {
        Ok(Ok(String::from_utf8_lossy(&output.stdout).into_owned()))
    } else {
        Ok(Err(String::from_utf8_lossy(&output.stderr).into_owned()))
    }
}

fn registry_file() -> Option<PathBuf> {
    let set = |name| std::env::var_os(name).filter(|value| !value.is_empty());
    let home = match set("GITNEXUS_HOME") {
        Some(home) => PathBuf::from(home),
        None => PathBuf::from(set("HOME").or_else(|| set("USERPROFILE"))?).join(".gitnexus"),
    };
    Some(home.join("registry.json"))
}

/// GitNexus can keep an index outside the checkout and records where.
fn registered_index_dir(registry: &[u8], root: &Path) -> Option<PathBuf> {
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Entry {
        path: PathBuf,
        storage_path: Option<PathBuf>,
    }
    let same = |a: &Path, b: &Path| {
        a == b
            || matches!(
                (std::fs::canonicalize(a), std::fs::canonicalize(b)),
                (Ok(a), Ok(b)) if a == b
            )
    };
    serde_json::from_slice::<Vec<Entry>>(registry)
        .ok()?
        .into_iter()
        .find(|entry| same(&entry.path, root))?
        .storage_path
}

/// The parts of GitNexus's metadata file BeadSpec uses.
#[derive(Debug, Clone, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(super) struct IndexMeta {
    pub indexed_at: String,
    pub last_commit: String,
    pub stats: IndexStats,
}

#[derive(Debug, Clone, Default, serde::Deserialize)]
#[serde(default)]
pub(super) struct IndexStats {
    pub nodes: Option<u32>,
    pub processes: Option<u32>,
}

/// `gitnexus.json` is the primary file. `meta.json` is its older name and only
/// counts when the primary is absent, as in GitNexus itself.
fn meta_file(index_dir: &Path) -> Option<PathBuf> {
    ["gitnexus.json", "meta.json"]
        .map(|name| index_dir.join(name))
        .into_iter()
        .find(|file| file.exists())
}

/// When GitNexus last finished writing the index.
pub(super) fn written_at(index_dir: &Path) -> Option<SystemTime> {
    std::fs::metadata(meta_file(index_dir)?)
        .ok()?
        .modified()
        .ok()
}

pub(super) fn read_meta(index_dir: &Path) -> Result<IndexMeta, GitnexusError> {
    let file = meta_file(index_dir).ok_or_else(GitnexusError::not_indexed)?;
    let meta = std::fs::read(file)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .ok_or_else(GitnexusError::unreadable)?;
    if !index_dir.join("lbug").exists() {
        return Err(GitnexusError::unreadable());
    }
    Ok(meta)
}

/// When the index of a local checkout was last written, for the activity feed.
/// `project` may be a subfolder. Returns the file time and GitNexus's own time.
pub(crate) fn last_indexed(
    project: &Path,
    seen: Option<SystemTime>,
) -> Option<(SystemTime, String)> {
    let root = project.ancestors().find(|dir| dir.join(".git").exists())?;
    let repo = Repo {
        root: root.to_path_buf(),
        worktree: false,
    };
    let index_dir = repo.index_dir();
    let modified = written_at(&index_dir)?;
    if seen == Some(modified) {
        return None;
    }
    Some((modified, read_meta(&index_dir).ok()?.indexed_at))
}

pub async fn status(
    project_path: &str,
    settings_path: &str,
) -> Result<GitnexusStatus, GitnexusError> {
    if reject_remote(project_path).is_err() {
        return Ok(GitnexusStatus::new(GitnexusState::Remote));
    }
    let path = std::env::var_os("PATH");
    let Some(binary) = runner::find_binary(settings_path, path.as_deref()) else {
        return Ok(GitnexusStatus::new(GitnexusState::NotInstalled));
    };
    let repo = match Repo::resolve(project_path).await {
        Ok(repo) => repo,
        Err(error) if error.kind == GitnexusErrorKind::NotARepository => {
            return Ok(GitnexusStatus::new(GitnexusState::NotARepository));
        }
        Err(error) => return Err(error),
    };
    let index_dir = repo.index_dir();
    let (analyzing, analyze_error) = analyze::state_of(&repo.root, written_at(&index_dir));
    let base = GitnexusStatus {
        repo_root: Some(repo.root_arg()),
        worktree: repo.worktree,
        analyzing,
        analyze_error,
        ..GitnexusStatus::new(GitnexusState::NotIndexed)
    };
    let meta = match read_meta(&index_dir) {
        Ok(meta) => meta,
        Err(error) if error.kind == GitnexusErrorKind::NotIndexed => return Ok(base),
        Err(_) => {
            return Ok(GitnexusStatus {
                state: GitnexusState::Unreadable,
                ..base
            })
        }
    };
    let (mut state, commits_behind) = compare_with_head(&repo.root, &meta.last_commit).await?;
    if !analyzing && needs_rebuild(&binary, &repo, &index_dir).await {
        state = GitnexusState::Unreadable;
    }
    Ok(GitnexusStatus {
        state,
        indexed_at: Some(meta.indexed_at),
        commits_behind,
        symbols: meta.stats.nodes,
        flows: meta.stats.processes,
        ..base
    })
}

async fn compare_with_head(
    root: &Path,
    indexed: &str,
) -> Result<(GitnexusState, Option<u32>), GitnexusError> {
    let head = git(root, &["rev-parse", "--verify", "HEAD"]).await?;
    if head.is_ok_and(|head| head.trim() == indexed) {
        return Ok((GitnexusState::Fresh, Some(0)));
    }
    // The value comes from a file, so it must not reach git as an option.
    if indexed.is_empty() || !indexed.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Ok((GitnexusState::Stale, None));
    }
    let range = format!("{indexed}..HEAD");
    let count = git(root, &["rev-list", "--count", &range]).await?;
    Ok((
        GitnexusState::Stale,
        count.ok().and_then(|count| count.trim().parse().ok()),
    ))
}

/// A `gitnexus serve` that was stopped hard leaves `lbug.shadow` behind. Every
/// later read then fails while GitNexus's own status still says up to date. The
/// file also exists during normal writes, so ask the index before calling it
/// broken, once per version of the file.
async fn needs_rebuild(binary: &Path, repo: &Repo, index_dir: &Path) -> bool {
    static PROBED: LazyLock<Mutex<HashMap<PathBuf, (SystemTime, bool)>>> =
        LazyLock::new(Default::default);
    let shadow = index_dir.join("lbug.shadow");
    let Ok(modified) = std::fs::metadata(&shadow).and_then(|meta| meta.modified()) else {
        return false;
    };
    let known = PROBED.lock().unwrap().get(&shadow).copied();
    if let Some((at, broken)) = known {
        if at == modified {
            return broken;
        }
    }
    let broken = session::probe(binary, repo)
        .await
        .is_err_and(|error| error.kind == GitnexusErrorKind::Unreadable);
    PROBED.lock().unwrap().insert(shadow, (modified, broken));
    broken
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_finds_the_index_of_this_checkout_only() {
        let registry = include_bytes!("../../tests/fixtures/gitnexus/registry-two-repos.json");
        assert_eq!(
            registered_index_dir(registry, Path::new("/work/repo2")),
            Some(PathBuf::from("/work/repo2/.gitnexus"))
        );
        assert_eq!(
            registered_index_dir(registry, Path::new("/work/other")),
            None
        );
        assert_eq!(
            registered_index_dir(b"not json", Path::new("/work/repo")),
            None
        );
    }

    #[test]
    fn metadata_states() {
        let dir = tempfile::tempdir().unwrap();
        let kind = |dir: &Path| read_meta(dir).unwrap_err().kind;
        assert_eq!(kind(dir.path()), GitnexusErrorKind::NotIndexed);

        let recorded = include_str!("../../tests/fixtures/gitnexus/meta.json");
        std::fs::write(dir.path().join("meta.json"), recorded).unwrap();
        assert_eq!(kind(dir.path()), GitnexusErrorKind::Unreadable);

        std::fs::write(dir.path().join("lbug"), "").unwrap();
        let meta = read_meta(dir.path()).unwrap();
        assert_eq!(meta.last_commit, "6c3d51cd44cd198f4fca73706e2ae6c85f7b6afb");
        assert_eq!(meta.indexed_at, "2026-12-23T06:53:09.703Z");
        assert_eq!(
            (meta.stats.nodes, meta.stats.processes),
            (Some(8636), Some(422))
        );

        std::fs::write(dir.path().join("gitnexus.json"), "{").unwrap();
        assert_eq!(kind(dir.path()), GitnexusErrorKind::Unreadable);
    }

    #[tokio::test]
    async fn git_messages_do_not_depend_on_the_users_language() {
        let alias = "alias.locale=!printf %s \"$LC_ALL\"";
        let printed = git(&std::env::temp_dir(), &["-c", alias, "locale"]).await;
        assert_eq!(printed.unwrap(), Ok("C".to_string()));
    }

    #[tokio::test]
    async fn ssh_projects_are_remote_and_never_reach_a_process() {
        let project = "ssh://example.invalid/srv/project";
        let status = status(project, "").await.unwrap();
        assert_eq!(status.state, GitnexusState::Remote);
        assert_eq!(
            Repo::resolve(project).await.unwrap_err().kind,
            GitnexusErrorKind::Remote
        );
    }
}

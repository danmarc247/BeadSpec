//! Where a project's index is, how old it is, and whether it can be read.
use super::error::{GitnexusError, GitnexusErrorKind};
use super::{analyze, runner, session};
use crate::bd::runner::{spawn_managed, spawn_managed_with_limit, SpawnError};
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
    /// Files that git does not ignore. Only counted while there is no index yet.
    pub files: Option<u32>,
    pub analyzing: bool,
    /// How long the active indexing run has taken so far.
    pub analyzing_seconds: Option<u32>,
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
            files: None,
            analyzing: false,
            analyzing_seconds: None,
            analyze_error: None,
        }
    }
}

/// The git checkout GitNexus knows a project by.
#[derive(Debug, Clone)]
pub(super) struct Repo {
    pub root: PathBuf,
    pub worktree: bool,
    pub wsl: Option<crate::wsl::WslWorkspace>,
}

impl Repo {
    /// Stable key distinguishing repositories across local disks and WSL distros.
    pub fn cache_key(&self) -> PathBuf {
        match &self.wsl {
            Some(wsl) => PathBuf::from(wsl.to_string()),
            None => self.root.clone(),
        }
    }

    /// GitNexus rejects a subfolder for `-r`, so find the checkout's root.
    pub async fn resolve(project_path: &str) -> Result<Self, GitnexusError> {
        reject_remote(project_path)?;
        if let Some(wsl) =
            crate::wsl::WslWorkspace::parse(project_path).map_err(GitnexusError::other)?
        {
            let output = git_in_wsl(
                &wsl,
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
            let abs = |dir: &str| {
                if dir.starts_with('/') {
                    crate::wsl::normalize_linux_path(dir).ok()
                } else {
                    crate::wsl::normalize_linux_path(&format!(
                        "{}/{dir}",
                        wsl.linux_path.trim_end_matches('/')
                    ))
                    .ok()
                }
            };
            let wsl_root = wsl.with_path(root).map_err(GitnexusError::other)?;
            return Ok(Self {
                root: PathBuf::from(&wsl_root.linux_path),
                worktree: abs(git_dir) != abs(common_dir),
                wsl: Some(wsl_root),
            });
        }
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
            wsl: None,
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

async fn git_in_wsl(
    wsl: &crate::wsl::WslWorkspace,
    args: &[&str],
) -> Result<Result<String, String>, GitnexusError> {
    let mut command = vec!["git"];
    command.extend_from_slice(args);
    let output = wsl
        .run_with_options(&command, &[("LC_ALL", "C")], GIT_TIMEOUT, 1024 * 1024)
        .await
        .map_err(|error| GitnexusError::other(format!("git in WSL failed: {error}")))?;
    if output.exit_code == Some(127) {
        return Err(GitnexusError::other(
            "git was not found on PATH inside WSL.",
        ));
    }
    if output.exit_code == Some(0) {
        Ok(Ok(String::from_utf8_lossy(&output.stdout).into_owned()))
    } else {
        Ok(Err(String::from_utf8_lossy(&output.stderr).into_owned()))
    }
}

async fn git_for_repo(repo: &Repo, args: &[&str]) -> Result<Result<String, String>, GitnexusError> {
    if let Some(wsl) = repo.wsl.as_ref() {
        git_in_wsl(wsl, args).await
    } else {
        git(&repo.root, args).await
    }
}

/// Inspect a WSL repository's GitNexus index metadata in a single WSL shell call.
pub(super) async fn read_meta_for_repo(
    repo: &Repo,
) -> Result<(IndexMeta, Option<SystemTime>, Option<SystemTime>), GitnexusError> {
    let Some(wsl) = repo.wsl.as_ref() else {
        let index_dir = repo.index_dir();
        let meta = read_meta(&index_dir)?;
        let written = written_at(&index_dir);
        let shadow = std::fs::metadata(index_dir.join("lbug.shadow"))
            .and_then(|m| m.modified())
            .ok();
        return Ok((meta, written, shadow));
    };

    const WSL_INSPECT_INDEX: &str = r#"
dir="$1/.gitnexus"
if [ -f "$dir/gitnexus.json" ]; then
    meta="$dir/gitnexus.json"
elif [ -f "$dir/meta.json" ]; then
    meta="$dir/meta.json"
else
    printf 'NOT_INDEXED\n'
    exit 0
fi
has_lbug=0
[ -e "$dir/lbug" ] && has_lbug=1
mtime=$(stat -c %Y "$meta" 2>/dev/null || echo 0)
shadow=$(stat -c %Y "$dir/lbug.shadow" 2>/dev/null || echo '')
printf 'OK\t%s\t%s\t%s\n' "$has_lbug" "$mtime" "$shadow"
cat "$meta"
"#;
    let out = wsl
        .run_with_options(
            &[
                "/bin/sh",
                "-c",
                WSL_INSPECT_INDEX,
                "gitnexus-inspect",
                &wsl.linux_path,
            ],
            &[],
            GIT_TIMEOUT,
            2 * 1024 * 1024,
        )
        .await
        .map_err(|error| {
            GitnexusError::other(format!("Cannot inspect WSL GitNexus index: {error}"))
        })?;
    if out.exit_code != Some(0) {
        return Err(GitnexusError::unreadable());
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let (header, body) = match text.split_once('\n') {
        Some(pair) => pair,
        None => (text.trim(), ""),
    };
    if header.trim() == "NOT_INDEXED" {
        return Err(GitnexusError::not_indexed());
    }
    let parts: Vec<&str> = header.split('\t').collect();
    if parts.first().copied() != Some("OK") || parts.get(1).copied() != Some("1") {
        return Err(GitnexusError::unreadable());
    }
    let written = parts
        .get(2)
        .and_then(|s| s.parse::<u64>().ok())
        .filter(|secs| *secs > 0)
        .map(|secs| std::time::UNIX_EPOCH + Duration::from_secs(secs));
    let shadow = parts
        .get(3)
        .and_then(|s| s.trim().parse::<u64>().ok())
        .filter(|secs| *secs > 0)
        .map(|secs| std::time::UNIX_EPOCH + Duration::from_secs(secs));
    let meta: IndexMeta = serde_json::from_str(body).map_err(|_| GitnexusError::unreadable())?;
    Ok((meta, written, shadow))
}

pub(super) async fn written_at_for_repo(repo: &Repo) -> Option<SystemTime> {
    if repo.wsl.is_some() {
        read_meta_for_repo(repo).await.ok().and_then(|(_, w, _)| w)
    } else {
        written_at(&repo.index_dir())
    }
}

/// How much there is to index. None when git cannot tell or the list is too long to read.
async fn count_files(repo: &Repo) -> Option<u32> {
    const LIMIT: usize = 64 * 1024 * 1024;
    let args = [
        "ls-files",
        "-z",
        "--cached",
        "--others",
        "--exclude-standard",
    ];
    let (exit_code, truncated, list) = if let Some(wsl) = &repo.wsl {
        let command = [&["git"][..], &args[..]].concat();
        let output = wsl
            .run_with_options(&command, &[], GIT_TIMEOUT, LIMIT)
            .await
            .ok()?;
        (output.exit_code, output.truncated, output.stdout)
    } else {
        let output = spawn_managed_with_limit("git", &args, &repo.root, GIT_TIMEOUT, &[], LIMIT)
            .await
            .ok()?;
        (output.exit_code, output.truncated, output.stdout)
    };
    let files = list.iter().filter(|byte| **byte == 0).count();
    (exit_code == Some(0) && !truncated).then_some(files as u32)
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
    let home = match std::env::var_os("GITNEXUS_HOME").filter(|value| !value.is_empty()) {
        Some(home) => PathBuf::from(home),
        None => crate::paths::home_dir()?.join(".gitnexus"),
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

/// The parts of GitNexus's metadata file BeadSpec+ uses.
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
        wsl: None,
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
    let wsl = crate::wsl::WslWorkspace::parse(project_path).map_err(GitnexusError::other)?;
    let binary = if let Some(wsl) = wsl.as_ref() {
        match runner::find_binary_in_wsl(wsl, settings_path).await {
            Some(bin) => bin,
            None => return Ok(GitnexusStatus::new(GitnexusState::NotInstalled)),
        }
    } else {
        let path = std::env::var_os("PATH");
        match runner::find_binary(settings_path, path.as_deref()) {
            Some(bin) => bin,
            None => return Ok(GitnexusStatus::new(GitnexusState::NotInstalled)),
        }
    };
    let repo = match Repo::resolve(project_path).await {
        Ok(repo) => repo,
        Err(error) if error.kind == GitnexusErrorKind::NotARepository => {
            return Ok(GitnexusStatus::new(GitnexusState::NotARepository));
        }
        Err(error) => return Err(error),
    };
    let meta_result = read_meta_for_repo(&repo).await;
    let written = meta_result.as_ref().ok().and_then(|(_, w, _)| *w);
    let cache_key = repo.cache_key();
    let (running_for, analyze_error) = analyze::state_of(&cache_key, written);
    let base = GitnexusStatus {
        repo_root: Some(repo.root_arg()),
        worktree: repo.worktree,
        analyzing: running_for.is_some(),
        analyzing_seconds: running_for.map(|time| time.as_secs() as u32),
        analyze_error,
        ..GitnexusStatus::new(GitnexusState::NotIndexed)
    };
    let (meta, _written, shadow_mtime) = match meta_result {
        Ok(tuple) => tuple,
        Err(error) if error.kind == GitnexusErrorKind::NotIndexed => {
            return Ok(GitnexusStatus {
                files: count_files(&repo).await,
                ..base
            })
        }
        Err(_) => {
            return Ok(GitnexusStatus {
                state: GitnexusState::Unreadable,
                ..base
            })
        }
    };
    let (mut state, commits_behind) = compare_with_head(&repo, &meta.last_commit).await?;
    if running_for.is_none() && needs_rebuild(&binary, &repo, shadow_mtime).await {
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
    repo: &Repo,
    indexed: &str,
) -> Result<(GitnexusState, Option<u32>), GitnexusError> {
    let head = git_for_repo(repo, &["rev-parse", "--verify", "HEAD"]).await?;
    if head.is_ok_and(|head| head.trim() == indexed) {
        return Ok((GitnexusState::Fresh, Some(0)));
    }
    // The value comes from a file, so it must not reach git as an option.
    if indexed.is_empty() || !indexed.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Ok((GitnexusState::Stale, None));
    }
    let range = format!("{indexed}..HEAD");
    let count = git_for_repo(repo, &["rev-list", "--count", &range]).await?;
    Ok((
        GitnexusState::Stale,
        count.ok().and_then(|count| count.trim().parse().ok()),
    ))
}

/// A `gitnexus serve` that was stopped hard leaves `lbug.shadow` behind. Every
/// later read then fails while GitNexus's own status still says up to date. The
/// file also exists during normal writes, so ask the index before calling it
/// broken, once per version of the file.
async fn needs_rebuild(binary: &Path, repo: &Repo, shadow_mtime: Option<SystemTime>) -> bool {
    static PROBED: LazyLock<Mutex<HashMap<PathBuf, (SystemTime, bool)>>> =
        LazyLock::new(Default::default);
    let Some(modified) = shadow_mtime else {
        return false;
    };
    let key = repo.cache_key();
    let known = PROBED
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(&key)
        .copied();
    if let Some((at, broken)) = known {
        if at == modified {
            return broken;
        }
    }
    let broken = session::probe(binary, repo)
        .await
        .is_err_and(|error| error.kind == GitnexusErrorKind::Unreadable);
    PROBED
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(key, (modified, broken));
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

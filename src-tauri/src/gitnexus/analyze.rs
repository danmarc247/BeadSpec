//! Builds or refreshes an index, one run per project at a time.
use super::error::{GitnexusError, GitnexusErrorKind};
use super::index::{written_at_for_repo, Repo};
use super::{runner, session};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant, SystemTime};

const ANALYZE_TIMEOUT: Duration = Duration::from_secs(30 * 60);

pub const PROGRESS_EVENT: &str = "gitnexus_analyze_progress";

#[derive(Debug, Clone, Copy, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum GitnexusAnalyzeStage {
    Started,
    Finished,
    Failed,
}

/// Payload of `gitnexus_analyze_progress`.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct GitnexusAnalyzeProgress {
    pub project_path: String,
    pub stage: GitnexusAnalyzeStage,
    pub error: Option<GitnexusError>,
}

enum Run {
    Active {
        since: Instant,
    },
    Failed {
        error: GitnexusError,
        /// When the index on disk was written, to notice a later repair.
        index_written: Option<SystemTime>,
    },
}

static RUNS: LazyLock<Mutex<HashMap<PathBuf, Run>>> = LazyLock::new(Default::default);

/// Whether any project is being indexed.
pub fn is_running() -> bool {
    let runs = RUNS.lock().unwrap_or_else(|error| error.into_inner());
    runs.values().any(|run| matches!(run, Run::Active { .. }))
}

/// How long the active run has taken, and why the last one failed. A failure is
/// history once the index was written again, for example from a terminal.
pub(super) fn state_of(
    root: &Path,
    written: Option<SystemTime>,
) -> (Option<Duration>, Option<GitnexusError>) {
    match RUNS.lock().unwrap_or_else(|e| e.into_inner()).get(root) {
        Some(Run::Active { since }) => (Some(since.elapsed()), None),
        Some(Run::Failed {
            error,
            index_written,
        }) if *index_written == written => (None, Some(error.clone())),
        _ => (None, None),
    }
}

/// A claimed run. No other run for the project can start until it is dropped.
#[derive(Debug)]
pub struct AnalyzeRun {
    binary: PathBuf,
    repo: Repo,
    rebuild: bool,
}

impl AnalyzeRun {
    /// `rebuild` replaces an index GitNexus cannot open. Without it, GitNexus
    /// reports such an index as up to date and leaves it broken.
    pub async fn claim(
        project_path: &str,
        settings_path: &str,
        rebuild: bool,
    ) -> Result<Self, GitnexusError> {
        let (binary, repo) = session::locate(project_path, settings_path).await?;
        let key = repo.cache_key();
        let mut runs = RUNS.lock().unwrap_or_else(|e| e.into_inner());
        if matches!(runs.get(&key), Some(Run::Active { .. })) {
            return Err(GitnexusError::new(
                GitnexusErrorKind::Busy,
                "This project is already being indexed.",
            ));
        }
        runs.insert(
            key,
            Run::Active {
                since: Instant::now(),
            },
        );
        Ok(Self {
            binary,
            repo,
            rebuild,
        })
    }

    pub async fn execute(self) -> Result<(), GitnexusError> {
        // Without `--index-only`, analyze edits AGENTS.md and CLAUDE.md and
        // installs skills into the user's repository.
        let mut args = vec!["analyze", "--index-only"];
        if self.rebuild {
            args.push("--force");
        }
        let result =
            match runner::run_for_repo(&self.binary, &args, &self.repo, ANALYZE_TIMEOUT).await {
                Ok(output) if output.success => Ok(()),
                Ok(output) if output.stderr.trim().is_empty() => Err(GitnexusError::from_cli(
                    &String::from_utf8_lossy(&output.stdout),
                )),
                Ok(output) => Err(GitnexusError::from_cli(&output.stderr)),
                Err(error) => Err(error),
            };
        // A failed run may have replaced part of the index.
        let key = self.repo.cache_key();
        session::clear_cache(&key);
        if let Err(error) = &result {
            let failed = Run::Failed {
                error: error.clone(),
                index_written: written_at_for_repo(&self.repo).await,
            };
            RUNS.lock()
                .unwrap_or_else(|e| e.into_inner())
                .insert(key, failed);
        }
        result
    }
}

impl Drop for AnalyzeRun {
    fn drop(&mut self) {
        let mut runs = RUNS.lock().unwrap_or_else(|error| error.into_inner());
        let key = self.repo.cache_key();
        if matches!(runs.get(&key), Some(Run::Active { .. })) {
            runs.remove(&key);
        }
    }
}

//! BeadSpec+ downloads, checks and installs its own next version.
//!
//! The updater plugin checks the signature after the download and again before it installs.
//! Nothing here starts without a click: `commands::self_update` is the only caller.

use std::io::ErrorKind;
use std::path::Path;
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Runtime};
use tauri_plugin_updater::{Error, Update, Updater, UpdaterBuilder};
use tokio::sync::watch;

pub const PROGRESS_EVENT: &str = "app_update_progress";

const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
/// A download that brings nothing for this long has broken off.
const SILENCE_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum UpdateProblemKind {
    NoConnection,
    /// The connection ended before the whole file was there.
    BrokeOff,
    /// The file is not the one that was signed for this version.
    WrongSignature,
    NoPermission,
    DiskFull,
    /// Something is still running that an update would interrupt.
    Busy,
    /// The release is not newer, or not the one whose changes were shown.
    OtherVersion,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type, thiserror::Error)]
#[error("{message}")]
pub struct UpdateProblem {
    pub kind: UpdateProblemKind,
    pub message: String,
    /// The original error, for a report.
    pub detail: Option<String>,
}

impl UpdateProblem {
    pub fn new(kind: UpdateProblemKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
            detail: None,
        }
    }

    fn from_error(error: &Error) -> Self {
        use UpdateProblemKind::*;
        let (kind, message) = match error {
            Error::Reqwest(error) if error.is_connect() || error.is_request() => (
                NoConnection,
                "No connection to the download site. Check the network and try again.".to_owned(),
            ),
            Error::Reqwest(_) => (
                BrokeOff,
                "The download broke off. Nothing was installed. Try again.".to_owned(),
            ),
            Error::Minisign(_)
            | Error::Base64(_)
            | Error::SignatureUtf8(_)
            | Error::SignedVersionMismatch { .. }
            | Error::MissingSignedVersion => (
                WrongSignature,
                "The signature does not match the downloaded file, so it was deleted and not installed. The file can be damaged or changed by someone else. Try again later.".to_owned(),
            ),
            Error::Io(error) => match error.kind() {
                ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem => return Self {
                    detail: Some(error.to_string()),
                    ..Self::no_permission()
                },
                ErrorKind::StorageFull | ErrorKind::QuotaExceeded => (
                    DiskFull,
                    "The disk is full. Free some space and try again.".to_owned(),
                ),
                _ => (Other, "The new version could not be installed.".to_owned()),
            },
            Error::PreviousAppNotRestored(place) => (
                Other,
                format!("The new version could not be installed. The version before is at {}.", place.display()),
            ),
            Error::ReleaseNotFound
            | Error::Network(_)
            | Error::Serialization(_)
            | Error::TargetNotFound(_)
            | Error::TargetsNotFound(_) => (
                Other,
                "The download site has no usable update for this computer.".to_owned(),
            ),
            _ => (Other, "The update did not work.".to_owned()),
        };
        Self {
            kind,
            message,
            detail: Some(error.to_string()),
        }
    }

    fn no_permission() -> Self {
        Self::new(
            UpdateProblemKind::NoPermission,
            "BeadSpec+ has no permission to replace its own file. Move it to a folder of your own, or install the new version from the download page.",
        )
    }
}

/// The key that signatures are checked with. Without one BeadSpec+ cannot update itself.
pub fn has_key<R: Runtime>(app: &AppHandle<R>) -> bool {
    let plugins = &app.config().plugins.0;
    plugins
        .get("updater")
        .and_then(|updater| updater["pubkey"].as_str())
        .is_some_and(|key| !key.trim().is_empty())
}

/// An updater that reads the file at `address` and takes the entry `target` from it.
/// `before_exit` runs on Windows, where the installer ends the app.
pub fn configure(
    builder: UpdaterBuilder,
    address: &str,
    target: &str,
    before_exit: impl Fn() + Send + Sync + 'static,
) -> Result<Updater, UpdateProblem> {
    let build = || {
        builder
            .endpoints(vec![address.parse()?])?
            .target(target)
            .configure_client(|client| {
                client
                    .connect_timeout(CONNECT_TIMEOUT)
                    .read_timeout(SILENCE_TIMEOUT)
            })
            .on_before_exit(before_exit)
            .build()
    };
    build().map_err(|error: Error| UpdateProblem::from_error(&error))
}

/// A new version with a correct signature. It is kept in memory until it is installed.
#[derive(Clone)]
pub struct Download {
    update: Update,
    bytes: std::sync::Arc<Vec<u8>>,
}

impl Download {
    pub fn version(&self) -> &str {
        &self.update.version
    }

    /// Replaces this copy. On Windows it does not return when the installer has started.
    pub fn install(&self) -> Result<(), UpdateProblem> {
        self.update
            .install(&*self.bytes)
            .map_err(|error| UpdateProblem::from_error(&error))
    }
}

/// Downloads `version` and checks its signature. Returns `None` when `stop` became true.
pub async fn download(
    updater: &Updater,
    version: &str,
    mut stop: watch::Receiver<bool>,
    on_progress: impl FnMut(u64, Option<u64>),
) -> Result<Option<Download>, UpdateProblem> {
    let work = fetch(updater, version, on_progress);
    tokio::select! {
        biased;
        _ = stop.wait_for(|stop| *stop) => Ok(None),
        result = work => result.map(Some),
    }
}

async fn fetch(
    updater: &Updater,
    version: &str,
    mut on_progress: impl FnMut(u64, Option<u64>),
) -> Result<Download, UpdateProblem> {
    let problem = |error: Error| UpdateProblem::from_error(&error);
    let found = updater.check().await.map_err(problem)?;
    let Some(update) = found.filter(|update| update.version == version) else {
        return Err(UpdateProblem::new(
            UpdateProblemKind::OtherVersion,
            format!("The download site no longer offers BeadSpec+ {version} as an update. Check for updates again."),
        ));
    };
    let mut received = 0;
    let bytes = update
        .download(
            |count, total| {
                received += count as u64;
                on_progress(received, total);
            },
            || {},
        )
        .await
        .map_err(problem)?;
    Ok(Download {
        update,
        bytes: bytes.into(),
    })
}

/// Whether the file of an AppImage can be replaced, asked before a long download. The other
/// systems ask the user for permission during the installation.
pub fn check_replaceable(app_image: &Path) -> Result<(), UpdateProblem> {
    let folder = app_image.parent().unwrap_or(app_image);
    match tempfile::tempfile_in(folder) {
        Ok(_) => Ok(()),
        Err(error) => Err(UpdateProblem::from_error(&Error::Io(error))),
    }
}

/// How far the update is. Only one runs at a time.
#[derive(Default)]
enum Stage {
    #[default]
    Idle,
    Downloading(watch::Sender<bool>),
    Ready(Box<Download>),
}

#[derive(Default)]
pub struct SelfUpdate(Mutex<Stage>);

impl SelfUpdate {
    fn stage(&self) -> MutexGuard<'_, Stage> {
        self.0.lock().unwrap_or_else(|error| error.into_inner())
    }

    /// The finished download of this version, if there is one.
    pub fn ready(&self, version: &str) -> Option<Download> {
        match &*self.stage() {
            Stage::Ready(download) if download.version() == version => Some((**download).clone()),
            _ => None,
        }
    }

    /// Runs one download at a time and keeps its result. Returns whether it is ready.
    pub async fn run<F>(
        &self,
        work: impl FnOnce(watch::Receiver<bool>) -> F,
    ) -> Result<bool, UpdateProblem>
    where
        F: std::future::Future<Output = Result<Option<Download>, UpdateProblem>>,
    {
        let stop = {
            let mut stage = self.stage();
            if matches!(*stage, Stage::Downloading(_)) {
                return Err(UpdateProblem::new(
                    UpdateProblemKind::Busy,
                    "The new version is already being downloaded.",
                ));
            }
            let (sender, stop) = watch::channel(false);
            *stage = Stage::Downloading(sender);
            stop
        };
        let result = work(stop).await;
        let (stage, result) = match result {
            Ok(Some(download)) => (Stage::Ready(Box::new(download)), Ok(true)),
            Ok(None) => (Stage::Idle, Ok(false)),
            Err(problem) => (Stage::Idle, Err(problem)),
        };
        *self.stage() = stage;
        result
    }

    /// Stops the download. Returns false when none is running.
    pub fn cancel(&self) -> bool {
        match &*self.stage() {
            Stage::Downloading(stop) => stop.send(true).is_ok(),
            _ => false,
        }
    }
}

/// What is running and would be interrupted by a restart, as sentences for the user. The
/// interface adds what only it can see.
pub fn running_work() -> Vec<String> {
    let mut work = vec![];
    if crate::tools::exec::is_running() {
        work.push("A tool is being installed, updated or removed.".to_owned());
    }
    if crate::gitnexus::analyze::is_running() {
        work.push("GitNexus is indexing a project.".to_owned());
    }
    if crate::agent_runs::has_active_runs() {
        work.push("An OpenSpec agent run is active.".to_owned());
    }
    // Windows does not replace the file of a running program.
    if cfg!(windows) && is_server_in_use() {
        work.push(
            "A coding agent uses the MCP server of BeadSpec+. End its session first.".to_owned(),
        );
    }
    work
}

fn is_server_in_use() -> bool {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
    let server = std::env::current_exe().ok().and_then(|app| {
        let name = format!("beadspec-mcp{}", std::env::consts::EXE_SUFFIX);
        dunce::canonicalize(app.with_file_name(name)).ok()
    });
    let (Some(server), Ok(mut system)) = (server, System::new()) else {
        return false;
    };
    let details = ProcessRefreshKind::nothing().with_exe(UpdateKind::Always);
    system.refresh_processes_specifics(ProcessesToUpdate::All, true, details);
    system.processes().values().any(|process| {
        let program = process.exe().and_then(|exe| dunce::canonicalize(exe).ok());
        program.is_some_and(|program| program == server)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_cause_has_its_own_message() {
        let io = |kind: ErrorKind| Error::Io(kind.into());
        for (error, kind, message) in [
            (
                io(ErrorKind::StorageFull),
                UpdateProblemKind::DiskFull,
                "disk is full",
            ),
            (
                io(ErrorKind::QuotaExceeded),
                UpdateProblemKind::DiskFull,
                "disk is full",
            ),
            (
                io(ErrorKind::PermissionDenied),
                UpdateProblemKind::NoPermission,
                "no permission",
            ),
            (
                io(ErrorKind::ReadOnlyFilesystem),
                UpdateProblemKind::NoPermission,
                "no permission",
            ),
            (
                Error::MissingSignedVersion,
                UpdateProblemKind::WrongSignature,
                "not installed",
            ),
            (
                Error::ReleaseNotFound,
                UpdateProblemKind::Other,
                "no usable update",
            ),
            (
                Error::PreviousAppNotRestored("/Users/sam/BeadSpec (previous version).app".into()),
                UpdateProblemKind::Other,
                "/Users/sam/BeadSpec (previous version).app",
            ),
        ] {
            let problem = UpdateProblem::from_error(&error);
            assert_eq!(problem.kind, kind, "{error}");
            assert!(problem.message.contains(message), "{}", problem.message);
            assert!(problem.detail.is_some());
        }
    }

    #[test]
    fn the_mcp_server_beside_the_tests_is_not_running() {
        assert!(!is_server_in_use());
    }
}

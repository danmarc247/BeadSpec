//! Updating BeadSpec+ itself. Each step starts with a click of the user.
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::UpdaterExt;

use crate::product;
use crate::self_update::{
    self, running_work, Download, SelfUpdate, UpdateProblem, UpdateProblemKind, PROGRESS_EVENT,
};
use crate::tools::latest::{LatestCheck, VersionBook};
use crate::tools::release::{check_app, update_target, UpdateWay};

/// Payload of `app_update_progress`.
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
pub struct AppUpdateProgress {
    pub received: f64,
    /// Unknown when the site does not send the size.
    pub total: Option<f64>,
}

/// A step for each percent, or for each megabyte while the size is not known.
fn step(received: u64, total: Option<u64>) -> u64 {
    match total {
        Some(total) if total > 0 => received * 100 / total,
        _ => received >> 20,
    }
}

/// Download the version that `check_app_release` found and check its signature. Installs
/// nothing. Returns false when the download was cancelled.
#[tauri::command]
pub async fn download_app_update(
    version: String,
    app: AppHandle,
    book: State<'_, VersionBook>,
    state: State<'_, SelfUpdate>,
) -> Result<bool, UpdateProblem> {
    if state.ready(&version).is_some() {
        return Ok(true);
    }
    let release = check_app(&book, LatestCheck::Known, self_update::has_key(&app)).await;
    let target = update_target().filter(|_| {
        release.way == UpdateWay::InApp
            && release.update_available
            && release.latest_version.as_deref() == Some(&version)
    });
    let Some(target) = target else {
        return Err(UpdateProblem::new(
            UpdateProblemKind::OtherVersion,
            "This version cannot be installed by BeadSpec+. Check for updates again.",
        ));
    };
    // Only Linux has AppImages, and only there does Tauri offer the field.
    #[cfg(target_os = "linux")]
    if let Some(app_image) = tauri::Manager::env(&app).appimage {
        self_update::check_replaceable(app_image.as_ref())?;
    }
    let before_exit = {
        let app = app.clone();
        move || tauri::async_runtime::block_on(crate::prepare_exit(&app))
    };
    let updater = self_update::configure(
        app.updater_builder(),
        &product::update_file(&version),
        target,
        before_exit,
    )?;
    let mut last = None;
    state
        .run(|stop| {
            self_update::download(&updater, &version, stop, |received, total| {
                let now = Some(step(received, total));
                if now != last {
                    last = now;
                    let progress = AppUpdateProgress {
                        received: received as f64,
                        total: total.map(|total| total as f64),
                    };
                    app.emit(PROGRESS_EVENT, progress).ok();
                }
            })
        })
        .await
}

/// Stop the download. Returns false when none is running.
#[tauri::command]
pub fn cancel_app_update(state: State<'_, SelfUpdate>) -> bool {
    state.cancel()
}

/// What is running and would be interrupted by a restart.
#[tauri::command]
pub async fn list_running_work() -> Vec<String> {
    tauri::async_runtime::spawn_blocking(running_work)
        .await
        .unwrap_or_default()
}

/// Install the downloaded version and restart. The user has confirmed it, and nothing may be
/// running that a restart would interrupt.
#[tauri::command]
pub async fn install_app_update(
    version: String,
    app: AppHandle,
    state: State<'_, SelfUpdate>,
) -> Result<(), UpdateProblem> {
    let Some(download) = state.ready(&version) else {
        return Err(UpdateProblem::new(
            UpdateProblemKind::Other,
            "The new version has to be downloaded first.",
        ));
    };
    tauri::async_runtime::spawn_blocking(move || install(&download))
        .await
        .map_err(|error| UpdateProblem::new(UpdateProblemKind::Other, error.to_string()))??;
    // Not reached on Windows: the installer ends the app and starts the new version.
    app.request_restart();
    Ok(())
}

fn install(download: &Download) -> Result<(), UpdateProblem> {
    let work = running_work();
    if !work.is_empty() {
        return Err(UpdateProblem::new(UpdateProblemKind::Busy, work.join(" ")));
    }
    download.install()
}

#[cfg(test)]
mod tests {
    use super::step;

    #[test]
    fn progress_is_reported_in_steps() {
        assert_eq!(step(5_000, Some(100_000)), 5);
        assert_eq!(step(5_999, Some(100_000)), 5);
        assert_eq!(step(3 << 20, None), 3);
        assert_eq!(step(10, Some(0)), 0);
    }
}

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::time::{Duration, SystemTime};

use notify::{EventKind, RecursiveMode, Watcher};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Listener};
use tokio::sync::mpsc;

use super::poller::PollHandle;
use crate::openspec_home::last_folder;

/// Payload emitted on the `changes_list_changed` event.
#[derive(Debug, Clone, Serialize)]
pub struct ChangesListChangedPayload {
    pub project: String,
}

/// Tells every window that the changes of a project have to be read again.
pub(crate) fn report_changes(app: &AppHandle, project: &str) {
    let payload = ChangesListChangedPayload {
        project: project.into(),
    };
    app.emit("changes_list_changed", payload).ok();
}

pub struct OpenSpecWatchHandle {
    running: Arc<AtomicBool>,
}

impl OpenSpecWatchHandle {
    pub fn stop(&self) {
        self.running.store(false, Ordering::SeqCst);
    }
}

pub struct OpenSpecWatcher {
    project_path: String,
    app: AppHandle,
}

impl OpenSpecWatcher {
    pub fn new(project_path: String, app: AppHandle) -> Self {
        Self { project_path, app }
    }

    /// Start watching `openspec/changes/` for directory create/remove events. The folder moves
    /// when the project gets its changes from another store.
    /// A failed watch switches the visible view to polling until a retry succeeds.
    pub fn start(self) -> OpenSpecWatchHandle {
        let project = self.project_path.clone();
        let app = self.app.clone();

        let running = Arc::new(AtomicBool::new(true));
        if project.starts_with("ssh://") {
            return OpenSpecWatchHandle { running };
        }
        let running_watch = Arc::clone(&running);
        let running_tokio = Arc::clone(&running);

        let (tx, mut rx) = mpsc::channel::<()>(16);

        let watched = project.clone();
        // A view can open after the first watch attempt, so answer on demand too.
        let polling = Arc::new(AtomicBool::new(false));
        let send_status = {
            let app = app.clone();
            let project = project.clone();
            let polling = polling.clone();
            move || {
                let _ = app.emit(
                    "openspec_watch_status",
                    (&project, polling.load(Ordering::Acquire)),
                );
            }
        };
        let report = send_status.clone();
        let listener = app.listen("openspec_watch_query", move |_| report());
        let set_polling = move |value| {
            if polling.swap(value, Ordering::AcqRel) != value {
                send_status();
            }
        };
        if let Ok(Some(_)) = crate::wsl::WslWorkspace::parse(&project) {
            // Windows `notify` / ReadDirectoryChangesW accepts \\wsl.localhost paths
            // without error but emits zero events across the 9P boundary. Run a
            // lightweight tethered watcher inside WSL that exits when stdin closes.
            std::thread::spawn(move || {
                use std::io::{BufRead, BufReader};
                while running_watch.load(Ordering::SeqCst) {
                    let folder = last_folder(&watched);
                    let Ok(Some(wsl)) = crate::wsl::WslWorkspace::parse(&folder) else {
                        set_polling(true);
                        retry_delay(&running_watch);
                        continue;
                    };
                    let Ok((mut child, tether)) = wsl.spawn_tethered_openspec_watcher() else {
                        set_polling(true);
                        retry_delay(&running_watch);
                        continue;
                    };
                    let Some(stdout) = child.stdout.take() else {
                        drop(tether);
                        let _ = child.kill();
                        let _ = child.wait();
                        set_polling(true);
                        retry_delay(&running_watch);
                        continue;
                    };
                    set_polling(false);
                    let _ = tx.try_send(());
                    let tx_reader = tx.clone();
                    let reader = std::thread::spawn(move || {
                        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                            if !line.trim().is_empty() {
                                let _ = tx_reader.try_send(());
                            }
                        }
                    });
                    while running_watch.load(Ordering::SeqCst) && last_folder(&watched) == folder {
                        match child.try_wait() {
                            Ok(Some(_)) | Err(_) => break,
                            Ok(None) => std::thread::sleep(Duration::from_millis(200)),
                        }
                    }
                    // Closing stdin tells the WSL watcher loop to kill its child and exit.
                    // Wait briefly for clean Linux teardown before force-killing wsl.exe.
                    drop(tether);
                    let deadline = std::time::Instant::now() + Duration::from_secs(2);
                    let mut exited = false;
                    while std::time::Instant::now() < deadline {
                        if matches!(child.try_wait(), Ok(Some(_)) | Err(_)) {
                            exited = true;
                            break;
                        }
                        std::thread::sleep(Duration::from_millis(50));
                    }
                    if !exited {
                        let _ = child.kill();
                        let _ = child.wait();
                    }
                    let _ = reader.join();
                    if running_watch.load(Ordering::SeqCst) {
                        set_polling(true);
                        retry_delay(&running_watch);
                    }
                }
            });
        } else {
            std::thread::spawn(move || {
                let changes_dir = || Path::new(&last_folder(&watched)).join("openspec/changes");
                watch_folder(
                    changes_dir,
                    &running_watch,
                    move || {
                        let _ = tx.try_send(());
                    },
                    set_polling,
                    retry_delay,
                    install_watch,
                );
            });
        }

        tokio::spawn(async move {
            while rx.recv().await.is_some() {
                if !running_tokio.load(Ordering::SeqCst) {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(500)).await;
                while rx.try_recv().is_ok() {}

                if running_tokio.load(Ordering::SeqCst) {
                    report_changes(&app, &project);
                }
            }
            app.unlisten(listener);
        });

        OpenSpecWatchHandle { running }
    }
}

const FOLDER_CHECK: Duration = Duration::from_millis(500);

fn retry_delay(running: &AtomicBool) {
    for _ in 0..30 {
        if !running.load(Ordering::SeqCst) {
            break;
        }
        std::thread::sleep(FOLDER_CHECK);
    }
}

fn install_watch(watcher: &mut notify::RecommendedWatcher, folder: &Path) -> notify::Result<()> {
    watcher.watch(folder, RecursiveMode::Recursive)
}

/// Reports changes below the folder that `current` names until `running` is false. The folder can
/// appear later, for example when OpenSpec is set up while the project is open, can go away and come
/// back with another branch, and can become another one.
fn watch_folder(
    current: impl Fn() -> PathBuf,
    running: &AtomicBool,
    on_change: impl Fn() + Send + Sync + 'static,
    set_polling: impl Fn(bool),
    retry: impl Fn(&AtomicBool),
    install: impl Fn(&mut notify::RecommendedWatcher, &Path) -> notify::Result<()>,
) {
    let on_change = Arc::new(on_change);
    let mut appeared = false;
    while running.load(Ordering::SeqCst) {
        let folder = current();
        let folder = folder.as_path();
        if !folder.is_dir() {
            appeared = true;
            std::thread::sleep(FOLDER_CHECK);
            continue;
        }
        let report = Arc::clone(&on_change);
        let removed = Arc::new(AtomicBool::new(false));
        let (saw_removal, root) = (Arc::clone(&removed), folder.to_path_buf());
        // Read before the watch begins: a folder replaced in between is then watched once more.
        let watched = identity(folder);
        let watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
            let Ok(event) = event else {
                saw_removal.store(true, Ordering::SeqCst);
                return;
            };
            if matches!(event.kind, EventKind::Remove(_)) && event.paths.contains(&root) {
                saw_removal.store(true, Ordering::SeqCst);
            }
            if is_relevant(&event) {
                report();
            }
        })
        .and_then(|mut watcher| {
            install(&mut watcher, folder)?;
            Ok(watcher)
        });
        let Ok(_watcher) = watcher else {
            appeared = true;
            set_polling(true);
            retry(running);
            continue;
        };
        set_polling(false);
        // What was written before the watch began has no event of its own.
        if appeared {
            on_change();
        }
        // A folder that is removed and created again at once, as `git switch` does, is another folder:
        // the watch ended with the old one.
        while running.load(Ordering::SeqCst)
            && current() == folder
            && folder.is_dir()
            && !removed.load(Ordering::SeqCst)
            && identity(folder) == watched
        {
            std::thread::sleep(FOLDER_CHECK);
        }
        appeared = true;
    }
}

/// Changes when the folder is replaced. The time is needed too: a file system can use the number of
/// a removed folder again, and on Windows the identity is the path.
fn identity(folder: &Path) -> (Option<crate::paths::FileIdentity>, Option<SystemTime>) {
    let created = std::fs::metadata(folder).and_then(|data| data.created());
    (crate::paths::file_identity(folder), created.ok())
}

/// Only .md files and folders (no extension), to avoid noise from swap and temporary files of editors.
fn is_relevant(event: &notify::Event) -> bool {
    matches!(
        event.kind,
        EventKind::Create(_) | EventKind::Remove(_) | EventKind::Modify(_)
    ) && event.paths.iter().any(|path| {
        matches!(
            path.extension().and_then(|extension| extension.to_str()),
            Some("md") | None
        )
    })
}

/// Tracks the active `PollHandle`, `WatchHandle`, and `OpenSpecWatchHandle`
/// for each connected project.
/// Keyed by project path. Thread-safe — intended to be stored in Tauri's `.manage()`.
pub struct WatcherRegistry {
    inner: Mutex<HashMap<String, (Option<PollHandle>, OpenSpecWatchHandle)>>,
    lifecycle: Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>,
}

impl Default for WatcherRegistry {
    fn default() -> Self {
        Self::new()
    }
}

impl WatcherRegistry {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(HashMap::new()),
            lifecycle: Mutex::new(HashMap::new()),
        }
    }

    /// Connection commands share a gate so disconnect cannot race journal opt-in registration.
    pub fn lifecycle_gate(&self, project: &str) -> Arc<tokio::sync::Mutex<()>> {
        let key = crate::db::pool::canonical_path(project).unwrap_or_else(|_| project.into());
        self.lifecycle
            .lock()
            .unwrap()
            .entry(key)
            .or_default()
            .clone()
    }
    /// Register (or replace) the handles for a project, stopping any existing ones first.
    pub fn register(
        &self,
        project_path: String,
        poll: Option<PollHandle>,
        openspec_watch: OpenSpecWatchHandle,
    ) {
        let project_path = crate::db::pool::canonical_path(&project_path).unwrap_or(project_path);
        self.stop_project(&project_path);
        if let Ok(mut map) = self.inner.lock() {
            map.insert(project_path, (poll, openspec_watch));
        }
    }

    /// Stop and remove the handles for a project.
    pub fn stop_project(&self, project_path: &str) {
        let canonical =
            crate::db::pool::canonical_path(project_path).unwrap_or_else(|_| project_path.into());
        if let Ok(mut map) = self.inner.lock() {
            if let Some((poll, openspec_watch)) = map.remove(&canonical) {
                if let Some(poll) = poll {
                    poll.stop();
                }
                openspec_watch.stop();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::{channel, Receiver};

    const WAIT: Duration = Duration::from_secs(20);

    /// Waits for a report, then until no more follow for the same change.
    fn wait_for_change(changes: &Receiver<()>) {
        changes.recv_timeout(WAIT).expect("a change is reported");
        while changes.recv_timeout(Duration::from_secs(1)).is_ok() {}
    }

    #[test]
    fn retries_a_refused_watch_and_refreshes_on_recovery() {
        let project = tempfile::tempdir().unwrap();
        let running = Arc::new(AtomicBool::new(true));
        let refreshed = running.clone();
        let attempts = std::cell::Cell::new(0);
        let modes = std::cell::RefCell::new(Vec::new());
        watch_folder(
            || project.path().to_owned(),
            &running,
            move || refreshed.store(false, Ordering::SeqCst),
            |polling| modes.borrow_mut().push(polling),
            |_| assert!(attempts.get() <= 2),
            |watcher, folder| {
                attempts.set(attempts.get() + 1);
                if attempts.get() == 1 {
                    Err(notify::Error::generic("watch limit"))
                } else {
                    install_watch(watcher, folder)
                }
            },
        );
        assert_eq!(attempts.get(), 2);
        assert_eq!(*modes.borrow(), [true, false]);
    }

    #[test]
    fn watches_a_folder_that_appears_later_and_again_after_it_was_removed() {
        let project = tempfile::tempdir().unwrap();
        let folder = project.path().join("openspec/changes");
        let running = Arc::new(AtomicBool::new(true));
        let (tx, changes) = channel();
        let thread = std::thread::spawn({
            let (folder, running) = (folder.clone(), Arc::clone(&running));
            move || {
                watch_folder(
                    move || folder.clone(),
                    &running,
                    move || {
                        let _ = tx.send(());
                    },
                    |_| {},
                    retry_delay,
                    install_watch,
                )
            }
        });

        for change in ["add-berths", "rotate-keys"] {
            // Long enough for the watcher to see that there is no folder.
            std::thread::sleep(FOLDER_CHECK * 3);
            while changes.try_recv().is_ok() {}
            std::fs::create_dir_all(&folder).unwrap();
            wait_for_change(&changes);
            std::fs::create_dir(folder.join(change)).unwrap();
            wait_for_change(&changes);
            std::fs::remove_dir_all(project.path().join("openspec")).unwrap();
        }

        running.store(false, Ordering::SeqCst);
        thread.join().unwrap();
    }

    /// `git switch` between branches without a common plan removes the folder and creates it again at once.
    #[test]
    fn keeps_watching_a_folder_that_was_replaced_at_once() {
        let project = tempfile::tempdir().unwrap();
        let folder = project.path().join("openspec/changes");
        std::fs::create_dir_all(folder.join("add-berths")).unwrap();
        let running = Arc::new(AtomicBool::new(true));
        let (tx, changes) = channel();
        let thread = std::thread::spawn({
            let (folder, running) = (folder.clone(), Arc::clone(&running));
            move || {
                watch_folder(
                    move || folder.clone(),
                    &running,
                    move || {
                        let _ = tx.send(());
                    },
                    |_| {},
                    retry_delay,
                    install_watch,
                )
            }
        });
        std::thread::sleep(FOLDER_CHECK * 2);

        std::fs::remove_dir_all(&folder).unwrap();
        std::fs::create_dir(&folder).unwrap();
        wait_for_change(&changes);
        std::fs::create_dir(folder.join("rotate-keys")).unwrap();
        wait_for_change(&changes);

        running.store(false, Ordering::SeqCst);
        thread.join().unwrap();
    }

    /// A person can choose another store while the project is open.
    #[test]
    fn follows_the_project_to_another_store() {
        let stores = tempfile::tempdir().unwrap();
        for store in ["ours", "theirs"] {
            std::fs::create_dir(stores.path().join(store)).unwrap();
        }
        let current = Arc::new(Mutex::new(stores.path().join("ours")));
        let running = Arc::new(AtomicBool::new(true));
        let (tx, changes) = channel();
        let thread = std::thread::spawn({
            let (current, running) = (Arc::clone(&current), Arc::clone(&running));
            move || {
                let folder = move || current.lock().unwrap().clone();
                watch_folder(
                    folder,
                    &running,
                    move || {
                        let _ = tx.send(());
                    },
                    |_| {},
                    retry_delay,
                    install_watch,
                )
            }
        });
        std::thread::sleep(FOLDER_CHECK * 2);

        *current.lock().unwrap() = stores.path().join("theirs");
        wait_for_change(&changes);
        std::fs::create_dir(stores.path().join("theirs/add-berths")).unwrap();
        wait_for_change(&changes);

        running.store(false, Ordering::SeqCst);
        thread.join().unwrap();
    }
}

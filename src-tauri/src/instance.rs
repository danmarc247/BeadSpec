//! The OS releases the lock on exit, including after a crash. A second launch
//! asks the first to show its window without opening a network port.
use std::fs::{self, File, TryLockError};
use std::io;
use std::path::Path;
use tauri::{Manager, Runtime};

const REQUEST: &str = "show-window";

fn acquire(dir: &Path) -> io::Result<Option<File>> {
    fs::create_dir_all(dir)?;
    let file = File::options()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(dir.join("desktop.lock"))?;
    match file.try_lock() {
        Ok(()) => Ok(Some(file)),
        Err(TryLockError::WouldBlock) => {
            if let Err(error) = File::create_new(dir.join(REQUEST)) {
                if error.kind() != io::ErrorKind::AlreadyExists {
                    return Err(error);
                }
            }
            Ok(None)
        }
        Err(TryLockError::Error(error)) => Err(error),
    }
}

pub fn plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("desktop-instance")
        .setup(|app, _| {
            let dir = app.path().app_data_dir()?;
            let Some(lock) = acquire(&dir)? else {
                // Before window creation, tray setup or any stores are opened.
                std::process::exit(0);
            };
            let handle = app.clone();
            let request = dir.join(REQUEST);
            // One existence check avoids a dependency on the OS watcher quota.
            app.manage(lock);
            tauri::async_runtime::spawn(async move {
                loop {
                    tokio::time::sleep(std::time::Duration::from_millis(500)).await;
                    if request.exists() && fs::remove_file(&request).is_ok() {
                        let _ = crate::main_window::open(&handle);
                    }
                }
            });
            Ok(())
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_second_launch_in_the_same_profile_requests_focus() {
        let home = tempfile::tempdir().unwrap();
        let other = home.path().join("other");
        let primary = acquire(home.path()).unwrap().unwrap();
        let _independent = acquire(&other).unwrap().unwrap();
        assert!(acquire(home.path()).unwrap().is_none());
        assert!(home.path().join(REQUEST).exists());
        assert!(!other.join(REQUEST).exists());
        // A parallel test can fork between open and close. Its copy of the
        // descriptor holds the Unix lock until exec, even after this drop.
        primary.unlock().unwrap();
        drop(primary);
        assert!(acquire(home.path()).unwrap().is_some());
    }
}

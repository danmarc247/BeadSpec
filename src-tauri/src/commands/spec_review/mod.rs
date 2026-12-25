//! Reviewing OpenSpec changes: reading and editing requirements, storing reviews,
//! and the OpenSpec commands around them.
//!
//! The frontend parses the Markdown. This side hands out files with a content hash and
//! only writes when the hash still matches.
pub mod archive_folder;
pub mod files;
pub(crate) mod remote;
pub mod store;
pub mod workflow;
pub mod worktrees;

use std::io::Write;
use std::path::Path;
use std::sync::Mutex;

use sha2::{Digest, Sha256};

/// Two windows may save at once. The check of a file and the write belong together.
static GATE: Mutex<()> = Mutex::new(());

fn hex_hash(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// Accept a change folder name. It becomes a path component and a command argument.
pub(super) fn check_change_name(name: &str) -> Result<(), String> {
    let valid = !name.is_empty()
        && name.len() <= 255
        && !name.starts_with(['-', '.'])
        && name != "archive"
        && !name.contains(['/', '\\', ':'])
        && !name.chars().any(char::is_control);
    if valid {
        Ok(())
    } else {
        Err(format!("“{name}” is not a valid change name"))
    }
}

/// Replace a file in one step, so readers never see half of it. Keeps its permissions.
pub(crate) fn write_atomically(path: &Path, content: &[u8]) -> std::io::Result<()> {
    use std::sync::atomic::{AtomicU32, Ordering};
    static COUNTER: AtomicU32 = AtomicU32::new(0);

    let name = path
        .file_name()
        .ok_or_else(|| std::io::Error::other("not a file path"))?
        .to_string_lossy();
    // The extension keeps the OpenSpec folder watcher quiet.
    let temporary = path.with_file_name(format!(
        ".{name}.{}-{}.tmp",
        std::process::id(),
        COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    let write = || {
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)?;
        file.write_all(content)?;
        if let Ok(metadata) = path.metadata() {
            file.set_permissions(metadata.permissions())?;
        }
        file.sync_all()?;
        drop(file);
        std::fs::rename(&temporary, path)
    };
    write().inspect_err(|_| {
        let _ = std::fs::remove_file(&temporary);
    })
}

/// Run blocking file work off the async runtime.
/// Uses `tokio::task::spawn_blocking` directly (not `tauri::async_runtime`) so
/// headless binaries like `beadspec-mcp` never link desktop/GUI libraries.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|error| format!("The task stopped unexpectedly: {error}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn change_names_cannot_leave_their_folder_or_become_options() {
        for name in ["add-login", "2026-12-23-add_login", "v1.2 Müller"] {
            assert!(check_change_name(name).is_ok(), "{name}");
        }
        for name in [
            "", "..", ".git", "--all", "archive", "a/b", "a\\b", "C:x", "a\nb",
        ] {
            assert!(check_change_name(name).is_err(), "{name}");
        }
    }

    #[test]
    fn atomic_write_replaces_the_file_and_leaves_nothing_behind() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("spec.md");
        write_atomically(&path, b"one").unwrap();
        write_atomically(&path, b"two").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"two");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn atomic_write_keeps_permissions() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("spec.md");
        std::fs::write(&path, "one").unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o640)).unwrap();
        write_atomically(&path, b"two").unwrap();
        assert_eq!(path.metadata().unwrap().permissions().mode() & 0o777, 0o640);
    }
}

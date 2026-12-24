use std::sync::{Arc, Mutex};

// ── Binary path validation ────────────────────────────────────────────────────

/// Validate that a custom binary path exists and is executable.
///
/// Called by the settings UI before persisting a new path so that the user
/// gets immediate feedback if the path is wrong or not executable.  Returns
/// `Ok(())` on success and a user-readable `Err` string otherwise.
pub fn validate_binary_path_impl(path: &str) -> Result<(), String> {
    if path.is_empty() {
        return Err("Path must not be empty".to_string());
    }
    let p = std::path::Path::new(path);
    if !p.exists() {
        return Err(format!("Binary not found: {}", path));
    }
    // Check executable bit on Unix systems
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let meta = std::fs::metadata(p).map_err(|e| e.to_string())?;
        if meta.permissions().mode() & 0o111 == 0 {
            return Err(format!("File is not executable: {}", path));
        }
    }
    Ok(())
}

/// Tauri command: validate a custom binary path before the frontend persists it.
///
/// Checks that the path exists and has the executable bit set (Unix).  The
/// frontend should call this whenever the user changes any binary path in
/// Settings and display the returned error string if `Err` is returned.
#[tauri::command]
#[specta::specta]
pub async fn validate_binary_path(path: String) -> Result<(), String> {
    validate_binary_path_impl(&path)
}

fn shortcut_status(state: &Mutex<crate::AppState>) -> crate::ShortcutStatus {
    let state = state.lock().unwrap();
    crate::ShortcutStatus {
        shortcut: state.quick_capture_shortcut.clone(),
        available: state.quick_capture_shortcut_available,
    }
}

/// Return the current quick-capture shortcut and whether it's available.
#[tauri::command]
#[specta::specta]
pub fn get_shortcut_status(
    state: tauri::State<'_, Arc<Mutex<crate::AppState>>>,
) -> crate::ShortcutStatus {
    shortcut_status(&state)
}

/// Open Quick Capture with `shortcut` from now on.
///
/// Returns `Err` if it is invalid or taken by another program. The old one then still works.
#[tauri::command]
#[specta::specta]
pub async fn register_quick_capture_shortcut(
    app: tauri::AppHandle,
    shortcut: String,
    app_state: tauri::State<'_, Arc<Mutex<crate::AppState>>>,
) -> Result<(), String> {
    // One at a time: pressing Enter and leaving the field ask for the same change twice. The
    // state is not locked meanwhile, because registering waits for the main thread.
    static CHANGE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _change = CHANGE.lock().await;
    crate::quick_capture::replace(&app, &shortcut_status(&app_state), &shortcut)?;
    let mut state = app_state.lock().unwrap();
    state.quick_capture_shortcut = shortcut;
    state.quick_capture_shortcut_available = true;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_binary_path_rejects_empty_string() {
        let result = validate_binary_path_impl("");
        assert!(result.is_err(), "empty path should be rejected");
        assert!(
            result.unwrap_err().contains("must not be empty"),
            "error message should mention empty"
        );
    }

    #[test]
    fn validate_binary_path_rejects_nonexistent_file() {
        let result = validate_binary_path_impl("/nonexistent/path/to/binary");
        assert!(result.is_err(), "nonexistent path should be rejected");
        let err = result.unwrap_err();
        assert!(
            err.contains("Binary not found"),
            "error should mention Binary not found, got: {err}"
        );
    }

    #[test]
    #[cfg(unix)]
    fn validate_binary_path_accepts_executable() {
        // /bin/sh is guaranteed to exist and be executable on all Unix platforms
        let result = validate_binary_path_impl("/bin/sh");
        assert!(
            result.is_ok(),
            "existing executable should be accepted, got: {:?}",
            result
        );
    }

    #[test]
    #[cfg(unix)]
    fn validate_binary_path_rejects_non_executable_file() {
        use std::io::Write;
        // Create a temp file with no execute bit
        let dir = std::env::temp_dir();
        let file_path = dir.join("test_non_executable_beads");
        {
            let mut f = std::fs::File::create(&file_path).expect("create temp file");
            f.write_all(b"not a real binary").expect("write");
        }
        // Ensure no execute bit
        use std::os::unix::fs::PermissionsExt;
        let mut perms = std::fs::metadata(&file_path)
            .expect("metadata")
            .permissions();
        perms.set_mode(0o644);
        std::fs::set_permissions(&file_path, perms).expect("set permissions");

        let result = validate_binary_path_impl(file_path.to_str().unwrap());
        std::fs::remove_file(&file_path).ok();

        assert!(result.is_err(), "non-executable file should be rejected");
        let err = result.unwrap_err();
        assert!(
            err.contains("not executable"),
            "error should mention not executable, got: {err}"
        );
    }
}

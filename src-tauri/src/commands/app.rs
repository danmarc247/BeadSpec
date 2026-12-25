use std::io::ErrorKind;
use std::path::Path;
use std::sync::{Arc, Mutex};

/// Check a path from Settings > Binary Paths. An empty one is fine: the program is then looked
/// up. The error is shown to the user.
fn check_program_path(path: &str, windows: bool) -> Result<(), String> {
    let path = path.trim();
    if path.is_empty() {
        return Ok(());
    }
    if !Path::new(path).is_absolute() {
        return Err("Enter the full path of the program.".into());
    }
    let meta = std::fs::metadata(path).map_err(|error| match error.kind() {
        ErrorKind::NotFound | ErrorKind::NotADirectory => "There is no file at this path.".into(),
        _ => format!("This path could not be checked: {error}"),
    })?;
    if meta.is_dir() {
        return Err("This is a folder. Enter the path of the program in it.".into());
    }
    if windows {
        // npm also puts a script without an extension there, for other shells.
        let starts = Path::new(path).extension().is_some_and(|end| {
            ["exe", "com", "cmd", "bat"]
                .iter()
                .any(|program| end.eq_ignore_ascii_case(program))
        });
        if !starts {
            return Err(
                "Windows cannot start this file. Enter the path of a file that ends in .exe or .cmd."
                    .into(),
            );
        }
        return Ok(());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if meta.permissions().mode() & 0o111 == 0 {
            return Err("This file is not a program: it has no permission to run.".into());
        }
    }
    Ok(())
}

/// Check the path that the settings name for `tool`, one of the fields of `BinaryPaths`.
#[tauri::command]
pub async fn validate_binary_path(tool: String, path: String) -> Result<(), String> {
    // GitNexus and Ruflo (or compatible memory CLI) also run inside WSL with a Linux path.
    if cfg!(windows) && (tool == "gitnexus" || tool == "ruflo") && path.trim().starts_with('/') {
        return Ok(());
    }
    // A path in the network can take a while.
    tauri::async_runtime::spawn_blocking(move || check_program_path(&path, cfg!(windows)))
        .await
        .map_err(|error| error.to_string())?
}

fn shortcut_status(state: &Mutex<crate::AppState>) -> crate::ShortcutStatus {
    let state = state.lock().unwrap_or_else(|e| e.into_inner());
    crate::ShortcutStatus {
        shortcut: state.quick_capture_shortcut.clone(),
        available: state.quick_capture_shortcut_available,
    }
}

/// Show the main window in front. Quick Capture uses it to open an issue.
#[tauri::command]
pub fn show_main_window(app: tauri::AppHandle) -> Result<(), String> {
    crate::main_window::open(&app).map_err(|error| error.to_string())
}

/// Return the current quick-capture shortcut and whether it's available.
#[tauri::command]
pub fn get_shortcut_status(
    state: tauri::State<'_, Arc<Mutex<crate::AppState>>>,
) -> crate::ShortcutStatus {
    shortcut_status(&state)
}

/// Open Quick Capture with `shortcut` from now on.
///
/// Returns `Err` if it is invalid or taken by another program. The old one then still works.
#[tauri::command]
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
    let mut state = app_state.lock().unwrap_or_else(|e| e.into_inner());
    state.quick_capture_shortcut = shortcut;
    state.quick_capture_shortcut_available = true;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_path_is_optional_but_has_to_be_a_full_one() {
        assert_eq!(check_program_path("", cfg!(windows)), Ok(()));
        assert_eq!(check_program_path("  ", cfg!(windows)), Ok(()));
        for path in ["bd", "bin/bd", "~/bin/bd"] {
            let error = check_program_path(path, cfg!(windows)).unwrap_err();
            assert_eq!(error, "Enter the full path of the program.", "{path}");
        }
    }

    #[test]
    fn a_missing_file_and_a_folder_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("bd");
        assert_eq!(
            check_program_path(missing.to_str().unwrap(), cfg!(windows)).unwrap_err(),
            "There is no file at this path."
        );
        assert_eq!(
            check_program_path(dir.path().to_str().unwrap(), cfg!(windows)).unwrap_err(),
            "This is a folder. Enter the path of the program in it."
        );
    }

    #[test]
    fn a_program_is_accepted_also_with_spaces_around_its_path() {
        let program = std::env::current_exe().unwrap();
        let program = program.to_str().unwrap();
        assert_eq!(check_program_path(program, cfg!(windows)), Ok(()));
        assert_eq!(
            check_program_path(&format!(" {program} "), cfg!(windows)),
            Ok(())
        );
    }

    /// npm puts a script without an extension next to `openspec.cmd`.
    #[test]
    fn windows_starts_only_files_with_the_extension_of_a_program() {
        let dir = tempfile::tempdir().unwrap();
        for (name, starts) in [
            ("openspec", false),
            ("openspec.ps1", false),
            ("notes.txt", false),
            ("openspec.cmd", true),
            ("bd.EXE", true),
            ("tool.bat", true),
        ] {
            let file = dir.path().join(name);
            std::fs::write(&file, "").unwrap();
            let checked = check_program_path(file.to_str().unwrap(), true);
            assert_eq!(checked.is_ok(), starts, "{name}: {checked:?}");
        }
    }

    #[test]
    #[cfg(unix)]
    fn a_file_that_cannot_run_is_refused() {
        use std::os::unix::fs::PermissionsExt;
        let file = tempfile::NamedTempFile::new().unwrap();
        std::fs::set_permissions(file.path(), std::fs::Permissions::from_mode(0o644)).unwrap();
        assert_eq!(
            check_program_path(file.path().to_str().unwrap(), cfg!(windows)).unwrap_err(),
            "This file is not a program: it has no permission to run."
        );
        let below_a_file = file.path().join("bd");
        assert_eq!(
            check_program_path(below_a_file.to_str().unwrap(), cfg!(windows)).unwrap_err(),
            "There is no file at this path."
        );
    }
}

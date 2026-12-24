//! Opening and closing the main window.
//!
//! The hidden Quick Capture window always exists, so Tauri never sees the last window close.
//! Without the rules here, the program would go on without a window after the main one is closed.
use tauri::{AppHandle, Manager, RunEvent, Runtime, WindowEvent};

pub const LABEL: &str = "main";

/// On macOS a program stays in the Dock when its window is closed, and Quit ends it.
const STAYS_WITHOUT_WINDOW: bool = cfg!(target_os = "macos");

/// Shows the main window in front, also when it is hidden or minimized.
pub fn open<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(LABEL) {
        window.show()?;
        window.unminimize()?;
        window.set_focus()?;
    }
    Ok(())
}

pub fn hide<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    app.get_webview_window(LABEL)
        .map_or(Ok(()), |window| window.hide())
}

pub fn on_event<R: Runtime>(app: &AppHandle<R>, event: &RunEvent) {
    match event {
        RunEvent::WindowEvent { label, event, .. } if label == LABEL => match event {
            WindowEvent::CloseRequested { api, .. } if STAYS_WITHOUT_WINDOW => {
                api.prevent_close();
                hide(app).ok();
            }
            // The programs that BeadSpec+ started are ended on `RunEvent::Exit`.
            WindowEvent::Destroyed => app.exit(0),
            _ => {}
        },
        // A click on the Dock icon.
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => {
            open(app).ok();
        }
        _ => {}
    }
}

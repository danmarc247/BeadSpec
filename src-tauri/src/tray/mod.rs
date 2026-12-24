use crate::main_window;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, Runtime,
};

/// Set up the system tray icon with an Open / Quit menu.
///
/// On macOS this appears as a menu-bar extra; on Windows/Linux it is a
/// notification-area (system tray) icon.
///
/// Left-click toggles window visibility, except on Linux, where Tauri reports no clicks; the menu provides "Open BeadSpec+"
/// and "Quit" items.
pub fn setup_tray<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let open_item = MenuItem::with_id(app, "open", "Open BeadSpec+", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open_item, &quit_item])?;

    // Without a picture the entry is empty. macOS colours a template image to suit the menu bar.
    let mut tray = TrayIconBuilder::with_id("main");
    if cfg!(target_os = "macos") {
        tray = tray.icon_templated(tauri::include_image!("icons/tray-template.png"));
    } else if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.tooltip("BeadSpec+")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => {
                main_window::open(app).ok();
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                let shown = app
                    .get_webview_window(main_window::LABEL)
                    .is_some_and(|window| {
                        window.is_visible().unwrap_or(false)
                            && !window.is_minimized().unwrap_or(false)
                    });
                if shown {
                    main_window::hide(app).ok();
                } else {
                    main_window::open(app).ok();
                }
            }
        })
        .build(app)?;
    Ok(())
}

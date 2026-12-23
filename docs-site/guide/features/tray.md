# System Tray

BeadSpec has an icon in the system tray while it runs. On macOS it is in the menu bar, on Windows in the notification area, and on Linux in the tray of the desktop environment.

## Using the icon

- **Click** the icon to hide the main window, or to show it again.
- **Right-click** it for the menu: **Open BeadSpec** shows the main window, and **Quit** closes the app.

[Quick Capture](/guide/features/quick-capture) works while the main window is hidden.

## Troubleshooting

**The tray icon is missing**:
- On macOS, icons can be hidden when the menu bar is full.
- On Linux, the tray needs `libayatana-appindicator3` and a desktop environment that supports it, such as KDE, XFCE, or GNOME with the AppIndicator extension.

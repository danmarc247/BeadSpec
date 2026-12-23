# System Tray

BeadSpec has an icon in the system tray while it runs. On macOS it is in the menu bar, on Windows in the notification area, and on Linux in the tray of the desktop environment.

## Using the icon

| | Windows and macOS | Linux |
|---|---|---|
| Hide the main window, or show it again | Click the icon | Not available from the icon |
| Open the menu | Right-click the icon | Click or right-click, depending on the desktop environment |

In the menu, **Open BeadSpec** shows the main window, also when it is minimized, and **Quit** ends the app.

## Closing the main window

- **Windows and Linux:** BeadSpec ends, with the `bd serve` processes it started. To keep it running, minimize the window, or hide it with a click on the tray icon on Windows.
- **macOS:** the window is hidden and BeadSpec keeps running. A click on the Dock icon, or **Open BeadSpec** in the menu, shows the window again. `⌘Q` ends BeadSpec.

[Quick Capture](/guide/features/quick-capture) works while BeadSpec runs, also when the main window is minimized or hidden.

## Troubleshooting

**The tray icon is missing**:
- On macOS, icons can be hidden when the menu bar is full.
- On Linux, the tray needs `libayatana-appindicator3` and a desktop environment that supports it, such as KDE, XFCE, or GNOME with the AppIndicator extension.

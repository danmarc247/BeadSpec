# Quick Capture

Quick Capture is a small window for creating an issue while another app is in front. It closes after the issue is created.

![Quick Capture window with workspace context chips](../../public/screenshots/quick-capture.webp)

## Global shortcut

| Platform | Default shortcut |
|---|---|
| macOS | `⌘⇧N` |
| Windows / Linux | `Ctrl+Shift+N` |

The shortcut works even when BeadSpec+ is not in the foreground. BeadSpec+ must be running; its window can be minimized or hidden. On Windows and Linux, closing the main window ends BeadSpec+, and the shortcut stops working. See [System Tray](./tray.md#closing-the-main-window).

The shortcut can be changed in **Settings → Quick Capture**.

## What you can capture

Quick Capture asks for a title only. The issue becomes a task with priority P2. The window shows which project it goes to.

Up to three issues with a similar title are shown while you type. A click opens the issue in the main window; your text is kept.

For a description, type, priority, assignee, labels or parent, press `N` in the main window.

## Workspace context chips

Quick Capture shows labels for the current **branch**, **worktree** and **repo** of the open project and adds them to the new issue. A label can be removed before the issue is created. `bd list` and the filter bar can find issues by these labels.

## Submitting

Press `Enter` (or click **Create issue**) to create the issue. The window closes, and the issue appears in the task list after the next update.

Press `Escape` to close the window. Your text is still there when you open it again, and also when saving fails.

## Troubleshooting

**The shortcut doesn't work**:
- Confirm BeadSpec+ is running (check the menu bar / system tray)
- On macOS, go to System Settings → Privacy & Security → Accessibility and confirm BeadSpec+ has permission
- Check for shortcut conflicts with other global shortcut apps (e.g. Raycast, Alfred)
- Try changing the shortcut in **Settings → Quick Capture** if the default conflicts with another app

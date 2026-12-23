# Quick Capture

Quick Capture is a small floating window for creating issues without switching apps. It appears over any window and dismisses itself after you submit.

![Quick Capture window with workspace context chips](/screenshots/quick-capture.webp)

## Global shortcut

| Platform | Default shortcut |
|---|---|
| macOS | `⌘⇧N` |
| Windows / Linux | `Ctrl+Shift+N` |

The shortcut works even when BeadSpec is not in the foreground. BeadSpec must be running (it can be minimized or in the system tray).

The shortcut can be changed in **Settings → Quick Capture**.

## What you can capture

Quick Capture asks for a title only. The issue becomes a task with priority P2. The window shows which project it goes to.

For a description, type, priority, assignee, labels or parent, press `N` in the main window.

## Workspace context chips

If BeadSpec has an active project open, Quick Capture automatically shows label chips for the current **branch**, **worktree**, and **repo** — and applies those labels to the new issue. This means issues created via Quick Capture are automatically tagged with the right context, making them easy to find later with `bd list` or the filter bar. The same `branch:`/`worktree:`/`repo:` label convention is used by the [Ruflo filter chips](/guide/integrations#ruflo) in the full task list.

## Submitting

Press `Enter` (or click **Create issue**) to create the issue. The window dismisses automatically. The issue appears in the task list within a second or two via real-time sync.

Press `Escape` to close the window. Your text is still there when you open it again, and also when saving fails.

## Troubleshooting

**The shortcut doesn't work**:
- Confirm BeadSpec is running (check the menu bar / system tray)
- On macOS, go to System Settings → Privacy & Security → Accessibility and confirm BeadSpec has permission
- Check for shortcut conflicts with other global shortcut apps (e.g. Raycast, Alfred)
- Try changing the shortcut in **Settings → Quick Capture** if the default conflicts with another app

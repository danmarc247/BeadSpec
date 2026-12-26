# Workspace Tabs & Split Panes

Issues and documents open as tabs in the workspace. The workspace can be split into panes to show several of them side by side.

On a phone, the list and the open tab share one screen. Tap **Back to the list** to see the list again. In the 0.7 Web View preview, browser **Back** and **Forward** move between the list and the last open issue in the same project. Switching tabs updates that one history entry.

## Tabs

Clicking an issue opens it as a **preview tab** (italic title). The next issue you open replaces the preview. To keep a tab open, press `Enter` on the focused issue or double-click the tab to **pin** it. Pinned tabs persist until you close them.

**Tab context menu** (right-click a tab):
- Close
- Close others
- Close to the right
- Close all
- Split right
- Split down

## Splitting panes

| Action | Shortcut |
|---|---|
| Split right | `⌘\` / `Ctrl+\` |
| Split down | `⌘⇧\` / `Ctrl+Shift+\` |

You can also split by **dragging a tab** to the left, right, top or bottom edge of a pane. The edge is highlighted, and the new pane opens on that side.

![Two-pane split with pinned and preview tabs visible](../../public/screenshots/workspace-split.webp)

To close a pane, close all its tabs.

## Navigating tabs

| Action | Shortcut |
|---|---|
| Next tab | `Ctrl+Tab` |
| Previous tab | `Ctrl+Shift+Tab` |
| Jump to tab N | `⌘1`–`⌘9` / `Ctrl+1`–`Ctrl+9` |
| Close active tab | `⌘W` / `Ctrl+W` |
| Reopen last closed tab | `⌘⇧T` / `Ctrl+Shift+T` |

## OpenSpec doc tabs

When OpenSpec is switched on, the documents of a change (proposal, specs, design, tasks) open as read-only tabs.

## Persistence

The open tabs and panes are saved in `layout.json` in the app's data folder and restored when you reopen BeadSpec+.

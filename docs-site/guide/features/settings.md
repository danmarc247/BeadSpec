# Settings

Open Settings via **BeadSpec → Settings** (macOS) or **File → Settings** (Windows/Linux), or press `⌘,` / `Ctrl+,`.

![Settings dialog showing Features toggles and Binary Paths](/screenshots/settings.png)

## Features

Toggle optional integrations on or off. Changes take effect immediately.

| Setting | Description |
|---|---|
| OpenSpec integration | Enables the Changes view, OpenSpec doc tabs, and import/validate controls |
| Ruflo integration | Enables the Ruflo memory panel and Ruflo filter chips |

Both are enabled by default. If the corresponding binary is not found, BeadSpec degrades gracefully — see [Integrations](/guide/integrations).

**Issue tracker** is off at first and belongs to the open project — see [Issue Trackers](/guide/features/issue-trackers).

## Setup

**Run the setup** in **Modules & Workspace Mode** goes through your view, project, tools and parts again, one page each. If you left it early, the button says **Finish the setup** and goes on where you stopped. See [The first start](/guide/features/projects#the-first-start).

## Integrations

| Setting | Description |
|---|---|
| Follow MCP context | Lets a coding agent on this computer choose which issue, change or view the window shows. Off by default. See [MCP server](/guide/mcp-server) |

## Agents & Environments

**Coding agents** sets up Claude Code, Codex, OpenCode, Antigravity and Pi, so that they work with your issues and plans. See [Coding agents](/guide/coding-agents).

**Agent environments** has a guide for Herdr, OpenChamber, T3 Code, Paseo, Rex and Paradev. **I use this** is off for each at first. See [Agent environments](/guide/agent-environments).

## Binary Paths

Override the path BeadSpec uses to find each CLI tool. Leave blank to use auto-detection from `PATH`.

| Field | Notes |
|---|---|
| `bd` | Required for all writes. BeadSpec shows a setup dialog if not found. |
| `openspec` | Required for OpenSpec integration features. |
| `ruflo` | Required for Ruflo integration features. |
| `dolt` | Used for recovery diagnostics where applicable. Beads owns its database runtime. **Changing this path requires an app restart.** |

Click inside a field and type the full path (e.g. `/usr/local/bin/bd`).

## Identity

| Setting | Description |
|---|---|
| Actor | Your username — used by the Focus view to show "your" tasks. Default: `me`. |

Set this to match your `bd` username so that **Focus** view filters correctly.

## Quick Capture

| Setting | Description |
|---|---|
| Shortcut | The global keyboard shortcut for the Quick Capture window. Default: `⌘⇧N` / `Ctrl+Shift+N` |

Type a new shortcut in the field and click away (or press `Tab`) to save it. If the shortcut conflicts with another app, a red error message will appear and the old shortcut will remain active.

## Appearance

| Setting | Options | Description |
|---|---|---|
| Theme | Dark (default) / OLED black / Light / Cream / System | OLED black is the dark theme on pure black. Cream is a light theme on a warm, softer background. System switches between Dark and Light with your operating system. |
| Density | Compact / Default / Comfortable | Controls row height and spacing throughout the app |
| Zoom | 0.5x – 2.0x | Scales all UI text and elements |

Zoom can also be changed with `⌘+` / `⌘-` / `⌘0` (macOS) or `Ctrl+` / `Ctrl-` / `Ctrl+0` (Windows/Linux).

## Tooltips

| Setting | Description |
|---|---|
| Show tooltips | Enable or disable hover tooltips on icon buttons throughout the app |
| Hover delay | How long to hover before a tooltip appears: Instant, 250 ms, 500 ms (default), or 1 s |

## Notifications

Messages in the app about finished work. They need Live. See [Notifications](/guide/features/notifications) for details.

| Setting | Description |
|---|---|
| Tell me when work is finished | Show messages and add them to the list under the bell |
| Issues | When someone else or an agent closes an issue |
| Plans and specs | When all tasks of an OpenSpec plan are done, or the plan is closed |

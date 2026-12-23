# Settings

Open Settings with the gear in the top right, or press `⌘,` / `Ctrl+,`. On macOS it is also in the menu **BeadSpec → Settings**, on Windows and Linux in **File → Settings**.

![Settings with the list of pages and the page Your view](/screenshots/settings.webp)

The pages are on the left. **Search** above them finds a setting by its name or by a related word, such as "dark" for the theme, and leads you to it. The command palette finds every setting too. Changes take effect at once; there is nothing to save.

## Your view

Choose what fits your work:

| Choice | What you see |
|---|---|
| For project managers | Plans, progress and decisions, in plain words and without code |
| For developers | Everything, also Git, code flows and what a change can affect |

The choice only sets the switches below and the wording of the help. You can change each part afterwards, and **Use the usual parts again** goes back.

| Part | Description |
|---|---|
| OpenSpec | Plans, their specs and tasks, in the OpenSpec view and in issues |
| Gas City | Teams of coding agents and what they work on |
| Git & PR / Code views | Code flows, code changes, impact, pull request reviews and branch labels |
| Ruflo integration | What coding agents noted down, in Memory and next to an issue |

Switching a part off only hides it. If a program that a part needs is not found, BeadSpec says so where it matters; see [Integrations](/guide/integrations).

**Your name** is the name written in the issues. **Focus** lists what is assigned to it, so use the same name as in `bd`. It is `me` at first.

**Run the setup** goes through your view, project, tools and parts again, one page each. If you left it early, the button says **Finish the setup** and goes on where you stopped. See [The first start](/guide/features/projects#the-first-start).

## Appearance

| Setting | Options | Description |
|---|---|---|
| Theme | Dark (default) / OLED black / Light / Cream / System | OLED black is the dark theme on pure black. Cream is a light theme on a warm, softer background. System switches between Dark and Light with your operating system. |
| Density | Compact / Default / Comfortable | Controls row height and spacing throughout the app |
| Zoom | 0.5x – 2.0x | Scales all UI text and elements |

Zoom can also be changed with `⌘+` / `⌘-` / `⌘0` (macOS) or `Ctrl+` / `Ctrl-` / `Ctrl+0` (Windows/Linux).

### Tooltips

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

## Quick Capture

| Setting | Description |
|---|---|
| Shortcut | The global keyboard shortcut for the Quick Capture window. Default: `⌘⇧N` / `Ctrl+Shift+N` |

Type a new shortcut in the field and click away (or press `Tab`) to save it. If the shortcut conflicts with another app, a red error message will appear and the old shortcut will remain active.

## Tools & Updates

Shows which programs are installed where your project lives, with their versions. It can install and update them; you see the exact command first.

## Task source

**Issue tracker** is off at first and belongs to the open project. See [Issue Trackers](/guide/features/issue-trackers).

## Coding agents

Sets up Claude Code, Codex, OpenCode, Antigravity and Pi, so that they work with your issues and plans. See [Coding agents](/guide/coding-agents).

| Setting | Description |
|---|---|
| Follow MCP context | Lets a coding agent on this computer choose which issue, change or view the window shows. Off at first. See [MCP server](/guide/mcp-server) |

## Agent environments

Has a guide for Herdr, OpenChamber, T3 Code, Paseo, Rex and Paradev. **I use this** is off for each at first. See [Agent environments](/guide/agent-environments).

## Binary Paths

Override the path BeadSpec uses to find each CLI tool. Leave blank to use auto-detection from `PATH`.

| Field | Notes |
|---|---|
| `bd` | Required for all writes. BeadSpec shows a setup dialog if not found. |
| `openspec` | Required for OpenSpec integration features. |
| `ruflo` | Required for Ruflo integration features. |
| `dolt` | Used for recovery diagnostics where applicable. Beads owns its database runtime. **Changing this path requires an app restart.** |

Click inside a field and type the full path (e.g. `/usr/local/bin/bd`).

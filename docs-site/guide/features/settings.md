# Settings

Open Settings with the gear in the top right, or press `⌘,` / `Ctrl+,`.

![Settings with the list of pages and the page Your view](../../public/screenshots/settings.webp)

The pages are on the left. **Search** above them finds a setting by its name or by a related word, such as "dark" for the theme, and leads you to it. The command palette finds every setting too. Changes take effect at once; there is nothing to save.

## Your view

Choose what fits your work:

| Choice | What you see |
|---|---|
| For project managers | Plans, progress and decisions, without code terms |
| For developers | All parts, including Git, code flows and what a change can affect |

The choice only sets the switches below and the wording of the app. You can change each part and each tab afterwards. BeadSpec+ then says that something differs from the usual view, and **Use the usual ones again** goes back.

| Part | Description |
|---|---|
| OpenSpec | Plans, their specs and tasks, in the OpenSpec view and in issues |
| Gas City | Teams of coding agents and what they work on |
| Git & PR / Code views | Code flows, code changes, impact, pull request reviews and branch labels |
| Ruflo integration | What coding agents noted down, in Memory and next to an issue |

Switching a part off only hides it. If a program that a part needs is not found, its tab explains what the program does and how to install it; see [Integrations](../integrations.md).

### Advanced mode

**Advanced mode** is off by default so the sidebar and Settings stay focused on everyday work. Turning it on shows:

- **Sidebar & top bar:** Health, Activity, Memory, Code flows, Past sessions, and the Dolt sync indicator.
- **Settings pages:** Integrations, Environments, Remote, and Binary Paths.
- **Power-user panels:** Spec coverage (`REQ-XXX-NNN` traceability), task context packs (`~8k`), community OpenSpec schemas, and session-start hooks.

Nothing is deleted when Advanced mode is off, and hidden views and settings still open from the command palette (`Ctrl+K` / `⌘K`) or direct links.

### Tabs

Every tab has a switch of its own:

| Tabs | Where the switch is |
|---|---|
| OpenSpec, Gas City, Code flows, Memory; **Code changes** and **Impact** in issues | Below the part they belong to |
| Needs you, All, Focus, Ready, Progress, Health, Activity, your issue tracker, and Past sessions | **Tabs for the work** |
| **Dependencies** and **Activity** in an issue | **Tabs in an issue** |
| The tabs of Health | **Tabs in Health** |

You can also hide a tab where it is: right-click it, or focus it and press `Shift+F10` or the menu key, and choose **Hide this tab**. The message offers **Undo**. The button at the end of the navigation opens the switches.

- At least one tab stays in the navigation, one in Health, and **Details** in an issue.
- If the hidden tab was open, an issue goes to **Details**. Elsewhere the next tab opens, or the one before it if it was the last.
- The command palette still opens hidden views and hidden tabs of Health, and links do too. They then say that they are hidden, and **Show it again** switches them on. A hidden tab of an issue is shown again here, in the settings.
- Hiding **Needs you** stops nothing. The bell at the top shows how many items wait, and its list opens them.
- The choice applies to all projects and is kept after a restart.

**Your name** is the name written in the issues. **Focus** lists what is assigned to it, so use the same name as in `bd`. It is `me` at first.

**Run the setup** goes through your view, project, tools and parts again, one page each. If you left it early, the button says **Finish the setup** and goes on where you stopped. See [The first start](./projects.md#the-first-start).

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

Messages in the app about finished work. They need Live. See [Notifications](./notifications.md) for details.

| Setting | Description |
|---|---|
| Tell me when work is finished | Show messages and add them to the list under the bell |
| Issues | When someone else or an agent closes an issue |
| Plans and specs | When all tasks of an OpenSpec plan are done, or the plan is closed |

## Quick Capture

| Setting | Description |
|---|---|
| Shortcut | The global keyboard shortcut for the Quick Capture window. Default: `⌘⇧N` / `Ctrl+Shift+N` |

Type a new shortcut in the field and click away (or press `Tab`) to save it. If the shortcut conflicts with another app, an error is shown and the old shortcut stays active.

## Tools & Updates

Shows which programs are installed where the open project lives, with their versions, and new versions of BeadSpec+. Tools can be installed and updated here. Each command is shown first and has to be confirmed. See [Tools & Updates](./tools-and-updates.md).

| Setting | Description |
|---|---|
| Check for new versions automatically | Requests the newest versions at most once a day for each installed tool. Off at first |

## Integrations

Per-project integration switches (**OpenSpec**, **Gas City**, **Git & PR / Code views**, **GitNexus**, **Ruflo**, **Issue tracker**, **Past sessions**) and a curated **Extensions** catalogue so you can enable only what a repository uses.

## Task source

**Issue tracker** is off at first and belongs to the open project. See [Issue Trackers](./issue-trackers.md).

## Coding agents

Sets up Claude Code, Codex, OpenCode, Antigravity and Pi, so that they work with your issues and plans. See [Coding agents](../coding-agents.md).

| Setting | Description |
|---|---|
| Follow MCP context | Lets a coding agent on this computer choose which issue, change or view the window shows. Off at first. See [MCP server](../mcp-server.md) |
| Search past sessions | Searches earlier sessions of coding agents with CASS. Off at first, and a guide explains its licence before it is switched on. See [Past Sessions](./past-sessions.md) |
| Read local coding-agent token logs | Opt-in local-only scanner for token and model counters in `~/.claude`, `~/.codex`, and OpenCode. Never reads prompt text. Off at first. See [Cost Analysis](./cost-analysis.md) |

## Agent environments

Has a guide for Herdr, OpenChamber, T3 Code, Paseo, Rex, Paradev and Orca. **I use this** is off for each at first. See [Agent environments](../agent-environments.md).

## Environments & Web View

Shows unified environments (Local, WSL distributions, SSH hosts from `~/.ssh/config` and saved hosts, and Demo) with health checks, plus the opt-in loopback **Web View companion & headless server** and multi-project observer list. See [Web View & CLI Server](./web-companion.md).

## Editor

The program that **Open in editor** uses. See [Open a file in your editor](./code-changes.md#open-a-file-in-your-editor).

| Setting | Description |
|---|---|
| Open files in | One of the editors on this computer, or **Another program** with its path and arguments. None is chosen at first |

## Binary Paths

The path of each command-line tool. An empty field means that the tool is looked up on the `PATH`. If a path does not lead to a program, the reason is shown under the field. On Windows the path has to end in `.exe`, `.cmd`, `.bat` or `.com`.

| Field | Notes |
|---|---|
| `bd` | Required for Beads projects. |
| `openspec` | Required for OpenSpec integration features. |
| `ruflo` | Required for Ruflo integration features. |

Enter the full path, for example `/usr/local/bin/bd`.

## Credits

Lists BeadSpec+ authors, bundled npm and Rust dependencies, integrated external tools, and their licences (`THIRD-PARTY-NOTICES`). Loaded on demand so it adds nothing to startup time.

# Quick Start

This guide gets you from zero to a running BeadSpec session in under five minutes.

## Prerequisites

- `bd` installed and on your `PATH` (see [Installation](/guide/installation))
- BeadSpec installed

::: tip Recommended companions
BeadSpec is fully usable with just `bd`. We recommend also installing **OpenSpec** if you work with structured feature specs — it unlocks the Changes view and proposal browser. **Ruflo** is optional and adds cross-session agent memory features. Both can be enabled or disabled at any time in **Settings → Your view**.

See [Optional Integrations](/guide/integrations) for installation pointers.
:::

## 1. Create or open a Beads project

If you don't have a Beads project yet, BeadSpec can start one for you in any folder; see [A folder without Beads](/guide/features/projects#a-folder-without-beads). Or create one in a terminal:

```bash
mkdir my-project && cd my-project
bd init
```

This creates a `.beads/` directory with a Dolt database inside.

If you have an existing project, just navigate to its directory.

## 2. Launch BeadSpec

Open BeadSpec from your Applications folder, Launchpad, or Start Menu. The first time, a [short setup](/guide/features/projects#the-first-start) asks how you work and which project to open: choose one that was found, or the folder that contains `.beads/`. You can skip it.

## 3. Explore your issues

The **task list** shows all issues from your Beads project, grouped by status by default. Use the filter bar at the top to narrow down by assignee, label, priority, or any custom field.

## 4. Create your first issue

**From the task list**: press `N` (when no input is focused) to open a new issue dialog.

**Quick Capture** (fastest): use the global keyboard shortcut to open a floating capture window without switching apps:
- macOS: `⌘⇧N`
- Windows/Linux: `Ctrl+Shift+N`

*(The shortcut can be changed in **Settings → Quick Capture**.)*

## 5. Open the dependency graph

Click the **Dependencies** tab in issue detail to see what the issue needs first and what waits for it.

## 6. Switch projects

Open the project menu at the top left. **Add project** opens a folder on this computer, in WSL, or on another computer over SSH; see [Projects and Environments](/guide/features/projects).

## What's next?

- [Keyboard shortcuts](/guide/keyboard-shortcuts) — learn the full shortcut list
- [Views](/guide/features/views) — understand All, Focus, Ready, Health, and Changes views
- [Workspace Tabs](/guide/features/workspace-tabs) — multi-tab and split-pane layout
- [Optional Integrations](/guide/integrations) — OpenSpec and Ruflo
- [Coding agents](/guide/coding-agents) — let your coding agents use BeadSpec
- [Relationship with bd](/guide/relationship-with-bd) — understand what BeadSpec does vs what `bd` does

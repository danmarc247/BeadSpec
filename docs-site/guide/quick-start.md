# Quick Start

This guide opens a project in BeadSpec and creates a first issue.

## Prerequisites

- `bd` installed and on your `PATH` (see [Installation](/guide/installation))
- BeadSpec installed

::: tip Optional tools
BeadSpec needs only `bd`. **OpenSpec** adds written plans with requirements and tasks. **Ruflo** adds the notes that coding agents save. Both can be switched on or off in **Settings → Your view**. See [Optional Integrations](/guide/integrations).
:::

## 1. Create or open a Beads project

BeadSpec can set up Beads in any folder; see [A folder without Beads](/guide/features/projects#a-folder-without-beads). You can also do it in a terminal:

```bash
mkdir my-project && cd my-project
bd init
```

This creates a `.beads/` directory with a Dolt database inside.

## 2. Launch BeadSpec

The first time, a [short setup](/guide/features/projects#the-first-start) asks how you work and which project to open. Choose a project that was found, or the folder that contains `.beads/`. The setup can be skipped.

## 3. View your issues

The **task list** in the view **All** shows the issues of the project. Use the search and the filters above it to narrow it down by status, assignee, priority or label.

## 4. Create your first issue

**In the main window**: press `N` while no input is focused, or click **+** next to the search.

**With Quick Capture**: a global shortcut opens a small window, also while another app is in front:
- macOS: `⌘⇧N`
- Windows/Linux: `Ctrl+Shift+N`

The shortcut can be changed in **Settings → Quick Capture**.

## 5. Open the dependency graph

Open an issue and choose the **Dependencies** tab. It shows what the issue needs first and what waits for it.

## 6. Switch projects

Open the project menu at the top left. **Add project** opens a folder on this computer, in WSL, or on another computer over SSH; see [Projects and Environments](/guide/features/projects).

## Further reading

- [Keyboard shortcuts](/guide/keyboard-shortcuts)
- [Views](/guide/features/views)
- [Workspace Tabs](/guide/features/workspace-tabs)
- [Optional Integrations](/guide/integrations): OpenSpec, Ruflo, issue trackers and coding agents
- [Coding agents](/guide/coding-agents): let your coding agents use BeadSpec
- [Relationship with bd](/guide/relationship-with-bd): what BeadSpec does and what `bd` does

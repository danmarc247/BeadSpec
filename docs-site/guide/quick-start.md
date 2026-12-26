# Quick Start

This guide gets you from opening BeadSpec+ to tracking your first real project — or exploring safely in the bundled **Harbor** sample project first.

## Prerequisites

- BeadSpec+ installed or built from source (see [Installation & Build from Source](./installation.md))
- `bd` installed and on your `PATH` when working on your own repositories (not needed to try the bundled Harbor sample project)

::: tip Want to look around first?
You can explore the [browser simulation](../demo.md) without installing anything, or open the bundled **Harbor** sample project inside BeadSpec+ without touching your own repositories.
:::

::: tip Optional tools
BeadSpec+ needs only `bd`. **OpenSpec**, **Gas City**, **GitNexus**, **Ruflo**, and **Issue Trackers** are all optional and can be toggled in **Settings → Your view** or **Settings → Integrations**. See [Optional Integrations](./integrations.md).
:::

## 1. Create or open a Beads project

BeadSpec+ can set up Beads in any folder; see [A folder without Beads](./features/projects.md#a-folder-without-beads). You can also do it in a terminal:

```bash
mkdir my-project && cd my-project
bd init
```

This creates a `.beads/` directory with a Dolt database inside.

## 2. Launch BeadSpec+

The first time, a [short setup](./features/projects.md#the-first-start) asks how you work and which project to open. Choose a project that was found, or the folder that contains `.beads/`. The setup can be skipped.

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

Open the project menu at the top left. **Add project** opens a folder on this computer, in WSL, or on another computer over SSH; see [Projects and Environments](./features/projects.md).

## Further reading

- [Keyboard shortcuts](./keyboard-shortcuts.md)
- [Views](./features/views.md)
- [Workspace Tabs](./features/workspace-tabs.md)
- [Optional Integrations](./integrations.md): OpenSpec, Ruflo, issue trackers and coding agents
- [Coding agents](./coding-agents.md): let your coding agents use BeadSpec+
- [Relationship with bd](./relationship-with-bd.md): what BeadSpec+ does and what `bd` does

# Optional Integrations

BeadSpec+ needs only `bd`. **OpenSpec**, **Ruflo**, **Gas City** and **GitNexus** add features when they are installed and set up. Issue trackers, coding agents and agent environments are described at the end of this page.

They are switched on at first, and BeadSpec+ looks for their programs automatically. If a program is missing, the rest of the app works as usual.

## The setup page of a tool

A tab whose tool is not installed, or not set up in the project, shows how to add it. The page has the same parts for every tool:

1. What the tool is, whether it is optional, and what it is useful for.
2. The steps, with those already done ticked. The commands fit the place of the project: this computer, WSL or an SSH host.
3. What the tool changes on the computer and in the project.
4. Links to its introduction, the help and its own documentation.

BeadSpec+ can install Beads, OpenSpec, Gas City, GitNexus and Ruflo from this page, with the same commands as [Tools & Updates](./features/tools-and-updates.md). It can also set up Beads and OpenSpec, and index the project. You see each command before it runs. The setup of Gas City needs a terminal. After a step in a terminal, choose **Look again**.

If you do not want to use a tool, **Hide this tab** at the end of the page removes its tab from the navigation. See [Hiding tabs](./features/settings.md#tabs).

Ruflo is local and WSL only; in SSH projects its setup page explains why it is unavailable. **GitNexus** works locally, in WSL, and over SSH (when `gitnexus` is installed on the remote host). **Gas City** runs on macOS, Linux, and inside **WSL** (on Windows, open a project inside WSL to discover and manage its cities; live local supervisor controls remain local-only).

## Enabling and disabling

The switches are in **Settings → Your view** and take effect at once:

- **OpenSpec**: the OpenSpec view, its documents in tabs, the import of tasks into Beads, and the OpenSpec section in issues.
- **Ruflo integration**: the Memory view, the tabs Sessions and Reviews in Health, Ruflo notes in issues, and the Ruflo filters in the task list.

## Binary paths

If a program is not on your `PATH`, enter its full path in **Settings → Binary Paths**. An empty field means that the program is looked up on the `PATH`. The paths apply to this computer only: inside WSL and on an SSH host, the program has to be on the `PATH` there. One exception: for a project inside WSL, a Linux path to GitNexus is used there.

## OpenSpec

[OpenSpec](https://github.com/Fission-AI/OpenSpec) keeps written plans for changes, with requirements and tasks. BeadSpec+ adds:

- **OpenSpec view**: the open and archived changes in `openspec/changes/`, and the main specs. See [OpenSpec Browser](./features/openspec-browser.md).
- **Document tabs**: the proposal, design, tasks and specs of a change open as read-only tabs in the workspace.
- **Import to Beads**: creates issues from the `tasks.md` of a change, after a preview. Each one gets the label `openspec:<change-id>`, which is used to count progress. Add the same label to related issues that you create yourself.
- **Checks**: runs `openspec validate` and shows the result.

Changes can be read without the `openspec` program. It is needed to validate, create and archive them.

## GitNexus

[GitNexus](https://www.npmjs.com/package/gitnexus) builds a local call-graph index of a Git repository. BeadSpec+ adds:

- **Code flows**: step-by-step execution paths and symbol pages.
- **Impact**: upstream callers, downstream calls, affected flows, and risk levels in the **Impact** tab of an issue.
- **Code links**: changed symbols above diffs in **Code changes** and symbol popovers in issue descriptions.

GitNexus is licensed for noncommercial use only and works locally, in WSL, and over SSH when installed on the target host. See [GitNexus](./features/gitnexus.md).

## Ruflo

[Ruflo (`ruvnet/ruflo`, formerly Claude Flow)](https://github.com/ruvnet/ruflo) is an optional command-line tool that stores notes of coding agents. Other tools share the name “Ruflo” and are unrelated; out of the box BeadSpec+ uses `ruvnet/ruflo` (or `claude-flow`), and **Settings → Binary Paths → ruflo** also accepts any compatible shared memory CLI or adapter script. Ruflo is independent of Gas City — neither tool requires the other. BeadSpec+ adds:

- **Memory**: the notes that Ruflo keeps in the current project, in the [Memory view](./features/ruflo-memory.md) and in issues.
- **Ruflo filters**: filters for labels whose name contains `ruflo`.

If the `ruflo` program is not found, Memory shows [how to install it](#the-setup-page-of-a-tool), and the notes and filters are hidden. In the view for project managers, Memory is then not listed.

## Issue trackers

BeadSpec+ maps Linear, Jira, GitHub, and GitLab issues to your beads. It reads by default and never modifies either side without confirmation; when you click **Sync…**, it previews the exact `bd` `--dry-run` plan before running Pull, Push, or Two-way sync. Off at first. See [Issue Trackers](./features/issue-trackers.md).

## Past sessions

BeadSpec+ can search the earlier sessions of coding agents with CASS, a separate program with a restricted licence. It is off at first, and BeadSpec+ does not install CASS. See [Past Sessions](./features/past-sessions.md).

## Coding agents

BeadSpec+ comes with an [MCP server](./mcp-server.md) through which coding agents can work with the same issues and changes. It can set up Claude Code, Codex, OpenCode, Antigravity and Pi: see [Coding agents](./coding-agents.md).

## Agent environments

Herdr, OpenChamber, T3 Code, Paseo, Rex, Paradev and Orca run coding agents. BeadSpec+ explains what works with each, and can open your work in some of them. This is off at first. See [Agent environments](./agent-environments.md).

## When a program is missing

| Program | Effect |
|---|---|
| `openspec` | Changes can be read. Validating, creating and archiving them fails with a message. Without a folder `openspec` in the project, the view shows its setup page |
| `ruflo` | Memory and **Health → Sessions** show the setup page. The Ruflo parts of issues are hidden |
| `gc` | Gas City shows the setup page |
| `gitnexus` | Code flows and the Impact tab show the setup page |
| `bd` | A Beads project cannot be opened. BeadSpec+ shows the reason and a button to **Settings → Tools & Updates** |

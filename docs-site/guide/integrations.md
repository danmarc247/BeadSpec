# Optional Integrations

BeadSpec needs only `bd`. **OpenSpec** and **Ruflo** add features when their command-line tools are installed. Issue trackers, coding agents and agent environments are described at the end of this page.

OpenSpec and Ruflo are switched on at first, and BeadSpec looks for their programs automatically. If a program is missing, the rest of the app works as usual.

## Enabling and disabling

The switches are in **Settings → Your view** and take effect at once:

- **OpenSpec**: the OpenSpec view, its documents in tabs, the import of tasks into Beads, and the OpenSpec section in issues.
- **Ruflo integration**: the Memory view, Ruflo notes in issues, and the Ruflo filters in the task list.

## Binary paths

If a program is not on your `PATH`, enter its full path in **Settings → Binary Paths**. An empty field means that the program is looked up on the `PATH`. A new path for `dolt` takes effect after BeadSpec is restarted.

## OpenSpec

[OpenSpec](https://github.com/Fission-AI/OpenSpec) keeps written plans for changes, with requirements and tasks. BeadSpec adds:

- **OpenSpec view**: the open and archived changes in `openspec/changes/`, and the main specs. See [OpenSpec Browser](/guide/features/openspec-browser).
- **Document tabs**: the proposal, design, tasks and specs of a change open as read-only tabs in the workspace.
- **Import to Beads**: creates issues from the `tasks.md` of a change. Each one gets the label `openspec:<change-id>`, which is used to count progress. Add the same label to related issues that you create yourself.
- **Checks**: runs `openspec validate` and shows the result.

Changes can be read without the `openspec` program. It is needed to validate, create and archive them.

## Ruflo

[Ruflo](https://github.com/ruvnet/ruflo) is a command-line tool that stores notes of coding agents. BeadSpec adds:

- **Memory**: the notes that Ruflo keeps in the current project, in the [Memory view](/guide/features/ruflo-memory) and in issues.
- **Ruflo filters**: filters for labels whose name contains `ruflo`.

If the `ruflo` program is not found, these parts are hidden and no error is shown.

## Issue trackers

BeadSpec can show the Linear, Jira, GitHub or GitLab issues that belong to your beads. It only reads them, and it is off at first. See [Issue Trackers](/guide/features/issue-trackers).

## Coding agents

BeadSpec comes with an [MCP server](/guide/mcp-server) through which coding agents can work with the same issues and changes. It can set up Claude Code, Codex, OpenCode, Antigravity and Pi: see [Coding agents](/guide/coding-agents).

## Agent environments

Herdr, OpenChamber, T3 Code, Paseo, Rex and Paradev run coding agents. BeadSpec explains what works with each, and can open your work in some of them. This is off at first. See [Agent environments](/guide/agent-environments).

## When a program is missing

| Program | Effect |
|---|---|
| `openspec` | Changes can be read. Validating, creating and archiving them fails with a message |
| `ruflo` | The Memory view and the Ruflo parts of issues are hidden |
| `bd` | A Beads project cannot be opened. BeadSpec shows the reason and a button to **Settings → Tools & Updates** |

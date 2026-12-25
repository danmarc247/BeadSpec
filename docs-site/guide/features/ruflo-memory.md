# Ruflo Memory

> **Optional and independent of Gas City.** Requires the `ruflo` CLI from [ruvnet/ruflo](https://github.com/ruvnet/ruflo) (formerly Claude Flow) and **Settings → Your view → Ruflo integration** enabled. Gas City does not use or depend on Ruflo. If Ruflo is not installed, Memory shows [how to install it](../integrations.md#the-setup-page-of-a-tool), and the notes in issues are hidden.

> **Which Ruflo?** Other tools share the name “Ruflo”. Out of the box, BeadSpec+ uses **[ruvnet/ruflo](https://github.com/ruvnet/ruflo)** (formerly Claude Flow, npm package `ruflo`, or its earlier `claude-flow` CLI). You can also connect another shared memory provider via a compatible CLI or adapter script in **Settings → Binary Paths → ruflo** (see below).

Agents can save notes with [Ruflo (`ruvnet/ruflo`)](https://github.com/ruvnet/ruflo) or another compatible shared memory CLI. Ruflo keeps them per project, in the folder `.swarm`. BeadSpec+ shows the notes of the project you have open.

## The Memory view

The list shows the notes of each issue and each plan under its title, with the kind of note, the project, the branch and the date. Search and filter it by kind, by what a note is about, by date or by branch. Select a note to read its text. From there you can open its issue or delete the note. The key that Ruflo uses is under **Technical details**, and the search finds it too.

Select **+** to store a note yourself. Separate the parts of its key with commas, for example `type:decision,issue:harbor-1`. Ruflo refuses some characters in a key, such as `|`. BeadSpec+ still reads older notes that have it.

**Home folder** shows the notes that BeadSpec+ 0.3 and older kept in your home folder. New notes always go to the project.

## Notes in task detail

- **Related memories** searches the project's notes for the title and labels of the task, and shows the start of each note. Select one to read all of it.
- **Trajectory** lists what agents noted about their work on this task.
- **Reviews** and the **Validation history** of an OpenSpec change come from Ruflo notes too.

## Which Ruflo is used

| Project | Ruflo |
|---|---|
| On this computer | The `ruflo` (or `claude-flow`) binary on your `PATH`, or any compatible CLI/adapter set in **Settings → Binary Paths → ruflo** |
| Inside WSL | The `ruflo` binary in that WSL distribution, or a Linux path (starting with `/`) set in **Settings → Binary Paths → ruflo** |
| Over SSH | Not available |

BeadSpec+ never starts Ruflo's background daemon. While the Activity view is open, it looks for new events in Ruflo notes every 30 seconds.

## Using another shared memory provider

Any shared memory backend (such as Mem0, OpenMemory, Engram, SQLite, or a custom team store) can be used with BeadSpec+'s Memory view by pointing **Settings → Binary Paths → ruflo** to a compatible CLI or wrapper script that implements these subcommands and prints JSON to stdout:

- `<bin> --version` — prints any version line and exits `0`.
- `<bin> memory list --format=json --limit=<N>` (and optional `--embeddings`) — returns an array (or `{ "entries": [...] }`) of `{ "key", "namespace", "updatedAt", "content" }`.
- `<bin> memory retrieve --key=<key> --namespace=<ns> --format=json` — returns `{ "content": "..." }` (`value` or `body` are also accepted).
- `<bin> memory search --query=<query> --format=json` — returns an array (or `{ "results": [...] }`) of `{ "key", "namespace", "preview" }`.
- `<bin> memory store --key=<key> --value=<value>` — stores the note and exits `0`.
- `<bin> memory delete --key=<key> --namespace=<ns>` — removes the note and exits `0`.

## Ruflo filter chips

When Ruflo is enabled, the filters of the task list include labels whose name contains `ruflo`.

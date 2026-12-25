# Relationship with bd

BeadSpec+ is a graphical interface for Beads. It does not replace the `bd` command, which has to be installed. Both use the same `.beads/` database.

## Architecture

Beads 1.3 or newer is required. For supported projects, BeadSpec+ starts its own `bd serve` on a free local port. For projects with an embedded database it runs `bd` commands. It does not start a Dolt server for them.

**Reads and supported writes** use the Beads HTTP API. `bd` commands are used for operations that the API does not support, for projects with relevant hooks, and for projects whose policies export, push or back up after a change. The default auto-commit policy of the server allows HTTP writes. With the direct-server policies `off` or `batch`, writes go through `bd`.

**Live updates** use the Beads journal, which is optional. **Health → Checks** shows the connection and the state of the journal. **Turn on live updates** enables it for the project. This changes the journal configuration of the project and restarts its Beads connection. BeadSpec+ never enables the journal automatically.

Journal events refresh the affected views. All data is also refreshed every 30 seconds, when the window gets the focus, and on a manual refresh. This includes changes made by a pull, a merge or direct database operations. For embedded projects, the journal is read with a `bd` command every two seconds.

**Activity history** is kept per project for up to seven days or 5,000 events. Events from before live updates were enabled can be missing. The timeline of an issue uses the Beads history and comments. The activity feed is not a complete export of the database history.

For snapshot caching, virtualization, limits, and safe database compaction (`bd gc --skip-decay`), see [Large Projects](./large-projects.md).

## Dolt sync indicator

When a Beads project has a configured Dolt remote, a quiet **Dolt** pill appears in the top bar. It summarizes sync status and lets you run confirmed **Pull** (`bd dolt pull`) or **Push** (`bd dolt push`) operations directly (disabled in view-only mode). Projects without a Dolt remote hide the pill completely.

## Projects on a shared server

A project that was joined to a `bd serve` with `bd connect` opens like any other project. BeadSpec+ does not talk to that server itself. It runs `bd`, which uses the address and the token that Beads has for the project. BeadSpec+ does not store the token.

Beads offers less for these projects:
- Changes by others show up within about 30 seconds. There are no live updates.
- The timeline of an issue has its comments and the dates on which it was created and closed.
- The checks for complete descriptions, forgotten issues and finished issues only work on the computer of the server.

If the project does not open because of the token, see [Troubleshooting](./troubleshooting.md#the-shared-beads-server-does-not-accept-the-token).

## Feature comparison

| Task | Terminal (`bd`) | BeadSpec+ |
|---|---|---|
| Create an issue | `bd create --title="..."` | Press `N` or use Quick Capture |
| Edit an issue | `bd update <id> --title="..."` | Click the field |
| Close an issue | `bd close <id>` | Click the status, then **Closed** |
| View issues | `bd list` | Task list with filters |
| Filter by status | `bd list --status=open` | Filter bar |
| Dependencies | `bd dep list <id>` | **Dependencies** tab, as a graph or a list |
| Health checks | `bd doctor`, `bd preflight`, etc. | **Health → Checks** |
| Formulas | `bd formula list`, `bd cook`, `bd mol pour` | **Health → Formulas** |
| Questions for a person | `bd human list/respond/dismiss` | [Needs you](./features/needs-you.md) |
| OpenSpec changes | No (`openspec list`) | OpenSpec view (optional) |
| Capture from another app | No | Quick Capture window |
| Scripting and CI | Yes | No |
| Hooks | Yes | Run by `bd` |
| Branch operations | `bd dolt branch` | No |
| Dolt pull and push | `bd dolt pull`, `bd dolt push` | Confirmed **Dolt** indicator in the top bar (when a Dolt remote is configured) |

## When to use which

Use `bd` in the terminal for:
- Scripts and automation
- CI pipelines
- Branch operations: push, pull and merge
- Bulk operations with shell pipes

Use BeadSpec+ for:
- Viewing issues and their dependencies
- Running the health checks and reading the results
- Capturing an issue while another app is in front
- Reviewing an OpenSpec change together with its issues

Changes made with `bd` appear in BeadSpec+ when the journal reports them, or with the next refresh.

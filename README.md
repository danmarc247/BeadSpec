# BeadSpec

> A native desktop GUI for the [Beads](https://github.com/gastownhall/beads) issue tracker — visualize dependencies, manage issues, and browse OpenSpec changes, on your computer or over SSH.

[![CI](https://github.com/danmarc247/BeadSpec/actions/workflows/ci.yml/badge.svg)](https://github.com/danmarc247/BeadSpec/actions/workflows/ci.yml)
[![Version](https://img.shields.io/badge/version-0.3.0-blue)](CHANGELOG.md)
[![License](https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue)](#license)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey)](#install)
[![Built with Tauri](https://img.shields.io/badge/built%20with-Tauri%202-24C8DB)](https://tauri.app/)

![BeadSpec feature tour](docs-site/public/screenshots/demo.webp)

---

**Version 0.3.0** adds a Gas City view, a Progress view, OpenSpec review, Live Mode and projects inside WSL, and is much faster with large projects. [See what changed](CHANGELOG.md).

**Contents:** [What's new](#whats-new-in-020) · [Why BeadSpec?](#why-beadspec) · [Features](#features) · [Install](#install) · [Quick start](#quick-start) · [SSH projects](#open-a-remote-project-over-ssh) · [Building from source](#building-from-source) · [Contributing](#contributing)

---

## What's new in 0.2.0

Released 2026-12-21. Everything below is new since [v0.1.4](https://github.com/boardthatpowder/BeadSpec/releases/tag/v0.1.4) (May 2026).

This repository is a fork of [boardthatpowder/BeadSpec](https://github.com/boardthatpowder/BeadSpec). Version 0.2.0 has two parts: [work done in this fork](#new-in-this-fork), and [upstream work](#included-from-upstream) that was finished after v0.1.4.

### At a glance

| Area | 0.1.4 | 0.2.0 |
|---|---|---|
| Where a project can live | This computer | This computer, or any host you can reach over SSH |
| Gas City | No dedicated support | Open Beads-backed rigs, and find a remote city's rigs from the app |
| How issues are read | SQL queries against the Dolt database | Beads HTTP API, or native `bd` commands |
| Oldest supported Beads | Earlier versions | **1.3**, or **1.4.1** for Gas City and HTTP attachments |
| OpenSpec validation and import | Needed Ruflo | Uses the `openspec` and `bd` CLIs directly |
| Theme | Dark | Light, dark, or follow the system |
| Workflow views | Issues, health, OpenSpec | Also activity, epics, memory, sessions and reviews |

### New in this fork

#### Work on remote projects over SSH

Choose **SSH** in **Add project** to open a checkout on another machine, or paste an address such as `ssh://my-host/srv/project`. You don't need a local clone, a mounted folder or a tunnel.

- **Issues:** reads and edits run `bd` on the remote host, against the remote ledger.
- **OpenSpec:** browse active and archived changes, validate them with the remote `openspec`, and import their tasks into the remote ledger. Files are read-only in the app.
- **Security:** BeadSpec uses your own OpenSSH client, keys and config. It refuses hosts you haven't already trusted and never prompts for a password. Agent, port and X11 forwarding are turned off for its connections.
- **Failures:** if SSH rejects the host or your key, the app shows the error and your previous project stays available.

See [Open a remote project over SSH](#open-a-remote-project-over-ssh) for setup.

#### Gas City support

- Open a rig that stores its issues in Beads, including rigs attached to a Beads HTTP server with `bd connect`. Version 0.1.4 didn't support these.
- For a remote city, enter its directory in **Add project** to list its rigs and pick one.
- Use the `gc` CLI to manage the city and its agents. BeadSpec doesn't do that.

#### Current Beads and OpenSpec tools

Checked against Gas City 1.5.3, Beads 1.4.1 and OpenSpec 2.4.2.

- **Validation without Ruflo:** the app runs `openspec validate` itself and shows the errors OpenSpec reports.
- **Safer task import:** import creates one epic per change, with its unchecked numbered tasks as children. If an import is interrupted, run it again: it reuses the epic and adds only what's missing.
- **Deeper task numbers:** tasks numbered like `1.2.3` are now recognized, as well as `1.2`.
- **Clearer blocked-issue errors:** if an issue can't be closed because others block it, the error names them.

#### For contributors

- Git worktrees share the Beads workspace through Beads' own discovery. The old symlink setup is gone.
- The repository includes the current project-scoped OpenSpec skills, replacing the older skills and `/opsx` commands.
- A **macOS test build** workflow produces an Apple Silicon installer on demand and checks its architecture, signature and disk image.
- The Rust code passes strict Clippy again.

### Included from upstream

This work is by the upstream author, Dean Hart. It was finished after v0.1.4.

#### A new data layer

- BeadSpec no longer depends on the layout of the Beads database. It starts a private `bd serve` on your computer for supported projects and uses `bd` commands for embedded ones.
- **Optional live updates:** turn on the Beads journal per project in **Health** to see changes sooner, including comments, labels and dependencies. Without it, the app refreshes every 30 seconds.
- **Health** shows how the project is connected and why.
- Edits go through `bd` when your project has hooks or policies that need it.

#### New views

| View | What it shows |
|---|---|
| **Activity** | A live, filterable feed of what is happening in the project |
| **Epic dashboard** | Ready work, blockers and progress for an OpenSpec change. Click a change card to open it |
| **Memory** | Ruflo memory by namespace, with search. Requires Ruflo |
| **Processes** | Execution flows from a GitNexus index. Requires GitNexus |
| **Health → Sessions** | Ruflo session snapshots |
| **Health → Reviews** | Captured code reviews, grouped by branch |
| **Health → Worker findings** | Issues filed by background workers |

#### More context on issues and specs

- OpenSpec proposals, designs, tasks and specs open in tabs inside the app, with links between related documents.
- Paused issues have their own badge, counter and banner.
- An issue warns you when it belongs to a different branch or worktree from the one you have open.
- Validation history and a memory trajectory appear alongside each issue.

#### Interface

- Light theme, with System, Light and Dark choices in **Settings**.
- The same status looks the same everywhere. Issue rows have a colored status stripe, and the header shows a clickable progress bar.
- Better keyboard focus, labels for icon-only controls, and status cues that don't rely on color alone.
- Subtle animations that respect your system's reduced-motion setting.

### Before you upgrade

1. **Update Beads.** Run `bd version`. You need 1.3 or newer, or 1.4.1 for Gas City rigs and HTTP attachments.
2. **Install `openspec`** if you use the OpenSpec features. Ruflo no longer handles validation or import.
3. **For SSH projects,** install the same tools on the remote host.

### Known limitations

- **SSH and HTTP-attached projects:** HTTP attachments have no live journal, so changes made elsewhere appear on the next refresh. Use **Refresh changes** to reload remote OpenSpec files.
- **Remote OpenSpec files are read-only**, and closing a remote issue doesn't tick its checkbox in `tasks.md`.
- **macOS builds aren't notarized**, so macOS may block the first launch. See [Install](#install).
- **27 of this repository's own OpenSpec documents** don't pass OpenSpec 2.4.2's strict validation yet. This doesn't affect the app.

The short version of this list is in the [changelog](CHANGELOG.md).

---

## Why BeadSpec?

- **See the whole picture** — dependency graphs, workspace tabs, and views that would take dozens of `bd` commands to reconstruct mentally.
- **Stay in flow** — a global quick-capture shortcut and system tray let you log issues without switching apps.
- **Spec-first** — BeadSpec is the only Beads GUI that surfaces [OpenSpec](https://github.com/Fission-AI/OpenSpec) change proposals alongside your task list. Browse in-flight specs, see which Beads issues were imported from a change, and validate implementation status — without leaving the app. If you use OpenSpec to drive development, BeadSpec closes the loop between "what we agreed to build" and "what's been built."

BeadSpec is a frontend. The `bd` CLI remains the source of truth — BeadSpec uses the local Beads HTTP API for supported reads and writes, with native `bd` commands for embedded projects and operations that need hooks or command-side maintenance. Beads 1.3 or newer is required. For Gas City 1.5.3 rigs and Beads HTTP attachments, use Beads 1.4.1. OpenSpec validation uses the installed OpenSpec CLI and was verified with 2.4.2. See the [tool setup and rig workflow](docs/developers/openspec-beads-runbook.md#2-installation).

---

## Features

### Core features

| Feature | Description |
|---|---|
| Task list | Grouped, filtered, virtualized issue list with inline editing and bulk actions |
| Dependency graph | Interactive visual graph or list of what comes before and after an issue |
| Workspace tabs | IDE-style multi-tab split-pane layout |
| Command palette | `⌘K` / `Ctrl+K` — fuzzy search across tasks, views, and actions |
| Health & formulas | Run `bd` diagnostics and pour workflow formulas from the UI |
| Learn | What each tool does, how they work together, and step-by-step introductions to Beads, OpenSpec, Gas City, GitNexus and issue trackers on a made-up project. In two wordings, for project managers and for developers |
| Needs you | One list of everything that waits for a person: questions, decisions, stuck work, and finished work that is still open |
| Quick capture | Global shortcut opens a floating issue-creation window |
| System tray | Create issues from the menu bar without opening the app |
| Markdown descriptions | Read them rendered, edit the source with a preview. Saving changes only what you typed |
| Real-time sync | Journal updates with a 30-second full refresh, plus focus and manual refresh |
| Multi-project | Switch between Beads repos; each gets its own isolated connection |
| SSH projects | Open a Beads checkout or Gas City rig on a remote host |
| Activity feed | Live, filterable history of project events |
| Themes | Light, dark, or follow the system |
| Keyboard shortcuts | Platform-aware (Cmd on macOS, Ctrl elsewhere) throughout |
| Recovery dialog | Detects and recovers from Dolt server crashes automatically |
| Settings | Binary path overrides, density, zoom, tooltips, notifications |

### Optional integrations

Each requires the corresponding CLI tool. OpenSpec and Ruflo can be toggled in **Settings → Your view**.

| Integration | Adds |
|---|---|
| **OpenSpec** | See below |
| **Ruflo** | Memory browser and search, session snapshots, captured reviews, Ruflo filter chips |
| **GitNexus** | Impact analysis and the Processes view |
| **Coding agents** | An [MCP server](docs-site/guide/mcp-server.md) for projects, issues and changes. It needs no extra tool |

#### OpenSpec integration

When `openspec` is installed, BeadSpec gains a dedicated **OpenSpec tab** and several cross-cutting features:

| Feature | What it does |
|---|---|
| Changes browser | List and filter in-flight OpenSpec change proposals by status and progress |
| Spec doc tabs | Open any artifact (proposal, design, tasks) in a side-by-side tab alongside your issue list |
| Epic dashboard | See ready work, blockers and progress for an imported change |
| Import to Beads | Create Beads issues from an OpenSpec change's task list; safe to run again |
| Validate | Run `openspec validate` against a change and surface pass/fail results in the UI |
| Status overlay | Each Beads issue shows which OpenSpec change it was imported from and the change's current progress |

---

## Install

### Get BeadSpec 0.3.0

Download the installer from the [Releases page](https://github.com/danmarc247/BeadSpec/releases):

| Platform | File |
|---|---|
| macOS (Apple Silicon only) | `.dmg` |
| Windows | `.msi` or `.exe` |
| Linux | `.AppImage`, `.deb`, or `.rpm` |

On an Intel Mac, [build from source](#building-from-source). The [upstream releases](https://github.com/boardthatpowder/BeadSpec/releases) stop at 0.1.4 and don't include the changes described above.

### Install Beads

**Before launching BeadSpec, install `bd` 1.3 or newer** — it provides the database layer (`dolt` is provisioned automatically by `bd` on first run):

| Platform | Command |
|---|---|
| macOS | `brew install beads` |
| Linux | Download from the [Beads releases page](https://github.com/gastownhall/beads/releases) and add to `$PATH` |
| Windows | Download `bd.exe` from the [Beads releases page](https://github.com/gastownhall/beads/releases) and add to `%PATH%` |

> **macOS Gatekeeper note**: these builds aren't notarized by Apple, so macOS may block the first launch. If it does, run `xattr -dr com.apple.quarantine /Applications/BeadSpec.app` and open the app again.

If BeadSpec can't find `bd` on launch, a setup dialog appears where you can specify the path manually.

---

## Quick Start

1. Install `bd` (see above) and initialize a Beads repo:
   ```bash
   mkdir my-project && cd my-project
   bd init
   ```

2. Launch BeadSpec and open the project folder when prompted.

3. Open **Health → Checks** to see read/write transport and live-update status. Choose **Turn on live updates** to opt this project into journaling; BeadSpec does not change journal settings automatically. Without journaling, complete refreshes run every 30 seconds and on focus or manual refresh.

4. Your issues, dependencies, and views appear immediately. Use `bd` in the terminal for scripting and automation; use BeadSpec for visual work.

### Open a remote project over SSH

1. **Connect once in your terminal.** Check the host's fingerprint before you accept it. BeadSpec only connects to hosts you already trust.
   ```bash
   ssh me@dev-host 'bd version && openspec --version'
   ```
   This should print both versions without asking for a password. If your key has a passphrase, load it with `ssh-add` first.

2. **Open the project.** In the project switcher, choose **Add project** and **SSH**, enter the host, and choose **Test connection** to see the projects there. Or paste the whole address as a folder:
   ```text
   ssh://me@dev-host:2222/srv/project
   ```
   The username and port are optional, and SSH config aliases work. The path must be absolute.

3. **For Gas City,** enter the city's directory instead, choose **Check**, and select a rig.

| Remote tool | Needed for |
|---|---|
| `bd` | Every SSH project |
| `openspec` | Validating changes |
| `gc` | Finding Gas City rigs |

| Problem | Fix |
|---|---|
| `Host key verification failed` | Connect once from your terminal, using the same host name and port, and accept the key |
| `Permission denied (publickey)` | Add your public key on the remote host, or load it with `ssh-add` |
| `bd: not found` | The tool isn't on the `PATH` for non-interactive SSH commands. On Ubuntu, set `PATH` on the first line of the remote `~/.bashrc`, because the default file stops early for these commands |

See the [SSH workspace setup and troubleshooting guide](docs/developers/openspec-beads-runbook.md#ssh-workspaces).

---

## Relationship with `bd`

BeadSpec is a **visual frontend** for `bd`. It does not replace the CLI — they coexist:

| Operation | How |
|---|---|
| Creating / editing issues | Local Beads API, or native `bd` when hooks or project policies require it |
| Querying / filtering | Local Beads API, with native CLI reads for embedded projects |
| Scripting / automation | Use `bd` directly in the terminal |
| Branching / merging | Use `bd` (BeadSpec shows the result) |

You always need `bd` installed. Everything `bd` can do in the terminal, BeadSpec can show visually — but they are additive, not mutually exclusive.

See [Relationship with bd](https://boardthatpowder.github.io/BeadSpec/guide/relationship-with-bd) in the docs for a full feature-parity table.

---

## Documentation

The upstream documentation is at **[boardthatpowder.github.io/BeadSpec](https://boardthatpowder.github.io/BeadSpec)**. It may not cover everything in 0.3.0. It includes:

- [Installation guide](https://boardthatpowder.github.io/BeadSpec/guide/installation) — platform-specific notes
- [Quick start](https://boardthatpowder.github.io/BeadSpec/guide/quick-start)
- [Feature guides](https://boardthatpowder.github.io/BeadSpec/guide/features/views)
- [Optional integrations](https://boardthatpowder.github.io/BeadSpec/guide/integrations)
- [Keyboard shortcuts](https://boardthatpowder.github.io/BeadSpec/guide/keyboard-shortcuts)
- [Troubleshooting](https://boardthatpowder.github.io/BeadSpec/guide/troubleshooting)
- [Contributing guide](https://boardthatpowder.github.io/BeadSpec/contributing/)

---

## Building from Source

### Prerequisites

- [Rust stable](https://rustup.rs/)
- [Bun](https://bun.sh/)
- Platform toolchain:
  - **macOS**: `xcode-select --install`
  - **Windows**: Visual Studio 2022 Build Tools (C++ workload)
  - **Linux (Ubuntu 22.04)**:
    ```bash
    sudo apt-get install libwebkit2gtk-4.1-dev libssl-dev libayatana-appindicator3-dev \
      librsvg2-dev libgtk-3-dev patchelf build-essential
    ```

### Build

```bash
bun install
bun run tauri build

# macOS, Apple Silicon only:
bun run tauri build --target aarch64-apple-darwin

# macOS universal binary (Apple Silicon + Intel):
bun run tauri build --target universal-apple-darwin
```

Installers land in `src-tauri/target/release/bundle/`, or `src-tauri/target/<target>/release/bundle/` when you pass `--target`.

### Development

```bash
bun run tauri dev    # Full Tauri dev with hot-reload
bun run dev          # Vite dev server only (no Tauri shell)
bun run typecheck    # TypeScript check
bun run lint         # ESLint
bun run gen-bindings # Regenerate IPC bindings from Rust
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full contributor guide.

---

## Development Tool Chain

BeadSpec is built with a layered set of tools, each with a distinct responsibility:

| Tool | Responsibility |
|---|---|
| **[OpenSpec](https://github.com/Fission-AI/OpenSpec)** | Agrees on behavior before code is written — owns requirements, acceptance criteria, and "done" definitions. Every non-trivial change starts here. |
| **[Beads (`bd`)](https://github.com/gastownhall/beads)** | Tracks implementation work — owns tasks, dependencies, status, and history. Issues are imported from OpenSpec changes; completion closes the loop back to the spec. |
| **[Ruflo](https://github.com/ruvnet/ruflo)** | Owns cross-session AI memory and background workers — persists context between sessions, routes tasks to the right agents, and runs recurring checks. |
| **[Claude Code](https://claude.ai/claude-code)** | AI coding assistant operating inside this tool chain — uses OpenSpec for spec context, and tracks work in Beads. |

### How a change flows

1. **Spec** — Write or review the OpenSpec change proposal (`openspec/changes/`)
2. **Import** — `openspec-beads-import` creates Beads issues from the change's task list
3. **Code** — Claude Code implements the change, guided by the spec
4. **Validate** — `openspec validate` checks implementation against acceptance criteria
5. **Close** — Beads issues are closed; the change is archived to `openspec/specs/`

The repository captures all of this: `openspec/specs/` (canonical specs), `openspec/changes/` (in-flight proposals), and `.beads/` (version-controlled issue database).

Contributors working with these tools: see [Contributing / OpenSpec Workflow](https://boardthatpowder.github.io/BeadSpec/contributing/openspec-workflow) in the docs.

---

## IDE Setup

[VS Code](https://code.visualstudio.com/) with:
- [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode)
- [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)

---

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) first. For security issues, see [SECURITY.md](SECURITY.md).

---

## License

BeadSpec is dual-licensed under your choice of:

- [MIT License](LICENSE-MIT)
- [Apache License, Version 2.0](LICENSE-APACHE)

See [LICENSE](LICENSE) for details.

---

## Acknowledgements

- [Tauri](https://tauri.app/) — the app shell
- [Beads / bd](https://github.com/gastownhall/beads) — the issue tracker and database engine
- [Dolt](https://github.com/dolthub/dolt) — the Git-for-data SQL database powering Beads

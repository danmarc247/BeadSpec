<img src="docs-site/public/logo.png" alt="BS+, the sign of BeadSpec+" width="192" height="192">

# BeadSpec+

BeadSpec+ gives you one desktop window to plan software work, track tasks and dependencies, and supervise coding agents without juggling terminal commands. It surfaces questions, decisions, and stuck work that need a person, while showing how each plan and issue is progressing in real time. Everything stays in your project's own files and tools, whether the repository lives on your machine, in WSL, or over SSH.

Under the hood, BeadSpec+ connects [Beads](https://github.com/gastownhall/beads) issues, [OpenSpec](https://github.com/Fission-AI/OpenSpec) changes, [Gas City](https://docs.gascity.com) agents, and [GitNexus](https://www.npmjs.com/package/gitnexus) code maps on macOS, Windows, and Linux.

[![CI](https://github.com/danmarc247/BeadSpecPlus/actions/workflows/ci.yml/badge.svg)](https://github.com/danmarc247/BeadSpecPlus/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/danmarc247/BeadSpecPlus)](https://github.com/danmarc247/BeadSpecPlus/releases/latest)
[![License](https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue)](#license)

![Progress view with active items and the completion of each plan](docs-site/public/screenshots/progress.webp)

[Why the plus](#why-beadspec) · [Install](#install) · [First start](#first-start) · [Features](#features) · [WSL and SSH](#projects-in-wsl-and-over-ssh) · [Limits](#limits) · [Architecture](#architecture) · [Changelog](CHANGELOG.md)

## Why BeadSpec+

BeadSpec+ is based on [BeadSpec](https://github.com/boardthatpowder/BeadSpec) by Dean Hart, which has [a website of its own](https://boardthatpowder.github.io/BeadSpec/). Its name puts together Beads, which stores the issues, and OpenSpec, which stores the plans.

The plus stands for what was added in this project: Gas City with its agents, the Progress and Needs you views, the introductions in Learn, links to other issue trackers, an MCP server, projects over SSH, and more use of GitNexus. BeadSpec+ is a separate project with its own releases. The name keeps the origin visible and avoids confusion with the original.

The repository is called `BeadSpecPlus`, because GitHub does not allow a plus sign in names. The installers and executable still use the name `BeadSpec`; this will change in a later version.

**Thank you, Dean Hart**, for creating BeadSpec and publishing it under an open licence. The issue list, the dependency graph, the OpenSpec browser, Quick Capture and the first GitNexus integration began in the original, and BeadSpec+ is built on that work.

## Supported tools

Only Beads is required for working with issues. The other tools are optional, and their views can be switched off.

| Tool | What it stores |
|---|---|
| Beads | Issues, their status, and which issue blocks which |
| OpenSpec | Written plans (changes) and specs, as Markdown files in the project |
| Gas City | Which coding agents run, what they work on, and their mail |
| GitNexus | An index of the code: which function calls which |

BeadSpec+ reads this data and runs the tools' own commands to change it. Issues and plans are stored by the tools, so they can still be used without BeadSpec+.

At the first start you choose between two roles. The project manager role opens with the Progress view and hides everything about Git and code. The developer role shows all views. The role can be changed in Settings.

### How the tools work together

The diagram shows one piece of work with all tools in use. With Beads alone, it starts at the issues.

```mermaid
flowchart LR
    plan["OpenSpec change<br/>requirements and tasks.md"]
    issues["Beads issues<br/>status and dependencies"]
    city["Gas City<br/>runs coding agents"]
    people["People and<br/>coding agents"]
    code["Code in Git"]
    index["GitNexus index"]
    specs["OpenSpec specs"]

    plan -- "import tasks" --> issues
    issues -- "claim" --> people
    issues -- "gc sling" --> city
    city -- "commit" --> code
    people -- "commit" --> code
    code -- "index" --> index
    people -- "close" --> issues
    city -- "close" --> issues
    issues -. "tick finished tasks" .-> plan
    plan -- "archive" --> specs
```

| Step | Done by | Automatic |
|---|---|---|
| Import the tasks of a change as issues | BeadSpec+, on request | No |
| Tick a task when its issue is closed | BeadSpec+, while the project is open | Yes, except over SSH |
| Link commits and pull requests to an issue | BeadSpec+, by the issue ID in the message | Yes |
| Close an issue after a commit or merge | People or agents | No |
| Update the GitNexus index after new commits | GitNexus, on request | No |
| Archive a finished change into the specs | OpenSpec, on request | No |

## Features

### Needs you

Lists questions, decisions, stuck or failed work, and finished work whose issue is still open. Most entries can be answered or closed in the same place.

![Needs you, with a decision and its options](docs-site/public/screenshots/needs-you.webp)

### Issues

The issue list can be searched, filtered and grouped. Several issues can be edited at once, and changes can be undone. An issue shows its description, comments, OpenSpec change and dependencies.

![An issue and its dependencies](docs-site/public/screenshots/dependency-graph.webp)

### OpenSpec review

Shows the requirements of a change next to the current spec, with the differences marked word by word. Requirements can be accepted or commented on. The task list of a change can be imported as Beads issues, and its tasks are ticked when those issues are closed.

![Review of a changed requirement](docs-site/public/screenshots/openspec-review.webp)

### Gas City

Shows the agents, rigs, convoys, orders and mail of a city. If an agent does not start or finish its task, the likely causes are listed with instructions for each.

![Overview of a city](docs-site/public/screenshots/gas-city.webp)

### Code changes

Shows the commits and pull requests that belong to an issue or a change, and their diffs. If the project has a [GitNexus](docs-site/guide/features/gitnexus.md) index, changed functions link to the code that uses them. Pull requests are read with the GitHub CLI.

![Diff of a commit linked to an issue](docs-site/public/screenshots/code-changes.webp)

### Learn

Explains what each tool does and how they work together. The introductions are done step by step in a sample project, which is kept apart from your own projects. No internet connection is needed.

![A step of the Beads introduction](docs-site/public/screenshots/learn.webp)

### Coding agents

BeadSpec+ includes an [MCP server](docs-site/guide/mcp-server.md) through which coding agents can read and change issues and read OpenSpec changes. It can be [set up](docs-site/guide/coding-agents.md) in Settings for Claude Code, Codex, OpenCode, Antigravity and Pi. Each change to an agent's configuration is shown before it is written.

![Coding agents in Settings, with a pending change](docs-site/public/screenshots/coding-agents.webp)

### Cost analysis

The [Cost Analysis](docs-site/guide/features/cost-analysis.md) view combines Gas City spend, BeadSpec+ agent runs, and opt-in local coding-agent token logs (`~/.claude`, `~/.codex`, OpenCode) to highlight pricey stalled specs, token-efficient quick wins, and open burn.

### Web View & headless `--server` mode

Observe one or more projects from a browser or over Tailscale Serve / SSH via the opt-in loopback [Web View companion & headless CLI server](docs-site/guide/features/web-companion.md) (`beadspec --server --port 7788 --project /path/to/repo`).

### Other features

- [Issue trackers](docs-site/guide/features/issue-trackers.md): compares Beads issues with Linear, Jira, GitHub or GitLab. Read-only.
- [Past sessions](docs-site/guide/features/past-sessions.md): searches earlier sessions of coding agents with CASS, a separate program. Off by default.
- [Agent environments](docs-site/guide/agent-environments.md): compatibility notes for Herdr, OpenChamber, T3 Code, Paseo, Rex, Paradev and Orca, and buttons to open a project in them.
- [Notifications](docs-site/guide/features/notifications.md) in the app when issues or plans are finished.
- [Quick Capture](docs-site/guide/features/quick-capture.md): a global shortcut for creating an issue.
- [Command palette](docs-site/guide/features/command-palette.md): `Ctrl+K`, or `⌘K` on macOS.
- Help: `F1`.
- Themes: Dark, OLED black, Light and Cream. The screenshots use OLED black.

## Install

Install Beads first. Version 1.3 or newer is required, and 1.4.1 for Gas City rigs and Beads servers.

| System | Beads | BeadSpec+, from the [latest release](https://github.com/danmarc247/BeadSpecPlus/releases/latest) |
|---|---|---|
| macOS (Apple Silicon) | `brew install beads` | `.dmg` |
| Windows | [Download `bd`](https://github.com/gastownhall/beads/releases) and add it to `PATH` | `-setup.exe` or `.msi` |
| Linux | [Download `bd`](https://github.com/gastownhall/beads/releases) and add it to `PATH` | `.AppImage`, `.deb` or `.rpm` |

There is no download for Intel Macs, but the app can be [built from source](#build-from-source).

The macOS app is not notarized and the Windows installers are not signed, so the first start may be blocked:

- macOS: run `xattr -dr com.apple.quarantine /Applications/BeadSpec.app` and open the app again.
- Windows: choose **More info**, then **Run anyway**.

OpenSpec, Gas City and GitNexus can be installed from Settings. The command is shown first and has to be confirmed.

## First start

The setup asks for your role and a project, and checks which tools are installed. Every step can be skipped.

![First page of the setup](docs-site/public/screenshots/first-setup.webp)

To start without a project, open **Learn** and choose the introduction to Beads. To create a project, choose **Add project** and select an empty folder. BeadSpec+ then offers to run `bd init` there.

## Projects in WSL and over SSH

The Windows app can open projects inside WSL. Projects on other computers are opened over SSH, and the tools have to be installed there.

Connect once in a terminal before adding an SSH project. This confirms the host key and shows whether `bd` is found:

```bash
ssh me@build-box 'bd version'
```

Then choose **Add project** and **SSH**, or enter an address such as `ssh://me@build-box/srv/project`. Your existing SSH configuration and keys are used. Password login is not supported, and unknown host keys are rejected.

Commands run where the project is stored. Their arguments are passed as a list, and are quoted for SSH.

```mermaid
flowchart LR
    app["BeadSpec+"]
    local["This computer<br/>bd, openspec, gc, gitnexus, git"]
    wsl["WSL distribution<br/>bd, openspec, gc, gitnexus, git"]
    remote["Remote computer<br/>bd, openspec, gc"]

    app -- "starts the program" --> local
    app -- "wsl.exe" --> wsl
    app -- "ssh, with your keys" --> remote
```

Error messages are explained in [Projects and environments](docs-site/guide/features/projects.md#ssh-and-your-keys).

## Limits

- OpenSpec files are read-only in SSH projects.
- An issue is closed when someone closes it. BeadSpec+ does not check the work.
- Agents are run by Gas City or by you, not by BeadSpec+. Their AI models are billed by the provider.
- BeadSpec+ installs a new version only after you agree, and only for the Windows `.exe`, the macOS app and the AppImage. Other packages are updated with a command or from the releases page.

## Documentation

- [What each tool does and how they work together](docs-site/guide/how-the-tools-fit.md)
- [Projects and environments](docs-site/guide/features/projects.md)
- [Gas City](docs-site/guide/features/gas-city.md)
- [GitNexus](docs-site/guide/features/gitnexus.md)
- [Large projects](docs-site/guide/large-projects.md)
- [Keyboard shortcuts](docs-site/guide/keyboard-shortcuts.md)
- [Troubleshooting](docs-site/guide/troubleshooting.md)
- [All guides](docs-site/guide)

## Architecture

BeadSpec+ is a [Tauri 2](https://tauri.app/) app with a React frontend and a Rust backend. The backend has no database of its own for issues or plans. It reads them from the tools and runs the tools to change them.

```mermaid
flowchart TB
    user["User"]
    agent["Coding agent"]

    subgraph app["BeadSpec+"]
        ui["Interface<br/>React, TanStack Query, Zustand"]
        mcp["beadspec-mcp<br/>MCP server"]
        core["Backend<br/>Rust"]
    end

    subgraph project["Project"]
        beads[("Beads")]
        files["OpenSpec files"]
        git["Git repository"]
        nexus[("GitNexus index")]
    end

    subgraph services["Services"]
        gascity["Gas City"]
        trackers["Linear, Jira,<br/>GitHub, GitLab"]
    end

    user --> ui
    agent -- "stdin, stdout" --> mcp
    ui <-- "commands, events" --> core
    mcp -- "same modules" --> core
    core -- "bd" --> beads
    core -- "openspec" --> files
    core -- "git, gh" --> git
    core -- "gitnexus" --> nexus
    core -- "HTTP, gc" --> gascity
    core -- "HTTPS, read-only" --> trackers
```

The interface calls the backend through Tauri commands. Their TypeScript types are generated from the Rust code into `src/bindings.ts`. `beadspec-mcp` is a separate program that is built from the same Rust modules, so it also works while the app is closed. It cannot read trackers.

### Reading and changing issues

For projects that use a Dolt server, on this computer or in WSL, BeadSpec+ starts a private `bd serve` and reads issues over HTTP. Projects with an embedded database and SSH projects are read with the `bd` command. Changes are made with the command as well in WSL, and in projects with Beads hooks or with policies that only the command applies.

```mermaid
sequenceDiagram
    actor User
    participant UI as Interface
    participant Core as Backend
    participant Beads

    User->>UI: Change the priority
    UI->>UI: Show the new value
    UI->>Core: change_issues
    alt Local project without hooks
        Core->>Beads: Request to bd serve
    else Embedded, WSL, SSH or hooks
        Core->>Beads: bd update
    end
    Beads-->>Core: Result
    Core-->>UI: Result for each issue
    alt Saved
        UI-->>User: Message with Undo
    else Failed
        UI->>UI: Restore the old value
        UI-->>User: Reason and Retry
    end
```

Undo writes the earlier values back. Issues that were changed by others in the meantime are left as they are.

### Live updates

```mermaid
flowchart LR
    journal["Beads journal<br/>if switched on"]
    full["Full refresh<br/>every 30 seconds"]
    watcher["File watcher<br/>OpenSpec folder"]
    live["Live Mode<br/>every 5, 15 or 30 seconds"]
    poller["Backend"]
    cache["Query cache"]
    views["Open views"]
    notes["Notifications"]

    journal --> poller
    full --> poller
    watcher --> poller
    poller -- "events" --> cache
    live --> cache
    cache --> views
    live -- "finished work" --> notes
```

The journal is a Beads feature and is switched on per project in **Health**. Live Mode pauses while the window is hidden.

## Build from source

[Rust](https://rustup.rs/), [Bun](https://bun.sh/) and the [system packages for Tauri 2](https://v2.tauri.app/start/prerequisites/) are required.

```bash
bun install
bun run tauri dev      # run the app with hot reload
bun run tauri build    # build installers into src-tauri/target/release/bundle
bun run demo           # run the interface with sample data in a browser
```

A build takes 10 GB of disk space or more. It can be deleted with `cargo clean --manifest-path src-tauri/Cargo.toml`.

Tests and contribution rules are described in [CONTRIBUTING.md](CONTRIBUTING.md).

### Source code

| Folder | Contents |
|---|---|
| `src/components` | Views and dialogs |
| `src/lib` | Logic without React: actions, progress, filters, help and Learn texts |
| `src/hooks`, `src/stores` | Queries and interface state |
| `src/demo`, `src/sample` | Sample backend for the browser demo, the tests and Learn |
| `src-tauri/src/commands` | Commands that the interface calls |
| `src-tauri/src/bd`, `db` | Access to Beads, journal and file watchers |
| `src-tauri/src/gascity`, `gitnexus`, `trackers`, `traceability` | Access to the other tools, Git and GitHub |
| `src-tauri/src/tools`, `agents`, `agent_env` | Installing tools, setting up coding agents, opening agent environments |
| `src-tauri/src/mcp`, `follow` | MCP server and its connection to the window |
| `openspec`, `.beads` | Specs and issues of BeadSpec+ itself |

The [architecture page](docs-site/contributing/architecture.md) has the details.

### Checks and releases

```mermaid
flowchart LR
    push["Push to main"]
    ci["CI<br/>types, lint, unit and browser tests, Rust"]
    integration["Integration<br/>real bd, dolt and openspec<br/>on Linux and Windows"]
    tag["Version tag"]
    build["Installers for macOS,<br/>Windows and Linux"]
    draft["Draft release"]
    release["Published release"]

    push --> ci
    push --> integration
    ci --> tag
    integration --> tag
    tag --> build
    build --> draft
    draft -- "checked by hand" --> release
```

## Credits

BeadSpec+ is a fork of [BeadSpec](https://github.com/boardthatpowder/BeadSpec), which was created by Dean Hart. Thank you for the work it is built on. The licence and the copyright notice of the original are kept.

The app is built with [Tauri](https://tauri.app/).

## License

[MIT](LICENSE-MIT) or [Apache 2.0](LICENSE-APACHE), at your option.

<p align="center">
  <img src="docs-site/public/logo.png" alt="BeadSpec+ logo" width="144" height="144">
</p>

<h1 align="center">BeadSpec+</h1>

<p align="center">
  <strong>See which Beads issues are ready, what blocks them and who needs an answer.</strong><br>
  Open a project on your desktop, or run BeadSpec+ in WSL or Linux and use your browser.
</p>

<p align="center">
  <a href="https://danmarc247.github.io/BeadSpecPlus/"><img src="https://img.shields.io/badge/Website-BeadSpec%2B%20Docs-9cbcf7?style=flat-square&logo=vitepress" alt="Website & Docs"></a>
  <a href="https://github.com/danmarc247/BeadSpecPlus/actions/workflows/ci.yml"><img src="https://github.com/danmarc247/BeadSpecPlus/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/danmarc247/BeadSpecPlus/releases/latest"><img src="https://img.shields.io/github/v/release/danmarc247/BeadSpecPlus?style=flat-square" alt="Latest Release"></a>
  <a href="#license"><img src="https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue?style=flat-square" alt="License"></a>
</p>

<p align="center">
  <a href="#install-or-build-from-source">Install</a> ·
  <a href="https://danmarc247.github.io/BeadSpecPlus/demo">Try the demo</a> ·
  <a href="#visual-tour">Screenshots</a> ·
  <a href="#supported-tools">Tools</a> ·
  <a href="https://danmarc247.github.io/BeadSpecPlus/">Documentation</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

![BeadSpec+ Progress dashboard in OLED black showing active items, plan completion, and cost summary](docs-site/public/screenshots/progress.webp)

---

## Where to start

Open a repository that uses [Beads](https://github.com/gastownhall/beads), or try the **Harbor** sample project. You only need the `bd` command for issue tracking. Add other tools as you need them.

- **Ready** lists issues you can start. Open an issue to see its dependencies, history and comments.
- **Needs you** collects questions and approval requests from coding agents.
- **OpenSpec** shows proposed changes beside the current requirements. Import a plan’s tasks into Beads to track them.
- **Gas City** coordinates agents across repositories. A *rig* represents a project. A *session* is one agent working on it.
- **Progress** shows how much of a plan is complete. **Costs** shows the recorded usage for that work.

[Try the demo](https://danmarc247.github.io/BeadSpecPlus/demo) or [see how these tools work together](https://danmarc247.github.io/BeadSpecPlus/guide/software-factories).

## Visual tour

### Where did the tokens go?

Compare estimated spend and token counts for completed and stalled changes. On desktop, you can include local Claude Code, Codex and OpenCode usage logs. That option is off by default.

![BeadSpec+ Cost Analysis view showing total spend, token breakdown, stalled specs, and quick wins](docs-site/public/screenshots/costs.webp)

### Review a proposed change

Compare the proposal with the current spec. Select a passage to leave a comment, then review the agent’s reply. Use a separate Git worktree to try the change without disturbing your checkout.

![BeadSpec+ OpenSpec change overview with documents, path, checks, and Agent Review Loop](docs-site/public/screenshots/openspec-review.webp)

### Find the next issue

Switch between **All**, **Focus**, **Ready** and **Board**. Drag a tab into a second pane to keep the spec beside the issue. The dependency graph shows what has to happen first.

![BeadSpec+ Work view with inline Work mode bar, issue list, and full issue detail panel](docs-site/public/screenshots/task-detail.webp)

| Kanban Board | Interactive Dependency Graph |
|---|---|
| ![Kanban Board view](docs-site/public/screenshots/board.webp) | ![Interactive Dependency Graph](docs-site/public/screenshots/dependency-graph.webp) |

### Respond to an agent

**Needs you** puts decisions that unblock more work first. Open **Gas City** to see the agent’s session, read its mail or check the daily budget.

| Needs You Decision Inbox | Gas City Agent Teams |
|---|---|
| ![Needs You decision inbox](docs-site/public/screenshots/needs-you.webp) | ![Gas City overview](docs-site/public/screenshots/gas-city.webp) |

### Browser access from WSL and Linux

Keep your projects on the host. [Install the headless service](#in-the-browser-on-wsl-or-a-linux-server) and open the private reader link on Windows. The service listens on `127.0.0.1`. For a remote machine, use an SSH tunnel or Tailscale Serve.

**0.7 preview** — Give selected projects a [separate editor link](./docs-site/guide/features/web-companion.md#editor-access). Look for the **Editor** badge to create an issue, change its assignee, priority or labels, close or reopen it, and answer questions. Existing reader links stay read-only.

In a host-authorized project, search by title or ID and follow dependencies from the issue details. Editors can check for similar titles, choose a parent and link issues in Markdown. [Compare Web View and desktop features](./docs-site/guide/features/web-companion.md#what-it-shows).

| Create an issue in the browser | Explore the project’s Gas City |
|---|---|
| [![Browser issue form with priority, labels and assignee](docs-site/public/screenshots/web-create.webp)](./docs-site/guide/features/web-companion.md#editor-access) | [![Harbor agents, rigs, providers and issue workflow](docs-site/public/screenshots/web-city.webp)](./docs-site/guide/features/web-companion.md#project-details) |

The browser can also show [Git checkout details and saved run costs](./docs-site/guide/features/web-companion.md#project-details) for host-approved projects. Use the desktop to install tools and manage local, WSL and SSH environments.

| Tools & Updates | Environments & Web View |
|---|---|
| ![Tools & Updates with pinned versions](docs-site/public/screenshots/tools-updates.webp) | ![Environments & Web View companion server](docs-site/public/screenshots/environments-web.webp) |

#### Web View in portrait

In the 0.7 preview, tap **More → Search issues and actions** to find an issue by title or ID. Open an issue from **All**, then use your browser’s **Back** button to return to the same place in the filtered list. **Forward** reopens the issue. Editors can tap **+** in **All** to create an issue.

| Issue list | Issue details | Check for duplicates |
|---|---|---|
| <img src="docs-site/public/screenshots/mobile-work.webp" alt="Harbor issue list on a phone" width="240" /> | <img src="docs-site/public/screenshots/mobile-detail.webp" alt="Issue details with Back to the list above the title" width="240" /> | <img src="docs-site/public/screenshots/mobile-create.webp" alt="A similar reservation issue appears while typing" width="240" /> |

---

## Supported Tools

BeadSpec+ uses the same issues as the `bd` command. You can switch between the app and your terminal.

| Tool | What it does | Guide |
|---|---|---|
| [Beads](https://github.com/gastownhall/beads) | Tracks issues, blockers and dependencies | [How BeadSpec+ uses bd](docs-site/guide/relationship-with-bd.md) |
| [OpenSpec](https://openspec.dev) | Stores proposals, requirements and tasks in Markdown | [Review changes](docs-site/guide/features/openspec-browser.md) |
| [Gas City](https://gascity.com) | Assigns work to agents and tracks sessions and costs | [Manage agents](docs-site/guide/features/gas-city.md) |
| [GitNexus](https://www.npmjs.com/package/gitnexus) | Shows what calls a function and what a change might affect | [Explore code](docs-site/guide/features/gitnexus.md) |
| [Ruflo](https://github.com/ruvnet/ruflo) | Keeps notes between agent sessions | [Browse memory](docs-site/guide/features/ruflo-memory.md) |
| CASS | Searches past coding sessions when enabled | [Past sessions](docs-site/guide/features/past-sessions.md) |
| Issue trackers | Syncs with Linear, Jira, GitHub and GitLab after confirmation | [Set up sync](docs-site/guide/features/issue-trackers.md) |
| [MCP](https://modelcontextprotocol.io) | Connects Claude Code, Codex and OpenCode through `beadspec-mcp` | [Configure the server](docs-site/guide/mcp-server.md) |

---

## Install or Build from Source

Choose the [desktop installer](https://github.com/danmarc247/BeadSpecPlus/releases/latest), [build from source](#build-the-desktop-app) or [run the web service](#in-the-browser-on-wsl-or-a-linux-server). The macOS build is not notarized and Windows installers are unsigned.

### Build the desktop app

Give your coding agent these instructions or run the commands below.

```text
Clone https://github.com/danmarc247/BeadSpecPlus.git and build BeadSpec+ locally for my OS.
1. Check prerequisites first (git, rustc/cargo via rustup, bun >= 1.2, bd >= 1.3, and on Linux the WebKitGTK/Tauri system dev packages). Ask before running sudo or installing system packages.
2. Run `bun install` and `bun run tauri build`.
3. When the build finishes, tell me the exact path to the built app bundle or installer, and how to launch it (or run `beadspec --server` for loopback Web View).
```

For a manual build, install [Git](https://git-scm.com), [Rust](https://rustup.rs), [Bun](https://bun.sh) 1.2 or newer and [Beads](https://github.com/gastownhall/beads/releases) 1.3 or newer. On Linux, install the [desktop build dependencies](docs-site/guide/installation.md) first.

```bash
git clone https://github.com/danmarc247/BeadSpecPlus.git
cd BeadSpecPlus
bun install
bun run tauri build
```

### In the browser, on WSL or a Linux server

`beadspec-server` runs as a service and discovers projects in the folder you choose. Give these instructions to an agent running inside WSL or on the Linux host.

```text
Install headless BeadSpec+ here, so that I can open it in my web browser.
1. Download https://raw.githubusercontent.com/danmarc247/BeadSpecPlus/main/scripts/headless.sh and read it.
2. Run `bash headless.sh install --projects-in <the folder with my projects>`. Do not use sudo.
3. Check it with `bash headless.sh status`, then give me the link that `bash headless.sh link` prints.
```

**Seeing a token prompt?** Run `~/.local/share/beadspec-server/current/headless.sh link` in the WSL or Linux account that installed the service. Open the full link in your browser. Keep it private. See [Web View sign-in help](./docs-site/guide/features/web-companion.md#where-do-i-get-a-token) for other options.

**On a shared device**, use a private window and close it when you finish. **Disconnect** closes the workspace and clears the tab’s token and query cache. Drafts and preferences can remain in browser storage.

If you use systemd, the installer restores the previous service and settings if an upgrade fails its health check. Access defaults to read-only. The 0.7 preview container bundles the Beads CLI for embedded projects. See [Installation](./docs-site/guide/installation.md#option-c-in-the-browser-for-wsl-and-linux-servers).

To run the desktop build in server mode, replace `/path/to/repo` with your project folder.

```bash
bun run build:no-bindings
./src-tauri/target/release/beadspec --server --port 43173 --project /path/to/repo
```

### Desktop installers

Download a [release](https://github.com/danmarc247/BeadSpecPlus/releases/latest) for your platform. The installed app is named `BeadSpec`.

| Platform | Package |
|---|---|
| macOS on Apple Silicon | Move `BeadSpec.app` to Applications. |
| Windows x64 | Run the `.msi` or `-setup.exe` installer. |
| Linux x86_64 | Run the AppImage or install the `.deb` or `.rpm` package. |

See the [installation guide](https://danmarc247.github.io/BeadSpecPlus/guide/installation) for platform requirements and troubleshooting.

## About this project

BeadSpec+ builds on [BeadSpec](https://github.com/boardthatpowder/BeadSpec) by [Dean Hart](https://boardthatpowder.github.io/BeadSpec/). This fork adds the browser service, OpenSpec reviews, Gas City supervision and cost reporting.

## Architecture

| Layer | Technology |
|---|---|
| Desktop & CLI Server | [Tauri 2.0](https://v2.tauri.app) + Rust (`tokio`, `reqwest`/`rustls`, `specta`, `tauri-specta`, `rmcp`) |
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS v4, TanStack Query, TanStack Virtual, Zustand, React Flow |
| Privacy checks | Tests check declared connections, common telemetry packages and unexpected traffic during browser use and Linux discovery. |
| Documentation | VitePress builds `docs-site/` for GitHub Pages. |

---

## License

Dual-licensed under **MIT OR Apache-2.0**. See [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES) and **Settings → Credits** for bundled dependencies and integrated tools.

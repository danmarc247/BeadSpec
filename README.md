<p align="center">
  <img src="docs-site/public/logo.png" alt="BS+, the sign of BeadSpec+" width="144" height="144">
</p>

<h1 align="center">BeadSpec+</h1>

<p align="center">
  <strong>Plan, track, and steer AI-assisted software delivery in one desktop &amp; web control plane.</strong><br>
  Connects written specs, task dependencies, coding agents, code impact, and token spend directly inside your own repository — locally, in WSL, over SSH, or via loopback Web View.
</p>

<p align="center">
  <a href="https://danmarc247.github.io/BeadSpecPlus/"><img src="https://img.shields.io/badge/Website-BeadSpec%2B%20Docs-9cbcf7?style=flat-square&logo=vitepress" alt="Website & Docs"></a>
  <a href="https://github.com/danmarc247/BeadSpecPlus/actions/workflows/ci.yml"><img src="https://github.com/danmarc247/BeadSpecPlus/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/danmarc247/BeadSpecPlus/releases/latest"><img src="https://img.shields.io/github/v/release/danmarc247/BeadSpecPlus?style=flat-square" alt="Latest Release"></a>
  <a href="#license"><img src="https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue?style=flat-square" alt="License"></a>
</p>

<p align="center">
  <a href="https://danmarc247.github.io/BeadSpecPlus/demo"><strong>Try the simulation</strong></a> ·
  <a href="https://danmarc247.github.io/BeadSpecPlus/fit-check"><strong>Do I need a software factory?</strong></a> ·
  <a href="https://danmarc247.github.io/BeadSpecPlus/">Website &amp; Full Guide</a> ·
  <a href="#why-a-software-factory">Why a Software Factory</a> ·
  <a href="#visual-tour-v061">Visual Tour</a> ·
  <a href="#install-or-build-from-source">Install &amp; Build</a> ·
  <a href="#supported-tools">Supported Tools</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

![BeadSpec+ Progress dashboard in OLED black showing active items, plan completion, and cost summary](docs-site/public/screenshots/progress.webp)

---

## Why a Software Factory?

Ad-hoc AI chat prompts work for a single quick edit, but they break down once several tasks or coding agents run in parallel: chat threads lose state across sessions, decisions get buried, requirements drift, and token spend goes unmeasured.

A **software factory** replaces scattered prompts with a repeatable, inspectable pipeline stored in plain repository files:

1. **Plan** ([OpenSpec](https://openspec.dev)) — Write specs, scenarios, and task checklists in Markdown.
2. **Order** ([Beads](https://github.com/gastownhall/beads)) — Turn tasks into durable issues with explicit blockers so **Ready** work is always known.
3. **Execute** ([Gas City](https://gascity.com) or your coding agent) — Claim unblocked work atomically in isolated worktrees.
4. **Analyze** ([GitNexus](https://www.npmjs.com/package/gitnexus)) — Inspect call graphs, execution flows, and blast radius before changing shared code.
5. **Review & Verify** — Run the turn-based **Agent Review Loop**, check `REQ-XXX-NNN` spec coverage, and close issues to unblock downstream tasks.
6. **Steer** (**BeadSpec+**) — Follow **Progress**, answer human checkpoints in **Needs you**, track **Costs**, and manage tools locally, in WSL or over SSH. Use **Web View** to follow issues and plans from a browser.

> Read more in **[Software Factories](https://danmarc247.github.io/BeadSpecPlus/guide/software-factories)** or open **Learn** inside BeadSpec+.

---

## Visual Tour (v0.6.1)

### Cost Analysis & Token Efficiency
Answer *"Which spec was pricey and stalled?"* and *"Which quick wins were token-efficient?"* by adding up Gas City usage and, if you switch it on, the local logs of your coding agents (`~/.claude`, `~/.codex`, OpenCode).

![BeadSpec+ Cost Analysis view showing total spend, token breakdown, stalled specs, and quick wins](docs-site/public/screenshots/costs.webp)

### OpenSpec Browser, Worktrees & Agent Review Loop
Inspect change proposals, delta specs, checks, isolated `change/<slug>` worktrees, `REQ-XXX-NNN` spec coverage, budgeted task context packs, and selection-anchored review batches.

![BeadSpec+ OpenSpec change overview with documents, path, checks, and Agent Review Loop](docs-site/public/screenshots/openspec-review.webp)

### Unified Work View, Issue Detail & Dependency Graph
Switch inline between **All**, **Focus**, **Ready**, and **Board** (or collapse all four under a single **Work** sidebar entry in Settings), split panes with drag-and-drop tabs, and inspect interactive React Flow dependency graphs.

![BeadSpec+ Work view with inline Work mode bar, issue list, and full issue detail panel](docs-site/public/screenshots/task-detail.webp)

| Kanban Board | Interactive Dependency Graph |
|---|---|
| ![Kanban Board view](docs-site/public/screenshots/board.webp) | ![Interactive Dependency Graph](docs-site/public/screenshots/dependency-graph.webp) |

### Needs You Inbox & Gas City Agent Teams
Surface questions, agent permissions, and stuck work sorted by downstream impact, and supervise Gas City streets, sessions, mail, packs, and daily spend guardrails.

| Needs You Decision Inbox | Gas City Agent Teams |
|---|---|
| ![Needs You decision inbox](docs-site/public/screenshots/needs-you.webp) | ![Gas City overview](docs-site/public/screenshots/gas-city.webp) |

### Browser access from WSL and Linux

Keep your projects on the host. [Install the headless service](#in-the-browser-on-wsl-or-a-linux-server) and open the private reader link on Windows. The service listens on `127.0.0.1`. For a remote machine, use an SSH tunnel or Tailscale Serve.

**0.7 preview** — Give selected projects a [separate editor link](./docs-site/guide/features/web-companion.md#editor-access). Look for the **Editor** badge to create an issue, change its assignee, priority or labels, close or reopen it, and answer questions. Existing reader links stay read-only.

| Create an issue in the browser | Explore the project’s Gas City |
|---|---|
| [![Browser issue form with priority, labels and assignee](docs-site/public/screenshots/web-create.webp)](./docs-site/guide/features/web-companion.md#editor-access) | [![Harbor agents, rigs, providers and issue workflow](docs-site/public/screenshots/web-city.webp)](./docs-site/guide/features/web-companion.md#project-details) |

The browser can also show [Git checkout details and saved run costs](./docs-site/guide/features/web-companion.md#project-details) for host-approved projects. Use the desktop to install tools and manage local, WSL and SSH environments.

| Tools & Updates | Environments & Web View |
|---|---|
| ![Tools & Updates with pinned versions](docs-site/public/screenshots/tools-updates.webp) | ![Environments & Web View companion server](docs-site/public/screenshots/environments-web.webp) |

#### Simulated Mobile Phone Access (Loopback Web View)

| Needs You | Live Progress Dashboard | Unified Work (Mobile Nav) |
|---|---|---|
| <img src="docs-site/public/screenshots/mobile-needs-you.webp" alt="Needs You inbox on a phone" width="240" /> | <img src="docs-site/public/screenshots/mobile-progress.webp" alt="Progress dashboard on a phone" width="240" /> | <img src="docs-site/public/screenshots/mobile-work.webp" alt="Unified Work list on a phone" width="240" /> |

---

## Supported Tools

Only **Beads (`bd`)** is required for issue tracking. Every other tool is optional, stores its own files in your project, and keeps working from the CLI even when BeadSpec+ is closed.

| Tool | Role in the Software Factory | Upstream Link | BeadSpec+ Guide |
|---|---|---|---|
| **Beads (`bd`)** | Durable issues, dependency graph, Dolt sync, formulas & orphans | [github.com/gastownhall/beads](https://github.com/gastownhall/beads) | [Relationship with bd](docs-site/guide/relationship-with-bd.md) |
| **OpenSpec** | Markdown change proposals, delta specs, validation & tasks | [openspec.dev](https://openspec.dev) · [GitHub](https://github.com/Fission-AI/OpenSpec) | [OpenSpec Browser](docs-site/guide/features/openspec-browser.md) |
| **Gas City (`gc`)** | Multi-agent teams, packs, formulas, mail & spend metrics | [gascity.com](https://gascity.com) · [Docs](https://docs.gascity.com) | [Gas City](docs-site/guide/features/gas-city.md) |
| **GitNexus** | Call graphs, execution flows, symbols & blast-radius impact | [npmjs.com/package/gitnexus](https://www.npmjs.com/package/gitnexus) | [GitNexus](docs-site/guide/features/gitnexus.md) |
| **Ruflo** *(optional)* | Cross-session agent memory (formerly Claude Flow; pluggable CLI) | [github.com/ruvnet/ruflo](https://github.com/ruvnet/ruflo) | [Ruflo Memory](docs-site/guide/features/ruflo-memory.md) |
| **CASS** *(opt-in)* | Search past coding-agent sessions (off by default, not bundled) | [Past Sessions Guide](docs-site/guide/features/past-sessions.md) | [Past Sessions](docs-site/guide/features/past-sessions.md) |
| **Issue Trackers** | Confirmed two-way sync & mapping for Linear, Jira, GitHub & GitLab | — | [Issue Trackers](docs-site/guide/features/issue-trackers.md) |
| **MCP Server** | Stdio `beadspec-mcp` for Claude Code, Codex, OpenCode & more | [Model Context Protocol](https://modelcontextprotocol.io) | [MCP Server](docs-site/guide/mcp-server.md) |

---

## Install or Build from Source

**Start working during setup.** After opening a project with Beads installed, choose **Show ready work** (developer) or **Open Progress** (manager) on the Tools page. Resume setup in **Settings → Your view** when you want to configure optional tools.

> **Not yet notarized or code-signed:** Pre-built GitHub Releases binaries are not yet notarized by Apple or signed for Windows SmartScreen. **We recommend building directly from source** whenever you have Rust and Bun installed.

### Option A (Recommended): Build from Source

**Fastest way — Tell this to your agent (Claude Code, Codex, OpenCode…):**

```text
Clone https://github.com/danmarc247/BeadSpecPlus.git and build BeadSpec+ locally for my OS.
1. Check prerequisites first (git, rustc/cargo via rustup, bun >= 1.2, bd >= 1.3, and on Linux the WebKitGTK/Tauri system dev packages). Ask before running sudo or installing system packages.
2. Run `bun install` and `bun run tauri build`.
3. When the build finishes, tell me the exact path to the built app bundle or installer, and how to launch it (or run `beadspec --server` for loopback Web View).
```

**Or build manually:** Prerequisites are [Git](https://git-scm.com), stable [Rust (`rustup`)](https://rustup.rs), [Bun `1.2+`](https://bun.sh), and [`bd` `1.3+`](https://github.com/gastownhall/beads/releases) (on Ubuntu/Debian also install `libwebkit2gtk-4.1-dev build-essential libssl-dev libayatana-appindicator3-dev librsvg2-dev pkg-config libxdo-dev`).

```bash
git clone https://github.com/danmarc247/BeadSpecPlus.git
cd BeadSpecPlus
bun install
bun run tauri build
```

#### In the browser, on WSL or a Linux server

`beadspec-server` needs no desktop, finds your projects by itself and runs as a service. Tell this to your agent inside WSL or on the server:

```text
Install headless BeadSpec+ here, so that I can open it in my web browser.
1. Download https://raw.githubusercontent.com/danmarc247/BeadSpecPlus/main/scripts/headless.sh and read it.
2. Run `bash headless.sh install --projects-in <the folder with my projects>`. Do not use sudo.
3. Check it with `bash headless.sh status`, then give me the link that `bash headless.sh link` prints.
```

On Linux with user systemd, the new installer restores the previous service and settings if an upgrade fails its health check. Access defaults to read-only. The 0.7 preview container bundles the Beads CLI for embedded projects. See [Installation](./docs-site/guide/installation.md#option-c-in-the-browser-for-wsl-and-linux-servers).

Run headless loopback Web View server (serving the built UI at `127.0.0.1:43173`):
```bash
bun run build:no-bindings
./src-tauri/target/release/beadspec --server --port 43173 --project /path/to/repo
```

### Option B: Pre-built Releases (GitHub)

Download installers from **[GitHub Releases](https://github.com/danmarc247/BeadSpecPlus/releases/latest)** (currently named `BeadSpec`):

- **macOS (Apple Silicon):** Drag `BeadSpec.app` to `/Applications`, then clear the Gatekeeper quarantine flag once:
  ```bash
  xattr -dr com.apple.quarantine /Applications/BeadSpec.app
  ```
- **Windows (x64):** Run `.msi` or `-setup.exe`; if SmartScreen warns, click **More info → Run anyway**.
- **Linux (x86_64):** Run the `.AppImage`, install the `.deb` (`libwebkit2gtk-4.1-0` required), or install the `.rpm`.

Full platform notes live in **[Installation & Building from Source](https://danmarc247.github.io/BeadSpecPlus/guide/installation)**.

---

## Why BeadSpec+

BeadSpec+ is based on **[BeadSpec](https://github.com/boardthatpowder/BeadSpec)** by **Dean Hart** ([original site](https://boardthatpowder.github.io/BeadSpec/)). Thank you, Dean Hart, for creating BeadSpec and publishing it under an open license.

The **+** represents everything added in this separate project: OLED-first design system, Software Factory onboarding & Learn, Gas City agent supervision & spend guardrails, Progress & Cost Analysis dashboards, Needs You decision inbox, OpenSpec Review Loop / worktrees / coverage / context packs, confirmed two-way tracker sync, loopback Web View & headless `--server`, unified Local/WSL/SSH environments, `beadspec-mcp`, and strict privacy/connection audit tests.

---

## Architecture

| Layer | Technology |
|---|---|
| Desktop & CLI Server | [Tauri 2.0](https://v2.tauri.app) + Rust (`tokio`, `reqwest`/`rustls`, `specta`, `tauri-specta`, `rmcp`) |
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS v4, TanStack Query, TanStack Virtual, Zustand, React Flow |
| Adapter Boundaries | Isolated internal adapters for Radix UI, Lucide icons, `@dnd-kit`, fonts, and IPC (`src/lib/ipc/*` + `src/lib/ipcTransport.ts`) enforced by unit tests |
| Privacy & Security | Zero telemetry; `src/connections.test.ts` audits every outbound host, socket bind, network crate, and spawned CLI; usage statistics disabled on spawned tools |
| Documentation Site | VitePress (`docs-site/`) in OLED-default + Light mode, automatically deployed to GitHub Pages |

---

## License

Dual-licensed under **MIT OR Apache-2.0**. See [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES) and **Settings → Credits** for bundled dependencies and integrated tools.

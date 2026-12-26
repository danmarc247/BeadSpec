---
layout: home

hero:
  name: BeadSpec+
  text: The control plane for your AI software factory
  tagline: True OLED black by default (toggleable to Light). Plan with OpenSpec, track dependencies with Beads, supervise Gas City agent teams, map code with GitNexus, and analyze token spend — locally, in WSL, over SSH, or via Web View.
  image:
    src: /screenshots/progress.webp
    alt: BeadSpec+ Progress dashboard in OLED black showing active work, plan completion, and cost summary
  actions:
    - theme: brand
      text: Download & Build v0.6.0
      link: /guide/installation
    - theme: alt
      text: Why a Software Factory?
      link: /guide/software-factories
    - theme: alt
      text: GitHub Repository
      link: https://github.com/danmarc247/BeadSpecPlus

features:
  - icon: 🏭
    title: Spec-Driven Software Factory
    details: Connect written OpenSpec plans, Beads dependency graphs, coding agents, and human verification checks in plain repository files — never trapped in chat threads.
  - icon: 💸
    title: Cost & Token Efficiency
    details: Track spend, input/output/cache tokens, pricey stalled specs, and token-efficient quick wins across Gas City, agent runs, and opt-in local agent logs.
  - icon: 🧭
    title: Unified Work & Kanban Board
    details: Switch inline between All, Focus, Ready, and Board views with instant filtering, workspace scoping, split tabs, and an interactive React Flow dependency graph.
  - icon: 🤖
    title: Multi-Agent Supervision
    details: Follow Gas City agent streets, inspect agent sessions, answer human checkpoints in Needs you, enforce daily spend guardrails, and review OpenSpec changes turn by turn.
  - icon: 🌐
    title: Local, WSL, SSH & Web View
    details: Open repositories on this machine, inside WSL, or over SSH, and optionally run the loopback Web View companion or headless `beadspec --server` over Tailscale or SSH tunnels.
  - icon: 🔒
    title: Private & Repository-Owned
    details: Zero telemetry, zero cloud lock-in, and usage statistics disabled on spawned CLIs. Every file stays inside your repo and keeps working from the CLI even when BeadSpec+ is closed.
---

<script setup>
import { withBase } from 'vitepress'
</script>

<section class="bs-section">
  <div class="bs-section-head">
    <span class="bs-eyebrow">Why a Software Factory</span>
    <h2>Move beyond scattered chat prompts to an inspectable delivery line</h2>
    <p class="bs-lead">
      When coding agents run in parallel, ad-hoc chat sessions lose state, repeat mistakes, and hide what blocks release.
      BeadSpec+ brings your plans, work graph, agent teams, code impact, and costs into one calm control window — with both <strong>Developer</strong> and <strong>Project Manager</strong> wording.
    </p>
  </div>
  <div class="bs-grid-2">
    <div class="bs-card">
      <img class="bs-shot" :src="withBase('/screenshots/first-setup.webp')" alt="BeadSpec+ First Setup explaining why a software factory matters and how the six stages connect" loading="lazy" />
      <h3>Six clear stages from plan to shipped code</h3>
      <p>
        Write a change in OpenSpec, import tasks into Beads, let developers or Gas City agents claim ready work, check blast radius with GitNexus, verify through the Agent Review Loop, and follow progress in real time.
      </p>
      <div class="bs-link-row">
        <a href="./guide/software-factories">Read: Software Factories →</a>
        <a href="./guide/how-the-tools-fit">How the tools fit →</a>
      </div>
    </div>
    <div class="bs-card">
      <img class="bs-shot" :src="withBase('/screenshots/learn.webp')" alt="BeadSpec+ built-in Learn dialog explaining software factories and every integrated tool" loading="lazy" />
      <h3>Built-in Learn &amp; interactive sample project</h3>
      <p>
        Try every workflow safely inside the bundled Harbor sample project without touching your own repositories. Switch between Developer and Project Manager wording at any time.
      </p>
      <div class="bs-link-row">
        <a href="./guide/features/learn">Explore Learn →</a>
        <a href="./guide/quick-start">Quick Start →</a>
      </div>
    </div>
  </div>
</section>

<section class="bs-section">
  <div class="bs-section-head">
    <span class="bs-eyebrow">Overviews &amp; Dashboards</span>
    <h2>See real delivery progress, token ROI, and human bottlenecks at a glance</h2>
    <p class="bs-lead">
      Every view shares the OLED-first design system (with one-click Light, Dark, and Cream themes), responsive sidebar/rail navigation, and keyboard-first controls.
    </p>
  </div>
  <div class="bs-grid-2">
    <div class="bs-card">
      <img class="bs-shot" :src="withBase('/screenshots/progress.webp')" alt="Progress dashboard showing active items, plan completion bars, and cost summary" loading="lazy" />
      <h3>Progress Dashboard</h3>
      <p>
        Follow open plans, active tasks, what finished since your last visit, and attributed spend per plan in one live overview.
      </p>
      <div class="bs-link-row">
        <a href="./guide/features/views">Views &amp; Progress →</a>
      </div>
    </div>
    <div class="bs-card">
      <img class="bs-shot" :src="withBase('/screenshots/costs.webp')" alt="Cost Analysis view highlighting spend, cache reuse, pricey stalled specs, and quick wins" loading="lazy" />
      <h3>Cost Analysis View</h3>
      <p>
        Answer practical engineering economics questions: <em>Which spec was pricey and stalled? Which quick wins were token-efficient?</em> Combines Gas City, agent runs, and opt-in local agent logs.
      </p>
      <div class="bs-link-row">
        <a href="./guide/features/cost-analysis">Cost Analysis Guide →</a>
      </div>
    </div>
    <div class="bs-card">
      <img class="bs-shot" :src="withBase('/screenshots/needs-you.webp')" alt="Needs you inbox collecting questions, stuck agents, and decisions sorted by downstream impact" loading="lazy" />
      <h3>Needs You Inbox</h3>
      <p>
        Collects human questions, stuck work, agent permissions, and finished plans — sorted by how many downstream tasks each decision unblocks.
      </p>
      <div class="bs-link-row">
        <a href="./guide/features/needs-you">Needs You Guide →</a>
      </div>
    </div>
    <div class="bs-card">
      <img class="bs-shot" :src="withBase('/screenshots/gas-city.webp')" alt="Gas City agent teams overview with city map, sessions, and daily spend guardrails" loading="lazy" />
      <h3>Gas City Agent Teams</h3>
      <p>
        Monitor running agents across local, WSL, and SSH cities, inspect live mail and sessions, dispatch work, and enforce optional daily spend auto-suspend guardrails.
      </p>
      <div class="bs-link-row">
        <a href="./guide/features/gas-city">Gas City Guide →</a>
        <a href="https://gascity.com" target="_blank" rel="noreferrer">gascity.com ↗</a>
      </div>
    </div>
  </div>
</section>

<section class="bs-section">
  <div class="bs-section-head">
    <span class="bs-eyebrow">Work, Specs &amp; Code Intelligence</span>
    <h2>From OpenSpec proposals and review loops to issues, boards, and graphs</h2>
    <p class="bs-lead">
      Inspect specifications, run turn-based human↔agent review batches, manage isolated change worktrees, and trace dependencies visually.
    </p>
  </div>
  <div class="bs-grid-2">
    <div class="bs-card">
      <img class="bs-shot" :src="withBase('/screenshots/openspec-review.webp')" alt="OpenSpec Change detail with documents, path progress, checks, and Agent Review Loop" loading="lazy" />
      <h3>OpenSpec Browser &amp; Agent Review Loop</h3>
      <p>
        Review proposals, specs, designs, and tasks side by side. Anchor inline comments to exact quotes, inspect what changed between review turns, create isolated change worktrees, and sync missing Beads issues in one click.
      </p>
      <div class="bs-link-row">
        <a href="./guide/features/openspec-browser">OpenSpec Guide →</a>
        <a href="https://openspec.dev" target="_blank" rel="noreferrer">openspec.dev ↗</a>
      </div>
    </div>
    <div class="bs-card">
      <img class="bs-shot" :src="withBase('/screenshots/task-detail.webp')" alt="Unified Work view with inline All/Focus/Ready/Board bar, issue list, and full issue detail panel" loading="lazy" />
      <h3>Unified Work &amp; Split Workspace</h3>
      <p>
        Switch inline between <strong>All</strong>, <strong>Focus</strong>, <strong>Ready</strong>, and <strong>Board</strong>, split panes with drag-and-drop tabs, view per-issue costs, and sync two-way with Linear, Jira, GitHub, or GitLab.
      </p>
      <div class="bs-link-row">
        <a href="./guide/features/task-list">Task List →</a>
        <a href="./guide/features/task-detail">Task Detail →</a>
        <a href="./guide/features/issue-trackers">Trackers →</a>
      </div>
    </div>
    <div class="bs-card">
      <img class="bs-shot" :src="withBase('/screenshots/board.webp')" alt="Kanban Board view showing issue cards organized by status, assignee, priority, or plan" loading="lazy" />
      <h3>Kanban Board</h3>
      <p>
        Group cards by status, assignee, priority, or OpenSpec plan. Drag cards or use keyboard shortcuts with full undo support and guardrail checks.
      </p>
      <div class="bs-link-row">
        <a href="./guide/features/views">Board &amp; Views →</a>
      </div>
    </div>
    <div class="bs-card">
      <img class="bs-shot" :src="withBase('/screenshots/dependency-graph.webp')" alt="Interactive React Flow dependency graph showing upstream blockers and downstream work" loading="lazy" />
      <h3>Interactive Dependency Graph</h3>
      <p>
        Visualize upstream blockers and downstream impact for any issue, plus code call flows and blast-radius analysis powered by GitNexus.
      </p>
      <div class="bs-link-row">
        <a href="./guide/features/dependency-graph">Dependency Graph →</a>
        <a href="./guide/features/gitnexus">GitNexus Code Maps →</a>
      </div>
    </div>
  </div>
</section>

<section class="bs-section">
  <div class="bs-section-head">
    <span class="bs-eyebrow">Tooling, Environments &amp; Web View</span>
    <h2>Dependency-ordered setup, pinned versions, and secure loopback Web View</h2>
    <p class="bs-lead">
      Install or update every CLI tool in dependency order locally, in WSL, or over SSH — and run BeadSpec+ as a headless loopback server (`beadspec --server`) when you want browser access.
    </p>
  </div>
  <div class="bs-grid-2">
    <div class="bs-card">
      <img class="bs-shot" :src="withBase('/screenshots/tools-updates.webp')" alt="Tools & Updates settings showing installed versions, pinned project versions, and Set up all" loading="lazy" />
      <h3>Tools &amp; Updates</h3>
      <p>
        Inspect installed versions, align to project-pinned tool versions (<code>.beadspec-tools.json</code>, <code>mise.toml</code>, <code>.tool-versions</code>), and preview every install or update command before running.
      </p>
      <div class="bs-link-row">
        <a href="./guide/features/tools-and-updates">Tools &amp; Updates Guide →</a>
      </div>
    </div>
    <div class="bs-card">
      <img class="bs-shot" :src="withBase('/screenshots/environments-web.webp')" alt="Environments & Web View settings showing Local, WSL, SSH hosts, and loopback companion server" loading="lazy" />
      <h3>Environments &amp; Web View</h3>
      <p>
        Manage Local, WSL, and SSH environments in one place. Turn on the strictly loopback (<code>127.0.0.1</code>) Web View companion or headless CLI server with per-session bearer auth, live SSE, and multi-project observation.
      </p>
      <div class="bs-link-row">
        <a href="./guide/features/web-companion">Web View &amp; CLI Server →</a>
        <a href="./guide/features/projects">Environments →</a>
      </div>
    </div>
  </div>
</section>

<section class="bs-section">
  <div class="bs-section-head">
    <span class="bs-eyebrow">Open Ecosystem</span>
    <h2>Built on independent open-source tools — link straight to every upstream project</h2>
    <p class="bs-lead">
      BeadSpec+ builds on <a href="https://github.com/boardthatpowder/BeadSpec" target="_blank" rel="noreferrer">BeadSpec</a> by Dean Hart and integrates openly with every tool below. Only <strong>Beads</strong> is required; every other integration is optional.
    </p>
  </div>
  <div class="bs-grid-3">
    <div class="bs-card">
      <h3>Beads (<code>bd</code>)</h3>
      <p>Git-friendly, Dolt-backed issue tracker and dependency graph. The durable backbone of your work list.</p>
      <div class="bs-link-row">
        <a href="./guide/relationship-with-bd">BeadSpec+ Guide →</a>
        <a href="https://github.com/gastownhall/beads" target="_blank" rel="noreferrer">GitHub ↗</a>
      </div>
    </div>
    <div class="bs-card">
      <h3>OpenSpec</h3>
      <p>Markdown specifications, delta requirements, validation, and structured task lists living right inside your repo.</p>
      <div class="bs-link-row">
        <a href="./guide/features/openspec-browser">OpenSpec Guide →</a>
        <a href="https://openspec.dev" target="_blank" rel="noreferrer">openspec.dev ↗</a>
        <a href="https://github.com/Fission-AI/OpenSpec" target="_blank" rel="noreferrer">GitHub ↗</a>
      </div>
    </div>
    <div class="bs-card">
      <h3>Gas City (<code>gc</code>)</h3>
      <p>Multi-agent orchestration with streets, houses, packs, formulas, mail, and per-session token metrics.</p>
      <div class="bs-link-row">
        <a href="./guide/features/gas-city">Gas City Guide →</a>
        <a href="https://gascity.com" target="_blank" rel="noreferrer">gascity.com ↗</a>
        <a href="https://docs.gascity.com" target="_blank" rel="noreferrer">Docs ↗</a>
      </div>
    </div>
    <div class="bs-card">
      <h3>GitNexus</h3>
      <p>Static call graph, execution flows, symbol inspection, and blast-radius impact analysis locally and over SSH.</p>
      <div class="bs-link-row">
        <a href="./guide/features/gitnexus">GitNexus Guide →</a>
        <a href="https://www.npmjs.com/package/gitnexus" target="_blank" rel="noreferrer">npm ↗</a>
      </div>
    </div>
    <div class="bs-card">
      <h3>Ruflo &amp; Shared Memory</h3>
      <p>Optional cross-session agent notes via <code>ruvnet/ruflo</code> (formerly Claude Flow) or any compatible CLI adapter.</p>
      <div class="bs-link-row">
        <a href="./guide/features/ruflo-memory">Memory Guide →</a>
        <a href="https://github.com/ruvnet/ruflo" target="_blank" rel="noreferrer">GitHub ↗</a>
      </div>
    </div>
    <div class="bs-card">
      <h3>MCP, Coding Agents &amp; Trackers</h3>
      <p>Stdio MCP server (<code>beadspec-mcp</code>), Claude Code / Codex / OpenCode integration, CASS past sessions, and two-way sync for Linear, Jira, GitHub &amp; GitLab.</p>
      <div class="bs-link-row">
        <a href="./guide/mcp-server">MCP Server →</a>
        <a href="./guide/coding-agents">Coding Agents →</a>
        <a href="./guide/features/issue-trackers">Trackers →</a>
      </div>
    </div>
  </div>
</section>

<section class="bs-section">
  <div class="bs-callout">
    <span class="bs-eyebrow">Download or Build from Source (v0.6.0)</span>
    <h2 style="margin:0;border:none;padding:0;">Not yet notarized — building from source is recommended</h2>
    <p class="bs-lead">
      Pre-built installers for macOS, Windows, and Linux are published on GitHub Releases, but are <strong>not yet Apple-notarized or Authenticode-signed</strong>.
      We encourage building directly from source with Rust and Bun — or follow the quick one-time macOS/Windows bypass steps in the installation guide.
    </p>
    <pre><code>git clone https://github.com/danmarc247/BeadSpecPlus.git
cd BeadSpecPlus
bun install
bun run tauri build</code></pre>
    <div class="bs-link-row">
      <a href="./guide/installation">Full Install &amp; Build Instructions →</a>
      <a href="https://github.com/danmarc247/BeadSpecPlus/releases/latest" target="_blank" rel="noreferrer">GitHub Releases ↗</a>
      <a href="https://github.com/danmarc247/BeadSpecPlus" target="_blank" rel="noreferrer">Source Repository ↗</a>
      <a href="./guide/privacy">Privacy &amp; Security Audit →</a>
    </div>
  </div>
</section>

<script setup lang="ts">
import { withBase } from 'vitepress'
import FactoryFitQuiz from './FactoryFitQuiz.vue'
</script>

<template>
  <div class="ibm-landing">
    <!-- LEADSPACE -->
    <section class="ibm-leadspace">
      <div class="ibm-container">
        <div class="ibm-lead-grid">
          <div>
            <span class="ibm-eyebrow">BeadSpec+ v0.6.0 · Open Control Plane</span>
            <h1 class="ibm-display">
              Plan, track, and steer <strong>AI-assisted software delivery</strong>
            </h1>
            <p class="ibm-lead-copy">
              BeadSpec+ turns written specifications, task dependencies, and autonomous coding agents into one inspectable workflow.
              See what is ready, what is blocked, what waits for a human decision, and what it costs — directly inside your own repository.
            </p>
            <div class="ibm-cta-row">
              <a class="ibm-btn ibm-btn-primary" :href="withBase('/demo')">
                <span>Try the simulation</span>
                <span aria-hidden="true">→</span>
              </a>
              <a class="ibm-btn ibm-btn-secondary" :href="withBase('/fit-check')">
                <span>Do I need a software factory?</span>
                <span aria-hidden="true">→</span>
              </a>
            </div>
            <div class="ibm-sub-links">
              <a class="ibm-inline-link" :href="withBase('/guide/installation')">Download &amp; Build v0.6.0 →</a>
              <a class="ibm-inline-link" :href="withBase('/guide/software-factories')">Why a Software Factory? →</a>
            </div>
          </div>

          <div class="ibm-lead-media">
            <img
              :src="withBase('/screenshots/progress.webp')"
              alt="BeadSpec+ Progress dashboard in OLED black showing active items, plan completion, and cost summary"
            />
            <div class="ibm-media-caption">
              <span><strong>Progress Dashboard</strong> · True OLED Black default (toggleable to Light)</span>
              <span>Harbor Sample Project</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 4-COLUMN ARCHITECTURAL FACT RAIL -->
    <section class="ibm-fact-rail" aria-label="Core principles">
      <div class="ibm-container">
        <div class="ibm-fact-grid">
          <div class="ibm-fact-cell">
            <span class="ibm-fact-kicker">01 · Ownership</span>
            <span class="ibm-fact-value">100% Repository-Owned</span>
            <span class="ibm-fact-desc">Plain Markdown specs and Beads issues in your repo. Zero cloud lock-in, telemetry off.</span>
          </div>
          <div class="ibm-fact-cell">
            <span class="ibm-fact-kicker">02 · Modularity</span>
            <span class="ibm-fact-value">Only Beads Required</span>
            <span class="ibm-fact-desc">Add OpenSpec, Gas City, GitNexus, Ruflo, or issue trackers only when they earn their keep.</span>
          </div>
          <div class="ibm-fact-cell">
            <span class="ibm-fact-kicker">03 · Environments</span>
            <span class="ibm-fact-value">Local, WSL, SSH &amp; Web</span>
            <span class="ibm-fact-desc">Run natively on macOS, Windows, and Linux or expose a strictly loopback <code>127.0.0.1</code> Web View.</span>
          </div>
          <div class="ibm-fact-cell">
            <span class="ibm-fact-kicker">04 · Economics</span>
            <span class="ibm-fact-value">Cost Analysis &amp; Guardrails</span>
            <span class="ibm-fact-desc">Attribute token spend per spec and enforce optional daily budget auto-suspend caps.</span>
          </div>
        </div>
      </div>
    </section>

    <!-- 6-TILE CAPABILITY GRID (IBM CARBON HAIRLINE STYLE) -->
    <section class="ibm-band">
      <div class="ibm-container">
        <div class="ibm-split">
          <div class="ibm-rail">
            <span class="ibm-eyebrow">What BeadSpec+ Does</span>
            <h2 class="ibm-section-title">One control plane across six delivery stages</h2>
            <p class="ibm-section-lead">
              Instead of piecing together work state from scattered chat windows and terminal tabs, every stage of AI-assisted delivery stays inspectable in one calm interface.
            </p>
            <a class="ibm-inline-link" :href="withBase('/guide/how-the-tools-fit')">See how the tools fit together →</a>
          </div>

          <div class="ibm-tile-grid-3">
            <a class="ibm-tile" :href="withBase('/guide/features/openspec-browser')">
              <div>
                <div class="ibm-tile-num">01 / SPECIFY</div>
                <h3>Written Specs to Tasks</h3>
                <p>Turn OpenSpec Markdown proposals and delta requirements into ordered Beads tasks with explicit blockers.</p>
              </div>
              <div class="ibm-tile-foot">
                <span>OpenSpec Browser</span>
                <span class="ibm-tile-arrow" aria-hidden="true">→</span>
              </div>
            </a>

            <a class="ibm-tile" :href="withBase('/guide/features/needs-you')">
              <div>
                <div class="ibm-tile-num">02 / DECIDE</div>
                <h3>Needs You Inbox</h3>
                <p>Collect every human question, stuck agent, permission request, and review turn sorted by downstream impact.</p>
              </div>
              <div class="ibm-tile-foot">
                <span>Needs You Guide</span>
                <span class="ibm-tile-arrow" aria-hidden="true">→</span>
              </div>
            </a>

            <a class="ibm-tile" :href="withBase('/guide/features/views')">
              <div>
                <div class="ibm-tile-num">03 / EXECUTE</div>
                <h3>Lists, Boards &amp; Graphs</h3>
                <p>Switch inline between All, Focus, Ready, and Kanban Board views and trace blockers visually.</p>
              </div>
              <div class="ibm-tile-foot">
                <span>Unified Work</span>
                <span class="ibm-tile-arrow" aria-hidden="true">→</span>
              </div>
            </a>

            <a class="ibm-tile" :href="withBase('/guide/features/cost-analysis')">
              <div>
                <div class="ibm-tile-num">04 / MEASURE</div>
                <h3>Spend &amp; Token ROI</h3>
                <p>Spot pricey stalled specs alongside token-efficient quick wins, and set daily spend auto-suspend guardrails.</p>
              </div>
              <div class="ibm-tile-foot">
                <span>Cost Analysis</span>
                <span class="ibm-tile-arrow" aria-hidden="true">→</span>
              </div>
            </a>

            <a class="ibm-tile" :href="withBase('/guide/features/gitnexus')">
              <div>
                <div class="ibm-tile-num">05 / VERIFY</div>
                <h3>Code Impact &amp; Review</h3>
                <p>Inspect call flows and blast radius with GitNexus and run turn-based human↔agent spec review loops.</p>
              </div>
              <div class="ibm-tile-foot">
                <span>GitNexus Code Maps</span>
                <span class="ibm-tile-arrow" aria-hidden="true">→</span>
              </div>
            </a>

            <a class="ibm-tile" :href="withBase('/guide/features/web-companion')">
              <div>
                <div class="ibm-tile-num">06 / CONNECT</div>
                <h3>Local, WSL, SSH &amp; Web</h3>
                <p>Work where your code lives and optionally run the loopback Web View companion or headless <code>beadspec --server</code>.</p>
              </div>
              <div class="ibm-tile-foot">
                <span>Environments &amp; Web</span>
                <span class="ibm-tile-arrow" aria-hidden="true">→</span>
              </div>
            </a>
          </div>
        </div>
      </div>
    </section>

    <!-- HONEST FIT CHECK QUESTIONNAIRE -->
    <section id="do-i-need-a-software-factory" class="ibm-band ibm-band-alt">
      <div class="ibm-container">
        <div class="ibm-split">
          <div class="ibm-rail">
            <span class="ibm-eyebrow">Honest Assessment</span>
            <h2 class="ibm-section-title">Do you actually need a software factory?</h2>
            <p class="ibm-section-lead">
              BeadSpec+ is an option, not a requirement. If a single coding agent and plain Git already work smoothly for you, adding a control plane is overkill.
            </p>
            <a class="ibm-inline-link" :href="withBase('/fit-check')">Open standalone questionnaire →</a>
          </div>

          <div>
            <FactoryFitQuiz />
          </div>
        </div>
      </div>
    </section>

    <!-- OVERVIEWS & SPEND ECONOMICS -->
    <section class="ibm-band">
      <div class="ibm-container">
        <div class="ibm-split">
          <div class="ibm-rail">
            <span class="ibm-eyebrow">Overviews &amp; Spend Control</span>
            <h2 class="ibm-section-title">Delivery progress, human bottlenecks, and token economics</h2>
            <p class="ibm-section-lead">
              Every view shares the OLED-first design system (with Light, Dark, and Cream themes), responsive sidebar/rail navigation, and keyboard-first controls.
            </p>
            <a class="ibm-inline-link" :href="withBase('/demo')">Explore in the simulation →</a>
          </div>

          <div class="ibm-shot-grid">
            <article class="ibm-shot-card">
              <div class="ibm-shot-frame">
                <img :src="withBase('/screenshots/progress.webp')" alt="Progress dashboard showing active items, plan completion bars, and cost summary" loading="lazy" />
              </div>
              <div class="ibm-shot-body">
                <h3>Progress Dashboard</h3>
                <p>Follow open plans, active tasks, what finished since your last visit, and attributed spend per plan in one live overview.</p>
                <div class="ibm-link-row">
                  <a :href="withBase('/guide/features/views')">Views &amp; Progress →</a>
                </div>
              </div>
            </article>

            <article class="ibm-shot-card">
              <div class="ibm-shot-frame">
                <img :src="withBase('/screenshots/costs.webp')" alt="Cost Analysis view highlighting spend, cache reuse, pricey stalled specs, and quick wins" loading="lazy" />
              </div>
              <div class="ibm-shot-body">
                <h3>Cost Analysis &amp; Token ROI</h3>
                <p>Answer practical engineering economics questions: which spec was pricey and stalled, and which quick wins were token-efficient?</p>
                <div class="ibm-link-row">
                  <a :href="withBase('/guide/features/cost-analysis')">Cost Analysis Guide →</a>
                </div>
              </div>
            </article>

            <article class="ibm-shot-card">
              <div class="ibm-shot-frame">
                <img :src="withBase('/screenshots/needs-you.webp')" alt="Needs you inbox collecting questions, stuck agents, and decisions sorted by downstream impact" loading="lazy" />
              </div>
              <div class="ibm-shot-body">
                <h3>Needs You Inbox</h3>
                <p>Collects human questions, stuck work, agent permissions, and finished plans — sorted by how many downstream tasks each decision unblocks.</p>
                <div class="ibm-link-row">
                  <a :href="withBase('/guide/features/needs-you')">Needs You Guide →</a>
                </div>
              </div>
            </article>

            <article class="ibm-shot-card">
              <div class="ibm-shot-frame">
                <img :src="withBase('/screenshots/gas-city.webp')" alt="Gas City agent teams overview with city map, sessions, and daily spend guardrails" loading="lazy" />
              </div>
              <div class="ibm-shot-body">
                <h3>Gas City Teams &amp; Spend Guardrails</h3>
                <p>Monitor running agents across local, WSL, and SSH cities, inspect live mail and sessions, and enforce daily spend auto-suspend caps.</p>
                <div class="ibm-link-row">
                  <a :href="withBase('/guide/features/gas-city')">Gas City Guide →</a>
                  <a href="https://gascity.com" target="_blank" rel="noreferrer">gascity.com ↗</a>
                </div>
              </div>
            </article>
          </div>
        </div>
      </div>
    </section>

    <!-- SPECS, WORK & CODE INTELLIGENCE -->
    <section class="ibm-band ibm-band-alt">
      <div class="ibm-container">
        <div class="ibm-split">
          <div class="ibm-rail">
            <span class="ibm-eyebrow">Specs, Work &amp; Code Maps</span>
            <h2 class="ibm-section-title">From OpenSpec review loops to boards and dependency graphs</h2>
            <p class="ibm-section-lead">
              Review requirements inline against main specs, manage isolated change worktrees, switch work modes without losing context, and trace blast radius.
            </p>
            <a class="ibm-inline-link" :href="withBase('/guide/features/openspec-browser')">OpenSpec Review Guide →</a>
          </div>

          <div class="ibm-shot-grid">
            <article class="ibm-shot-card">
              <div class="ibm-shot-frame">
                <img :src="withBase('/screenshots/openspec-review.webp')" alt="OpenSpec Change detail with documents, path progress, checks, and Agent Review Loop" loading="lazy" />
              </div>
              <div class="ibm-shot-body">
                <h3>OpenSpec Browser &amp; Review Loop</h3>
                <p>Review proposals, delta specs, designs, and tasks side by side. Anchor inline comments to exact quotes and sync missing Beads issues in one click.</p>
                <div class="ibm-link-row">
                  <a :href="withBase('/guide/features/openspec-browser')">OpenSpec Guide →</a>
                  <a href="https://openspec.dev" target="_blank" rel="noreferrer">openspec.dev ↗</a>
                </div>
              </div>
            </article>

            <article class="ibm-shot-card">
              <div class="ibm-shot-frame">
                <img :src="withBase('/screenshots/task-detail.webp')" alt="Unified Work view with inline All/Focus/Ready/Board bar, issue list, and full issue detail panel" loading="lazy" />
              </div>
              <div class="ibm-shot-body">
                <h3>Unified Work &amp; Split Workspace</h3>
                <p>Switch inline between All, Focus, Ready, and Board, split panes with drag-and-drop tabs, view per-issue costs, and sync two-way with external trackers.</p>
                <div class="ibm-link-row">
                  <a :href="withBase('/guide/features/task-list')">Task List →</a>
                  <a :href="withBase('/guide/features/task-detail')">Task Detail →</a>
                  <a :href="withBase('/guide/features/issue-trackers')">Trackers →</a>
                </div>
              </div>
            </article>

            <article class="ibm-shot-card">
              <div class="ibm-shot-frame">
                <img :src="withBase('/screenshots/board.webp')" alt="Kanban Board view showing issue cards organized by status, assignee, priority, or plan" loading="lazy" />
              </div>
              <div class="ibm-shot-body">
                <h3>Kanban Board</h3>
                <p>Group cards by status, assignee, priority, or OpenSpec plan. Drag cards or use keyboard shortcuts with full undo support and guardrail checks.</p>
                <div class="ibm-link-row">
                  <a :href="withBase('/guide/features/views')">Board &amp; Views →</a>
                </div>
              </div>
            </article>

            <article class="ibm-shot-card">
              <div class="ibm-shot-frame">
                <img :src="withBase('/screenshots/dependency-graph.webp')" alt="Interactive React Flow dependency graph showing upstream blockers and downstream work" loading="lazy" />
              </div>
              <div class="ibm-shot-body">
                <h3>Dependency Graph &amp; Code Maps</h3>
                <p>Visualize upstream blockers and downstream impact for any issue, plus code call flows and blast-radius analysis powered by GitNexus.</p>
                <div class="ibm-link-row">
                  <a :href="withBase('/guide/features/dependency-graph')">Dependency Graph →</a>
                  <a :href="withBase('/guide/features/gitnexus')">GitNexus →</a>
                </div>
              </div>
            </article>
          </div>
        </div>
      </div>
    </section>

    <!-- ONBOARDING, TOOLING & WEB VIEW -->
    <section class="ibm-band">
      <div class="ibm-container">
        <div class="ibm-split">
          <div class="ibm-rail">
            <span class="ibm-eyebrow">Onboarding, Tools &amp; Web View</span>
            <h2 class="ibm-section-title">Clear setup, pinned CLI versions, and loopback Web View</h2>
            <p class="ibm-section-lead">
              Learn safely in the Harbor sample project, keep tool versions aligned across hosts, and run <code>beadspec --server</code> whenever you want browser access.
            </p>
            <a class="ibm-inline-link" :href="withBase('/guide/features/tools-and-updates')">Tools &amp; Updates Guide →</a>
          </div>

          <div class="ibm-shot-grid">
            <article class="ibm-shot-card">
              <div class="ibm-shot-frame">
                <img :src="withBase('/screenshots/first-setup.webp')" alt="BeadSpec+ First Setup explaining why a software factory matters and how the six stages connect" loading="lazy" />
              </div>
              <div class="ibm-shot-body">
                <h3>First Setup &amp; Built-In Learn</h3>
                <p>Switch between Developer and Project Manager wording at any time, and explore every workflow safely in the bundled Harbor sample project.</p>
                <div class="ibm-link-row">
                  <a :href="withBase('/guide/software-factories')">Software Factories →</a>
                  <a :href="withBase('/guide/features/learn')">Learn Dialog →</a>
                </div>
              </div>
            </article>

            <article class="ibm-shot-card">
              <div class="ibm-shot-frame">
                <img :src="withBase('/screenshots/learn.webp')" alt="BeadSpec+ built-in Learn dialog explaining software factories and every integrated tool" loading="lazy" />
              </div>
              <div class="ibm-shot-body">
                <h3>Interactive Sample Walkthroughs</h3>
                <p>Built-in introductions walk through specs, issues, boards, agent teams, and code maps without touching your own repositories.</p>
                <div class="ibm-link-row">
                  <a :href="withBase('/guide/quick-start')">Quick Start →</a>
                </div>
              </div>
            </article>

            <article class="ibm-shot-card">
              <div class="ibm-shot-frame">
                <img :src="withBase('/screenshots/tools-updates.webp')" alt="Tools & Updates settings showing installed versions, pinned project versions, and Set up all" loading="lazy" />
              </div>
              <div class="ibm-shot-body">
                <h3>Tools &amp; Pinned Versions</h3>
                <p>Inspect installed CLI versions, align to project pins (<code>.beadspec-tools.json</code>, <code>mise.toml</code>, <code>.tool-versions</code>), and preview every command before running.</p>
                <div class="ibm-link-row">
                  <a :href="withBase('/guide/features/tools-and-updates')">Tools &amp; Updates →</a>
                </div>
              </div>
            </article>

            <article class="ibm-shot-card">
              <div class="ibm-shot-frame">
                <img :src="withBase('/screenshots/environments-web.webp')" alt="Environments & Web View settings showing Local, WSL, SSH hosts, and loopback companion server" loading="lazy" />
              </div>
              <div class="ibm-shot-body">
                <h3>Environments &amp; Loopback Web View</h3>
                <p>Manage Local, WSL, and SSH environments in one place, and turn on the opt-in <code>127.0.0.1</code> Web View companion with per-session bearer auth.</p>
                <div class="ibm-link-row">
                  <a :href="withBase('/guide/features/web-companion')">Web View &amp; CLI Server →</a>
                  <a :href="withBase('/guide/features/projects')">Environments →</a>
                </div>
              </div>
            </article>
          </div>
        </div>
      </div>
    </section>

    <!-- OPEN ECOSYSTEM HAIRLINE GRID -->
    <section class="ibm-band ibm-band-alt">
      <div class="ibm-container">
        <div class="ibm-split">
          <div class="ibm-rail">
            <span class="ibm-eyebrow">Open Ecosystem</span>
            <h2 class="ibm-section-title">Built on independent open-source tools</h2>
            <p class="ibm-section-lead">
              BeadSpec+ builds on <a class="ibm-inline-link" href="https://github.com/boardthatpowder/BeadSpec" target="_blank" rel="noreferrer">BeadSpec ↗</a> by Dean Hart and integrates openly with every tool on the right. Only <strong>Beads</strong> is required.
            </p>
            <a class="ibm-inline-link" :href="withBase('/guide/integrations')">All Integrations →</a>
          </div>

          <div class="ibm-tile-grid-2">
            <div class="ibm-tile">
              <div>
                <div class="ibm-tile-num">REQUIRED BACKBONE</div>
                <h3>Beads (<code>bd</code>)</h3>
                <p>Git-friendly, Dolt-backed issue tracker and dependency graph. The durable backbone of your work list.</p>
              </div>
              <div class="ibm-link-row">
                <a :href="withBase('/guide/relationship-with-bd')">BeadSpec+ Guide →</a>
                <a href="https://github.com/gastownhall/beads" target="_blank" rel="noreferrer">GitHub ↗</a>
              </div>
            </div>

            <div class="ibm-tile">
              <div>
                <div class="ibm-tile-num">OPTIONAL · SPECS</div>
                <h3>OpenSpec</h3>
                <p>Markdown specifications, delta requirements, validation, and structured task lists living right inside your repo.</p>
              </div>
              <div class="ibm-link-row">
                <a :href="withBase('/guide/features/openspec-browser')">OpenSpec Guide →</a>
                <a href="https://openspec.dev" target="_blank" rel="noreferrer">openspec.dev ↗</a>
                <a href="https://github.com/Fission-AI/OpenSpec" target="_blank" rel="noreferrer">GitHub ↗</a>
              </div>
            </div>

            <div class="ibm-tile">
              <div>
                <div class="ibm-tile-num">OPTIONAL · AGENT TEAMS</div>
                <h3>Gas City (<code>gc</code>)</h3>
                <p>Multi-agent orchestration with streets, houses, packs, formulas, mail, and per-session token metrics.</p>
              </div>
              <div class="ibm-link-row">
                <a :href="withBase('/guide/features/gas-city')">Gas City Guide →</a>
                <a href="https://gascity.com" target="_blank" rel="noreferrer">gascity.com ↗</a>
                <a href="https://docs.gascity.com" target="_blank" rel="noreferrer">Docs ↗</a>
              </div>
            </div>

            <div class="ibm-tile">
              <div>
                <div class="ibm-tile-num">OPTIONAL · CODE MAPS</div>
                <h3>GitNexus</h3>
                <p>Static call graph, execution flows, symbol inspection, and blast-radius impact analysis locally and over SSH.</p>
              </div>
              <div class="ibm-link-row">
                <a :href="withBase('/guide/features/gitnexus')">GitNexus Guide →</a>
                <a href="https://www.npmjs.com/package/gitnexus" target="_blank" rel="noreferrer">npm ↗</a>
              </div>
            </div>

            <div class="ibm-tile">
              <div>
                <div class="ibm-tile-num">OPTIONAL · MEMORY</div>
                <h3>Ruflo &amp; Shared Memory</h3>
                <p>Cross-session agent notes via <code>ruvnet/ruflo</code> (formerly Claude Flow) or any compatible CLI adapter.</p>
              </div>
              <div class="ibm-link-row">
                <a :href="withBase('/guide/features/ruflo-memory')">Memory Guide →</a>
                <a href="https://github.com/ruvnet/ruflo" target="_blank" rel="noreferrer">GitHub ↗</a>
              </div>
            </div>

            <div class="ibm-tile">
              <div>
                <div class="ibm-tile-num">OPTIONAL · SYNC &amp; AGENTS</div>
                <h3>MCP, Coding Agents &amp; Trackers</h3>
                <p>Stdio MCP server (<code>beadspec-mcp</code>), Claude Code / Codex / OpenCode integration, CASS, and two-way Linear, Jira, GitHub &amp; GitLab sync.</p>
              </div>
              <div class="ibm-link-row">
                <a :href="withBase('/guide/mcp-server')">MCP →</a>
                <a :href="withBase('/guide/coding-agents')">Agents →</a>
                <a :href="withBase('/guide/features/issue-trackers')">Trackers →</a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- BUILD FROM SOURCE CLOSING BAND -->
    <section class="ibm-band">
      <div class="ibm-container">
        <div class="ibm-build-box">
          <div>
            <span class="ibm-eyebrow">Download or Build from Source · v0.6.0</span>
            <h2 class="ibm-section-title">Not yet notarized — building from source is recommended</h2>
            <p class="ibm-section-lead">
              Pre-built installers for macOS, Windows, and Linux are published on GitHub Releases, but are <strong>not yet Apple-notarized or Authenticode-signed</strong>.
              Building directly from source with Rust and Bun takes a few minutes — or follow the quick one-time macOS/Windows bypass steps in the guide.
            </p>
            <div class="ibm-cta-row">
              <a class="ibm-btn ibm-btn-primary" :href="withBase('/guide/installation')">
                <span>Full Install &amp; Build Guide</span>
                <span aria-hidden="true">→</span>
              </a>
              <a class="ibm-btn ibm-btn-secondary" href="https://github.com/danmarc247/BeadSpecPlus/releases/latest" target="_blank" rel="noreferrer">
                <span>GitHub Releases</span>
                <span aria-hidden="true">↗</span>
              </a>
            </div>
            <div class="ibm-sub-links">
              <a class="ibm-inline-link" href="https://github.com/danmarc247/BeadSpecPlus" target="_blank" rel="noreferrer">Source Repository ↗</a>
              <a class="ibm-inline-link" :href="withBase('/guide/privacy')">Privacy &amp; Security Audit →</a>
            </div>
          </div>

          <pre><code>git clone https://github.com/danmarc247/BeadSpecPlus.git
cd BeadSpecPlus
bun install
bun run tauri build</code></pre>
        </div>
      </div>
    </section>
  </div>
</template>

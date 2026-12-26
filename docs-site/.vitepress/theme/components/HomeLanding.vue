<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { withBase } from 'vitepress'
import FactoryFitQuiz from './FactoryFitQuiz.vue'

interface Stage {
  num: string
  code: string
  title: string
  subtitle: string
  body: string
  metric: string
  shot: string
  alt: string
  link: string
  linkLabel: string
}

const STAGES: Stage[] = [
  {
    num: '01',
    code: 'Specs',
    title: 'Write specs in Markdown and turn them into tasks',
    subtitle: 'OpenSpec Browser & Review Loop',
    body: 'Keep proposals and delta requirements in plain repository files. Review inline diffs against main specs, leave comments anchored to exact quotes, and import tasks straight into Beads.',
    metric: 'Turn-based human ↔ agent review',
    shot: '/screenshots/openspec-review.webp',
    alt: 'OpenSpec Change detail with documents, path progress, checks, and Agent Review Loop',
    link: '/guide/features/openspec-browser',
    linkLabel: 'OpenSpec Browser guide',
  },
  {
    num: '02',
    code: 'Decisions',
    title: 'Answer blocking questions without hunting through terminals',
    subtitle: 'Needs You Inbox',
    body: 'Instead of checking five terminal tabs to see which agent got stuck, Needs You gathers every question, permission prompt, stalled task, and finished plan ordered by how much work it unblocks.',
    metric: 'Sorted by downstream impact',
    shot: '/screenshots/needs-you.webp',
    alt: 'Needs you inbox collecting questions, stuck agents, and decisions sorted by downstream impact',
    link: '/guide/features/needs-you',
    linkLabel: 'Needs You guide',
  },
  {
    num: '03',
    code: 'Work',
    title: 'Move between lists, Ready work, and a Kanban board',
    subtitle: 'Unified Work & Split Panes',
    body: 'Switch inline between All, Focus, Ready, and Board without losing your selection. Open issues and specs side by side in split tabs, and sync two-way with Linear, Jira, GitHub, or GitLab.',
    metric: 'All · Focus · Ready · Board',
    shot: '/screenshots/task-detail.webp',
    alt: 'Unified Work view with inline All/Focus/Ready/Board bar, issue list, and full issue detail panel',
    link: '/guide/features/views',
    linkLabel: 'Views & Work guide',
  },
  {
    num: '04',
    code: 'Costs',
    title: 'See which specs burned tokens, and cap daily spend',
    subtitle: 'Cost Analysis & Spend Guardrails',
    body: 'Attribute token usage and USD spend back to specs and issues. Spot expensive stalled changes next to cheap quick wins, and set a daily Gas City budget cap that suspends the city when reached.',
    metric: 'Per-spec spend + daily auto-suspend',
    shot: '/screenshots/costs.webp',
    alt: 'Cost Analysis view highlighting spend, cache reuse, pricey stalled specs, and quick wins',
    link: '/guide/features/cost-analysis',
    linkLabel: 'Cost Analysis guide',
  },
  {
    num: '05',
    code: 'Impact',
    title: 'Trace task blockers and code blast radius before merging',
    subtitle: 'Dependency Graph & GitNexus',
    body: 'Inspect upstream blockers and downstream tasks in an interactive dependency graph, and check function call flows and symbol impact with GitNexus locally or over SSH.',
    metric: 'Issue graph + static call map',
    shot: '/screenshots/dependency-graph.webp',
    alt: 'Interactive React Flow dependency graph showing upstream blockers and downstream work',
    link: '/guide/features/dependency-graph',
    linkLabel: 'Dependency Graph & GitNexus',
  },
  {
    num: '06',
    code: 'Remote',
    title: 'Work locally, in WSL, over SSH, or from a browser',
    subtitle: 'Environments & Loopback Web View',
    body: 'Keep your repositories in WSL or on a Linux server. Open the private reader link to follow work from any browser. The 0.7 preview adds a separate editor link for projects you choose.',
    metric: 'Read-only by default',
    shot: '/screenshots/environments-web.webp',
    alt: 'Environments & Web View settings showing Local, WSL, SSH hosts, and loopback companion server',
    link: '/guide/features/web-companion',
    linkLabel: 'Web View & Environments guide',
  },
]

const GALLERY = [
  {
    tag: 'WEB · 0.7 PREVIEW',
    title: 'Create a Beads issue',
    desc: 'Give an issue a priority and owner, add labels and connect it to an OpenSpec plan from your browser.',
    shot: '/screenshots/web-create.webp',
    alt: 'New issue form in the Harbor workspace with an assignee, priority and labels',
    link: '/guide/features/web-companion#editor-access',
  },
  {
    tag: 'WEB · 0.7 PREVIEW',
    title: 'Answer a waiting agent',
    desc: 'Review questions in Needs you. An editor can answer for an approved project. A city decision requires its own grant.',
    shot: '/screenshots/web-editor.webp',
    alt: 'Needs you showing an issue question and a Gas City decision with editor access',
    link: '/guide/features/web-companion#editor-access',
  },
  {
    tag: 'WEB · 0.7 PREVIEW',
    title: 'Explore a Gas City',
    desc: 'See which projects, agents and providers the city uses. Follow an issue from its rig to an agent session in the diagram.',
    shot: '/screenshots/web-city.webp',
    alt: 'Harbor city with two rigs, two agents, a local provider and an issue workflow diagram',
    link: '/guide/features/web-companion#project-details',
  },
  {
    tag: 'MULTI-AGENT',
    title: 'Gas City Agent Teams',
    desc: 'Watch running agents across local, WSL, and SSH cities, read grouped mail and sessions, and enforce daily spend limits.',
    shot: '/screenshots/gas-city.webp',
    alt: 'Gas City agent teams overview with city map, sessions, and daily spend guardrails',
    link: '/guide/features/gas-city',
  },
  {
    tag: 'SPLIT WORKSPACE',
    title: 'Side-by-Side Split Tabs',
    desc: 'Drag issues, specs, and graphs into split panes so you can compare a requirement with the code and tasks next to it.',
    shot: '/screenshots/workspace-split.webp',
    alt: 'BeadSpec+ split workspace showing multiple open tabs side by side',
    link: '/guide/features/workspace-tabs',
  },
  {
    tag: 'BOARD',
    title: 'Kanban Board',
    desc: 'Group cards by status, assignee, priority, or OpenSpec plan with keyboard controls, undo, and dependency guardrails.',
    shot: '/screenshots/board.webp',
    alt: 'Kanban Board view showing issue cards organized by status, assignee, priority, or plan',
    link: '/guide/features/views',
  },
  {
    tag: 'TOOLING',
    title: 'Tools & Pinned Versions',
    desc: 'Check installed CLI versions, align to .beadspec-tools.json, mise.toml, or .tool-versions, and preview every command first.',
    shot: '/screenshots/tools-updates.webp',
    alt: 'Tools & Updates settings showing installed versions, pinned project versions, and Set up all',
    link: '/guide/features/tools-and-updates',
  },
  {
    tag: 'ONBOARDING',
    title: 'First Setup & Harbor Sandbox',
    desc: 'Try everything inside the bundled Harbor sample project before pointing BeadSpec+ at your own repositories.',
    shot: '/screenshots/first-setup.webp',
    alt: 'BeadSpec+ First Setup explaining why a software factory matters and how the six stages connect',
    link: '/guide/software-factories',
  },
  {
    tag: 'REFERENCE',
    title: 'Built-in Learn Dialog',
    desc: 'Short, offline explanations of software factories and every integrated CLI tool, always one shortcut away.',
    shot: '/screenshots/learn.webp',
    alt: 'BeadSpec+ built-in Learn dialog explaining software factories and every integrated tool',
    link: '/guide/features/learn',
  },
]

const BUILD_CMD = `git clone https://github.com/danmarc247/BeadSpecPlus.git
cd BeadSpecPlus
bun install
bun run tauri build`

const AGENT_BUILD_PROMPT = `Clone https://github.com/danmarc247/BeadSpecPlus.git and build BeadSpec+ locally for my OS.
1. Check prerequisites first (git, rustc/cargo via rustup, bun >= 1.2, bd >= 1.3, and on Linux the WebKitGTK/Tauri system dev packages). Ask before running sudo or installing system packages.
2. Run \`bun install\` and \`bun run tauri build\`.
3. When the build finishes, tell me the exact path to the built app bundle or installer, and how to launch it (or run \`beadspec --server\` for loopback Web View).`

const AGENT_HEADLESS_PROMPT = `Install headless BeadSpec+ here, so that I can open it in my web browser.
1. Download https://raw.githubusercontent.com/danmarc247/BeadSpecPlus/main/scripts/headless.sh and read it.
2. Run \`bash headless.sh install --projects-in <the folder with my projects>\`. Do not use sudo.
3. Check it with \`bash headless.sh status\`, then give me the link that \`bash headless.sh link\` prints.`
const TAILSCALE_CMD = 'tailscale serve --bg http://127.0.0.1:43173'

const activeStage = ref(0)
const buildTab = ref<'agent' | 'manual'>('agent')
const stageEls = ref<HTMLElement[]>([])
const lightbox = ref<{ src: string; alt: string } | null>(null)
const copiedKey = ref<string | null>(null)

let observer: IntersectionObserver | null = null
let copyTimer: number | null = null

function openLightbox(src: string, alt: string) {
  lightbox.value = { src: withBase(src), alt }
}

function closeLightbox() {
  lightbox.value = null
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape' && lightbox.value) {
    closeLightbox()
  }
}

async function copyCmd(key: string, text: string) {
  try {
    await navigator.clipboard.writeText(text)
    copiedKey.value = key
    if (copyTimer) window.clearTimeout(copyTimer)
    copyTimer = window.setTimeout(() => {
      copiedKey.value = null
    }, 1800)
  } catch {
    // Clipboard unavailable
  }
}

function jumpToStage(index: number) {
  activeStage.value = index
  const el = stageEls.value[index]
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown)

  observer = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          const idx = Number((entry.target as HTMLElement).dataset.stageIndex)
          if (!Number.isNaN(idx)) activeStage.value = idx
        }
      }
    },
    { rootMargin: '-35% 0px -35% 0px', threshold: 0.15 },
  )

  stageEls.value.forEach(el => {
    if (el) observer?.observe(el)
  })
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown)
  if (copyTimer) window.clearTimeout(copyTimer)
  observer?.disconnect()
})
</script>

<template>
  <div class="ds-page">
    <!-- 1. HERO -->
    <section class="ds-hero">
      <div class="ds-container ds-hero-inner">
        <div class="ds-hero-copy">
          <div class="ds-hero-pill">
            <strong>v0.6.1</strong>
            <span>·</span>
            <span>Open Source · macOS, Windows, Linux, WSL, SSH &amp; Web</span>
          </div>

          <h1 class="ds-hero-title">
            <span class="ds-hero-brand">BeadSpec+</span>
            <span class="ds-hero-tagline">One control plane for specs, tasks, and coding agents</span>
          </h1>

          <p class="ds-hero-lead">
            A desktop and web workspace over OpenSpec, Beads, Gas City, GitNexus, and Ruflo.
            See what is ready, what is blocked, what waits for your decision, and what it costs — reading the open files already in your repo.
          </p>

          <div class="ds-hero-actions">
            <a class="ds-btn ds-btn--primary" :href="withBase('/demo')">
              <span>Try the simulation</span>
              <span aria-hidden="true">→</span>
            </a>
            <a class="ds-btn ds-btn--secondary" :href="withBase('/fit-check')">
              <span>Do I need a software factory?</span>
            </a>
            <a class="ds-btn ds-btn--ghost" :href="withBase('/guide/installation')">
              Install or build v0.6.1 →
            </a>
          </div>
        </div>

        <div class="ds-window">
          <div class="ds-window-bar">
            <div class="ds-window-dots" aria-hidden="true">
              <span /><span /><span />
            </div>
            <span>BeadSpec+ · harbor · Progress</span>
            <span>Harbor sample project</span>
          </div>
          <img
            :src="withBase('/screenshots/progress.webp')"
            alt="BeadSpec+ Progress dashboard showing active items, plan completion, and cost summary"
            style="display:block;width:100%;height:auto;"
          />
        </div>

        <div class="ds-hero-facts">
          <div class="ds-fact">
            <strong>100% repository-owned</strong>
            <span>Plain Markdown specs and Beads issues stay in your repo. No cloud account, no telemetry.</span>
          </div>
          <div class="ds-fact">
            <strong>Only Beads (bd) required</strong>
            <span>Add OpenSpec, Gas City, GitNexus, Ruflo, or external trackers only when they earn their keep.</span>
          </div>
          <div class="ds-fact">
            <strong>Local, WSL, SSH &amp; Web View</strong>
            <span>Open a WSL or Linux workspace in your browser.</span>
          </div>
        </div>
      </div>
    </section>

    <!-- 2. HOW IT WORKS (6-STAGE WORKBENCH) -->
    <section id="how-it-works" class="ds-band">
      <div class="ds-container">
        <div class="ds-section-head">
          <span class="ds-eyebrow"><span class="ds-eyebrow-dot" />How it works</span>
          <h2 class="ds-h2">From written spec to shipped code, without glue scripts</h2>
          <p class="ds-lead">
            Scroll through the six stages or pick any step below. Every tool keeps working from the terminal if you close BeadSpec+.
          </p>
        </div>

        <nav class="ds-tabs" aria-label="Workflow stages">
          <button
            v-for="(s, i) in STAGES"
            :key="s.num"
            type="button"
            class="ds-tab"
            :class="{ active: activeStage === i }"
            @click="jumpToStage(i)"
          >
            <span class="ds-tab-num">{{ s.num }}</span>
            <span>{{ s.code }}</span>
          </button>
        </nav>

        <div class="ds-story-grid">
          <div class="ds-steps">
            <article
              v-for="(s, i) in STAGES"
              :key="s.num"
              :ref="el => { if (el) stageEls[i] = el as HTMLElement }"
              :data-stage-index="i"
              class="ds-step"
              :class="{ active: activeStage === i }"
              @click="activeStage = i"
            >
              <div class="ds-step-meta">
                <span>{{ s.num }}</span>
                <span>·</span>
                <span>{{ s.subtitle }}</span>
              </div>
              <h3>{{ s.title }}</h3>
              <p>{{ s.body }}</p>
              <div class="ds-step-foot">
                <span class="ds-chip">{{ s.metric }}</span>
                <a class="ds-link" :href="withBase(s.link)">{{ s.linkLabel }} →</a>
              </div>

              <div class="ds-mobile-inline-shot ds-window">
                <img :src="withBase(s.shot)" :alt="s.alt" loading="lazy" style="display:block;width:100%;height:auto;" />
              </div>
            </article>
          </div>

          <div class="ds-sticky">
            <div class="ds-window">
              <div class="ds-window-bar">
                <div class="ds-window-dots" aria-hidden="true">
                  <span /><span /><span />
                </div>
                <span>{{ STAGES[activeStage].num }} / 06 · {{ STAGES[activeStage].subtitle }}</span>
                <span class="ds-window-hint">Click to zoom</span>
              </div>
              <button
                type="button"
                class="ds-zoom-btn ds-sticky-viewport"
                :aria-label="`Inspect ${STAGES[activeStage].subtitle} screenshot full size`"
                @click="openLightbox(STAGES[activeStage].shot, STAGES[activeStage].alt)"
              >
                <img
                  v-for="(s, i) in STAGES"
                  :key="s.num"
                  :src="withBase(s.shot)"
                  :alt="s.alt"
                  class="ds-sticky-img"
                  :class="{ visible: activeStage === i }"
                />
              </button>
              <div class="ds-window-foot">
                <div class="ds-progress-track">
                  <div
                    class="ds-progress-fill"
                    :style="{ width: `${((activeStage + 1) / STAGES.length) * 100}%` }"
                  />
                </div>
                <a class="ds-link" :href="withBase(STAGES[activeStage].link)">
                  {{ STAGES[activeStage].linkLabel }} →
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 3. REMOTE & PHONE ACCESS -->
    <section class="ds-band ds-band--subtle">
      <div class="ds-container">
        <div class="ds-remote-layout">
          <div class="ds-remote-copy">
            <span class="ds-eyebrow"><span class="ds-eyebrow-dot" />Remote &amp; phone access</span>
            <h2 class="ds-h2" style="margin:0 !important;">Open your WSL projects from Windows</h2>
            <p class="ds-lead">
              Run BeadSpec+ in WSL and open its private link in your Windows browser. For a remote Linux host, connect through an SSH tunnel or Tailscale Serve. The standard link is read-only.
            </p>
            <p class="ds-lead">
              In the <strong>0.7 preview</strong>, a separate editor link lets you create issues, assign work and answer questions in selected projects. Look for the Editor badge beside your project name.
            </p>

            <div class="ds-remote-cmds">
              <div class="ds-cmd-card">
                <span class="ds-cmd-label">Tell this to your agent, in WSL or on the server</span>
                <div class="ds-cmd-line">
                  <code style="white-space:pre-wrap;">{{ AGENT_HEADLESS_PROMPT }}</code>
                  <button type="button" class="ds-btn--xs" @click="copyCmd('headless', AGENT_HEADLESS_PROMPT)">
                    {{ copiedKey === 'headless' ? 'Copied' : 'Copy' }}
                  </button>
                </div>
              </div>
              <div class="ds-cmd-card">
                <span class="ds-cmd-label">Private phone access (Tailscale)</span>
                <div class="ds-cmd-line">
                  <code>{{ TAILSCALE_CMD }}</code>
                  <button type="button" class="ds-btn--xs" @click="copyCmd('tailscale', TAILSCALE_CMD)">
                    {{ copiedKey === 'tailscale' ? 'Copied' : 'Copy' }}
                  </button>
                </div>
              </div>
            </div>

            <a class="ds-link" :href="withBase('/guide/features/web-companion')">Web View &amp; Remote Access guide →</a>
          </div>

          <div class="ds-phone-trio">
            <figure class="ds-phone-item">
              <button
                type="button"
                class="ds-phone-bezel"
                aria-label="Inspect mobile Needs You screenshot full size"
                @click="openLightbox('/screenshots/mobile-needs-you.webp', 'BeadSpec+ Needs You inbox accessed from a mobile phone browser')"
              >
                <img
                  :src="withBase('/screenshots/mobile-needs-you.webp')"
                  alt="BeadSpec+ Needs You inbox accessed from a mobile phone browser"
                  loading="lazy"
                />
              </button>
              <figcaption>
                <strong>Needs you</strong>
                <span>See which decisions wait for you, and how much work each one holds up.</span>
              </figcaption>
            </figure>

            <figure class="ds-phone-item">
              <button
                type="button"
                class="ds-phone-bezel"
                aria-label="Inspect mobile Progress screenshot full size"
                @click="openLightbox('/screenshots/mobile-progress.webp', 'BeadSpec+ Progress dashboard accessed from a mobile phone browser')"
              >
                <img
                  :src="withBase('/screenshots/mobile-progress.webp')"
                  alt="BeadSpec+ Progress dashboard accessed from a mobile phone browser"
                  loading="lazy"
                />
              </button>
              <figcaption>
                <strong>Live progress</strong>
                <span>Check active plans and completion bars across observed repos.</span>
              </figcaption>
            </figure>

            <figure class="ds-phone-item">
              <button
                type="button"
                class="ds-phone-bezel"
                aria-label="Inspect mobile Work view screenshot full size"
                @click="openLightbox('/screenshots/mobile-work.webp', 'BeadSpec+ Unified Work issue list accessed from a mobile phone browser')"
              >
                <img
                  :src="withBase('/screenshots/mobile-work.webp')"
                  alt="BeadSpec+ Unified Work issue list accessed from a mobile phone browser"
                  loading="lazy"
                />
              </button>
              <figcaption>
                <strong>Unified work</strong>
                <span>One-thumb mobile bottom nav for All, Focus, Ready, and Board.</span>
              </figcaption>
            </figure>
          </div>
        </div>
      </div>
    </section>

    <!-- 4. MORE VIEWS GALLERY -->
    <section class="ds-band">
      <div class="ds-container">
        <div class="ds-section-head">
          <span class="ds-eyebrow"><span class="ds-eyebrow-dot" />More views</span>
          <h2 class="ds-h2">More views from the same project</h2>
          <p class="ds-lead">
            Supervise agent teams, arrange split tabs side by side, align CLI tool versions, or explore safely inside the bundled Harbor sample project.
          </p>
        </div>

        <div class="ds-gallery-grid">
          <article v-for="item in GALLERY" :key="item.title" class="ds-card">
            <div class="ds-card-media">
              <button
                type="button"
                class="ds-zoom-btn"
                :aria-label="`Inspect ${item.title} screenshot full size`"
                @click="openLightbox(item.shot, item.alt)"
              >
                <img :src="withBase(item.shot)" :alt="item.alt" loading="lazy" />
              </button>
            </div>
            <div class="ds-card-body">
              <span class="ds-eyebrow">{{ item.tag }}</span>
              <h3>{{ item.title }}</h3>
              <p>{{ item.desc }}</p>
              <div class="ds-card-foot">
                <a class="ds-link" :href="withBase(item.link)">Read guide →</a>
                <span class="ds-muted-mono">Click image to zoom</span>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>

    <!-- 5. HONEST FIT CHECK -->
    <section id="do-i-need-a-software-factory" class="ds-band ds-band--subtle">
      <div class="ds-container">
        <div class="ds-split-4-8">
          <div class="ds-split-sticky">
            <span class="ds-eyebrow"><span class="ds-eyebrow-dot" />Honest fit check</span>
            <h2 class="ds-h2" style="margin:0 !important;">Do you actually need a software factory?</h2>
            <p class="ds-lead">
              BeadSpec+ is an option, not a requirement. If a single coding agent and plain Git already work smoothly for you, this is overkill. Answer 5 quick questions for an honest assessment.
            </p>
            <a class="ds-link" :href="withBase('/fit-check')">Open standalone page →</a>
          </div>

          <FactoryFitQuiz embedded />
        </div>
      </div>
    </section>

    <!-- 6. OPEN ECOSYSTEM -->
    <section class="ds-band">
      <div class="ds-container">
        <div class="ds-section-head">
          <span class="ds-eyebrow"><span class="ds-eyebrow-dot" />Open ecosystem</span>
          <h2 class="ds-h2">Built on independent open-source tools</h2>
          <p class="ds-lead">
            BeadSpec+ builds on
            <a class="ds-link" href="https://github.com/boardthatpowder/BeadSpec" target="_blank" rel="noreferrer">BeadSpec ↗</a>
            by Dean Hart. Only <strong>Beads</strong> is required; every other tool is optional and stays usable from the CLI.
          </p>
        </div>

        <div class="ds-matrix">
          <div class="ds-matrix-cell">
            <span class="ds-eyebrow">Required</span>
            <h3>Beads (<code>bd</code>)</h3>
            <p>Git-friendly, Dolt-backed issue tracker and dependency graph.</p>
            <div class="ds-link-row">
              <a :href="withBase('/guide/relationship-with-bd')">Guide →</a>
              <a href="https://github.com/gastownhall/beads" target="_blank" rel="noreferrer">GitHub ↗</a>
            </div>
          </div>

          <div class="ds-matrix-cell">
            <span class="ds-eyebrow">Optional · Specs</span>
            <h3>OpenSpec</h3>
            <p>Markdown specifications, delta requirements, validation, and structured tasks.</p>
            <div class="ds-link-row">
              <a :href="withBase('/guide/features/openspec-browser')">Guide →</a>
              <a href="https://openspec.dev" target="_blank" rel="noreferrer">openspec.dev ↗</a>
              <a href="https://github.com/Fission-AI/OpenSpec" target="_blank" rel="noreferrer">GitHub ↗</a>
            </div>
          </div>

          <div class="ds-matrix-cell">
            <span class="ds-eyebrow">Optional · Agents</span>
            <h3>Gas City (<code>gc</code>)</h3>
            <p>Multi-agent orchestration with streets, houses, mail, and per-session token metrics.</p>
            <div class="ds-link-row">
              <a :href="withBase('/guide/features/gas-city')">Guide →</a>
              <a href="https://gascity.com" target="_blank" rel="noreferrer">gascity.com ↗</a>
              <a href="https://docs.gascity.com" target="_blank" rel="noreferrer">Docs ↗</a>
            </div>
          </div>

          <div class="ds-matrix-cell">
            <span class="ds-eyebrow">Optional · Code maps</span>
            <h3>GitNexus</h3>
            <p>Static call graph, execution flows, symbol inspection, and blast-radius analysis locally or over SSH.</p>
            <div class="ds-link-row">
              <a :href="withBase('/guide/features/gitnexus')">Guide →</a>
              <a href="https://www.npmjs.com/package/gitnexus" target="_blank" rel="noreferrer">npm ↗</a>
            </div>
          </div>

          <div class="ds-matrix-cell">
            <span class="ds-eyebrow">Optional · Memory</span>
            <h3>Ruflo &amp; Shared Memory</h3>
            <p>Cross-session agent notes via <code>ruvnet/ruflo</code> or any compatible CLI adapter.</p>
            <div class="ds-link-row">
              <a :href="withBase('/guide/features/ruflo-memory')">Guide →</a>
              <a href="https://github.com/ruvnet/ruflo" target="_blank" rel="noreferrer">GitHub ↗</a>
            </div>
          </div>

          <div class="ds-matrix-cell">
            <span class="ds-eyebrow">Optional · Sync &amp; MCP</span>
            <h3>MCP, Agents &amp; Trackers</h3>
            <p>Stdio MCP server, Claude Code / Codex / OpenCode, CASS, and confirmed Linear, Jira, GitHub &amp; GitLab sync.</p>
            <div class="ds-link-row">
              <a :href="withBase('/guide/mcp-server')">MCP →</a>
              <a :href="withBase('/guide/coding-agents')">Agents →</a>
              <a :href="withBase('/guide/features/issue-trackers')">Trackers →</a>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 7. INSTALL, BUILD, OR TELL YOUR AGENT -->
    <section class="ds-band ds-band--subtle ds-band--last">
      <div class="ds-container">
        <div class="ds-build-panel">
          <div class="ds-build-copy">
            <span class="ds-eyebrow"><span class="ds-eyebrow-dot" />Install or build · v0.6.1</span>
            <h2 class="ds-h2">Build from source, or hand the build to your coding agent</h2>
            <p class="ds-lead">
              Pre-built installers for macOS, Windows, and Linux are on GitHub Releases, but they are
              <strong>not yet Apple-notarized or Authenticode-signed</strong>.
              Building locally with Rust and Bun is straightforward and recommended.
            </p>
            <div class="ds-build-actions">
              <a class="ds-btn ds-btn--primary" :href="withBase('/guide/installation')">
                <span>Install &amp; Build Guide</span>
                <span aria-hidden="true">→</span>
              </a>
              <a class="ds-btn ds-btn--secondary" :href="withBase('/demo')">
                <span>Try the simulation</span>
              </a>
            </div>
            <div class="ds-link-row">
              <a href="https://github.com/danmarc247/BeadSpecPlus/releases/latest" target="_blank" rel="noreferrer">GitHub Releases ↗</a>
              <a href="https://github.com/danmarc247/BeadSpecPlus" target="_blank" rel="noreferrer">Source Repository ↗</a>
              <a :href="withBase('/guide/privacy')">Privacy &amp; Security →</a>
            </div>
          </div>

          <div class="ds-codebox">
            <div class="ds-codebox-head">
              <div class="ds-codebox-tabs" role="tablist" aria-label="Build method">
                <button
                  type="button"
                  role="tab"
                  :aria-selected="buildTab === 'agent'"
                  class="ds-codebox-tab"
                  :class="{ active: buildTab === 'agent' }"
                  @click="buildTab = 'agent'"
                >
                  Tell this to your agent
                </button>
                <button
                  type="button"
                  role="tab"
                  :aria-selected="buildTab === 'manual'"
                  class="ds-codebox-tab"
                  :class="{ active: buildTab === 'manual' }"
                  @click="buildTab = 'manual'"
                >
                  Run manually
                </button>
              </div>
              <button
                type="button"
                class="ds-btn--xs"
                @click="copyCmd(buildTab === 'agent' ? 'agent-build' : 'build', buildTab === 'agent' ? AGENT_BUILD_PROMPT : BUILD_CMD)"
              >
                {{ copiedKey === (buildTab === 'agent' ? 'agent-build' : 'build') ? 'Copied' : (buildTab === 'agent' ? 'Copy prompt' : 'Copy commands') }}
              </button>
            </div>
            <p v-if="buildTab === 'agent'" class="ds-codebox-hint">
              Paste this into Claude Code, Codex, OpenCode, or any coding agent:
            </p>
            <pre :class="{ 'is-prompt': buildTab === 'agent' }"><code>{{ buildTab === 'agent' ? AGENT_BUILD_PROMPT : BUILD_CMD }}</code></pre>
          </div>
        </div>
      </div>
    </section>

    <!-- FULL-SIZE LIGHTBOX -->
    <div
      v-if="lightbox"
      class="ds-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="Full-size screenshot preview"
      @click.self="closeLightbox"
    >
      <div class="ds-lightbox-dialog">
        <div class="ds-lightbox-bar">
          <span>{{ lightbox.alt }}</span>
          <button type="button" class="ds-btn--xs" @click="closeLightbox">Close (Esc)</button>
        </div>
        <img :src="lightbox.src" :alt="lightbox.alt" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { withBase } from 'vitepress'
import FactoryFitQuiz from './FactoryFitQuiz.vue'

interface Chapter {
  num: string
  code: string
  title: string
  subtitle: string
  body: string
  metricLabel: string
  metricValue: string
  shot: string
  alt: string
  link: string
  linkLabel: string
}

const CHAPTERS: Chapter[] = [
  {
    num: '01',
    code: 'SPECS',
    title: 'Write specs in Markdown and turn them into tasks',
    subtitle: 'OpenSpec Browser & Review Loop',
    body: 'Keep proposals and delta requirements in plain repository files. Review inline diffs against main specs, leave comments anchored to exact quotes, and import the resulting tasks into Beads.',
    metricLabel: 'Review flow',
    metricValue: 'Turn-based human ↔ agent',
    shot: '/screenshots/openspec-review.webp',
    alt: 'OpenSpec Change detail with documents, path progress, checks, and Agent Review Loop',
    link: '/guide/features/openspec-browser',
    linkLabel: 'OpenSpec Browser guide',
  },
  {
    num: '02',
    code: 'DECISIONS',
    title: 'Answer blocking questions without hunting through terminals',
    subtitle: 'Needs You Inbox',
    body: 'Instead of checking five terminal tabs to see which agent got stuck, Needs You puts every question, permission prompt, stalled issue, and finished plan in one inbox ordered by how much work it unblocks.',
    metricLabel: 'Ordering',
    metricValue: 'By downstream tasks unblocked',
    shot: '/screenshots/needs-you.webp',
    alt: 'Needs you inbox collecting questions, stuck agents, and decisions sorted by downstream impact',
    link: '/guide/features/needs-you',
    linkLabel: 'Needs You guide',
  },
  {
    num: '03',
    code: 'WORK',
    title: 'Move between lists, Ready work, and a Kanban board',
    subtitle: 'Unified Work & Split Panes',
    body: 'Switch inline between All, Focus, Ready, and Board without losing your selection. Open issues and specs side by side in split tabs, and sync two-way with Linear, Jira, GitHub, or GitLab.',
    metricLabel: 'Views',
    metricValue: 'All · Focus · Ready · Board',
    shot: '/screenshots/task-detail.webp',
    alt: 'Unified Work view with inline All/Focus/Ready/Board bar, issue list, and full issue detail panel',
    link: '/guide/features/views',
    linkLabel: 'Views & Work guide',
  },
  {
    num: '04',
    code: 'COSTS',
    title: 'See which specs burned tokens, and cap daily spend',
    subtitle: 'Cost Analysis & Spend Guardrails',
    body: 'Attribute token usage and USD spend back to specs and issues. Spot expensive stalled changes next to cheap quick wins, and set a daily Gas City budget cap that suspends the city when reached.',
    metricLabel: 'Cost control',
    metricValue: 'Per-spec spend + daily auto-suspend',
    shot: '/screenshots/costs.webp',
    alt: 'Cost Analysis view highlighting spend, cache reuse, pricey stalled specs, and quick wins',
    link: '/guide/features/cost-analysis',
    linkLabel: 'Cost Analysis guide',
  },
  {
    num: '05',
    code: 'IMPACT',
    title: 'Trace task blockers and code blast radius before merging',
    subtitle: 'Dependency Graph & GitNexus',
    body: 'Inspect upstream blockers and downstream tasks in an interactive dependency graph, and check function call flows and symbol impact with GitNexus locally or over SSH.',
    metricLabel: 'Analysis',
    metricValue: 'Issue graph + static call map',
    shot: '/screenshots/dependency-graph.webp',
    alt: 'Interactive React Flow dependency graph showing upstream blockers and downstream work',
    link: '/guide/features/dependency-graph',
    linkLabel: 'Dependency Graph & GitNexus',
  },
  {
    num: '06',
    code: 'REMOTE',
    title: 'Work locally, in WSL, over SSH, or from a browser',
    subtitle: 'Environments & Loopback Web View',
    body: 'Open repositories where they already live without copying files. When you want browser or phone access, run the opt-in 127.0.0.1 Web View companion or headless beadspec --server behind Tailscale or an SSH tunnel.',
    metricLabel: 'Access',
    metricValue: 'Native app + 127.0.0.1 Web View',
    shot: '/screenshots/environments-web.webp',
    alt: 'Environments & Web View settings showing Local, WSL, SSH hosts, and loopback companion server',
    link: '/guide/features/web-companion',
    linkLabel: 'Web View & Environments guide',
  },
]

const SPOTLIGHTS = [
  {
    tag: 'MULTI-AGENT',
    title: 'Gas City Agent Teams',
    desc: 'Watch running agents across local, WSL, and SSH cities, read grouped mail and sessions, and manage daily spend limits.',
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

const SERVER_CMD = 'beadspec --server --port 43173 --project /path/to/repo'
const TAILSCALE_CMD = 'tailscale serve --bg http://127.0.0.1:43173'

const buildTab = ref<'agent' | 'manual'>('agent')

const activeChapter = ref(0)
const heroCanvas = ref<HTMLCanvasElement | null>(null)
const chapterEls = ref<HTMLElement[]>([])
const lightbox = ref<{ src: string; alt: string } | null>(null)
const copiedKey = ref<string | null>(null)

let observer: IntersectionObserver | null = null
let revealObserver: IntersectionObserver | null = null
let rafId = 0
let cleanupCanvas: (() => void) | null = null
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
    // Clipboard API unavailable in restricted contexts
  }
}

function jumpToChapter(index: number) {
  activeChapter.value = index
  const el = chapterEls.value[index]
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
}

function onSpotlightMove(event: MouseEvent) {
  const target = event.currentTarget as HTMLElement | null
  if (!target) return
  const rect = target.getBoundingClientRect()
  target.style.setProperty('--mx', `${event.clientX - rect.left}px`)
  target.style.setProperty('--my', `${event.clientY - rect.top}px`)
}

function initConstellation() {
  const canvas = heroCanvas.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let width = 0
  let height = 0
  let dpr = Math.min(window.devicePixelRatio || 1, 2)
  const pointer = { x: -9999, y: -9999 }

  interface Node {
    x: number
    y: number
    vx: number
    vy: number
    r: number
    accent: boolean
  }

  let nodes: Node[] = []

  const resize = () => {
    const rect = canvas.getBoundingClientRect()
    width = rect.width
    height = rect.height
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.max(1, Math.floor(width * dpr))
    canvas.height = Math.max(1, Math.floor(height * dpr))
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    const count = Math.max(24, Math.min(50, Math.floor((width * height) / 24000)))
    nodes = Array.from({ length: count }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.24,
      vy: (Math.random() - 0.5) * 0.24,
      r: i % 6 === 0 ? 2.5 : 1.4,
      accent: i % 5 === 0,
    }))
  }

  const onMove = (e: MouseEvent) => {
    const rect = canvas.getBoundingClientRect()
    pointer.x = e.clientX - rect.left
    pointer.y = e.clientY - rect.top
  }
  const onLeave = () => {
    pointer.x = -9999
    pointer.y = -9999
  }

  resize()
  window.addEventListener('resize', resize)
  window.addEventListener('mousemove', onMove, { passive: true })
  window.addEventListener('mouseleave', onLeave)

  const draw = () => {
    ctx.clearRect(0, 0, width, height)
    const isDark = document.documentElement.classList.contains('dark')
    const lineRgb = isDark ? '69, 137, 255' : '15, 98, 254'
    const dotMuted = isDark ? 'rgba(244, 244, 244, 0.24)' : 'rgba(15, 23, 42, 0.2)'
    const dotAccent = isDark ? 'rgba(110, 166, 255, 0.85)' : 'rgba(15, 98, 254, 0.78)'

    for (const n of nodes) {
      if (!reduced) {
        n.x += n.vx
        n.y += n.vy
        if (n.x < 0 || n.x > width) n.vx *= -1
        if (n.y < 0 || n.y > height) n.vy *= -1
      }
    }

    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i]
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j]
        const dx = a.x - b.x
        const dy = a.y - b.y
        const dist = Math.hypot(dx, dy)
        if (dist < 145) {
          const alpha = (1 - dist / 145) * (isDark ? 0.19 : 0.12)
          ctx.strokeStyle = `rgba(${lineRgb}, ${alpha.toFixed(3)})`
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(b.x, b.y)
          ctx.stroke()
        }
      }

      const pd = Math.hypot(a.x - pointer.x, a.y - pointer.y)
      if (pd < 180) {
        const alpha = (1 - pd / 180) * 0.42
        ctx.strokeStyle = `rgba(${lineRgb}, ${alpha.toFixed(3)})`
        ctx.lineWidth = 1.15
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(pointer.x, pointer.y)
        ctx.stroke()
      }

      ctx.fillStyle = a.accent ? dotAccent : dotMuted
      ctx.beginPath()
      ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2)
      ctx.fill()
    }

    if (!reduced) {
      rafId = window.requestAnimationFrame(draw)
    }
  }

  draw()

  cleanupCanvas = () => {
    window.cancelAnimationFrame(rafId)
    window.removeEventListener('resize', resize)
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseleave', onLeave)
  }
}

onMounted(() => {
  initConstellation()
  window.addEventListener('keydown', onKeyDown)

  observer = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          const idx = Number((entry.target as HTMLElement).dataset.chapterIndex)
          if (!Number.isNaN(idx)) activeChapter.value = idx
        }
      }
    },
    { rootMargin: '-35% 0px -35% 0px', threshold: 0.15 },
  )

  chapterEls.value.forEach(el => {
    if (el) observer?.observe(el)
  })

  revealObserver = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible')
          revealObserver?.unobserve(entry.target)
        }
      }
    },
    { threshold: 0.12 },
  )

  document.querySelectorAll('.exp-reveal').forEach(el => revealObserver?.observe(el))
})

onBeforeUnmount(() => {
  cleanupCanvas?.()
  window.removeEventListener('keydown', onKeyDown)
  if (copyTimer) window.clearTimeout(copyTimer)
  observer?.disconnect()
  revealObserver?.disconnect()
})
</script>

<template>
  <div class="exp-root">
    <!-- 1. OPENING STAGE -->
    <section class="exp-hero">
      <canvas ref="heroCanvas" class="exp-canvas" aria-hidden="true" />
      <div class="exp-hero-glow" aria-hidden="true" />

      <div class="exp-container exp-hero-inner">
        <div class="exp-hero-top">
          <span class="exp-tag">
            <span class="exp-tag-dot" />
            v0.6.0 · OPEN SOURCE
          </span>
          <span class="exp-index">macOS · Windows · Linux · WSL · SSH · Web View</span>
        </div>

        <div class="exp-hero-body">
          <h1 class="exp-hero-title">
            <span class="exp-hero-brand">BeadSpec+</span>
            <span class="exp-hero-accent">One control plane for specs, tasks, and coding agents</span>
          </h1>
          <p class="exp-hero-lead">
            A desktop and web UI over OpenSpec, Beads, Gas City, GitNexus, and Ruflo.
            See what is ready, what is blocked, what waits for your decision, and what it costs — reading the open files already in your repo.
          </p>

          <div class="exp-hero-actions">
            <a class="exp-cta exp-cta-primary" :href="withBase('/demo')">
              <span>Try the simulation</span>
              <span class="exp-arrow" aria-hidden="true">→</span>
            </a>
            <a class="exp-cta exp-cta-ghost" :href="withBase('/fit-check')">
              <span>Do I need a software factory?</span>
              <span class="exp-arrow" aria-hidden="true">→</span>
            </a>
            <a class="exp-cta exp-cta-text" :href="withBase('/guide/installation')">
              Download &amp; Build v0.6.0 →
            </a>
          </div>
        </div>

        <!-- Framed Progress Screenshot (Click to zoom) -->
        <div class="exp-hero-stage">
          <span class="exp-corner exp-corner-tl" aria-hidden="true" />
          <span class="exp-corner exp-corner-tr" aria-hidden="true" />
          <span class="exp-corner exp-corner-bl" aria-hidden="true" />
          <span class="exp-corner exp-corner-br" aria-hidden="true" />
          <div class="exp-stage-chrome">
            <div class="exp-stage-dots" aria-hidden="true">
              <span /><span /><span />
            </div>
            <span class="exp-stage-title">BeadSpec+ · harbor · Progress</span>
            <span class="exp-stage-badge">Click screenshot to inspect</span>
          </div>
          <button
            type="button"
            class="exp-zoom-trigger"
            aria-label="Inspect Progress dashboard screenshot full size"
            @click="openLightbox('/screenshots/progress.webp', 'BeadSpec+ Progress dashboard showing active items, plan completion, and cost summary')"
          >
            <img
              :src="withBase('/screenshots/progress.webp')"
              alt="BeadSpec+ Progress dashboard showing active items, plan completion, and cost summary"
            />
          </button>
        </div>

        <div class="exp-hero-foot">
          <a href="#how-it-works" class="exp-scroll-cue">
            <span>See how the tools connect</span>
            <span class="exp-scroll-line" aria-hidden="true" />
          </a>
          <div class="exp-hero-stats">
            <div><strong>Repo-owned</strong><span>Plain files, no cloud account</span></div>
            <div><strong>Only bd required</strong><span>Every other tool is optional</span></div>
            <div><strong>Local · WSL · SSH</strong><span>Plus loopback Web View</span></div>
          </div>
        </div>
      </div>
    </section>

    <!-- 2. SCROLLYTELLING 6-STAGE WALKTHROUGH -->
    <section id="how-it-works" class="exp-story">
      <div class="exp-container">
        <div class="exp-story-header exp-reveal">
          <span class="exp-tag"><span class="exp-tag-dot" />HOW IT WORKS</span>
          <h2 class="exp-section-heading">From written spec to shipped code, without glue scripts</h2>
          <p class="exp-section-sub">
            Scroll through the six stages below — or click any step — to see how BeadSpec+ connects your CLI tools while leaving them usable from the terminal.
          </p>
        </div>

        <nav class="exp-scrubber" aria-label="Workflow stages">
          <button
            v-for="(ch, i) in CHAPTERS"
            :key="ch.num"
            type="button"
            class="exp-scrub-btn"
            :class="{ active: activeChapter === i }"
            @click="jumpToChapter(i)"
          >
            <span class="exp-scrub-num">{{ ch.num }}</span>
            <span class="exp-scrub-code">{{ ch.code }}</span>
          </button>
        </nav>

        <div class="exp-story-grid">
          <div class="exp-chapters">
            <article
              v-for="(ch, i) in CHAPTERS"
              :key="ch.num"
              :ref="el => { if (el) chapterEls[i] = el as HTMLElement }"
              :data-chapter-index="i"
              class="exp-chapter"
              :class="{ active: activeChapter === i }"
              @click="activeChapter = i"
            >
              <div class="exp-chapter-meta">
                <span class="exp-chapter-num">{{ ch.num }}</span>
                <span class="exp-chapter-code">{{ ch.code }}</span>
              </div>
              <h3>{{ ch.title }}</h3>
              <p class="exp-chapter-sub">{{ ch.subtitle }}</p>
              <p class="exp-chapter-body">{{ ch.body }}</p>

              <div class="exp-chapter-metric">
                <span class="exp-metric-k">{{ ch.metricLabel }}</span>
                <span class="exp-metric-v">{{ ch.metricValue }}</span>
              </div>

              <a class="exp-chapter-link" :href="withBase(ch.link)">
                <span>{{ ch.linkLabel }}</span>
                <span aria-hidden="true">→</span>
              </a>

              <div class="exp-mobile-shot">
                <img :src="withBase(ch.shot)" :alt="ch.alt" loading="lazy" />
              </div>
            </article>
          </div>

          <div class="exp-sticky-col">
            <div class="exp-sticky-frame">
              <div class="exp-sticky-hud">
                <span class="exp-hud-pill">
                  {{ CHAPTERS[activeChapter].num }} / 06 · {{ CHAPTERS[activeChapter].code }}
                </span>
                <span class="exp-hud-sub">{{ CHAPTERS[activeChapter].subtitle }}</span>
              </div>

              <button
                type="button"
                class="exp-sticky-viewport exp-zoom-trigger"
                :aria-label="`Inspect ${CHAPTERS[activeChapter].subtitle} screenshot full size`"
                @click="openLightbox(CHAPTERS[activeChapter].shot, CHAPTERS[activeChapter].alt)"
              >
                <img
                  v-for="(ch, i) in CHAPTERS"
                  :key="ch.num"
                  :src="withBase(ch.shot)"
                  :alt="ch.alt"
                  class="exp-sticky-img"
                  :class="{ visible: activeChapter === i }"
                />
              </button>

              <div class="exp-sticky-bar">
                <div class="exp-sticky-progress">
                  <div
                    class="exp-sticky-progress-fill"
                    :style="{ width: `${((activeChapter + 1) / CHAPTERS.length) * 100}%` }"
                  />
                </div>
                <a class="exp-inline-cta" :href="withBase(CHAPTERS[activeChapter].link)">
                  {{ CHAPTERS[activeChapter].linkLabel }} →
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 3. MOBILE & REMOTE ACCESS VIA LOOPBACK WEB VIEW -->
    <section class="exp-mobile-band">
      <div class="exp-container">
        <div class="exp-story-header exp-reveal">
          <span class="exp-tag"><span class="exp-tag-dot" />REMOTE &amp; PHONE ACCESS</span>
          <h2 class="exp-section-heading">Check in from your phone, laptop, WSL, or SSH</h2>
          <p class="exp-section-sub">
            Start the loopback Web View companion or headless <code>beadspec --server</code> on your dev machine and reach it privately from your phone over Tailscale Serve or an SSH tunnel. No public port is ever opened.
          </p>
        </div>

        <div class="exp-phone-grid exp-reveal">
          <figure class="exp-phone-card">
            <button
              type="button"
              class="exp-phone-bezel exp-zoom-trigger"
              aria-label="Inspect mobile Needs You screenshot full size"
              @click="openLightbox('/screenshots/mobile-needs-you.webp', 'BeadSpec+ Needs You inbox accessed from a mobile phone browser')"
            >
              <div class="exp-phone-bar">
                <span>127.0.0.1:43173</span>
                <span>Needs you</span>
              </div>
              <img
                :src="withBase('/screenshots/mobile-needs-you.webp')"
                alt="BeadSpec+ Needs You inbox accessed from a mobile phone browser"
                loading="lazy"
              />
            </button>
            <figcaption>
              <strong>Unblock agents away from your desk</strong>
              <span>Reply to waiting decisions and permission prompts from your phone so background work keeps moving.</span>
            </figcaption>
          </figure>

          <figure class="exp-phone-card">
            <button
              type="button"
              class="exp-phone-bezel exp-zoom-trigger"
              aria-label="Inspect mobile Progress screenshot full size"
              @click="openLightbox('/screenshots/mobile-progress.webp', 'BeadSpec+ Progress dashboard accessed from a mobile phone browser')"
            >
              <div class="exp-phone-bar">
                <span>127.0.0.1:43173</span>
                <span>Progress</span>
              </div>
              <img
                :src="withBase('/screenshots/mobile-progress.webp')"
                alt="BeadSpec+ Progress dashboard accessed from a mobile phone browser"
                loading="lazy"
              />
            </button>
            <figcaption>
              <strong>Check live plan progress</strong>
              <span>See active specs, completion bars, and recent activity across one or several observed projects.</span>
            </figcaption>
          </figure>

          <figure class="exp-phone-card">
            <button
              type="button"
              class="exp-phone-bezel exp-zoom-trigger"
              aria-label="Inspect mobile Work view screenshot full size"
              @click="openLightbox('/screenshots/mobile-work.webp', 'BeadSpec+ Unified Work issue list accessed from a mobile phone browser')"
            >
              <div class="exp-phone-bar">
                <span>127.0.0.1:43173</span>
                <span>Work</span>
              </div>
              <img
                :src="withBase('/screenshots/mobile-work.webp')"
                alt="BeadSpec+ Unified Work issue list accessed from a mobile phone browser"
                loading="lazy"
              />
            </button>
            <figcaption>
              <strong>Browse issues and switch views</strong>
              <span>The bottom bar gives one-thumb access to All, Focus, Ready, Board, Costs, and OpenSpec.</span>
            </figcaption>
          </figure>
        </div>

        <div class="exp-remote-strip exp-reveal">
          <div class="exp-cmd-cell">
            <span class="exp-eco-k">HEADLESS CLI SERVER</span>
            <div class="exp-cmd-row">
              <code>{{ SERVER_CMD }}</code>
              <button type="button" class="exp-copy-btn" @click="copyCmd('server', SERVER_CMD)">
                {{ copiedKey === 'server' ? 'Copied' : 'Copy' }}
              </button>
            </div>
          </div>
          <div class="exp-cmd-cell">
            <span class="exp-eco-k">PRIVATE PHONE ACCESS (TAILSCALE)</span>
            <div class="exp-cmd-row">
              <code>{{ TAILSCALE_CMD }}</code>
              <button type="button" class="exp-copy-btn" @click="copyCmd('tailscale', TAILSCALE_CMD)">
                {{ copiedKey === 'tailscale' ? 'Copied' : 'Copy' }}
              </button>
            </div>
          </div>
          <a class="exp-inline-cta" :href="withBase('/guide/features/web-companion')">Web View &amp; Remote Access Guide →</a>
        </div>
      </div>
    </section>

    <!-- 4. MORE VIEWS GALLERY (NO DUPLICATES) -->
    <section class="exp-gallery">
      <div class="exp-container">
        <div class="exp-story-header exp-reveal">
          <span class="exp-tag"><span class="exp-tag-dot" />MORE VIEWS</span>
          <h2 class="exp-section-heading">More views from the same project</h2>
          <p class="exp-section-sub">
            Supervise agent teams, split tabs side by side, manage CLI tool versions, or try the workflow safely in the bundled Harbor sample project.
          </p>
        </div>

        <div class="exp-spotlight-grid">
          <article
            v-for="item in SPOTLIGHTS"
            :key="item.title"
            class="exp-spot-card exp-reveal"
            @mousemove="onSpotlightMove"
          >
            <button
              type="button"
              class="exp-spot-img"
              :aria-label="`Inspect ${item.title} screenshot full size`"
              @click="openLightbox(item.shot, item.alt)"
            >
              <img :src="withBase(item.shot)" :alt="item.alt" loading="lazy" />
            </button>
            <div class="exp-spot-body">
              <span class="exp-spot-tag">{{ item.tag }}</span>
              <h3>{{ item.title }}</h3>
              <p>{{ item.desc }}</p>
              <div class="exp-spot-card-foot">
                <a :href="withBase(item.link)" class="exp-spot-more">Read guide →</a>
                <span class="exp-spot-zoom-hint">Click image to zoom</span>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>

    <!-- 5. HONEST FIT CHECK -->
    <section id="do-i-need-a-software-factory" class="exp-fit-band">
      <div class="exp-container">
        <div class="exp-story-header exp-reveal">
          <span class="exp-tag"><span class="exp-tag-dot" />HONEST FIT CHECK</span>
          <h2 class="exp-section-heading">Do you actually need a software factory?</h2>
          <p class="exp-section-sub">
            BeadSpec+ is an option, not a requirement. Take 30 seconds to check whether it solves real friction in your workflow, or whether it would just add overhead.
          </p>
        </div>
        <div class="exp-reveal">
          <FactoryFitQuiz />
        </div>
      </div>
    </section>

    <!-- 6. OPEN ECOSYSTEM -->
    <section class="exp-ecosystem">
      <div class="exp-container">
        <div class="exp-story-header exp-reveal">
          <span class="exp-tag"><span class="exp-tag-dot" />OPEN ECOSYSTEM</span>
          <h2 class="exp-section-heading">Built on independent open-source tools</h2>
          <p class="exp-section-sub">
            BeadSpec+ builds on
            <a class="exp-link" href="https://github.com/boardthatpowder/BeadSpec" target="_blank" rel="noreferrer">BeadSpec ↗</a>
            by Dean Hart. Only <strong>Beads</strong> is required; every other tool is optional and keeps working from the CLI if you close the app.
          </p>
        </div>

        <div class="exp-eco-grid exp-reveal">
          <div class="exp-eco-card" @mousemove="onSpotlightMove">
            <span class="exp-eco-k">REQUIRED</span>
            <h3>Beads (<code>bd</code>)</h3>
            <p>Git-friendly, Dolt-backed issue tracker and dependency graph.</p>
            <div class="exp-eco-links">
              <a :href="withBase('/guide/relationship-with-bd')">Guide →</a>
              <a href="https://github.com/gastownhall/beads" target="_blank" rel="noreferrer">GitHub ↗</a>
            </div>
          </div>

          <div class="exp-eco-card" @mousemove="onSpotlightMove">
            <span class="exp-eco-k">OPTIONAL · SPECS</span>
            <h3>OpenSpec</h3>
            <p>Markdown specifications, delta requirements, validation, and structured tasks.</p>
            <div class="exp-eco-links">
              <a :href="withBase('/guide/features/openspec-browser')">Guide →</a>
              <a href="https://openspec.dev" target="_blank" rel="noreferrer">openspec.dev ↗</a>
              <a href="https://github.com/Fission-AI/OpenSpec" target="_blank" rel="noreferrer">GitHub ↗</a>
            </div>
          </div>

          <div class="exp-eco-card" @mousemove="onSpotlightMove">
            <span class="exp-eco-k">OPTIONAL · AGENTS</span>
            <h3>Gas City (<code>gc</code>)</h3>
            <p>Multi-agent orchestration with streets, houses, mail, and per-session token metrics.</p>
            <div class="exp-eco-links">
              <a :href="withBase('/guide/features/gas-city')">Guide →</a>
              <a href="https://gascity.com" target="_blank" rel="noreferrer">gascity.com ↗</a>
              <a href="https://docs.gascity.com" target="_blank" rel="noreferrer">Docs ↗</a>
            </div>
          </div>

          <div class="exp-eco-card" @mousemove="onSpotlightMove">
            <span class="exp-eco-k">OPTIONAL · CODE MAPS</span>
            <h3>GitNexus</h3>
            <p>Static call graph, execution flows, symbol inspection, and blast-radius analysis.</p>
            <div class="exp-eco-links">
              <a :href="withBase('/guide/features/gitnexus')">Guide →</a>
              <a href="https://www.npmjs.com/package/gitnexus" target="_blank" rel="noreferrer">npm ↗</a>
            </div>
          </div>

          <div class="exp-eco-card" @mousemove="onSpotlightMove">
            <span class="exp-eco-k">OPTIONAL · MEMORY</span>
            <h3>Ruflo &amp; Shared Memory</h3>
            <p>Cross-session agent notes via <code>ruvnet/ruflo</code> or any compatible CLI adapter.</p>
            <div class="exp-eco-links">
              <a :href="withBase('/guide/features/ruflo-memory')">Guide →</a>
              <a href="https://github.com/ruvnet/ruflo" target="_blank" rel="noreferrer">GitHub ↗</a>
            </div>
          </div>

          <div class="exp-eco-card" @mousemove="onSpotlightMove">
            <span class="exp-eco-k">OPTIONAL · SYNC &amp; MCP</span>
            <h3>MCP, Agents &amp; Trackers</h3>
            <p>Stdio MCP server, Claude Code / Codex / OpenCode, CASS, and Linear / Jira / GitHub / GitLab sync.</p>
            <div class="exp-eco-links">
              <a :href="withBase('/guide/mcp-server')">MCP →</a>
              <a :href="withBase('/guide/coding-agents')">Agents →</a>
              <a :href="withBase('/guide/features/issue-trackers')">Trackers →</a>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 7. CLOSING STAGE: BUILD FROM SOURCE -->
    <section class="exp-closing">
      <div class="exp-container">
        <div class="exp-closing-card exp-reveal">
          <span class="exp-corner exp-corner-tl" aria-hidden="true" />
          <span class="exp-corner exp-corner-tr" aria-hidden="true" />
          <span class="exp-corner exp-corner-bl" aria-hidden="true" />
          <span class="exp-corner exp-corner-br" aria-hidden="true" />
          <div class="exp-closing-copy">
            <span class="exp-tag"><span class="exp-tag-dot" />INSTALL OR BUILD · v0.6.0</span>
            <h2>Build from source, or try the browser simulation first</h2>
            <p>
              Pre-built installers for macOS, Windows, and Linux are on GitHub Releases, but they are
              <strong>not yet Apple-notarized or Authenticode-signed</strong>.
              If you already have Rust and Bun installed, building from source is straightforward and recommended.
            </p>
            <div class="exp-hero-actions">
              <a class="exp-cta exp-cta-primary" :href="withBase('/guide/installation')">
                <span>Install &amp; Build Guide</span>
                <span class="exp-arrow" aria-hidden="true">→</span>
              </a>
              <a class="exp-cta exp-cta-ghost" :href="withBase('/demo')">
                <span>Try the simulation</span>
                <span class="exp-arrow" aria-hidden="true">→</span>
              </a>
            </div>
            <div class="exp-eco-links" style="margin-top: 16px;">
              <a href="https://github.com/danmarc247/BeadSpecPlus/releases/latest" target="_blank" rel="noreferrer">GitHub Releases ↗</a>
              <a href="https://github.com/danmarc247/BeadSpecPlus" target="_blank" rel="noreferrer">Source Repository ↗</a>
              <a :href="withBase('/guide/privacy')">Privacy &amp; Security →</a>
            </div>
          </div>

          <div class="exp-code-box">
            <div class="exp-code-box-head">
              <div class="exp-code-tabs" role="tablist" aria-label="Build method">
                <button
                  type="button"
                  role="tab"
                  :aria-selected="buildTab === 'agent'"
                  class="exp-code-tab"
                  :class="{ active: buildTab === 'agent' }"
                  @click="buildTab = 'agent'"
                >
                  Tell this to your agent
                </button>
                <button
                  type="button"
                  role="tab"
                  :aria-selected="buildTab === 'manual'"
                  class="exp-code-tab"
                  :class="{ active: buildTab === 'manual' }"
                  @click="buildTab = 'manual'"
                >
                  Run manually
                </button>
              </div>
              <button
                type="button"
                class="exp-copy-btn"
                @click="copyCmd(buildTab === 'agent' ? 'agent-build' : 'build', buildTab === 'agent' ? AGENT_BUILD_PROMPT : BUILD_CMD)"
              >
                {{ copiedKey === (buildTab === 'agent' ? 'agent-build' : 'build') ? 'Copied' : (buildTab === 'agent' ? 'Copy prompt' : 'Copy commands') }}
              </button>
            </div>
            <div v-if="buildTab === 'agent'" class="exp-agent-prompt-wrap">
              <p class="exp-agent-hint">Paste this into Claude Code, Codex, OpenCode, or any coding agent:</p>
              <pre class="exp-closing-code exp-closing-prompt"><code>{{ AGENT_BUILD_PROMPT }}</code></pre>
            </div>
            <pre v-else class="exp-closing-code"><code>{{ BUILD_CMD }}</code></pre>
          </div>
        </div>
      </div>
    </section>

    <!-- FULL-SIZE SCREENSHOT LIGHTBOX -->
    <div
      v-if="lightbox"
      class="exp-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="Full-size screenshot preview"
      @click.self="closeLightbox"
    >
      <div class="exp-lightbox-inner">
        <div class="exp-lightbox-bar">
          <span>{{ lightbox.alt }}</span>
          <button type="button" class="exp-copy-btn" @click="closeLightbox">Close (Esc)</button>
        </div>
        <img :src="lightbox.src" :alt="lightbox.alt" />
      </div>
    </div>
  </div>
</template>

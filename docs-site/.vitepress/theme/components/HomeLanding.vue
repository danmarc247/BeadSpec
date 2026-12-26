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
    code: 'SPECIFY',
    title: 'Turn written specs into ordered, inspectable work',
    subtitle: 'OpenSpec Browser & Agent Review Loop',
    body: 'Write proposals and delta requirements in plain Markdown inside your repository. Review inline diffs against main specs, anchor comments to exact quotes, and sync tasks straight into Beads.',
    metricLabel: 'Review model',
    metricValue: 'Turn-based human ↔ agent',
    shot: '/screenshots/openspec-review.webp',
    alt: 'OpenSpec Change detail with documents, path progress, checks, and Agent Review Loop',
    link: '/guide/features/openspec-browser',
    linkLabel: 'Explore OpenSpec Browser',
  },
  {
    num: '02',
    code: 'DECIDE',
    title: 'Step in only where human judgment unblocks the line',
    subtitle: 'Needs You Inbox',
    body: 'Stop polling terminal tabs to find which agent is stuck. Needs You gathers every question, permission request, stalled task, and finished plan — sorted by how many downstream tasks your decision unblocks.',
    metricLabel: 'Prioritization',
    metricValue: 'Sorted by downstream impact',
    shot: '/screenshots/needs-you.webp',
    alt: 'Needs you inbox collecting questions, stuck agents, and decisions sorted by downstream impact',
    link: '/guide/features/needs-you',
    linkLabel: 'Explore Needs You Inbox',
  },
  {
    num: '03',
    code: 'EXECUTE',
    title: 'Switch seamlessly between Lists, Ready Queue & Kanban',
    subtitle: 'Unified Work & Split Workspace',
    body: 'Flip inline between All, Focus, Ready, and Kanban Board without losing your place. Open issues and specs in split drag-and-drop tabs and sync two-way with Linear, Jira, GitHub, or GitLab.',
    metricLabel: 'Work views',
    metricValue: 'All · Focus · Ready · Board',
    shot: '/screenshots/task-detail.webp',
    alt: 'Unified Work view with inline All/Focus/Ready/Board bar, issue list, and full issue detail panel',
    link: '/guide/features/views',
    linkLabel: 'Explore Unified Work',
  },
  {
    num: '04',
    code: 'ECONOMICS',
    title: 'See which specs burned tokens — and enforce daily caps',
    subtitle: 'Cost Analysis & Spend Guardrails',
    body: 'Attribute token usage and USD spend to every spec and issue. Spot pricey stalled work alongside token-efficient quick wins, and set daily Gas City budget guardrails with automatic city suspend.',
    metricLabel: 'Cost control',
    metricValue: 'Attribution + auto-suspend cap',
    shot: '/screenshots/costs.webp',
    alt: 'Cost Analysis view highlighting spend, cache reuse, pricey stalled specs, and quick wins',
    link: '/guide/features/cost-analysis',
    linkLabel: 'Explore Cost Analysis',
  },
  {
    num: '05',
    code: 'VERIFY',
    title: 'Trace dependency chains and code blast radius visually',
    subtitle: 'Dependency Graph & GitNexus Code Maps',
    body: 'Inspect upstream blockers and downstream impact in an interactive React Flow graph, and map function call flows and symbol blast radius with GitNexus before merging.',
    metricLabel: 'Code intelligence',
    metricValue: 'Task graph + static call flows',
    shot: '/screenshots/dependency-graph.webp',
    alt: 'Interactive React Flow dependency graph showing upstream blockers and downstream work',
    link: '/guide/features/dependency-graph',
    linkLabel: 'Explore Graphs & GitNexus',
  },
  {
    num: '06',
    code: 'CONNECT',
    title: 'Work locally, in WSL, over SSH, or via loopback Web View',
    subtitle: 'Environments & Headless CLI Server',
    body: 'Open repositories wherever your code lives without copying files. Need browser access? Start the strictly loopback 127.0.0.1 Web View companion or headless beadspec --server with per-session bearer auth.',
    metricLabel: 'Deployment',
    metricValue: 'Native Tauri + 127.0.0.1 Web',
    shot: '/screenshots/environments-web.webp',
    alt: 'Environments & Web View settings showing Local, WSL, SSH hosts, and loopback companion server',
    link: '/guide/features/web-companion',
    linkLabel: 'Explore Web View & Environments',
  },
]

const SPOTLIGHTS = [
  {
    tag: 'LIVE OVERVIEW',
    title: 'Progress Dashboard',
    desc: 'Active plans, completion bars, what shipped since your last visit, and attributed spend per plan in one calm screen.',
    shot: '/screenshots/progress.webp',
    alt: 'Progress dashboard showing active items, plan completion bars, and cost summary',
    link: '/guide/features/views',
  },
  {
    tag: 'MULTI-AGENT',
    title: 'Gas City Agent Teams',
    desc: 'Supervise running agents across local, WSL, and SSH cities, inspect live mail and sessions, and enforce daily spend caps.',
    shot: '/screenshots/gas-city.webp',
    alt: 'Gas City agent teams overview with city map, sessions, and daily spend guardrails',
    link: '/guide/features/gas-city',
  },
  {
    tag: 'FLOW',
    title: 'Kanban Board',
    desc: 'Group cards by status, assignee, priority, or OpenSpec plan with keyboard shortcuts, full undo, and guardrail checks.',
    shot: '/screenshots/board.webp',
    alt: 'Kanban Board view showing issue cards organized by status, assignee, priority, or plan',
    link: '/guide/features/views',
  },
  {
    tag: 'SAFE SANDBOX',
    title: 'First Setup & Built-in Learn',
    desc: 'Try every workflow in the bundled Harbor sample project and switch between Developer and Project Manager wording anytime.',
    shot: '/screenshots/first-setup.webp',
    alt: 'BeadSpec+ First Setup explaining why a software factory matters and how the six stages connect',
    link: '/guide/software-factories',
  },
  {
    tag: 'VERSION ALIGNMENT',
    title: 'Tools & Pinned Versions',
    desc: 'Detect installed CLI versions, align to .beadspec-tools.json / mise.toml / .tool-versions, and preview every command before running.',
    shot: '/screenshots/tools-updates.webp',
    alt: 'Tools & Updates settings showing installed versions, pinned project versions, and Set up all',
    link: '/guide/features/tools-and-updates',
  },
  {
    tag: 'GUIDED DOCS',
    title: 'Interactive Learn Dialog',
    desc: 'Offline explanations of software factories and every integrated tool — always one shortcut away inside the app.',
    shot: '/screenshots/learn.webp',
    alt: 'BeadSpec+ built-in Learn dialog explaining software factories and every integrated tool',
    link: '/guide/features/learn',
  },
]

const activeChapter = ref(0)
const heroCanvas = ref<HTMLCanvasElement | null>(null)
const chapterEls = ref<HTMLElement[]>([])

let observer: IntersectionObserver | null = null
let revealObserver: IntersectionObserver | null = null
let rafId = 0
let cleanupCanvas: (() => void) | null = null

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

    const count = Math.max(24, Math.min(54, Math.floor((width * height) / 22000)))
    nodes = Array.from({ length: count }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.28,
      vy: (Math.random() - 0.5) * 0.28,
      r: i % 6 === 0 ? 2.6 : 1.5,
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
    const dotMuted = isDark ? 'rgba(244, 244, 244, 0.26)' : 'rgba(15, 23, 42, 0.22)'
    const dotAccent = isDark ? 'rgba(110, 166, 255, 0.85)' : 'rgba(15, 98, 254, 0.8)'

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
          const alpha = (1 - dist / 145) * (isDark ? 0.2 : 0.14)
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
        const alpha = (1 - pd / 180) * 0.45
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
  observer?.disconnect()
  revealObserver?.disconnect()
})
</script>

<template>
  <div class="exp-root">
    <!-- 1. FULL-VIEWPORT CINEMATIC OPENING STAGE -->
    <section class="exp-hero">
      <canvas ref="heroCanvas" class="exp-canvas" aria-hidden="true" />
      <div class="exp-hero-glow" aria-hidden="true" />

      <div class="exp-container exp-hero-inner">
        <div class="exp-hero-top">
          <span class="exp-tag">
            <span class="exp-tag-dot" />
            EXPERIENCE BEADSPEC+ · v0.6.0
          </span>
          <span class="exp-index">00 / 06 · SOFTWARE FACTORY CONTROL PLANE</span>
        </div>

        <div class="exp-hero-body">
          <h1 class="exp-hero-title">
            <span class="exp-hero-brand">BeadSpec+</span>
            <span class="exp-hero-accent">The control plane for AI-assisted software delivery</span>
          </h1>
          <p class="exp-hero-lead">
            Written specifications, task dependencies, autonomous coding agents, code blast radius, and token economics —
            unified inside one inspectable native workspace owned entirely by your repository.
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

        <!-- Live Stage Preview Frame -->
        <div class="exp-hero-stage">
          <span class="exp-corner exp-corner-tl" aria-hidden="true" />
          <span class="exp-corner exp-corner-tr" aria-hidden="true" />
          <span class="exp-corner exp-corner-bl" aria-hidden="true" />
          <span class="exp-corner exp-corner-br" aria-hidden="true" />
          <div class="exp-stage-chrome">
            <div class="exp-stage-dots" aria-hidden="true">
              <span /><span /><span />
            </div>
            <span class="exp-stage-title">BeadSpec+ · harbor · Live Control Plane</span>
            <span class="exp-stage-badge">Local · WSL · SSH · Web View</span>
          </div>
          <img
            :src="withBase('/screenshots/progress.webp')"
            alt="BeadSpec+ Progress dashboard in OLED black showing active items, plan completion, and cost summary"
          />
        </div>

        <div class="exp-hero-foot">
          <a href="#factory-experience" class="exp-scroll-cue">
            <span>Scroll to enter the 6-stage experience</span>
            <span class="exp-scroll-line" aria-hidden="true" />
          </a>
          <div class="exp-hero-stats">
            <div><strong>6</strong><span>Integrated stages</span></div>
            <div><strong>0</strong><span>Cloud lock-in</span></div>
            <div><strong>1</strong><span>Required tool (Beads)</span></div>
          </div>
        </div>
      </div>
    </section>

    <!-- 2. SCROLLYTELLING 6-CHAPTER FACTORY EXPERIENCE (ORANO-INSPIRED) -->
    <section id="factory-experience" class="exp-story">
      <div class="exp-container">
        <div class="exp-story-header exp-reveal">
          <span class="exp-tag"><span class="exp-tag-dot" />THE 6-STAGE EXPERIENCE</span>
          <h2 class="exp-section-heading">Follow a change from written spec to shipped code</h2>
          <p class="exp-section-sub">
            Scroll through each stage — or click any chapter marker — to see how BeadSpec+ connects your open CLI tools without hiding them.
          </p>
        </div>

        <!-- Sticky Chapter Scrubber Bar -->
        <nav class="exp-scrubber" aria-label="Experience chapters">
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
          <!-- Scrolling Chapters Column -->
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

              <!-- Mobile inline visual fallback -->
              <div class="exp-mobile-shot">
                <img :src="withBase(ch.shot)" :alt="ch.alt" loading="lazy" />
              </div>
            </article>
          </div>

          <!-- Sticky Visual Viewport (Desktop) -->
          <div class="exp-sticky-col">
            <div class="exp-sticky-frame">
              <div class="exp-sticky-hud">
                <span class="exp-hud-pill">
                  CHAPTER {{ CHAPTERS[activeChapter].num }} / 06 · {{ CHAPTERS[activeChapter].code }}
                </span>
                <span class="exp-hud-sub">{{ CHAPTERS[activeChapter].subtitle }}</span>
              </div>

              <div class="exp-sticky-viewport">
                <img
                  v-for="(ch, i) in CHAPTERS"
                  :key="ch.num"
                  :src="withBase(ch.shot)"
                  :alt="ch.alt"
                  class="exp-sticky-img"
                  :class="{ visible: activeChapter === i }"
                />
              </div>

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
          <span class="exp-tag"><span class="exp-tag-dot" />REMOTE &amp; MOBILE ACCESS</span>
          <h2 class="exp-section-heading">Steer your factory from your phone, laptop, WSL, or SSH</h2>
          <p class="exp-section-sub">
            Start the opt-in loopback Web View companion or headless <code>beadspec --server</code> on your dev machine and reach it securely from your phone over Tailscale Serve or an SSH tunnel. Answer blocking agent decisions, check plan progress, and inspect issues anywhere — without exposing a public port.
          </p>
        </div>

        <div class="exp-phone-grid exp-reveal">
          <figure class="exp-phone-card">
            <div class="exp-phone-bezel">
              <div class="exp-phone-bar">
                <span>127.0.0.1:43173</span>
                <span>Needs you</span>
              </div>
              <img
                :src="withBase('/screenshots/mobile-needs-you.webp')"
                alt="BeadSpec+ Needs You inbox accessed from a mobile phone browser"
                loading="lazy"
              />
            </div>
            <figcaption>
              <strong>Unblock agents on the go</strong>
              <span>Answer waiting decisions and permissions from your phone so autonomous work keeps moving.</span>
            </figcaption>
          </figure>

          <figure class="exp-phone-card">
            <div class="exp-phone-bezel">
              <div class="exp-phone-bar">
                <span>127.0.0.1:43173</span>
                <span>Progress</span>
              </div>
              <img
                :src="withBase('/screenshots/mobile-progress.webp')"
                alt="BeadSpec+ Progress dashboard accessed from a mobile phone browser"
                loading="lazy"
              />
            </div>
            <figcaption>
              <strong>Follow live plan progress</strong>
              <span>Check active specs, completion bars, and recent activity across one or multiple projects.</span>
            </figcaption>
          </figure>

          <figure class="exp-phone-card">
            <div class="exp-phone-bezel">
              <div class="exp-phone-bar">
                <span>127.0.0.1:43173</span>
                <span>Work</span>
              </div>
              <img
                :src="withBase('/screenshots/mobile-work.webp')"
                alt="BeadSpec+ Unified Work issue list accessed from a mobile phone browser"
                loading="lazy"
              />
            </div>
            <figcaption>
              <strong>Inspect work &amp; switch views</strong>
              <span>Responsive bottom navigation gives one-thumb access to All, Focus, Ready, Board, Costs, and OpenSpec.</span>
            </figcaption>
          </figure>
        </div>

        <div class="exp-remote-strip exp-reveal">
          <div>
            <span class="exp-eco-k">HEADLESS CLI SERVER</span>
            <code>beadspec --server --port 43173 --project /path/to/repo</code>
          </div>
          <div>
            <span class="exp-eco-k">PRIVATE PHONE ACCESS (TAILSCALE)</span>
            <code>tailscale serve --bg http://127.0.0.1:43173</code>
          </div>
          <a class="exp-inline-cta" :href="withBase('/guide/features/web-companion')">Web View &amp; Remote Access Guide →</a>
        </div>
      </div>
    </section>

    <!-- 4. CURSOR-SPOTLIGHT GALLERY -->
    <section class="exp-gallery">
      <div class="exp-container">
        <div class="exp-story-header exp-reveal">
          <span class="exp-tag"><span class="exp-tag-dot" />FULL-STACK INTEGRATION</span>
          <h2 class="exp-section-heading">Every tool in your workflow, integrated in one workspace</h2>
          <p class="exp-section-sub">
            Connect Beads, OpenSpec, Gas City, GitNexus, Ruflo, and external issue trackers across local repos, WSL distros, and SSH hosts — with keyboard-first navigation and split tabs.
          </p>
        </div>

        <div class="exp-spotlight-grid">
          <a
            v-for="item in SPOTLIGHTS"
            :key="item.title"
            :href="withBase(item.link)"
            class="exp-spot-card exp-reveal"
            @mousemove="onSpotlightMove"
          >
            <div class="exp-spot-img">
              <img :src="withBase(item.shot)" :alt="item.alt" loading="lazy" />
            </div>
            <div class="exp-spot-body">
              <span class="exp-spot-tag">{{ item.tag }}</span>
              <h3>{{ item.title }}</h3>
              <p>{{ item.desc }}</p>
              <span class="exp-spot-more">Open guide →</span>
            </div>
          </a>
        </div>
      </div>
    </section>

    <!-- 4. HONEST FIT CHECK CHAPTER -->
    <section id="do-i-need-a-software-factory" class="exp-fit-band">
      <div class="exp-container">
        <div class="exp-story-header exp-reveal">
          <span class="exp-tag"><span class="exp-tag-dot" />HONEST FIT CHECK · NOT A SALES PITCH</span>
          <h2 class="exp-section-heading">Do you actually need a software factory?</h2>
          <p class="exp-section-sub">
            BeadSpec+ is an option, not a requirement. Take 30 seconds to check whether it solves real friction in your workflow — or whether it would just add overhead.
          </p>
        </div>
        <div class="exp-reveal">
          <FactoryFitQuiz />
        </div>
      </div>
    </section>

    <!-- 5. OPEN ECOSYSTEM -->
    <section class="exp-ecosystem">
      <div class="exp-container">
        <div class="exp-story-header exp-reveal">
          <span class="exp-tag"><span class="exp-tag-dot" />OPEN ECOSYSTEM</span>
          <h2 class="exp-section-heading">Built on independent open-source tools</h2>
          <p class="exp-section-sub">
            BeadSpec+ builds on
            <a class="exp-link" href="https://github.com/boardthatpowder/BeadSpec" target="_blank" rel="noreferrer">BeadSpec ↗</a>
            by Dean Hart. Only <strong>Beads</strong> is required; every other integration is optional and stays in your repo.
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

    <!-- 6. CLOSING STAGE: BUILD FROM SOURCE OR TRY SIMULATION -->
    <section class="exp-closing">
      <div class="exp-container">
        <div class="exp-closing-card exp-reveal">
          <span class="exp-corner exp-corner-tl" aria-hidden="true" />
          <span class="exp-corner exp-corner-tr" aria-hidden="true" />
          <span class="exp-corner exp-corner-bl" aria-hidden="true" />
          <span class="exp-corner exp-corner-br" aria-hidden="true" />
          <div class="exp-closing-copy">
            <span class="exp-tag"><span class="exp-tag-dot" />OPEN SOURCE · v0.6.0</span>
            <h2>Build directly from source — or try the browser simulation first</h2>
            <p>
              Pre-built macOS, Windows, and Linux installers are available on GitHub Releases, but are
              <strong>not yet Apple-notarized or Authenticode-signed</strong>.
              Building locally with Rust and Bun is fast, transparent, and recommended.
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
            <div class="exp-eco-links" style="margin-top: 14px;">
              <a href="https://github.com/danmarc247/BeadSpecPlus/releases/latest" target="_blank" rel="noreferrer">GitHub Releases ↗</a>
              <a href="https://github.com/danmarc247/BeadSpecPlus" target="_blank" rel="noreferrer">Source Repository ↗</a>
              <a :href="withBase('/guide/privacy')">Privacy &amp; Security Audit →</a>
            </div>
          </div>

          <pre class="exp-closing-code"><code>git clone https://github.com/danmarc247/BeadSpecPlus.git
cd BeadSpecPlus
bun install
bun run tauri build</code></pre>
        </div>
      </div>
    </section>
  </div>
</template>

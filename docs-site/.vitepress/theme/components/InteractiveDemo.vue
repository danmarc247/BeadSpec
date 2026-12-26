<script setup lang="ts">
import { computed, ref } from 'vue'
import { useData, withBase } from 'vitepress'
import {
  DEMO_AGENTS,
  DEMO_ENVIRONMENTS,
  DEMO_ISSUES,
  DEMO_NEEDS_YOU,
  DEMO_PLANS,
  TOUR_STEPS,
  type DemoViewId,
  type WorkSubMode,
} from '../demoData'

const { isDark } = useData()
const activeView = ref<DemoViewId>('progress')
const workMode = ref<WorkSubMode>('all')
const search = ref('')
const selectedIssueId = ref<string>(DEMO_ISSUES[0].id)
const selectedPlanSlug = ref<string>(DEMO_PLANS[0].slug)
const costLens = ref<'overview' | 'stalled' | 'wins'>('overview')
const answeredDecisions = ref<Record<string, string>>({})
const reviewState = ref<'open' | 'approved'>('open')
const reviewNotes = ref<string[]>([
  'REQ-RES-001: Confirm exclusion constraint covers back-to-back checkouts on the same minute.',
])
const newReviewNote = ref('')
const webCompanionOn = ref(false)
const dailyCapUsd = ref(10)

// Guided tour state
const tourOpen = ref(true)
const tourIndex = ref(0)

const currentStep = computed(() => TOUR_STEPS[tourIndex.value] ?? null)

function goToTourStep(idx: number) {
  if (idx < 0 || idx >= TOUR_STEPS.length) {
    tourOpen.value = false
    return
  }
  tourIndex.value = idx
  const step = TOUR_STEPS[idx]
  activeView.value = step.view
  if (step.workMode) workMode.value = step.workMode
  tourOpen.value = true
}

function advanceTour() {
  const step = currentStep.value
  if (!step || !step.nextView) {
    tourOpen.value = false
    return
  }
  if (tourIndex.value + 1 < TOUR_STEPS.length) {
    goToTourStep(tourIndex.value + 1)
  } else {
    tourOpen.value = false
  }
}

function selectView(view: DemoViewId) {
  activeView.value = view
  if (tourOpen.value) {
    const matchIdx = TOUR_STEPS.findIndex(
      s => s.view === view && (!s.workMode || s.workMode === workMode.value),
    )
    if (matchIdx !== -1) tourIndex.value = matchIdx
  }
}

function selectWorkMode(mode: WorkSubMode) {
  activeView.value = 'work'
  workMode.value = mode
  if (tourOpen.value) {
    const matchIdx = TOUR_STEPS.findIndex(s => s.view === 'work' && s.workMode === mode)
    if (matchIdx !== -1) tourIndex.value = matchIdx
  }
}

function restartTour() {
  goToTourStep(0)
}

const remainingNeedsYou = computed(
  () => DEMO_NEEDS_YOU.filter(item => !answeredDecisions.value[item.id]).length,
)

const filteredIssues = computed(() => {
  const q = search.value.trim().toLowerCase()
  return DEMO_ISSUES.filter(issue => {
    if (workMode.value === 'focus' && issue.assignee !== 'me') return false
    if (workMode.value === 'ready' && !issue.ready) return false
    if (!q) return true
    return (
      issue.title.toLowerCase().includes(q) ||
      issue.id.toLowerCase().includes(q) ||
      issue.plan.toLowerCase().includes(q)
    )
  })
})

const selectedIssue = computed(
  () => DEMO_ISSUES.find(i => i.id === selectedIssueId.value) ?? DEMO_ISSUES[0],
)

const selectedPlan = computed(
  () => DEMO_PLANS.find(p => p.slug === selectedPlanSlug.value) ?? DEMO_PLANS[0],
)

function addReviewComment() {
  const trimmed = newReviewNote.value.trim()
  if (!trimmed) return
  reviewNotes.value = [...reviewNotes.value, trimmed]
  newReviewNote.value = ''
  reviewState.value = 'open'
}

const navGroups: Array<{ label: string; items: Array<{ id: DemoViewId; label: string; badge?: () => number }> }> = [
  {
    label: 'Work',
    items: [
      { id: 'needs-you', label: 'Needs you', badge: () => remainingNeedsYou.value },
      { id: 'work', label: 'Work (All / Board)' },
    ],
  },
  {
    label: 'Planning',
    items: [
      { id: 'progress', label: 'Progress' },
      { id: 'costs', label: 'Costs' },
      { id: 'openspec', label: 'OpenSpec' },
    ],
  },
  {
    label: 'Automation & Setup',
    items: [
      { id: 'gascity', label: 'Gas City' },
      { id: 'environments', label: 'Environments & Web' },
    ],
  },
]
</script>

<template>
  <div class="sim-page">
    <div class="sim-banner">
      <div class="sim-banner-left">
        <a class="sim-back-link" :href="withBase('/')">← BeadSpec+</a>
        <span class="sim-divider" aria-hidden="true">|</span>
        <strong>Conceptual Simulation</strong>
        <span class="sim-muted"> — Lightweight browser preview with fixed Harbor sample data (simplified from the native desktop app).</span>
      </div>
      <div class="sim-banner-actions">
        <button type="button" class="sim-btn sim-btn-ghost" @click="isDark = !isDark">
          {{ isDark ? 'Light mode' : 'OLED Black' }}
        </button>
        <button type="button" class="sim-btn sim-btn-ghost" @click="restartTour">
          {{ tourOpen ? 'Restart tour' : 'Start guided tour' }}
        </button>
        <a class="sim-btn sim-btn-ghost" :href="withBase('/fit-check')">Do I need this?</a>
        <a class="sim-btn sim-btn-brand" :href="withBase('/guide/installation')">Install / Build</a>
      </div>
    </div>

    <div class="sim-shell">
      <!-- Top bar -->
      <header class="sim-topbar">
        <div class="sim-brand">
          <span class="sim-logo">BS+</span>
          <span class="sim-app-name">BeadSpec+</span>
          <span class="sim-chip">Project: harbor</span>
          <span class="sim-chip sim-chip-muted">30 issues · 3 open plans</span>
        </div>
        <div class="sim-top-meta">
          <span class="sim-dot-ok" />
          <span class="sim-muted">GitNexus up to date</span>
          <span class="sim-chip">Live</span>
        </div>
      </header>

      <div class="sim-body">
        <!-- Left Sidebar -->
        <aside class="sim-sidebar" aria-label="Simulation views">
          <div v-for="group in navGroups" :key="group.label" class="sim-nav-group">
            <div class="sim-nav-heading">{{ group.label }}</div>
            <button
              v-for="item in group.items"
              :key="item.id"
              type="button"
              class="sim-nav-item"
              :class="{ active: activeView === item.id }"
              @click="selectView(item.id)"
            >
              <span>{{ item.label }}</span>
              <span v-if="item.badge && item.badge() > 0" class="sim-badge">{{ item.badge() }}</span>
            </button>
          </div>
          <div class="sim-sidebar-foot">
            <span class="sim-muted">Simulation data</span>
          </div>
        </aside>

        <!-- Main Content Canvas -->
        <main class="sim-main">
          <!-- Guided Tour Overlay Card -->
          <section v-if="tourOpen && currentStep" class="sim-tour-card" role="region" aria-label="Guided tour">
            <div class="sim-tour-head">
              <span class="sim-tour-eyebrow">Guided Tour · Step {{ tourIndex + 1 }} of {{ TOUR_STEPS.length }}</span>
              <button type="button" class="sim-tour-close" @click="tourOpen = false">Explore freely ✕</button>
            </div>
            <h3>{{ currentStep.title }}</h3>
            <p>{{ currentStep.whatYouCanDo }}</p>
            <div class="sim-tour-foot">
              <div class="sim-tour-dots">
                <button
                  v-for="(s, i) in TOUR_STEPS"
                  :key="s.id"
                  type="button"
                  class="sim-tour-dot"
                  :class="{ active: i === tourIndex, done: i < tourIndex }"
                  :aria-label="`Jump to ${s.title}`"
                  @click="goToTourStep(i)"
                />
              </div>
              <div class="sim-tour-btns">
                <button v-if="tourIndex > 0" type="button" class="sim-btn sim-btn-ghost" @click="goToTourStep(tourIndex - 1)">
                  ← Back
                </button>
                <button type="button" class="sim-btn sim-btn-brand" @click="advanceTour">
                  {{ currentStep.nextLabel }}
                </button>
              </div>
            </div>
          </section>

          <!-- 1. PROGRESS VIEW -->
          <section v-if="activeView === 'progress'" class="sim-view">
            <div class="sim-view-head">
              <div>
                <h2>Progress</h2>
                <p class="sim-muted">How far open plans are, what is active now, and attributed spend.</p>
              </div>
              <div class="sim-kpi-strip">
                <div class="sim-kpi"><span class="sim-kpi-val">48%</span><span class="sim-muted">21 of 44 items done</span></div>
                <div class="sim-kpi"><span class="sim-kpi-val">$7.47</span><span class="sim-muted">1.2M tok attributed</span></div>
                <div class="sim-kpi"><span class="sim-kpi-val">{{ remainingNeedsYou }}</span><span class="sim-muted">Waiting on you</span></div>
              </div>
            </div>

            <div class="sim-panel">
              <div class="sim-panel-title">Open plans — click any plan to inspect its OpenSpec proposal &amp; tasks</div>
              <div class="sim-plan-grid">
                <button
                  v-for="plan in DEMO_PLANS"
                  :key="plan.slug"
                  type="button"
                  class="sim-plan-card"
                  @click="selectedPlanSlug = plan.slug; selectView('openspec')"
                >
                  <div class="sim-row-between">
                    <strong>{{ plan.title }}</strong>
                    <span class="sim-chip">{{ Math.round((plan.done / plan.total) * 100) }}%</span>
                  </div>
                  <div class="sim-progress-track">
                    <div class="sim-progress-fill" :style="{ width: `${Math.round((plan.done / plan.total) * 100)}%` }" />
                  </div>
                  <div class="sim-row-between sim-muted sim-xs">
                    <span>{{ plan.done }}/{{ plan.total }} done · {{ plan.active }} active</span>
                    <span>${{ plan.costUsd.toFixed(2) }} · {{ plan.tokens }}</span>
                  </div>
                </button>
              </div>
            </div>
          </section>

          <!-- 2. NEEDS YOU VIEW -->
          <section v-else-if="activeView === 'needs-you'" class="sim-view">
            <div class="sim-view-head">
              <div>
                <h2>Needs you</h2>
                <p class="sim-muted">Questions, decisions, and stuck agents sorted by how many downstream issues they unblock.</p>
              </div>
              <span class="sim-chip">{{ remainingNeedsYou }} waiting</span>
            </div>

            <div class="sim-stack">
              <div v-for="item in DEMO_NEEDS_YOU" :key="item.id" class="sim-panel">
                <div class="sim-row-between">
                  <div class="sim-row-gap">
                    <span class="sim-chip sim-chip-warn">{{ item.kind }}</span>
                    <strong>{{ item.title }}</strong>
                  </div>
                  <span class="sim-chip">Unblocks {{ item.unblocks }} {{ item.unblocks === 1 ? 'issue' : 'issues' }}</span>
                </div>
                <p class="sim-muted sim-sm">{{ item.source }} — {{ item.summary }}</p>
                <div v-if="answeredDecisions[item.id]" class="sim-resolved">
                  ✓ Recorded: <strong>{{ answeredDecisions[item.id] }}</strong>
                  <button type="button" class="sim-link-btn" @click="delete answeredDecisions[item.id]">Undo</button>
                </div>
                <div v-else class="sim-row-gap">
                  <button
                    v-for="opt in item.options"
                    :key="opt"
                    type="button"
                    class="sim-btn sim-btn-ghost"
                    @click="answeredDecisions[item.id] = opt"
                  >
                    {{ opt }}
                  </button>
                </div>
              </div>
            </div>
          </section>

          <!-- 3. WORK VIEW (ALL / FOCUS / READY / BOARD) -->
          <section v-else-if="activeView === 'work'" class="sim-view">
            <div class="sim-work-bar">
              <div class="sim-segmented" role="group" aria-label="Work mode">
                <button
                  v-for="mode in (['all', 'focus', 'ready', 'board'] as WorkSubMode[])"
                  :key="mode"
                  type="button"
                  class="sim-seg-btn"
                  :class="{ active: workMode === mode }"
                  @click="selectWorkMode(mode)"
                >
                  {{ mode === 'all' ? 'All' : mode === 'focus' ? 'Focus' : mode === 'ready' ? 'Ready' : 'Board' }}
                </button>
              </div>
              <input
                v-model="search"
                type="search"
                class="sim-input"
                placeholder="Search issues or plans…"
                aria-label="Search simulation issues"
              />
            </div>

            <!-- Board layout -->
            <div v-if="workMode === 'board'" class="sim-board">
              <div v-for="col in (['open', 'in_progress', 'blocked', 'closed'] as const)" :key="col" class="sim-col">
                <div class="sim-col-head">
                  <strong>{{ col === 'open' ? 'Open' : col === 'in_progress' ? 'In progress' : col === 'blocked' ? 'Blocked' : 'Closed' }}</strong>
                  <span class="sim-muted">{{ filteredIssues.filter(i => i.status === col).length }}</span>
                </div>
                <div class="sim-col-cards">
                  <button
                    v-for="issue in filteredIssues.filter(i => i.status === col)"
                    :key="issue.id"
                    type="button"
                    class="sim-issue-card"
                    @click="selectedIssueId = issue.id; workMode = 'all'"
                  >
                    <div class="sim-row-between sim-xs">
                      <span class="sim-mono sim-muted">{{ issue.id }}</span>
                      <span class="sim-chip">{{ issue.priority }}</span>
                    </div>
                    <div class="sim-card-title">{{ issue.title }}</div>
                    <div class="sim-row-between sim-xs sim-muted">
                      <span>{{ issue.assignee ?? 'Unassigned' }}</span>
                      <span>${{ issue.costUsd.toFixed(2) }} · {{ issue.tokens }}</span>
                    </div>
                  </button>
                </div>
              </div>
            </div>

            <!-- List + Detail split layout -->
            <div v-else class="sim-split">
              <div class="sim-list">
                <button
                  v-for="issue in filteredIssues"
                  :key="issue.id"
                  type="button"
                  class="sim-list-row"
                  :class="{ active: selectedIssue.id === issue.id }"
                  @click="selectedIssueId = issue.id"
                >
                  <div class="sim-row-between">
                    <span class="sim-list-title">{{ issue.title }}</span>
                    <span class="sim-chip">{{ issue.priority }}</span>
                  </div>
                  <div class="sim-row-between sim-xs sim-muted">
                    <span class="sim-mono">{{ issue.id }} · {{ issue.status }}</span>
                    <span>${{ issue.costUsd.toFixed(2) }} · {{ issue.tokens }}</span>
                  </div>
                </button>
              </div>

              <div class="sim-detail">
                <div class="sim-row-between">
                  <span class="sim-mono sim-muted">{{ selectedIssue.id }} · plan: {{ selectedIssue.plan }}</span>
                  <span class="sim-chip">${{ selectedIssue.costUsd.toFixed(2) }} · {{ selectedIssue.tokens }}</span>
                </div>
                <h3>{{ selectedIssue.title }}</h3>
                <p class="sim-sm">{{ selectedIssue.description }}</p>

                <div class="sim-dep-box">
                  <div class="sim-xs sim-muted"><strong>Dependencies</strong></div>
                  <div class="sim-row-gap sim-xs">
                    <span>Blocked by: <strong>{{ selectedIssue.blockedBy.length ? selectedIssue.blockedBy.join(', ') : 'None (Ready)' }}</strong></span>
                    <span>·</span>
                    <span>Unblocks: <strong>{{ selectedIssue.blocks.length ? selectedIssue.blocks.join(', ') : 'None' }}</strong></span>
                  </div>
                </div>

                <div v-if="selectedIssue.comments.length" class="sim-comments">
                  <div class="sim-xs sim-muted"><strong>Comments</strong></div>
                  <div v-for="(c, idx) in selectedIssue.comments" :key="idx" class="sim-comment">
                    <div class="sim-xs"><strong>{{ c.author }}</strong> <span class="sim-muted">{{ c.at }}</span></div>
                    <div class="sim-sm">{{ c.text }}</div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <!-- 4. OPENSPEC VIEW -->
          <section v-else-if="activeView === 'openspec'" class="sim-view">
            <div class="sim-view-head">
              <div>
                <h2>OpenSpec Changes &amp; Agent Review Loop</h2>
                <p class="sim-muted">Proposals, delta requirements, Beads task mapping, and turn-based human↔agent review.</p>
              </div>
              <div class="sim-row-gap">
                <button
                  v-for="plan in DEMO_PLANS"
                  :key="plan.slug"
                  type="button"
                  class="sim-btn sim-btn-ghost"
                  :class="{ active: selectedPlan.slug === plan.slug }"
                  @click="selectedPlanSlug = plan.slug"
                >
                  {{ plan.title }}
                </button>
              </div>
            </div>

            <div class="sim-split">
              <div class="sim-panel">
                <div class="sim-panel-title">proposal.md — {{ selectedPlan.slug }}</div>
                <pre class="sim-pre">{{ selectedPlan.proposal }}</pre>
                <div class="sim-panel-title" style="margin-top: 14px;">Task mapping (tasks.md ↔ Beads)</div>
                <div v-for="t in selectedPlan.tasks" :key="t.num" class="sim-task-row">
                  <span>{{ t.done ? '☑' : '☐' }} <code>{{ t.num }}</code> {{ t.text }}</span>
                  <span v-if="t.issueId" class="sim-chip sim-mono">{{ t.issueId }}</span>
                </div>
              </div>

              <div class="sim-panel">
                <div class="sim-row-between">
                  <div class="sim-panel-title" style="margin: 0;">Agent Review Loop</div>
                  <span class="sim-chip" :class="{ 'sim-chip-ok': reviewState === 'approved' }">
                    {{ reviewState === 'approved' ? 'Approved' : 'Open review' }}
                  </span>
                </div>
                <div class="sim-stack" style="margin-top: 10px;">
                  <div v-for="(note, idx) in reviewNotes" :key="idx" class="sim-comment">
                    <span class="sim-xs sim-mono sim-muted">proposal.md · inline note</span>
                    <div class="sim-sm">{{ note }}</div>
                  </div>
                </div>
                <div class="sim-row-gap" style="margin-top: 10px;">
                  <input
                    v-model="newReviewNote"
                    type="text"
                    class="sim-input"
                    placeholder="Add a simulated review comment…"
                    @keydown.enter="addReviewComment"
                  />
                  <button type="button" class="sim-btn sim-btn-ghost" @click="addReviewComment">Add</button>
                  <button type="button" class="sim-btn sim-btn-brand" @click="reviewState = 'approved'">Approve</button>
                </div>
              </div>
            </div>
          </section>

          <!-- 5. COSTS VIEW -->
          <section v-else-if="activeView === 'costs'" class="sim-view">
            <div class="sim-view-head">
              <div>
                <h2>Cost Analysis</h2>
                <p class="sim-muted">Analyze spend and token efficiency across specs, issues, and agent runs.</p>
              </div>
              <div class="sim-segmented">
                <button type="button" class="sim-seg-btn" :class="{ active: costLens === 'overview' }" @click="costLens = 'overview'">Overview</button>
                <button type="button" class="sim-seg-btn" :class="{ active: costLens === 'stalled' }" @click="costLens = 'stalled'">Pricey &amp; stalled</button>
                <button type="button" class="sim-seg-btn" :class="{ active: costLens === 'wins' }" @click="costLens = 'wins'">Quick wins</button>
              </div>
            </div>

            <div class="sim-kpi-grid">
              <div class="sim-panel"><div class="sim-muted sim-xs">Attributed spend</div><div class="sim-big">$7.47</div><div class="sim-muted sim-xs">Today, whole city: $8.52</div></div>
              <div class="sim-panel"><div class="sim-muted sim-xs">Total tokens</div><div class="sim-big">1.2M tok</div><div class="sim-muted sim-xs">1.1M in / 97.8K out</div></div>
              <div class="sim-panel"><div class="sim-muted sim-xs">Prompt cache reuse</div><div class="sim-big">82%</div><div class="sim-muted sim-xs">5.2M cached tokens</div></div>
              <div class="sim-panel"><div class="sim-muted sim-xs">Avg per closed issue</div><div class="sim-big">$0.10</div><div class="sim-muted sim-xs">16.3K tok · 2 closed</div></div>
            </div>

            <div v-if="costLens === 'overview' || costLens === 'stalled'" class="sim-panel">
              <div class="sim-panel-title">Pricey &amp; stalled specs</div>
              <div class="sim-task-row">
                <span><strong>Berth reservations</strong> · 61% complete · 1 blocked</span>
                <span class="sim-mono">$3.12 · 511.7K tok</span>
              </div>
              <div class="sim-task-row">
                <span><strong>Skipper notifications</strong> · 21% complete · 2 blocked</span>
                <span class="sim-mono">$2.41 · 395.4K tok</span>
              </div>
            </div>

            <div v-if="costLens === 'overview' || costLens === 'wins'" class="sim-panel">
              <div class="sim-panel-title">Token-efficient quick wins</div>
              <div class="sim-task-row">
                <span><strong>Say "berth" instead of "mooring" in public API docs</strong> · closed</span>
                <span class="sim-mono">$0.09 · 14K tok</span>
              </div>
              <div class="sim-task-row">
                <span><strong>Paginate the vessel history page</strong> · closed</span>
                <span class="sim-mono">$0.11 · 18.6K tok</span>
              </div>
            </div>
          </section>

          <!-- 6. GAS CITY VIEW -->
          <section v-else-if="activeView === 'gascity'" class="sim-view">
            <div class="sim-view-head">
              <div>
                <h2>Gas City Agent Teams</h2>
                <p class="sim-muted">Supervise active agent sessions, cache reuse, and daily USD spend guardrails.</p>
              </div>
              <div class="sim-row-gap sim-xs">
                <span>Daily cap: <strong>${{ dailyCapUsd }}</strong></span>
                <button type="button" class="sim-btn sim-btn-ghost" @click="dailyCapUsd = dailyCapUsd === 10 ? 15 : 10">
                  Adjust cap
                </button>
              </div>
            </div>

            <div class="sim-panel">
              <div class="sim-row-between sim-xs">
                <span>Today’s city spend: <strong>$8.52 / ${{ dailyCapUsd }}.00</strong></span>
                <span class="sim-chip sim-chip-warn">{{ Math.round((8.52 / dailyCapUsd) * 100) }}% of daily cap</span>
              </div>
              <div class="sim-progress-track" style="margin-top: 8px;">
                <div class="sim-progress-fill" :style="{ width: `${Math.min(100, Math.round((8.52 / dailyCapUsd) * 100))}%` }" />
              </div>
            </div>

            <div class="sim-plan-grid">
              <div v-for="agent in DEMO_AGENTS" :key="agent.name" class="sim-panel">
                <div class="sim-row-between">
                  <strong>{{ agent.name }}</strong>
                  <span class="sim-chip" :class="{ 'sim-chip-warn': agent.state === 'needs-you' }">{{ agent.state }}</span>
                </div>
                <div class="sim-xs sim-muted">Street: {{ agent.street }} · Task: <code>{{ agent.task }}</code></div>
                <div class="sim-row-between sim-xs sim-muted" style="margin-top: 6px;">
                  <span>{{ agent.spend }} · {{ agent.tokens }}</span>
                  <span>Cache {{ agent.cache }}</span>
                </div>
              </div>
            </div>
          </section>

          <!-- 7. ENVIRONMENTS & WEB VIEW -->
          <section v-else class="sim-view">
            <div class="sim-view-head">
              <div>
                <h2>Environments &amp; Web View</h2>
                <p class="sim-muted">Work locally, inside WSL, over SSH, or expose a strictly loopback browser UI.</p>
              </div>
            </div>

            <div class="sim-stack">
              <div v-for="env in DEMO_ENVIRONMENTS" :key="env.id" class="sim-panel sim-row-between">
                <div>
                  <strong>{{ env.name }}</strong> <span class="sim-chip">{{ env.kind }}</span>
                  <div class="sim-xs sim-muted" style="margin-top: 4px;">{{ env.status }}</div>
                </div>
                <span class="sim-chip sim-chip-ok">Healthy</span>
              </div>

              <div class="sim-panel">
                <div class="sim-row-between">
                  <div>
                    <strong>Web View companion &amp; headless CLI server</strong>
                    <div class="sim-xs sim-muted">Off by default · Strictly 127.0.0.1 · Per-session bearer token</div>
                  </div>
                  <button
                    type="button"
                    class="sim-btn"
                    :class="webCompanionOn ? 'sim-btn-brand' : 'sim-btn-ghost'"
                    @click="webCompanionOn = !webCompanionOn"
                  >
                    {{ webCompanionOn ? 'Running (Click to stop)' : 'Simulate starting server' }}
                  </button>
                </div>
                <div v-if="webCompanionOn" class="sim-stack" style="margin-top: 12px;">
                  <div class="sim-code-line"><span class="sim-muted">Loopback UI:</span> <code>http://127.0.0.1:43173</code></div>
                  <div class="sim-code-line"><span class="sim-muted">Tailscale Serve:</span> <code>tailscale serve --bg http://127.0.0.1:43173</code></div>
                  <div class="sim-code-line"><span class="sim-muted">SSH tunnel:</span> <code>ssh -N -L 43173:127.0.0.1:43173 &lt;host&gt;</code></div>
                  <div class="sim-code-line"><span class="sim-muted">Headless CLI:</span> <code>beadspec --server --port 43173 --project /path/to/harbor</code></div>
                </div>
              </div>
            </div>
          </section>
        </main>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sim-page {
  min-height: 100vh;
  max-width: 1480px;
  margin: 0 auto;
  padding: 14px 16px 28px;
  display: flex;
  flex-direction: column;
}

.sim-banner-left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.sim-back-link {
  font-weight: 600;
  color: var(--vp-c-brand-1);
  text-decoration: none;
}

.sim-back-link:hover {
  text-decoration: underline;
}

.sim-divider {
  color: var(--vp-c-border);
}

.sim-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
  padding: 10px 14px;
  border-radius: var(--bs-r-md);
  border: 1px solid var(--bs-border-strong);
  background: var(--bs-bg-1);
  font-size: 13px;
}

.sim-banner-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.sim-shell {
  border: 1px solid var(--bs-border-strong);
  border-radius: var(--bs-r-lg);
  overflow: hidden;
  background: var(--bs-bg-0);
  box-shadow: var(--bs-window-shadow);
}

.sim-topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--bs-border);
  background: var(--bs-bg-1);
  font-size: 13px;
}

.sim-brand, .sim-top-meta, .sim-row-gap {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.sim-logo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: var(--bs-r-sm);
  background: var(--bs-accent);
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
}

.sim-app-name {
  font-weight: 600;
}

.sim-dot-ok {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: #34d399;
}

.sim-body {
  display: grid;
  grid-template-columns: 205px minmax(0, 1fr);
  min-height: 600px;
}

@media (max-width: 780px) {
  .sim-body {
    grid-template-columns: 1fr;
  }
  .sim-sidebar {
    border-right: none !important;
    border-bottom: 1px solid var(--bs-card-border);
    flex-direction: row !important;
    overflow-x: auto;
  }
}

.sim-sidebar {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 12px 10px;
  border-right: 1px solid var(--bs-card-border);
  background: var(--bs-card-bg);
}

.sim-nav-group {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.sim-nav-heading {
  font-size: 11px;
  font-weight: 600;
  color: var(--vp-c-text-3);
  padding: 2px 8px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.sim-nav-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 7px 9px;
  border-radius: var(--bs-r-sm);
  border: 1px solid transparent;
  background: transparent;
  color: var(--bs-text-2);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.sim-nav-item:hover {
  background: var(--bs-bg-2);
  color: var(--bs-text-1);
}

.sim-nav-item.active {
  background: var(--bs-accent-wash);
  border-color: var(--bs-accent-border);
  color: var(--bs-text-1);
  font-weight: 600;
}

.sim-badge {
  background: #f59e0b;
  color: #090b0f;
  font-size: 11px;
  font-weight: 700;
  border-radius: 999px;
  padding: 0 6px;
  line-height: 18px;
}

.sim-sidebar-foot {
  margin-top: auto;
  padding: 8px 8px 0;
  border-top: 1px solid var(--bs-card-border);
  font-size: 11px;
}

.sim-main {
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}

.sim-tour-card {
  border: 1px solid var(--bs-accent-border);
  background: var(--bs-bg-1);
  border-radius: var(--bs-r-md);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sim-tour-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.sim-tour-eyebrow {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--vp-c-brand-1);
}

.sim-tour-close {
  background: transparent;
  border: none;
  color: var(--vp-c-text-2);
  font-size: 12px;
  cursor: pointer;
}

.sim-tour-card h3 {
  margin: 0;
  font-size: 16px;
}

.sim-tour-card p {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--vp-c-text-2);
}

.sim-tour-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 4px;
}

.sim-tour-dots {
  display: flex;
  gap: 5px;
}

.sim-tour-dot {
  width: 18px;
  height: 5px;
  border-radius: 999px;
  border: none;
  background: var(--bs-card-border);
  cursor: pointer;
  padding: 0;
}

.sim-tour-dot.active, .sim-tour-dot.done {
  background: var(--vp-c-brand-1);
}

.sim-tour-btns {
  display: flex;
  gap: 8px;
}

.sim-view {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.sim-view-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.sim-view-head h2 {
  margin: 0;
  font-size: 20px;
  border: none;
  padding: 0;
}

.sim-kpi-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.sim-kpi {
  display: flex;
  flex-direction: column;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid var(--bs-card-border);
  background: var(--bs-card-bg);
}

.sim-kpi-val, .sim-big {
  font-size: 20px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.sim-kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 10px;
}

.sim-panel {
  border: 1px solid var(--bs-card-border);
  background: var(--bs-card-bg);
  border-radius: 12px;
  padding: 14px;
}

.sim-panel-title {
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 10px;
}

.sim-plan-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 12px;
}

.sim-plan-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: 10px;
  border: 1px solid var(--bs-card-border);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  text-align: left;
  cursor: pointer;
}

.sim-plan-card:hover {
  border-color: var(--vp-c-brand-1);
}

.sim-progress-track {
  height: 7px;
  border-radius: 999px;
  background: var(--bs-card-border);
  overflow: hidden;
}

.sim-progress-fill {
  height: 100%;
  background: var(--vp-c-brand-1);
  border-radius: 999px;
}

.sim-work-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.sim-segmented {
  display: inline-flex;
  padding: 2px;
  border-radius: 8px;
  border: 1px solid var(--bs-card-border);
  background: var(--bs-card-bg);
  gap: 2px;
}

.sim-seg-btn {
  padding: 5px 10px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: var(--vp-c-text-2);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.sim-seg-btn.active {
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
  font-weight: 600;
}

.sim-input {
  min-width: 200px;
  flex: 1;
  max-width: 320px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid var(--bs-card-border);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  font-size: 13px;
}

.sim-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
  gap: 14px;
}

@media (max-width: 820px) {
  .sim-split {
    grid-template-columns: 1fr;
  }
}

.sim-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sim-list-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--bs-card-border);
  background: var(--bs-card-bg);
  color: var(--vp-c-text-1);
  text-align: left;
  cursor: pointer;
}

.sim-list-row.active, .sim-list-row:hover {
  border-color: var(--vp-c-brand-1);
}

.sim-list-title {
  font-size: 13px;
  font-weight: 500;
}

.sim-detail {
  border: 1px solid var(--bs-card-border);
  background: var(--bs-card-bg);
  border-radius: 12px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sim-detail h3 {
  margin: 0;
  font-size: 17px;
}

.sim-dep-box {
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--bs-card-border);
  background: var(--vp-c-bg);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.sim-comments, .sim-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sim-comment {
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--bs-card-border);
  background: var(--vp-c-bg);
}

.sim-board {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 10px;
}

.sim-col {
  border: 1px solid var(--bs-card-border);
  background: var(--bs-card-bg);
  border-radius: 10px;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sim-col-head {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
}

.sim-col-cards {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sim-issue-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border-radius: 8px;
  border: 1px solid var(--bs-card-border);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  text-align: left;
  cursor: pointer;
}

.sim-issue-card:hover {
  border-color: var(--vp-c-brand-1);
}

.sim-card-title {
  font-size: 13px;
  font-weight: 500;
}

.sim-pre {
  margin: 0;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--bs-card-border);
  background: var(--vp-c-bg);
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
}

.sim-task-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 0;
  border-top: 1px solid var(--bs-card-border);
  font-size: 13px;
}

.sim-code-line {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
  padding: 6px 10px;
  border-radius: 8px;
  background: var(--vp-c-bg);
  border: 1px solid var(--bs-card-border);
}

.sim-resolved {
  font-size: 13px;
  color: #34d399;
  display: flex;
  align-items: center;
  gap: 10px;
}

.sim-link-btn {
  background: transparent;
  border: none;
  color: var(--vp-c-brand-1);
  cursor: pointer;
  font-size: 12px;
  text-decoration: underline;
}

.sim-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 6px 12px;
  border-radius: 8px;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  text-decoration: none;
  border: 1px solid var(--bs-card-border);
}

.sim-btn-brand {
  background: var(--vp-c-brand-1);
  border-color: var(--vp-c-brand-1);
  color: #060a12 !important;
}

.sim-btn-ghost {
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
}

.sim-btn-ghost:hover, .sim-btn-ghost.active {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}

.sim-chip {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  border: 1px solid var(--bs-card-border);
  background: var(--vp-c-bg);
}

.sim-chip-warn {
  border-color: rgba(245, 158, 11, 0.5);
  color: #fbbf24;
}

.sim-chip-ok {
  border-color: rgba(52, 211, 153, 0.5);
  color: #34d399;
}

.sim-row-between {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.sim-muted { color: var(--vp-c-text-2); }
.sim-mono { font-family: var(--vp-font-family-mono); }
.sim-xs { font-size: 12px; }
.sim-sm { font-size: 13.5px; line-height: 1.55; }
</style>

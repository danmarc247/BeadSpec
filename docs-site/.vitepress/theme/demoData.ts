export type DemoViewId =
  | 'progress'
  | 'costs'
  | 'work'
  | 'openspec'
  | 'needs-you'
  | 'gascity'
  | 'environments'

export type WorkSubMode = 'all' | 'focus' | 'ready' | 'board'

export interface DemoIssue {
  id: string
  title: string
  status: 'open' | 'in_progress' | 'blocked' | 'closed'
  priority: 'P0' | 'P1' | 'P2'
  assignee: string | null
  plan: string
  ready: boolean
  costUsd: number
  tokens: string
  blocks: string[]
  blockedBy: string[]
  description: string
  comments: Array<{ author: string; text: string; at: string }>
}

export interface DemoPlan {
  slug: string
  title: string
  done: number
  total: number
  active: number
  blocked: number
  costUsd: number
  tokens: string
  status: 'active' | 'stalled' | 'done'
  proposal: string
  tasks: Array<{ num: string; text: string; done: boolean; issueId: string | null }>
}

export interface DemoNeedsYouItem {
  id: string
  kind: 'Decide' | 'Answer' | 'Repair'
  title: string
  unblocks: number
  source: string
  summary: string
  options: string[]
}

export interface DemoTourStep {
  id: string
  view: DemoViewId
  workMode?: WorkSubMode
  title: string
  whatYouCanDo: string
  nextLabel: string
  nextView?: DemoViewId
  nextWorkMode?: WorkSubMode
}

export const DEMO_ISSUES: DemoIssue[] = [
  {
    id: 'harbor-9k2.2',
    title: 'Reject overlapping reservations at write time',
    status: 'in_progress',
    priority: 'P0',
    assignee: 'maya',
    plan: 'berth-reservations',
    ready: false,
    costUsd: 1.42,
    tokens: '218K tok',
    blocks: ['harbor-9k2.4'],
    blockedBy: [],
    description:
      'Enforce an atomic date-range overlap check inside the reservation write transaction so two skippers cannot book the same berth simultaneously.',
    comments: [
      { author: 'priya', text: 'Reproduced with two browser tabs submitting at the same second.', at: '2h ago' },
      { author: 'maya', text: 'Adding unique range constraint + integration test for concurrent POSTs.', at: '45m ago' },
    ],
  },
  {
    id: 'harbor-9k2.3',
    title: 'Expose reservation search endpoint',
    status: 'open',
    priority: 'P1',
    assignee: null,
    plan: 'berth-reservations',
    ready: true,
    costUsd: 0.24,
    tokens: '34K tok',
    blocks: ['harbor-9k2.4', 'harbor-9k2.5'],
    blockedBy: [],
    description:
      'Add GET /api/reservations?berth=&from=&to= with cursor pagination so the week calendar and skipper notifications can query open slots.',
    comments: [
      { author: 'agent/forge-2', text: 'Ready to claim — unblocks 2 downstream issues.', at: '1h ago' },
    ],
  },
  {
    id: 'harbor-9k2.4',
    title: 'Reservation calendar, week view',
    status: 'blocked',
    priority: 'P1',
    assignee: 'me',
    plan: 'berth-reservations',
    ready: false,
    costUsd: 0.68,
    tokens: '92K tok',
    blocks: [],
    blockedBy: ['harbor-9k2.2', 'harbor-9k2.3'],
    description:
      'Render a 7-day berth availability grid with keyboard navigation and conflict badges once write-time overlap checks and the search endpoint land.',
    comments: [],
  },
  {
    id: 'harbor-4fd',
    title: 'Tide table import drops the last row of each file',
    status: 'open',
    priority: 'P0',
    assignee: 'me',
    plan: 'skipper-notifications',
    ready: true,
    costUsd: 0.18,
    tokens: '26K tok',
    blocks: [],
    blockedBy: [],
    description:
      'CSV parser trims trailing newline inconsistently and skips the final tidal record when files lack a trailing LF.',
    comments: [
      { author: 'dev', text: 'Unblocked P0 bug — great quick win.', at: '3h ago' },
    ],
  },
  {
    id: 'harbor-t3c',
    title: 'Say "berth" instead of "mooring" in public API docs',
    status: 'closed',
    priority: 'P2',
    assignee: 'agent/docs-1',
    plan: 'berth-map',
    ready: false,
    costUsd: 0.09,
    tokens: '14K tok',
    blocks: [],
    blockedBy: [],
    description: 'Standardize domain terminology across OpenAPI schemas and endpoint descriptions.',
    comments: [],
  },
  {
    id: 'harbor-p5y',
    title: 'Paginate the vessel history page',
    status: 'closed',
    priority: 'P2',
    assignee: 'maya',
    plan: 'berth-map',
    ready: false,
    costUsd: 0.11,
    tokens: '18.6K tok',
    blocks: [],
    blockedBy: [],
    description: 'Switch vessel history table to 50-row cursor pages with total count badge.',
    comments: [],
  },
]

export const DEMO_PLANS: DemoPlan[] = [
  {
    slug: 'berth-reservations',
    title: 'Berth reservations',
    done: 11,
    total: 18,
    active: 3,
    blocked: 1,
    costUsd: 3.12,
    tokens: '511.7K tok',
    status: 'active',
    proposal:
      '## Why\nSkippers currently reserve berths by phone. Concurrent bookings cause double-assigned slips during peak weekends.\n\n## Requirements\n- **REQ-RES-001**: Reject overlapping reservations atomically at write time.\n- **REQ-RES-002**: Expose filterable availability search for week views.',
    tasks: [
      { num: '1.1', text: 'Add berth_reservations migration and range index', done: true, issueId: 'harbor-9k2.1' },
      { num: '1.2', text: 'Reject overlapping reservations at write time', done: false, issueId: 'harbor-9k2.2' },
      { num: '1.3', text: 'Expose reservation search endpoint', done: false, issueId: 'harbor-9k2.3' },
      { num: '1.4', text: 'Build reservation calendar week view', done: false, issueId: 'harbor-9k2.4' },
    ],
  },
  {
    slug: 'skipper-notifications',
    title: 'Skipper notifications',
    done: 3,
    total: 14,
    active: 2,
    blocked: 2,
    costUsd: 2.41,
    tokens: '395.4K tok',
    status: 'stalled',
    proposal:
      '## Why\nNotify skippers automatically when wind warnings or berth changes occur, honoring quiet hours.\n\n## Requirements\n- **REQ-NOT-001**: Deliver email + webhook alerts within 60 seconds.\n- **REQ-NOT-002**: Hold non-urgent notices during skipper quiet hours.',
    tasks: [
      { num: '1.1', text: 'Define notification preference schema', done: true, issueId: 'harbor-n1' },
      { num: '1.2', text: 'Fix tide table importer dropping last row', done: false, issueId: 'harbor-4fd' },
      { num: '1.3', text: 'Implement quiet-hours queue worker', done: false, issueId: 'harbor-n3' },
    ],
  },
  {
    slug: 'berth-map',
    title: 'Berth map for everyone',
    done: 7,
    total: 12,
    active: 2,
    blocked: 0,
    costUsd: 1.94,
    tokens: '293K tok',
    status: 'active',
    proposal:
      '## Why\nMake the interactive harbor berth map keyboard-accessible and legible on high-contrast OLED screens.',
    tasks: [
      { num: '1.1', text: 'Standardize "berth" terminology in public API docs', done: true, issueId: 'harbor-t3c' },
      { num: '1.2', text: 'Paginate the vessel history page', done: true, issueId: 'harbor-p5y' },
      { num: '1.3', text: 'Verify WCAG AA contrast across OLED and Light themes', done: false, issueId: 'harbor-m3' },
    ],
  },
]

export const DEMO_NEEDS_YOU: DemoNeedsYouItem[] = [
  {
    id: 'ny-1',
    kind: 'Decide',
    title: 'Should quiet hours suppress high-wind safety alerts?',
    unblocks: 3,
    source: 'harbor-n3 · Skipper notifications',
    summary:
      'Agent forge-1 paused before implementing quiet-hours filtering because safety-critical wind alerts may need an override.',
    options: ['Always deliver safety alerts immediately', 'Respect quiet hours for all alerts'],
  },
  {
    id: 'ny-2',
    kind: 'Answer',
    title: 'Confirm PostgreSQL exclusion constraint vs application lock',
    unblocks: 2,
    source: 'harbor-9k2.2 · Berth reservations',
    summary:
      'Using a PostgreSQL GiST exclusion constraint guarantees zero race conditions without holding row locks.',
    options: ['Use PostgreSQL exclusion constraint', 'Keep application-level retry lock'],
  },
  {
    id: 'ny-3',
    kind: 'Repair',
    title: 'Agent docs-2 hit daily retry limit on webhook key rotation',
    unblocks: 1,
    source: 'Gas City · rig/port-city',
    summary:
      'Test fixture expired an HMAC signing key; rotate test fixture or resume with updated secret.',
    options: ['Approve fixture refresh & resume agent', 'Pause agent until manual review'],
  },
]

export const DEMO_AGENTS = [
  { name: 'forge-1', street: 'port-city', task: 'harbor-9k2.2', state: 'working', spend: '$2.84', tokens: '412K tok', cache: '84%' },
  { name: 'forge-2', street: 'port-city', task: 'harbor-9k2.3', state: 'idle', spend: '$1.92', tokens: '290K tok', cache: '79%' },
  { name: 'spec-reviewer', street: 'port-city', task: 'berth-reservations', state: 'working', spend: '$1.48', tokens: '245K tok', cache: '88%' },
  { name: 'docs-2', street: 'port-city', task: 'webhook-rotation', state: 'needs-you', spend: '$1.23', tokens: '198K tok', cache: '74%' },
]

export const DEMO_ENVIRONMENTS = [
  { id: 'local', name: 'This computer', kind: 'Local', status: 'Connected · Linux x86_64 · bd 1.4.2' },
  { id: 'wsl:Ubuntu', name: 'WSL · Ubuntu', kind: 'WSL', status: 'Reachable · Ubuntu 24.04 · openspec 1.2.0' },
  { id: 'ssh:build-box', name: 'build-box', kind: 'Remote SSH', status: 'Reachable · Linux x86_64 · View only by default' },
]

export const TOUR_STEPS: DemoTourStep[] = [
  {
    id: 'progress',
    view: 'progress',
    title: '1. Start on the Progress Dashboard',
    whatYouCanDo:
      'See every open plan, active task, and completion bar in one glance. Click any plan card to jump straight into its OpenSpec documents.',
    nextLabel: 'Next: Check Needs You inbox →',
    nextView: 'needs-you',
  },
  {
    id: 'needs-you',
    view: 'needs-you',
    title: '2. Unblock People & Agents in Needs You',
    whatYouCanDo:
      'Instead of digging through terminals, every question, decision, and stuck agent lands here — sorted by how many downstream issues it unblocks. Try clicking a decision option below!',
    nextLabel: 'Next: Explore Work & Dependency Graph →',
    nextView: 'work',
    nextWorkMode: 'all',
  },
  {
    id: 'work',
    view: 'work',
    workMode: 'all',
    title: '3. Unified Work: All, Focus, Ready & Board',
    whatYouCanDo:
      'Switch inline between All, Focus, Ready (only unblocked work), and Kanban Board. Click any issue to inspect its description, comments, spend badge, and upstream/downstream blockers.',
    nextLabel: 'Click here to see the Kanban Board →',
    nextView: 'work',
    nextWorkMode: 'board',
  },
  {
    id: 'board',
    view: 'work',
    workMode: 'board',
    title: '4. Dragless Status Columns & Ready Queue',
    whatYouCanDo:
      'View the exact same issues grouped by status, priority, assignee, or OpenSpec plan — with per-issue token cost chips right on each card.',
    nextLabel: 'Next: Review an OpenSpec Plan →',
    nextView: 'openspec',
  },
  {
    id: 'openspec',
    view: 'openspec',
    title: '5. OpenSpec Browser & Agent Review Loop',
    whatYouCanDo:
      'Read proposals and requirements next to numbered tasks linked to Beads issues. Add an inline comment or click Approve in the turn-based review loop.',
    nextLabel: 'Next: Analyze Spend & Token ROI →',
    nextView: 'costs',
  },
  {
    id: 'costs',
    view: 'costs',
    title: '6. Cost Analysis & Token Efficiency',
    whatYouCanDo:
      'Spot pricey stalled specs vs. token-efficient quick wins. Switch between Overview, Pricey & stalled specs, and Token-efficient quick wins below.',
    nextLabel: 'Next: Supervise Gas City Agent Teams →',
    nextView: 'gascity',
  },
  {
    id: 'gascity',
    view: 'gascity',
    title: '7. Gas City Teams & Loopback Web View',
    whatYouCanDo:
      'Monitor running agents, cache hit rates, and daily USD spend guardrails — or jump to Environments & Web View to see how local, WSL, SSH, and loopback browser access work.',
    nextLabel: 'Next: See Environments & Web View →',
    nextView: 'environments',
  },
  {
    id: 'environments',
    view: 'environments',
    title: '8. Local, WSL, SSH & Loopback Web View',
    whatYouCanDo:
      'Toggle the simulated loopback companion server below to see how BeadSpec+ serves a secure browser UI on 127.0.0.1 with bearer-token auth and Tailscale/SSH tunnel commands.',
    nextLabel: 'Finish tour & explore freely ✓',
  },
]

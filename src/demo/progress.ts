import type {
  ActiveItem,
  ClosedPlan,
  DueItem,
  ProgressOverview,
  ProgressPiece,
  ProgressSeries,
  SlotCount,
  StateCounts,
  StuckCause,
} from '../bindings'
import { ADDED_LATER_MINUTES } from '../bindings'
import { dueGroup } from '../lib/dueDate'
import { localDay } from '../lib/format/date'
import { HOUR_MS, MINUTE_MS } from '../lib/format/duration'
import type { DemoOptions } from './options'
import type { DemoProject } from './project'

/** The harbour project is built by agents: most items are minutes to hours old, a few are weeks old. */
interface SeedItem {
  id: string
  title: string
  status: 'closed' | 'open' | 'in_progress' | 'deferred' | 'blocked'
  createdHoursAgo: number
  closedHoursAgo: number | null
  priority?: number
  unblocks?: number
  wait?: 'turn' | 'stuck'
  decision?: boolean
  quietHours?: number
}

interface SeedPiece {
  key: string
  slug: string | null
  epicId: string | null
  title: string
  kind: 'plan' | 'group'
  checklist: [done: number, total: number] | null
  hasProposal: boolean
  hasTasks: boolean
  areas: string[]
  items: SeedItem[]
}

const done = (id: string, title: string, createdHoursAgo: number, closedHoursAgo: number): SeedItem => ({
  id, title, status: 'closed', createdHoursAgo, closedHoursAgo, priority: 2,
})

const open = (
  id: string,
  title: string,
  createdHoursAgo: number,
  extra: Partial<SeedItem> = {},
): SeedItem => ({
  id, title, status: 'open', createdHoursAgo, closedHoursAgo: null, priority: 2, ...extra,
})

const wip = (
  id: string,
  title: string,
  createdHoursAgo: number,
  extra: Partial<SeedItem> = {},
): SeedItem => ({
  id, title, status: 'in_progress', createdHoursAgo, closedHoursAgo: null, priority: 1, ...extra,
})

function buildSeedPieces(): SeedPiece[] {
  return [
    {
      key: 'plan:add-berth-reservations',
      slug: 'add-berth-reservations',
      epicId: 'harbor-9k2',
      title: 'Berth reservations',
      kind: 'plan',
      checklist: [11, 18],
      hasProposal: true,
      hasTasks: true,
      areas: ['api', 'database', 'web'],
      items: [
        done('harbor-9k2.1', 'Reservation table and migration', 52, 49.5),
        done('harbor-9k2.10', 'Reserve and cancel a berth', 52, 47.2),
        done('harbor-9k2.11', 'Clerk permissions', 52, 46.9),
        done('harbor-9k2.12', 'Search reservations by vessel', 52, 28.6),
        done('harbor-9k2.13', 'Reject touching time ranges correctly', 52, 28.4),
        done('harbor-9k2.14', 'Audit log for changes', 52, 26.1),
        done('harbor-9k2.15', 'Email the skipper on confirmation', 52, 8.7),
        done('harbor-9k2.16', 'Import the spring spreadsheet', 52, 5.2),
        done('harbor-9k2.17', 'Show conflicts while typing', 52, 2.6),
        done('harbor-9k2.18', 'Reservation notes', 27, 1.3),
        done('harbor-9k2.19', 'Print the day plan', 52, 0.3),
        wip('harbor-9k2.2', 'Reject overlapping reservations at write time', 52, { priority: 0, quietHours: 0.1 }),
        wip('harbor-9k2.4', 'Reservation calendar, week view', 52, { priority: 1, quietHours: 0.5 }),
        wip('harbor-t1a', 'Show the berth number in the reservation email', 52, { priority: 2, quietHours: 1.2 }),
        open('harbor-9k2.6', 'Document the reservation API', 52, { priority: 3, unblocks: 0 }),
        open('harbor-9k2.3', 'Expose reservation search endpoint', 52, { priority: 2, wait: 'turn' }),
        open('harbor-9k2.5', 'Email the skipper when a berth is reassigned', 52, { priority: 2, wait: 'turn' }),
        open('harbor-9k2.20', 'Refund a cancelled reservation', 6, { priority: 1, wait: 'stuck' }),
      ],
    },
    {
      key: 'plan:skipper-notifications',
      slug: 'skipper-notifications',
      epicId: null,
      title: 'Skipper notifications',
      kind: 'plan',
      checklist: [6, 14],
      hasProposal: true,
      hasTasks: true,
      areas: ['notifications', 'api'],
      items: [
        done('harbor-sn1', 'Choose the sender address', 30, 26.8),
        done('harbor-sn2', 'Message templates', 30, 8.6),
        done('harbor-sn3', 'Opt-out link', 30, 0.7),
        wip('harbor-t2b', 'Report files the tide importer could not read', 30, { priority: 1, quietHours: 0.4 }),
        wip('harbor-s6j', 'Quiet hours for skipper notifications', 30, { priority: 2, quietHours: 5.2 }),
        open('harbor-b31', 'Delivery report for the office', 30, { priority: 1, unblocks: 2 }),
        open('harbor-sn7', 'Dutch and German texts', 30, { priority: 2, unblocks: 0 }),
        open('harbor-sn8', 'Preview a message before sending', 30, { priority: 2, unblocks: 0 }),
        open('harbor-sn9', 'Limit messages per day', 30, { priority: 2, unblocks: 1 }),
        open('harbor-sn10', 'Resend a failed message', 30, { priority: 2, wait: 'turn' }),
        open('harbor-sn11', 'Storm warning broadcast', 3, { priority: 1, wait: 'turn' }),
        open('harbor-sn12', 'Message history on the vessel page', 30, { priority: 3, wait: 'turn' }),
        open('harbor-sn13', 'Alert the office when sending stops', 30, { priority: 2, wait: 'turn' }),
        open('harbor-sn14', 'Skipper picks text or e-mail', 30, { priority: 2, unblocks: 0 }),
      ],
    },
    {
      key: 'plan:upgrade-postgres',
      slug: 'upgrade-postgres',
      epicId: 'harbor-c0e',
      title: 'Database upgrade',
      kind: 'plan',
      checklist: [4, 9],
      hasProposal: true,
      hasTasks: true,
      areas: ['database'],
      items: [
        done('harbor-pg1', 'List what the upgrade can break', 264, 250),
        done('harbor-pg2', 'Rehearse on a copy', 264, 221),
        done('harbor-pg3', 'Update the backup job', 264, 170),
        done('harbor-pg4', 'Measure slow reports before the upgrade', 264, 76),
        open('harbor-c0e', 'Upgrade to Postgres 18', 264, { status: 'blocked', priority: 1, wait: 'stuck' }),
        open('harbor-pg6', 'Move the live data', 264, { priority: 1, wait: 'stuck' }),
        open('harbor-pg7', 'Compare report times after the move', 264, { priority: 2, wait: 'stuck' }),
        open('harbor-pg8', 'Remove the old server', 264, { priority: 3, wait: 'stuck' }),
        { id: 'harbor-pg9', title: 'Try the new query planner', status: 'deferred', createdHoursAgo: 190, closedHoursAgo: null, priority: 4 },
      ],
    },
    {
      key: 'plan:wind-warnings',
      slug: 'wind-warnings',
      epicId: 'harbor-j7n',
      title: 'Wind warnings',
      kind: 'plan',
      checklist: [8, 8],
      hasProposal: true,
      hasTasks: true,
      areas: ['web', 'api'],
      items: [
        done('harbor-k4p', 'Weather provider client with retry and backoff', 29, 27.6),
        done('harbor-ww2', 'Retry when the provider is down', 29, 26.3),
        done('harbor-ww3', 'Warning levels', 29, 8.9),
        done('harbor-j7n', 'Show wind warnings on the arrivals board', 29, 6.8),
        done('harbor-ww5', 'Sound for the control room', 29, 4.4),
        done('harbor-ww6', 'Stale data notice', 29, 3.1),
        done('harbor-ww7', 'Settings for each pier', 29, 1.8),
        done('harbor-ww8', 'Help page', 29, 0.5),
      ],
    },
    {
      key: 'plan:vessel-position-archive',
      slug: 'vessel-position-archive',
      epicId: null,
      title: 'Vessel position archive',
      kind: 'plan',
      checklist: [0, 10],
      hasProposal: true,
      hasTasks: true,
      areas: ['database'],
      items: [
        open('harbor-n3v', 'Decide how long vessel positions are kept', 5, { decision: true, priority: 1 }),
        open('harbor-vp2', 'Storage layout for old positions', 5, { priority: 1, wait: 'stuck' }),
        open('harbor-vp3', 'Nightly clean-up', 5, { priority: 2, wait: 'stuck' }),
        open('harbor-vp4', 'Move existing positions', 5, { priority: 2, wait: 'stuck' }),
        open('harbor-vp5', 'Replay a vessel track', 5, { priority: 2, wait: 'stuck' }),
        open('harbor-vp6', 'Privacy statement', 5, { priority: 2, wait: 'stuck' }),
        open('harbor-vp7', 'Measure the current growth', 5, { priority: 1, unblocks: 0 }),
        open('harbor-vp8', 'Track export format', 5, { priority: 3, unblocks: 0 }),
        open('harbor-vp9', 'Export a track as a file', 5, { priority: 3, wait: 'turn' }),
        open('harbor-vp10', 'Restore test', 5, { priority: 2, wait: 'turn' }),
      ],
    },
    {
      key: 'group:harbor-d5x',
      slug: null,
      epicId: 'harbor-d5x',
      title: 'Berth map for everyone',
      kind: 'group',
      checklist: null,
      hasProposal: false,
      hasTasks: false,
      areas: ['web'],
      items: [
        done('harbor-bm1', 'Keyboard control for the map', 960, 900),
        done('harbor-bm2', 'Larger berth numbers', 960, 700),
        done('harbor-bm3', 'Names for screen readers', 960, 430),
        done('harbor-bm4', 'Colours readable in sunlight', 960, 300),
        done('harbor-bm5', 'Zoom without losing the berth', 500, 98),
        done('harbor-bm6', 'List view beside the map', 960, 49.7),
        done('harbor-bm7', 'Focus stays visible', 960, 10.3),
        wip('harbor-d5x', 'Berth map is unreadable on high-contrast displays', 960, { priority: 1, quietHours: 0.8 }),
        wip('harbor-e8m', 'Text size follows the browser', 960, { priority: 2, quietHours: 2.5 }),
        open('harbor-t3c', 'Check with two harbour clerks', 960, { priority: 1, unblocks: 1 }),
        open('harbor-bm11', 'Legend for berth colours', 26, { priority: 2, unblocks: 0 }),
        open('harbor-bm12', 'Publish the accessibility statement', 960, { priority: 2, wait: 'turn' }),
      ],
    },
    {
      key: 'plan:rotate-webhook-keys',
      slug: 'rotate-webhook-keys',
      epicId: null,
      title: 'Webhook key rotation',
      kind: 'plan',
      checklist: [2, 6],
      hasProposal: true,
      hasTasks: true,
      areas: ['security'],
      items: [],
    },
    {
      key: 'plan:offline-tablets',
      slug: 'offline-tablets',
      epicId: null,
      title: 'Offline mode for tablets',
      kind: 'plan',
      checklist: null,
      hasProposal: true,
      hasTasks: false,
      areas: ['web'],
      items: [],
    },
  ]
}

function classifySeedItem(item: SeedItem): keyof StateCounts {
  if (item.status === 'closed') return 'done'
  if (item.status === 'deferred') return 'postponed'
  if (item.decision || item.status === 'blocked' || item.wait === 'stuck') return 'stuck'
  if (item.status === 'in_progress') return 'active'
  return item.wait === 'turn' ? 'waiting' : 'ready'
}

/** Collects a series in the way of the backend. */
function seriesBuilder(slotStarts: readonly number[]) {
  const empty = (slot: number): SlotCount => ({ slot, added: 0, added_later: 0, finished: 0, took_minutes: [] })
  const before = empty(0)
  const slots = new Map<number, SlotCount>()
  const at = (ms: number): SlotCount => {
    if (slotStarts.length < 2 || ms < slotStarts[0]) return before
    let low = 0
    let high = slotStarts.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (slotStarts[middle] <= ms) low = middle
      else high = middle - 1
    }
    const slot = Math.min(low, slotStarts.length - 2)
    const entry = slots.get(slot) ?? empty(slot)
    slots.set(slot, entry)
    return entry
  }
  return {
    add(ms: number, isLate = false) {
      const entry = at(ms)
      entry.added += 1
      if (isLate) entry.added_later += 1
    },
    finish(ms: number, tookMinutes: number | null) {
      const entry = at(ms)
      entry.finished += 1
      if (tookMinutes !== null && entry !== before) entry.took_minutes.push(tookMinutes)
    },
    build: (counts: StateCounts): ProgressSeries => ({ counts, before, slots: [...slots.values()].sort((a, b) => a.slot - b.slot) }),
  }
}

function compileSeedPiece(seed: SeedPiece, slotStarts: readonly number[]): ProgressPiece {
  const nowMs = slotStarts[slotStarts.length - 1] ?? Date.now()

  const counts: StateCounts = { done: 0, active: 0, ready: 0, waiting: 0, stuck: 0, postponed: 0 }
  const startAge = seed.items.reduce((max, item) => Math.max(max, item.createdHoursAgo), 0)
  const series = seriesBuilder(slotStarts)
  const next: ProgressPiece['next'] = []
  const quiet: ProgressPiece['quiet'] = []
  const activeItems: ActiveItem[] = []

  for (const [index, item] of seed.items.entries()) {
    const state = classifySeedItem(item)
    counts[state] += 1
    series.add(nowMs - item.createdHoursAgo * HOUR_MS, (startAge - item.createdHoursAgo) * 60 > ADDED_LATER_MINUTES)
    if (item.closedHoursAgo !== null) {
      // Every fifth one was closed without being started first.
      series.finish(nowMs - item.closedHoursAgo * HOUR_MS, index % 5 === 4 ? null : 9 + ((index * 13) % 47))
    }

    if (state === 'ready') {
      next.push({
        id: item.id,
        title: item.title,
        priority: item.priority ?? 2,
        unblocks: item.unblocks ?? 0,
      })
    }

    if (state === 'active') {
      const quietMinutes = Math.round((item.quietHours ?? 0) * 60)
      quiet.push({ id: item.id, title: item.title, quiet_minutes: quietMinutes })
      activeItems.push({
        id: item.id,
        title: item.title,
        piece_key: seed.key,
        piece_title: seed.title,
        piece_kind: seed.kind,
        priority: item.priority ?? 1,
        updated_at: new Date(nowMs - quietMinutes * MINUTE_MS).toISOString(),
        quiet_minutes: quietMinutes,
        status: 'in_progress',
      })
    }
  }

  next.sort((a, b) => a.priority - b.priority || b.unblocks - a.unblocks || a.id.localeCompare(b.id))
  quiet.sort((a, b) => b.quiet_minutes - a.quiet_minutes)
  activeItems.sort((a, b) => a.priority - b.priority || a.quiet_minutes - b.quiet_minutes)

  return {
    key: seed.key,
    kind: seed.kind,
    title: seed.title,
    slug: seed.slug,
    epic_id: seed.epicId,
    has_proposal: seed.hasProposal,
    task_file: seed.hasTasks ? 'tasks.md' : null,
    counts,
    checklist: seed.checklist ? { done: seed.checklist[0], total: seed.checklist[1] } : null,
    checklist_error: false,
    series: series.build(counts),
    areas: seed.areas,
    next: next.slice(0, 5),
    quiet: quiet.slice(0, 5),
    active_items: activeItems.slice(0, 10),
  }
}

function makeOutsideSeries(openCount: number, slotStarts: readonly number[]): ProgressSeries {
  const nowMs = slotStarts[slotStarts.length - 1] ?? Date.now()
  const finished = [0.6, 3.4, 11.2, 31, 120, 400]
  const added = [0.9, 5.3, 20, 90, 300]
  const series = seriesBuilder(slotStarts)
  finished.forEach((hours, index) => series.finish(nowMs - hours * HOUR_MS, 12 + index * 7))
  added.forEach(hours => series.add(nowMs - hours * HOUR_MS))
  return series.build({
    done: finished.length,
    active: openCount > 0 ? 1 : 0,
    ready: Math.max(0, openCount - 1),
    waiting: 0,
    stuck: 0,
    postponed: 0,
  })
}

const EMPTY_SERIES: ProgressSeries = {
  counts: { done: 0, active: 0, ready: 0, waiting: 0, stuck: 0, postponed: 0 },
  before: { slot: 0, added: 0, added_later: 0, finished: 0, took_minutes: [] },
  slots: [],
}

/** An archived change: OpenSpec records only the local date. */
const closedAgo = (nowMs: number, hours: number) => localDay(new Date(nowMs - hours * HOUR_MS))

/** Unfinished work of the sample issues that is overdue or due soon. */
function dueOf(project: DemoProject, pieces: readonly ProgressPiece[], now: Date): DueItem[] {
  return [...project.tasks.values()]
    .filter(task => task.status !== 'deferred' && ['overdue', 'soon'].includes(dueGroup(task, now) ?? ''))
    .map(({ id, title, status, due_at, labels }) => ({
      id, title, status, due_at: due_at ?? '',
      pieces: pieces.flatMap((piece, index) => piece.epic_id === id || labels.includes(`openspec:${piece.slug}`) ? [index] : []),
    }))
    .sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at))
}

export function buildDemoProgressOverview(
  options: DemoOptions,
  project: DemoProject,
  slotStarts: readonly number[],
): ProgressOverview {
  const nowMs = slotStarts[slotStarts.length - 1] ?? Date.now()
  const mode = options.progress

  if (options.scenario === 'empty') {
    return {
      pieces: [],
      shared: [],
      closed_plans: [],
      outside: EMPTY_SERIES,
      causes: [],
      causes_total: 0,
      due: [],
      active_items: [],
      next_return_ms: null,
      notes: {
        dropped: [],
        dropped_total: 0,
        unknown_labels: [],
        custom_statuses: [],
        system_count: 0,
        shared_count: 0,
      },
      items_error: null,
      plans_error: null,
      revision: project.revision,
      elapsed_ms: 4,
      transport: 'http',
    }
  }

  let seeds = buildSeedPieces()
  let itemsError: string | null = null
  let plansError: string | null = null
  let includeCauses = true
  let includeOutside = true
  let includeClosed = true

  if (mode === 'all-done') {
    seeds = seeds
      .filter((s) => s.items.length > 0)
      .map((s) => ({
        ...s,
        checklist: s.checklist ? [s.checklist[1], s.checklist[1]] : null,
        items: s.items.map((item, idx) => ({
          ...item,
          status: 'closed',
          closedHoursAgo: item.closedHoursAgo ?? (idx % 9) * 0.5 + 0.2,
          wait: undefined,
          decision: false,
        })),
      }))
    includeCauses = false
  } else if (mode === 'first-day') {
    seeds = seeds
      .filter((s) => s.hasTasks || s.items.length > 0)
      .map((s) => ({
        ...s,
        checklist: s.checklist ? [0, s.checklist[1]] : null,
        items: s.items.map((item) => ({
          ...item,
          status: 'open',
          createdHoursAgo: 0.6,
          closedHoursAgo: null,
          wait: undefined,
          decision: false,
        })),
      }))
    includeCauses = false
    includeClosed = false
    includeOutside = false
  } else if (mode === 'no-beads' || mode === 'beads-error') {
    seeds = seeds
      .filter((s) => s.kind === 'plan')
      .map((s) => ({ ...s, items: [] }))
    includeCauses = false
    includeOutside = false
    if (mode === 'beads-error') {
      itemsError = 'connection_failed: connection refused (127.0.0.1:3307)'
    }
  } else if (mode === 'plans-error') {
    plansError = 'Could not read openspec/changes: permission denied'
    seeds = seeds
      .filter((s) => s.items.length > 0)
      .map((s) => ({ ...s, checklist: null, hasProposal: false, hasTasks: false }))
    includeClosed = false
  } else if (mode === 'no-openspec') {
    seeds = seeds
      .filter((s) => s.items.length > 0)
      .map((s) => ({ ...s, kind: 'group', slug: null, checklist: null, hasProposal: false, hasTasks: false }))
    includeClosed = false
  } else if (mode === 'big') {
    const base = seeds.filter((s) => s.items.length > 0)
    const expanded: SeedPiece[] = [...seeds]
    for (let n = seeds.length; n < 200; n++) {
      const template = base[n % base.length]
      const count = 4 + ((n * 7) % 14)
      expanded.push({
        ...template,
        key: `plan:${template.slug ?? 'group'}-${n}`,
        slug: `${template.slug ?? 'group'}-${n}`,
        epicId: null,
        title: `${template.title} ${n}`,
        kind: 'plan',
        checklist: null,
        items: template.items.slice(0, count).map((item, idx) => ({
          ...item,
          id: `harbor-big-${n}-${idx}`,
        })),
      })
    }
    seeds = expanded
  }

  const pieces = seeds.map((s) => compileSeedPiece(s, slotStarts))

  const closedPlans: ClosedPlan[] = includeClosed
    ? [
        {
          name: 'Vessel history pages',
          folder: '2026-10-02-vessel-history-pages',
          slug: 'vessel-history-pages',
          closed_on: closedAgo(nowMs, 3.2),
          items: 9,
          left_open: 0,
        },
        {
          name: 'Old partner interface removed',
          folder: '2026-09-11-remove-soap-endpoint',
          slug: 'remove-soap-endpoint',
          closed_on: closedAgo(nowMs, 130),
          items: 4,
          left_open: 1,
        },
      ]
    : []

  const causes: StuckCause[] = includeCauses
    ? [
        {
          id: 'harbor-n3v',
          title: 'Decide how long vessel positions are kept',
          kind: 'decision',
          priority: 1,
          reason: 'Options: 30 days, 90 days or 13 months. Longer needs a different storage layout.',
          until: null,
          updated_at: new Date(nowMs - 5 * HOUR_MS).toISOString(),
          pieces: [4],
          holds: 5,
          held: [
            { id: 'harbor-vp2', title: 'Storage layout for old positions' },
            { id: 'harbor-vp3', title: 'Nightly clean-up' },
            { id: 'harbor-vp4', title: 'Move existing positions' },
            { id: 'harbor-vp5', title: 'Replay a vessel track' },
            { id: 'harbor-vp6', title: 'Privacy statement' },
          ],
        },
        {
          id: 'harbor-4fd',
          title: 'Who pays the bank fee on a refund?',
          kind: 'decision',
          priority: 0,
          reason: 'The harbour or the skipper. The bank charges about 2 euro each time.',
          until: null,
          updated_at: new Date(nowMs - 6 * HOUR_MS).toISOString(),
          pieces: [0],
          holds: 1,
          held: [{ id: 'harbor-9k2.20', title: 'Refund a cancelled reservation' }],
        },
        {
          id: 'harbor-c0e',
          title: 'Upgrade to Postgres 18',
          kind: 'marked',
          priority: 1,
          reason: 'Waiting for the map extension vendor to publish a build',
          until: null,
          updated_at: new Date(nowMs - 76 * HOUR_MS).toISOString(),
          pieces: [2],
          holds: 3,
          held: [
            { id: 'harbor-pg6', title: 'Move the live data' },
            { id: 'harbor-pg7', title: 'Compare report times after the move' },
            { id: 'harbor-pg8', title: 'Remove the old server' },
          ],
        },
      ]
    : []

  const outside = includeOutside
    ? makeOutsideSeries(mode === 'all-done' ? 0 : 9, slotStarts)
    : EMPTY_SERIES

  const activeItems: ActiveItem[] = pieces.flatMap((p) => p.active_items)
  if (includeOutside && mode !== 'all-done' && mode !== 'first-day') {
    activeItems.push({
      id: 'harbor-7qa',
      title: 'Login redirect loops when the session cookie is expired',
      piece_key: null,
      piece_title: null,
      piece_kind: null,
      priority: 0,
      updated_at: new Date(nowMs - 12 * MINUTE_MS).toISOString(),
      quiet_minutes: 12,
      status: 'in_progress',
    })
  }
  activeItems.sort((a, b) => {
    const aHas = a.piece_key !== null ? 1 : 0
    const bHas = b.piece_key !== null ? 1 : 0
    return bHas - aHas || a.priority - b.priority || a.quiet_minutes - b.quiet_minutes
  })

  return {
    pieces,
    shared: [],
    closed_plans: closedPlans,
    outside,
    causes,
    causes_total: causes.length,
    due: includeOutside && mode !== 'all-done' ? dueOf(project, pieces, new Date(nowMs)) : [],
    active_items: activeItems.slice(0, 40),
    next_return_ms: null,
    notes: {
      dropped: [
        { id: 'harbor-old-1', title: 'Superseded berth lock draft', rule: 'replaced' },
        { id: 'harbor-old-2', title: 'Duplicate CSV header bug', rule: 'duplicate' },
      ],
      dropped_total: 2,
      unknown_labels: [],
      custom_statuses: [],
      system_count: 3,
      shared_count: 0,
    },
    items_error: itemsError,
    plans_error: plansError,
    revision: project.revision,
    elapsed_ms: 14,
    transport: 'http',
  }
}

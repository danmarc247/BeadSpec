import type {
  ActiveItem,
  ClosedPlan,
  DayCount,
  ProgressOverview,
  ProgressPiece,
  ProgressSeries,
  StateCounts,
  StuckCause,
} from '../bindings'
import { DAY_MS } from '../lib/progress/measures'
import type { DemoOptions } from './options'
import type { DemoProject } from './project'

interface SeedItem {
  id: string
  title: string
  status: 'closed' | 'open' | 'in_progress' | 'deferred' | 'blocked'
  createdDaysAgo: number
  closedDaysAgo: number | null
  priority?: number
  unblocks?: number
  wait?: 'turn' | 'stuck'
  decision?: boolean
  quietDays?: number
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

const done = (id: string, title: string, createdDaysAgo: number, closedDaysAgo: number): SeedItem => ({
  id, title, status: 'closed', createdDaysAgo, closedDaysAgo, priority: 2,
})

const open = (
  id: string,
  title: string,
  createdDaysAgo: number,
  extra: Partial<SeedItem> = {},
): SeedItem => ({
  id, title, status: 'open', createdDaysAgo, closedDaysAgo: null, priority: 2, ...extra,
})

const wip = (
  id: string,
  title: string,
  createdDaysAgo: number,
  extra: Partial<SeedItem> = {},
): SeedItem => ({
  id, title, status: 'in_progress', createdDaysAgo, closedDaysAgo: null, priority: 1, ...extra,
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
        done('harbor-9k2.1', 'Reservation table and migration', 74, 66),
        done('harbor-9k2.10', 'Reserve and cancel a berth', 74, 58),
        done('harbor-9k2.11', 'Clerk permissions', 74, 53),
        done('harbor-9k2.12', 'Search reservations by vessel', 74, 47),
        done('harbor-9k2.13', 'Reject touching time ranges correctly', 60, 44),
        done('harbor-9k2.14', 'Audit log for changes', 74, 37),
        done('harbor-9k2.15', 'Email the skipper on confirmation', 74, 31),
        done('harbor-9k2.16', 'Import the spring spreadsheet', 74, 24),
        done('harbor-9k2.17', 'Show conflicts while typing', 74, 17),
        done('harbor-9k2.18', 'Reservation notes', 41, 9),
        done('harbor-9k2.19', 'Print the day plan', 74, 3),
        wip('harbor-9k2.2', 'Reject overlapping reservations at write time', 74, { priority: 0, quietDays: 0 }),
        wip('harbor-9k2.4', 'Reservation calendar, week view', 74, { priority: 1, quietDays: 1 }),
        wip('harbor-t1a', 'Show the berth number in the reservation email', 33, { priority: 2, quietDays: 2 }),
        open('harbor-9k2.6', 'Document the reservation API', 74, { priority: 3, unblocks: 0 }),
        open('harbor-9k2.3', 'Expose reservation search endpoint', 74, { priority: 2, wait: 'turn' }),
        open('harbor-9k2.5', 'Email the skipper when a berth is reassigned', 28, { priority: 2, wait: 'turn' }),
        open('harbor-9k2.20', 'Refund a cancelled reservation', 20, { priority: 1, wait: 'stuck' }),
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
        done('harbor-sn1', 'Choose the sender address', 50, 36),
        done('harbor-sn2', 'Message templates', 50, 22),
        done('harbor-sn3', 'Opt-out link', 50, 8),
        wip('harbor-t2b', 'Report files the tide importer could not read', 50, { priority: 1, quietDays: 1 }),
        wip('harbor-s6j', 'Quiet hours for skipper notifications', 50, { priority: 2, quietDays: 12 }),
        open('harbor-b31', 'Delivery report for the office', 50, { priority: 1, unblocks: 2 }),
        open('harbor-sn7', 'Dutch and German texts', 50, { priority: 2, unblocks: 0 }),
        open('harbor-sn8', 'Preview a message before sending', 50, { priority: 2, unblocks: 0 }),
        open('harbor-sn9', 'Limit messages per day', 26, { priority: 2, unblocks: 1 }),
        open('harbor-sn10', 'Resend a failed message', 50, { priority: 2, wait: 'turn' }),
        open('harbor-sn11', 'Storm warning broadcast', 15, { priority: 1, wait: 'turn' }),
        open('harbor-sn12', 'Message history on the vessel page', 50, { priority: 3, wait: 'turn' }),
        open('harbor-sn13', 'Alert the office when sending stops', 50, { priority: 2, wait: 'turn' }),
        open('harbor-sn14', 'Skipper picks text or e-mail', 50, { priority: 2, unblocks: 0 }),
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
        done('harbor-pg1', 'List what the upgrade can break', 64, 55),
        done('harbor-pg2', 'Rehearse on a copy', 64, 45),
        done('harbor-pg3', 'Update the backup job', 64, 34),
        done('harbor-pg4', 'Measure slow reports before the upgrade', 64, 27),
        open('harbor-c0e', 'Upgrade to Postgres 18', 64, { status: 'blocked', priority: 1, wait: 'stuck' }),
        open('harbor-pg6', 'Move the live data', 64, { priority: 1, wait: 'stuck' }),
        open('harbor-pg7', 'Compare report times after the move', 64, { priority: 2, wait: 'stuck' }),
        open('harbor-pg8', 'Remove the old server', 64, { priority: 3, wait: 'stuck' }),
        { id: 'harbor-pg9', title: 'Try the new query planner', status: 'deferred', createdDaysAgo: 30, closedDaysAgo: null, priority: 4 },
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
        done('harbor-k4p', 'Weather provider client with retry and backoff', 48, 40),
        done('harbor-ww2', 'Retry when the provider is down', 48, 33),
        done('harbor-ww3', 'Warning levels', 48, 29),
        done('harbor-j7n', 'Show wind warnings on the arrivals board', 48, 21),
        done('harbor-ww5', 'Sound for the control room', 48, 16),
        done('harbor-ww6', 'Stale data notice', 34, 13),
        done('harbor-ww7', 'Settings for each pier', 48, 7),
        done('harbor-ww8', 'Help page', 48, 4),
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
        open('harbor-n3v', 'Decide how long vessel positions are kept', 19, { decision: true, priority: 1 }),
        open('harbor-vp2', 'Storage layout for old positions', 19, { priority: 1, wait: 'stuck' }),
        open('harbor-vp3', 'Nightly clean-up', 19, { priority: 2, wait: 'stuck' }),
        open('harbor-vp4', 'Move existing positions', 19, { priority: 2, wait: 'stuck' }),
        open('harbor-vp5', 'Replay a vessel track', 19, { priority: 2, wait: 'stuck' }),
        open('harbor-vp6', 'Privacy statement', 19, { priority: 2, wait: 'stuck' }),
        open('harbor-vp7', 'Measure the current growth', 19, { priority: 1, unblocks: 0 }),
        open('harbor-vp8', 'Track export format', 19, { priority: 3, unblocks: 0 }),
        open('harbor-vp9', 'Export a track as a file', 19, { priority: 3, wait: 'turn' }),
        open('harbor-vp10', 'Restore test', 19, { priority: 2, wait: 'turn' }),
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
        done('harbor-bm1', 'Keyboard control for the map', 70, 61),
        done('harbor-bm2', 'Larger berth numbers', 70, 50),
        done('harbor-bm3', 'Names for screen readers', 70, 41),
        done('harbor-bm4', 'Colours readable in sunlight', 70, 32),
        done('harbor-bm5', 'Zoom without losing the berth', 52, 19),
        done('harbor-bm6', 'List view beside the map', 70, 12),
        done('harbor-bm7', 'Focus stays visible', 70, 5),
        wip('harbor-d5x', 'Berth map is unreadable on high-contrast displays', 70, { priority: 1, quietDays: 2 }),
        wip('harbor-e8m', 'Text size follows the browser', 70, { priority: 2, quietDays: 4 }),
        open('harbor-t3c', 'Check with two harbour clerks', 70, { priority: 1, unblocks: 1 }),
        open('harbor-bm11', 'Legend for berth colours', 23, { priority: 2, unblocks: 0 }),
        open('harbor-bm12', 'Publish the accessibility statement', 70, { priority: 2, wait: 'turn' }),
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

function compileSeedPiece(seed: SeedPiece, dayStarts: readonly number[]): ProgressPiece {
  const dayCount = Math.max(1, dayStarts.length - 1)
  const todayIdx = dayCount - 1
  const nowMs = dayStarts[dayCount] ?? Date.now()

  const counts: StateCounts = { done: 0, active: 0, ready: 0, waiting: 0, stuck: 0, postponed: 0 }
  const startAge = seed.items.reduce((max, item) => Math.max(max, item.createdDaysAgo), -1)
  const firstDay = startAge >= 0 ? nowMs - startAge * DAY_MS : null

  const before: DayCount = { day: 0, added: 0, added_later: 0, finished: 0 }
  const dayMap = new Map<number, DayCount>()

  const getBucket = (daysAgo: number): number | null => {
    const idx = todayIdx - daysAgo
    return idx < 0 ? null : Math.min(todayIdx, idx)
  }

  const next: ProgressPiece['next'] = []
  const quiet: ProgressPiece['quiet'] = []
  const activeItems: ActiveItem[] = []

  for (const item of seed.items) {
    const state = classifySeedItem(item)
    counts[state] += 1
    const isLate = startAge - item.createdDaysAgo >= 7

    const addBucket = getBucket(item.createdDaysAgo)
    if (addBucket === null) {
      before.added += 1
      if (isLate) before.added_later += 1
    } else {
      const entry = dayMap.get(addBucket) ?? { day: addBucket, added: 0, added_later: 0, finished: 0 }
      entry.added += 1
      if (isLate) entry.added_later += 1
      dayMap.set(addBucket, entry)
    }

    if (item.closedDaysAgo !== null) {
      const doneBucket = getBucket(item.closedDaysAgo)
      if (doneBucket === null) {
        before.finished += 1
      } else {
        const entry = dayMap.get(doneBucket) ?? { day: doneBucket, added: 0, added_later: 0, finished: 0 }
        entry.finished += 1
        dayMap.set(doneBucket, entry)
      }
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
      const qDays = item.quietDays ?? 0
      if (qDays >= 7) {
        quiet.push({ id: item.id, title: item.title, quiet_days: qDays })
      }
      activeItems.push({
        id: item.id,
        title: item.title,
        piece_key: seed.key,
        piece_title: seed.title,
        piece_kind: seed.kind,
        priority: item.priority ?? 1,
        updated_at: new Date(nowMs - qDays * DAY_MS).toISOString(),
        quiet_days: qDays,
        status: 'in_progress',
      })
    }
  }

  next.sort((a, b) => a.priority - b.priority || b.unblocks - a.unblocks || a.id.localeCompare(b.id))
  quiet.sort((a, b) => b.quiet_days - a.quiet_days)
  activeItems.sort((a, b) => a.priority - b.priority || a.quiet_days - b.quiet_days)

  const days = [...dayMap.values()].sort((a, b) => a.day - b.day)

  return {
    key: seed.key,
    kind: seed.kind,
    title: seed.title,
    slug: seed.slug,
    epic_id: seed.epicId,
    has_proposal: seed.hasProposal,
    has_tasks: seed.hasTasks,
    counts,
    checklist: seed.checklist ? { done: seed.checklist[0], total: seed.checklist[1] } : null,
    checklist_error: false,
    first_day: firstDay,
    series: { counts, before, days },
    areas: seed.areas,
    next: next.slice(0, 5),
    quiet: quiet.slice(0, 5),
    active_items: activeItems.slice(0, 10),
  }
}

function makeOutsideSeries(
  openCount: number,
  finished30: number,
  added30: number,
  dayStarts: readonly number[],
): ProgressSeries {
  const dayCount = Math.max(1, dayStarts.length - 1)
  const todayIdx = dayCount - 1
  const days: DayCount[] = []
  for (let i = 0; i < Math.max(finished30, added30); i++) {
    const day = Math.max(0, todayIdx - ((i * 4) % 28) - 1)
    const existing = days.find((d) => d.day === day)
    if (existing) {
      if (i < finished30) existing.finished += 1
      if (i < added30) existing.added += 1
    } else {
      days.push({
        day,
        added: i < added30 ? 1 : 0,
        added_later: 0,
        finished: i < finished30 ? 1 : 0,
      })
    }
  }
  days.sort((a, b) => a.day - b.day)
  const counts: StateCounts = {
    done: finished30 + 9,
    active: openCount > 0 ? 1 : 0,
    ready: Math.max(0, openCount - 1),
    waiting: 0,
    stuck: 0,
    postponed: 0,
  }
  return {
    counts,
    before: { day: 0, added: 14, added_later: 0, finished: 9 },
    days,
  }
}

export function buildDemoProgressOverview(
  options: DemoOptions,
  project: DemoProject,
  dayStarts: readonly number[],
): ProgressOverview {
  const dayCount = Math.max(1, dayStarts.length - 1)
  const nowMs = dayStarts[dayCount] ?? Date.now()
  const mode = options.progress

  if (options.scenario === 'empty') {
    return {
      pieces: [],
      shared: [],
      closed_plans: [],
      outside: {
        counts: { done: 0, active: 0, ready: 0, waiting: 0, stuck: 0, postponed: 0 },
        before: { day: 0, added: 0, added_later: 0, finished: 0 },
        days: [],
      },
      causes: [],
      causes_total: 0,
      active_items: [],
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
          closedDaysAgo: item.closedDaysAgo ?? (idx % 9) + 1,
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
          createdDaysAgo: 0,
          closedDaysAgo: null,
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

  const pieces = seeds.map((s) => compileSeedPiece(s, dayStarts))

  const closedPlans: ClosedPlan[] = includeClosed
    ? [
        {
          name: 'Vessel history pages',
          folder: '2026-10-02-vessel-history-pages',
          slug: 'vessel-history-pages',
          closed_on: new Date(nowMs - 12 * DAY_MS).toISOString().slice(0, 10),
          closed_on_ms: nowMs - 12 * DAY_MS,
          items: 9,
          left_open: 0,
        },
        {
          name: 'Old partner interface removed',
          folder: '2026-09-11-remove-soap-endpoint',
          slug: 'remove-soap-endpoint',
          closed_on: new Date(nowMs - 25 * DAY_MS).toISOString().slice(0, 10),
          closed_on_ms: nowMs - 25 * DAY_MS,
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
          updated_at: new Date(nowMs - 19 * DAY_MS).toISOString(),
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
          updated_at: new Date(nowMs - 6 * DAY_MS).toISOString(),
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
          updated_at: new Date(nowMs - 13 * DAY_MS).toISOString(),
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
    ? makeOutsideSeries(mode === 'all-done' ? 0 : 9, 6, 5, dayStarts)
    : {
        counts: { done: 0, active: 0, ready: 0, waiting: 0, stuck: 0, postponed: 0 },
        before: { day: 0, added: 0, added_later: 0, finished: 0 },
        days: [],
      }

  const activeItems: ActiveItem[] = pieces.flatMap((p) => p.active_items)
  if (includeOutside && mode !== 'all-done' && mode !== 'first-day') {
    activeItems.push({
      id: 'harbor-7qa',
      title: 'Login redirect loops when the session cookie is expired',
      piece_key: null,
      piece_title: null,
      piece_kind: null,
      priority: 0,
      updated_at: new Date(nowMs - 3_600_000).toISOString(),
      quiet_days: 0,
      status: 'in_progress',
    })
  }
  activeItems.sort((a, b) => {
    const aHas = a.piece_key !== null ? 1 : 0
    const bHas = b.piece_key !== null ? 1 : 0
    return bHas - aHas || a.priority - b.priority || a.quiet_days - b.quiet_days
  })

  return {
    pieces,
    shared: [],
    closed_plans: closedPlans,
    outside,
    causes,
    causes_total: causes.length,
    active_items: activeItems.slice(0, 40),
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

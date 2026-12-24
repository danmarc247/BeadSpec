import { afterEach, describe, expect, it } from 'vitest'
import type { ProgressOverview, ProgressPiece, SlotCount, StateCounts } from '../../../bindings'
import { localDay } from '../../format/date'
import { HOUR_MS, MINUTE_MS } from '../../format/duration'
import {
  buildCombinedTrend,
  buildPieceTrend,
  computeOverviewSummary,
  computePieceFigures,
  floorPct,
  formatPct,
  isUnderOnePct,
  type PieceFigures,
} from '../measures'
import { computeForecast } from '../forecast'
import { buildSlotStarts, clockHour, closedHeading, PERIOD_IDS, progressWindow, slotsUntil, type ProgressPeriod } from '../time'
import { untilLabel } from '../words'
import { activeFilters, createRowIndex, DEFAULT_STATE, toggleChoice, withSearch, withSort } from '../../view-filters'
import { progressFilters } from '../filterPieces'
import { escapeMarkdown, formatProgressReport } from '../report'
import { buildDemoProgressOverview } from '../../../demo/progress'
import { parseOptions } from '../../../demo/options'
import { DemoProject } from '../../../demo/project'

const EMPTY_COUNTS: StateCounts = {
  done: 0,
  active: 0,
  ready: 0,
  waiting: 0,
  stuck: 0,
  postponed: 0,
}

const NOW = new Date(2026, 11, 23, 21, 37).getTime()
const SLOTS = buildSlotStarts(NOW)
const windowOf = (period: ProgressPeriod = '30d', now = NOW) => progressWindow(SLOTS, period, now)
/** The slot of something that happened so many hours ago. */
const slotAgo = (hours: number) => slotsUntil(SLOTS, NOW - hours * HOUR_MS)
const slot = (hours: number, counts: Partial<SlotCount>): SlotCount =>
  ({ slot: slotAgo(hours), added: 0, added_later: 0, finished: 0, took_minutes: [], ...counts })
const NOTHING: SlotCount = { slot: 0, added: 0, added_later: 0, finished: 0, took_minutes: [] }

const demoOf = (query = '', slotStarts = SLOTS) => {
  const options = parseOptions(new URLSearchParams(query))
  return buildDemoProgressOverview(options, new DemoProject(options), slotStarts)
}
const all = (overview: ProgressOverview) => overview.pieces.map((_, i) => i)

function makePiece(overrides: Partial<ProgressPiece> & { key: string; title: string }): ProgressPiece {
  const counts = { ...EMPTY_COUNTS, ...(overrides.counts ?? {}) }
  return {
    key: overrides.key,
    kind: overrides.kind ?? 'plan',
    title: overrides.title,
    slug: overrides.slug ?? overrides.key.replace(/^plan:/, ''),
    epic_id: overrides.epic_id ?? null,
    has_proposal: overrides.has_proposal ?? true,
    has_tasks: overrides.has_tasks ?? true,
    counts,
    checklist: overrides.checklist ?? null,
    checklist_error: overrides.checklist_error ?? false,
    series: overrides.series ?? {
      counts,
      before: NOTHING,
      slots: [],
    },
    areas: overrides.areas ?? [],
    next: overrides.next ?? [],
    quiet: overrides.quiet ?? [],
    active_items: overrides.active_items ?? [],
  }
}

function makeOverview(pieces: ProgressPiece[], extra: Partial<ProgressOverview> = {}): ProgressOverview {
  return {
    pieces,
    shared: extra.shared ?? [],
    closed_plans: extra.closed_plans ?? [],
    outside: extra.outside ?? {
      counts: { ...EMPTY_COUNTS },
      before: NOTHING,
      slots: [],
    },
    causes: extra.causes ?? [],
    causes_total: extra.causes_total ?? (extra.causes?.length ?? 0),
    due: extra.due ?? [],
    active_items: extra.active_items ?? [],
    next_return_ms: extra.next_return_ms ?? null,
    notes: extra.notes ?? {
      dropped: [],
      dropped_total: 0,
      unknown_labels: [],
      custom_statuses: [],
      system_count: 0,
      shared_count: 0,
    },
    items_error: extra.items_error ?? null,
    plans_error: extra.plans_error ?? null,
    revision: extra.revision ?? 1,
    elapsed_ms: extra.elapsed_ms ?? 5,
    transport: extra.transport ?? 'http',
  }
}

describe('progress measures', () => {
  it('floors percentages, never rounds up to 100%, and labels <1% as under 1%', () => {
    expect(floorPct(0, 10)).toBe(0)
    expect(floorPct(0, 0)).toBe(0)
    expect(floorPct(1, 200)).toBe(0)
    expect(isUnderOnePct(1, 200)).toBe(true)
    expect(formatPct(1, 200)).toBe('under 1%')
    expect(floorPct(999, 1000)).toBe(99)
    expect(floorPct(1000, 1000)).toBe(100)

    // Property check: percentage is never above exact done/total * 100.
    for (let total = 1; total <= 50; total++) {
      for (let done = 0; done <= total; done++) {
        const p = floorPct(done, total)
        expect(p).toBeLessThanOrEqual((done / total) * 100)
        if (done < total) expect(p).toBeLessThan(100)
        if (done === total) expect(p).toBe(100)
      }
    }
  })

  it('uses the lower of checklist and tracked items in both directions', () => {
    // Checklist higher (6/14) than items (3/14) -> uses items (21%).
    const p1 = makePiece({
      key: 'plan:a',
      title: 'A',
      counts: { ...EMPTY_COUNTS, done: 3, ready: 11 },
      checklist: { done: 6, total: 14 },
    })
    const f1 = computePieceFigures(p1, 0, windowOf())
    expect(f1.basis).toBe('items')
    expect(f1.unit).toEqual({ done: 3, total: 14 })
    expect(f1.pct).toBe(21)
    expect(f1.differs).toBe(true)

    // Checklist lower (2/10 = 20%) than items (5/10 = 50%) -> uses checklist share on item total (2/10 = 20%).
    const p2 = makePiece({
      key: 'plan:b',
      title: 'B',
      counts: { ...EMPTY_COUNTS, done: 5, ready: 5 },
      checklist: { done: 2, total: 10 },
    })
    const f2 = computePieceFigures(p2, 1, windowOf())
    expect(f2.basis).toBe('checklist')
    expect(f2.unit).toEqual({ done: 2, total: 10 })
    expect(f2.pct).toBe(20)
    expect(f2.differs).toBe(true)
  })

  it('subtracts shared items accurately for any subset of plans', () => {
    const p0 = makePiece({
      key: 'plan:a',
      title: 'Plan A',
      counts: { ...EMPTY_COUNTS, done: 2, ready: 2 },
    })
    const p1 = makePiece({
      key: 'plan:b',
      title: 'Plan B',
      counts: { ...EMPTY_COUNTS, done: 1, ready: 3 },
    })
    const overview = makeOverview([p0, p1], {
      shared: [
        { pieces: [0, 1], state: 'done', added_slot: slotAgo(50), added_later: false, finished_slot: slotAgo(2), took_minutes: 30 },
      ],
    })

    // Both selected: 4 + 4 - 1 = 7 total, 2 + 1 - 1 = 2 done.
    const both = computeOverviewSummary(overview, [0, 1], windowOf())
    expect(both.total).toBe(7)
    expect(both.done).toBe(2)

    // Only Plan A selected: no deduplication needed (4 total, 2 done).
    const onlyA = computeOverviewSummary(overview, [0], windowOf())
    expect(onlyA.total).toBe(4)
    expect(onlyA.done).toBe(2)
  })

  it('surfaces per-piece active items when filtered even if omitted from the global 40-item cap', () => {
    const p0 = makePiece({
      key: 'plan:first',
      title: 'First',
      counts: { ...EMPTY_COUNTS, active: 1 },
      active_items: [
        {
          id: 'a-1',
          title: 'First active',
          piece_key: 'plan:first',
          piece_title: 'First',
          piece_kind: 'plan',
          priority: 1,
          updated_at: '2026-12-23T00:00:00Z',
          quiet_minutes: 0,
          status: 'in_progress',
        },
      ],
    })
    const p1 = makePiece({
      key: 'plan:tail',
      title: 'Tail',
      counts: { ...EMPTY_COUNTS, active: 2 },
      active_items: [
        {
          id: 'b-1',
          title: 'Tail active item',
          piece_key: 'plan:tail',
          piece_title: 'Tail',
          piece_kind: 'plan',
          priority: 2,
          updated_at: '2026-12-23T00:00:00Z',
          quiet_minutes: 0,
          status: 'in_progress',
        },
      ],
    })
    // Simulate global active_items truncation omitting plan:tail's items.
    const overview = makeOverview([p0, p1], { active_items: p0.active_items })
    const unfiltered = computeOverviewSummary(overview, [0, 1], windowOf())
    expect(unfiltered.activeTotalCount).toBe(3)

    const filteredTail = computeOverviewSummary(overview, [1], windowOf())
    expect(filteredTail.activeTotalCount).toBe(2)
    expect(filteredTail.activeItems.map((i) => i.id)).toEqual(['b-1'])
  })
})

describe('periods', () => {
  const piece = makePiece({
    key: 'plan:a',
    title: 'A',
    counts: { ...EMPTY_COUNTS, done: 9, ready: 3 },
    series: {
      counts: EMPTY_COUNTS,
      before: { ...NOTHING, added: 4, finished: 1 },
      slots: [
        slot(400, { added: 5, finished: 1 }),
        slot(100, { finished: 1, took_minutes: [500] }),
        slot(30, { finished: 2, took_minutes: [40, 50] }),
        slot(5, { added: 3, added_later: 2, finished: 2, took_minutes: [10, 20] }),
        slot(1.5, { finished: 1, took_minutes: [30] }),
        slot(0.25, { finished: 1 }),
      ],
    },
  })
  const overview = makeOverview([piece])

  it.each([
    ['1h', 1, 1],
    ['6h', 4, 0],
    ['24h', 4, 2],
    ['7d', 7, 0],
    ['30d', 8, 0],
  ] as const)('of %s count %d finished items and %d in the one before', (period, finished, before) => {
    const summary = computeOverviewSummary(overview, [0], windowOf(period))
    expect([summary.finishedInPeriod, summary.finishedPrevPeriod]).toEqual([finished, before])
  })

  it('show the trend of the period and the one before it, up to now', () => {
    for (const period of PERIOD_IDS) {
      const points = buildPieceTrend(piece.series, windowOf(period))
      expect(points[points.length - 1]).toEqual({ at: NOW, total: 12, done: 9 })
      expect(points.length).toBeLessThanOrEqual(61)
      expect(buildCombinedTrend(overview, [0], windowOf(period))).toEqual(points)
    }
    const hour = buildPieceTrend(piece.series, windowOf('1h'))
    expect(hour[0]).toEqual({ at: NOW - 2 * HOUR_MS, total: 12, done: 7 })
    expect(hour.map(point => point.done)).toEqual([7, 7, 7, 7, 7, 7, 7, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 9, 9, 9])
  })

  it('move on while the view is open, without new data', () => {
    const later = computeOverviewSummary(overview, [0], windowOf('1h', NOW + 50 * MINUTE_MS))
    expect([later.finishedInPeriod, later.finishedPrevPeriod]).toEqual([0, 1])
    const points = buildPieceTrend(piece.series, windowOf('1h', NOW + 50 * MINUTE_MS))
    expect(points[points.length - 1]).toEqual({ at: NOW + 50 * MINUTE_MS, total: 12, done: 9 })
  })

  it('count the pace per active hour, and the median from start to close', () => {
    const pace = (period: ProgressPeriod) => computeOverviewSummary(overview, [0], windowOf(period)).pace
    expect(pace('24h')).toEqual({ activeHours: 3, perActiveHour: 4 / 3, medianMinutes: 20 })
    expect(pace('7d')).toMatchObject({ activeHours: 5, medianMinutes: 35 })
    // One hour is not enough to say how much is finished per hour, and one known time is no median.
    expect(pace('1h')).toEqual({ activeHours: 1, perActiveHour: null, medianMinutes: null })
  })

  it('count an item in two plans once, also in the pace', () => {
    const twice = makeOverview([piece, { ...piece, key: 'plan:b', series: { ...piece.series, slots: [slot(5, { finished: 1, took_minutes: [10] })] } }], {
      shared: [{ pieces: [0, 1], state: 'done', added_slot: null, added_later: false, finished_slot: slotAgo(5), took_minutes: 10 }],
    })
    expect(computeOverviewSummary(twice, [0, 1], windowOf('24h'))).toMatchObject({ finishedInPeriod: 4, pace: { medianMinutes: 20 } })
  })

  it('know a plan that was only just written', () => {
    const planned = (hours: number, finished = 0) => computeOverviewSummary(makeOverview([makePiece({
      key: 'plan:n', title: 'N', counts: { ...EMPTY_COUNTS, ready: 3, done: finished },
      series: { counts: EMPTY_COUNTS, before: NOTHING, slots: [slot(hours, { added: 3 })] },
    })]), [0], windowOf('1h')).isJustPlanned
    expect([planned(3), planned(23), planned(30), planned(3, 1)]).toEqual([true, true, false, false])
  })

  describe('of closed plans', () => {
    // Set again by name: on Windows, a zone stays in use after the variable is deleted.
    const HOME = Intl.DateTimeFormat().resolvedOptions().timeZone
    afterEach(() => { process.env.TZ = HOME })
    const closed = (day: string) => ({
      name: day, folder: `${day}-x`, slug: 'x', closed_on: day, items: 1, left_open: 0,
    })
    const plans = (days: string[]) => makeOverview([piece], { closed_plans: days.map(closed) })

    it('list a closed plan by its date, because it has no time', () => {
      const overview = plans(['2026-12-23', '2026-12-22', '2026-12-17', '2026-10-01'])
      const listed = (period: ProgressPeriod) => computeOverviewSummary(overview, [0], windowOf(period)).closedInPeriod.length
      expect(PERIOD_IDS.map(listed)).toEqual([1, 1, 2, 3, 3])
    })

    it.each<[zone: string, now: string, period: ProgressPeriod, heading: string, days: string[]]>([
      // The evening of 23 December, when it is already the 24th in UTC.
      ['America/Los_Angeles', '2026-12-24T01:30:00Z', '1h', 'Closed today', ['2026-12-23']],
      ['America/Los_Angeles', '2026-12-24T06:30:00Z', '6h', 'Closed today', ['2026-12-23']],
      ['America/Los_Angeles', '2026-12-24T06:30:00Z', '24h', 'Closed since yesterday', ['2026-12-23', '2026-12-22']],
      // The night and morning of 24 December, when it is still the 23rd in UTC.
      ['Asia/Tokyo', '2026-12-23T16:30:00Z', '1h', 'Closed today', ['2026-12-24']],
      ['Asia/Tokyo', '2026-12-24T00:30:00Z', '6h', 'Closed today', ['2026-12-24']],
      ['Asia/Tokyo', '2026-12-23T16:30:00Z', '24h', 'Closed since yesterday', ['2026-12-24', '2026-12-23']],
    ])('agree with their heading in %s at %s for %s', (zone, now, period, heading, days) => {
      process.env.TZ = zone
      const at = Date.parse(now)
      const window = progressWindow(buildSlotStarts(at), period, at)
      const overview = plans(['2026-12-24', '2026-12-23', '2026-12-22', '2026-12-21'].filter(day => day <= localDay(new Date(at))))
      expect(closedHeading(window)).toBe(heading)
      expect(computeOverviewSummary(overview, [0], window).closedInPeriod.map(plan => plan.closed_on)).toEqual(days)
    })
  })
})

describe('progress forecast', () => {
  /** `hours` holds finished and added later, for the latest clock hours first. */
  const estimate = (hours: Array<[finished: number, addedLater: number]>, left: number, more: Partial<ProgressOverview> = {}) => {
    const thisHour = clockHour(NOW)
    const slots = hours
      .map(([finished, later], i) => ({
        ...NOTHING, slot: slotsUntil(SLOTS, thisHour - i * HOUR_MS), finished, added: later, added_later: later,
      }))
      .sort((a, b) => a.slot - b.slot)
    const overview = makeOverview([makePiece({
      key: 'plan:f', title: 'F', counts: { ...EMPTY_COUNTS, done: 5, ready: left },
      series: { counts: EMPTY_COUNTS, before: NOTHING, slots },
    })], more)
    return computeForecast(overview, computeOverviewSummary(overview, [0], windowOf('24h')), windowOf('24h'), { isFiltered: false })
  }

  it('gives a range from the fastest and the slowest stretch of active hours', () => {
    // Six active hours, so stretches of two: 6 net at best and 3 at worst.
    const steady = estimate([[3, 0], [3, 0], [2, 0], [2, 0], [2, 1], [2, 0]], 15)
    expect(steady).toMatchObject({ kind: 'range', low: 5, high: 10, message: 'About 5 to 10 active hours of work left' })
    expect(estimate([[5, 0], [5, 0], [5, 0], [5, 0]], 5).message).toBe('About 1 active hour of work left')
  })

  it('counts hours without finished work as added work only', () => {
    const result = estimate([[3, 0], [0, 0], [0, 2], [4, 0], [0, 0], [3, 0], [3, 0]], 10)
    expect(result.hours.map(({ finished, addedLater }) => [finished, addedLater])).toEqual([[3, 0], [3, 0], [4, 0], [3, 2]])
  })

  it('rounds large ranges, away from each other', () => {
    expect(estimate([[4, 0], [3, 0], [3, 0], [3, 0]], 100)).toMatchObject({ low: 25, high: 35 })
    expect(estimate([[4, 0], [3, 0], [3, 0], [3, 0]], 400)).toMatchObject({ low: 110, high: 140 })
  })

  it('says why there is no estimate', () => {
    const reason = (...args: Parameters<typeof estimate>) => {
      const result = estimate(...args)
      return result.kind === 'none' ? result.reason : result.kind
    }
    expect(reason([[3, 0], [3, 0], [3, 0]], 5)).toBe('history')
    expect(reason([[2, 0], [2, 0], [2, 0], [2, 0]], 5)).toBe('history')
    expect(estimate([[1, 0]], 5).message).toBe('The last 7 days have 1 finished item in 1 active hour. An estimate needs at least 10 in 4.')
    expect(reason([[4, 4], [3, 3], [3, 0], [3, 0]], 5)).toBe('growing')
    expect(reason([[3, 0], [3, 0], [3, 0], [3, 0]], 5_000)).toBe('far')
    expect(reason([[3, 0], [3, 0], [3, 0], [3, 0]], 0)).toBe('done')
    expect(reason([[3, 0], [3, 0], [3, 0], [3, 0]], 5, { items_error: 'db down' })).toBe('partial')

    const demo = demoOf()
    const window = windowOf('24h')
    expect(computeForecast(demo, computeOverviewSummary(demo, all(demo), window), window, { isFiltered: true })).toMatchObject({ reason: 'filtered' })
  })

  it('ignores work that is older than seven days', () => {
    const old = makePiece({
      key: 'plan:o', title: 'O', counts: { ...EMPTY_COUNTS, done: 40, ready: 5 },
      series: { counts: EMPTY_COUNTS, before: NOTHING, slots: Array.from({ length: 10 }, (_, i) => slot(7 * 24 + 2 + i, { finished: 4 })) },
    })
    const overview = makeOverview([old])
    expect(computeForecast(overview, computeOverviewSummary(overview, [0], windowOf()), windowOf(), { isFiltered: false }))
      .toMatchObject({ kind: 'none', reason: 'history', hours: [] })
  })
})

describe('the sample project', () => {
  it('has something to show in every period', () => {
    for (const period of PERIOD_IDS) {
      const demo = demoOf()
      const summary = computeOverviewSummary(demo, all(demo), windowOf(period))
      expect([summary.done, summary.total, summary.pct]).toEqual([35, 77, 45])
      expect(summary.finishedInPeriod, period).toBeGreaterThanOrEqual(3)
      expect(summary.finishedPrevPeriod, period).toBeGreaterThanOrEqual(1)
      expect(summary.closedInPeriod.length, period).toBeGreaterThanOrEqual(1)
    }
  })

  it('has an estimate at any minute of the hour', () => {
    for (let minute = 0; minute < 60; minute++) {
      const now = NOW + minute * MINUTE_MS
      const slots = buildSlotStarts(now)
      const demo = demoOf('', slots)
      const window = progressWindow(slots, '24h', now)
      const forecast = computeForecast(demo, computeOverviewSummary(demo, all(demo), window), window, { isFiltered: false })
      expect(forecast.kind, `${minute} ${forecast.message}`).toBe('range')
    }
  })

  it('counts 200 plans fast enough to do it again every half minute', () => {
    const demo = demoOf('progress=big')
    const start = performance.now()
    computeOverviewSummary(demo, all(demo), windowOf('30d'))
    buildCombinedTrend(demo, all(demo), windowOf('30d'))
    demo.pieces.forEach(piece => buildPieceTrend(piece.series, windowOf('30d')))
    expect(performance.now() - start).toBeLessThan(500)
  })
})

describe('progress filters and report', () => {
  it('filters by state (active/stuck), area, and search and sorts cleanly', () => {
    const allFigs = demoOf().pieces.map((p, i) => computePieceFigures(p, i, windowOf()))

    const { filter } = createRowIndex(allFigs, progressFilters)
    const activeOnly = filter(toggleChoice(DEFAULT_STATE, progressFilters, 'state', 'active'), NOW)
    expect(activeOnly.every((f) => f.hasActiveWork)).toBe(true)
    expect(activeOnly.length).toBeGreaterThanOrEqual(3)

    const dbOnly = filter(toggleChoice(DEFAULT_STATE, progressFilters, 'area', 'database'), NOW)
    expect(dbOnly.length).toBeGreaterThan(0)
    expect(dbOnly.every((f) => f.piece.areas.includes('database'))).toBe(true)

    const [found] = filter(withSearch(DEFAULT_STATE, 'DATABASE upgrade'), NOW)
    expect(found.piece.title).toBe('Database upgrade')

    const sorted = (id: string) => filter(withSort(DEFAULT_STATE, id), NOW)
    const never = (id: string, isWrong: (a: PieceFigures, b: PieceFigures) => boolean) => {
      const rows = sorted(id)
      expect(rows).toHaveLength(allFigs.length)
      expect(rows.slice(1).some((fig, i) => isWrong(rows[i], fig))).toBe(false)
    }
    never('most_stuck', (a, b) => a.counts.stuck < b.counts.stuck)
    never('size', (a, b) => a.unit.total < b.unit.total || (a.unit.total === b.unit.total && a.counts.active < b.counts.active))
    never('active_first', (a, b) => !a.hasActiveWork && b.hasActiveWork)
    // Plans without steps have no percentage and go last.
    never('least_complete', (a, b) => (a.basis === null && b.basis !== null) || (b.basis !== null && a.pct > b.pct))
  })

  it('escapes Markdown metacharacters, names active filters, omits overall figure on partial error, and avoids banned words', () => {
    expect(escapeMarkdown('Fix [auth] *bug*\nwith `code` #1')).toBe('Fix \\[auth\\] \\*bug\\* with \\`code\\` \\#1')

    const today = new Date(NOW)
    const overview = demoOf()
    const window = windowOf('24h')
    const summary = computeOverviewSummary(overview, all(overview), window)
    const forecast = computeForecast(overview, summary, window, { isFiltered: false })

    const plain = formatProgressReport(
      {
        projectName: 'harbor',
        date: today,
        overview,
        summary,
        forecast,
        window,
        search: '',
        filters: [],
        isFiltered: false,
        totalPieceCount: overview.pieces.length,
      },
      'plain',
    )

    expect(plain).toContain('45% done: 35 of 77 items')
    expect(plain).toContain('Working on now')
    expect(plain).toContain('harbor: status on 23 December 2026, 21:37')
    expect(plain).toContain('Last 24 hours: 14 finished, ')
    expect(plain).toMatch(/Pace: \d+(\.\d)? per active hour\./)
    expect(plain).toMatch(/Median time from start to close: \d+ minutes\./)
    expect(plain).toMatch(/About \d+ to \d+ active hours of work left, going by the last 7 days\./)
    expect(plain).toContain('Closed since yesterday')
    expect(plain).toContain('Overdue or due in the next 7 days')
    expect(plain).toContain('Percentages count items, not hours, and are rounded down.')
    // Binding wording rules: never "archived", "agreed", or "approved" in manager report copy.
    expect(plain.toLowerCase()).not.toContain('archived')
    expect(plain.toLowerCase()).not.toContain('agreed')
    expect(plain.toLowerCase()).not.toContain('approved')

    // Partial error omits overall percentage.
    const partialReport = formatProgressReport(
      {
        projectName: 'harbor',
        date: today,
        overview: { ...overview, items_error: 'offline' },
        summary,
        forecast: { kind: 'none', reason: 'partial', hours: [], message: 'One source failed to load.' },
        window,
        search: 'berth',
        filters: activeFilters(progressFilters, ['stuck', 'active'].reduce((state, value) => toggleChoice(state, progressFilters, 'state', value), DEFAULT_STATE)),
        isFiltered: true,
        totalPieceCount: overview.pieces.length,
      },
      'markdown',
    )
    expect(partialReport).toContain('Filtered view')
    expect(partialReport).toContain('search "berth"; state: Stuck, In progress)')
    expect(partialReport).toContain('No overall figure right now')
    expect(partialReport).not.toContain('**45% done**')
  })
})

it('names the time at which postponed work comes back, unless it is midnight', () => {
  expect(untilLabel(new Date(2026, 11, 24).toISOString())).toBe('24 Dec')
  expect(untilLabel(new Date(2026, 11, 24, 15, 4).toISOString())).toBe('24 Dec, 15:04')
  expect(untilLabel('2026-12-24')).toBe('24 Dec')
  expect(untilLabel('soon')).toBe('soon')
})

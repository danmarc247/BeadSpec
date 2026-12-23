import { describe, expect, it } from 'vitest'
import type { ProgressOverview, ProgressPiece, StateCounts } from '../../../bindings'
import {
  buildLocalDayStarts,
  computeOverviewSummary,
  computePieceFigures,
  DAY_MS,
  floorPct,
  formatPct,
  isUnderOnePct,
} from '../measures'
import { computeForecast } from '../forecast'
import {
  DEFAULT_PROGRESS_FILTERS,
  filterPieces,
  sortPieces,
} from '../filterPieces'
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
    first_day: overrides.first_day ?? null,
    series: overrides.series ?? {
      counts,
      before: { day: 0, added: 0, added_later: 0, finished: 0 },
      days: [],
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
      before: { day: 0, added: 0, added_later: 0, finished: 0 },
      days: [],
    },
    causes: extra.causes ?? [],
    causes_total: extra.causes_total ?? (extra.causes?.length ?? 0),
    active_items: extra.active_items ?? [],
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
    const dayStarts = buildLocalDayStarts(new Date(2026, 11, 23))
    const dayCount = dayStarts.length - 1

    // Checklist higher (6/14) than items (3/14) -> uses items (21%).
    const p1 = makePiece({
      key: 'plan:a',
      title: 'A',
      counts: { ...EMPTY_COUNTS, done: 3, ready: 11 },
      checklist: { done: 6, total: 14 },
    })
    const f1 = computePieceFigures(p1, 0, 30, dayCount)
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
    const f2 = computePieceFigures(p2, 1, 30, dayCount)
    expect(f2.basis).toBe('checklist')
    expect(f2.unit).toEqual({ done: 2, total: 10 })
    expect(f2.pct).toBe(20)
    expect(f2.differs).toBe(true)
  })

  it('subtracts shared items accurately for any subset of plans', () => {
    const dayStarts = buildLocalDayStarts(new Date(2026, 11, 23))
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
        { pieces: [0, 1], state: 'done', added_day: 170, added_later: false, finished_day: 175 },
      ],
    })

    // Both selected: 4 + 4 - 1 = 7 total, 2 + 1 - 1 = 2 done.
    const both = computeOverviewSummary(overview, [0, 1], 30, dayStarts)
    expect(both.total).toBe(7)
    expect(both.done).toBe(2)

    // Only Plan A selected: no deduplication needed (4 total, 2 done).
    const onlyA = computeOverviewSummary(overview, [0], 30, dayStarts)
    expect(onlyA.total).toBe(4)
    expect(onlyA.done).toBe(2)
  })

  it('surfaces per-piece active items when filtered even if omitted from the global 40-item cap', () => {
    const dayStarts = buildLocalDayStarts(new Date(2026, 11, 23))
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
          quiet_days: 0,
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
          quiet_days: 0,
          status: 'in_progress',
        },
      ],
    })
    // Simulate global active_items truncation omitting plan:tail's items.
    const overview = makeOverview([p0, p1], { active_items: p0.active_items })
    const unfiltered = computeOverviewSummary(overview, [0, 1], 30, dayStarts)
    expect(unfiltered.activeTotalCount).toBe(3)

    const filteredTail = computeOverviewSummary(overview, [1], 30, dayStarts)
    expect(filteredTail.activeTotalCount).toBe(2)
    expect(filteredTail.activeItems.map((i) => i.id)).toEqual(['b-1'])
  })
})

describe('progress forecast', () => {
  it('produces the Harbor 16 to 24 week range on default Harbor demo data', () => {
    const today = new Date(2026, 11, 23)
    const dayStarts = buildLocalDayStarts(today)
    const opts = parseOptions(new URLSearchParams())
    const project = new DemoProject(opts)
    const overview = buildDemoProgressOverview(opts, project, dayStarts)
    const allIndices = overview.pieces.map((_, i) => i)
    const summary = computeOverviewSummary(overview, allIndices, 30, dayStarts)

    expect(summary.done).toBe(35)
    expect(summary.total).toBe(77)
    expect(summary.pct).toBe(45)

    const forecast = computeForecast(overview, summary, dayStarts, { isFiltered: false, now: today })
    expect(forecast.kind).toBe('range')
    if (forecast.kind === 'range') {
      expect(forecast.loWeeks).toBe(16)
      expect(forecast.hiWeeks).toBe(24)
      expect(forecast.fromLabel).toBe('mid April')
      expect(forecast.toLabel).toBe('early June')
    }
  })

  it('returns explicit none reasons for filtered, partial error, done, short history, and growing backlog', () => {
    const today = new Date(2026, 11, 23)
    const dayStarts = buildLocalDayStarts(today)
    const opts = parseOptions(new URLSearchParams())
    const project = new DemoProject(opts)
    const overview = buildDemoProgressOverview(opts, project, dayStarts)
    const allIndices = overview.pieces.map((_, i) => i)
    const summary = computeOverviewSummary(overview, allIndices, 30, dayStarts)

    // Filtered
    const filtered = computeForecast(overview, summary, dayStarts, { isFiltered: true, now: today })
    expect(filtered.kind).toBe('none')
    if (filtered.kind === 'none') expect(filtered.reason).toBe('filtered')

    // Partial error
    const partial = computeForecast(
      { ...overview, items_error: 'db down' },
      summary,
      dayStarts,
      { isFiltered: false, now: today },
    )
    expect(partial.kind).toBe('none')
    if (partial.kind === 'none') expect(partial.reason).toBe('partial')

    // All done
    const doneOpts = parseOptions(new URLSearchParams('progress=all-done'))
    const doneOverview = buildDemoProgressOverview(doneOpts, project, dayStarts)
    const doneSummary = computeOverviewSummary(
      doneOverview,
      doneOverview.pieces.map((_, i) => i),
      30,
      dayStarts,
    )
    const doneForecast = computeForecast(doneOverview, doneSummary, dayStarts, {
      isFiltered: false,
      now: today,
    })
    expect(doneForecast.kind).toBe('none')
    if (doneForecast.kind === 'none') expect(doneForecast.reason).toBe('done')

    // Short history (< 8 weeks)
    const youngPiece = makePiece({
      key: 'plan:young',
      title: 'Young',
      counts: { ...EMPTY_COUNTS, done: 2, ready: 5 },
      first_day: today.getTime() - 20 * DAY_MS,
    })
    const youngOverview = makeOverview([youngPiece])
    const youngSummary = computeOverviewSummary(youngOverview, [0], 30, dayStarts)
    const youngForecast = computeForecast(youngOverview, youngSummary, dayStarts, {
      isFiltered: false,
      now: today,
    })
    expect(youngForecast.kind).toBe('none')
    if (youngForecast.kind === 'none') expect(youngForecast.reason).toBe('history')

    // Growing (added_later >= finished so worst pace <= 0)
    const dayCount = dayStarts.length - 1
    const growingDays = Array.from({ length: 10 }, (_, w) => ({
      day: dayCount - 1 - w * 7,
      added: 4,
      added_later: 3,
      finished: 2,
    }))
    const growingPiece = makePiece({
      key: 'plan:grow',
      title: 'Growing',
      counts: { ...EMPTY_COUNTS, done: 20, ready: 30 },
      first_day: today.getTime() - 80 * DAY_MS,
      series: {
        counts: { ...EMPTY_COUNTS, done: 20, ready: 30 },
        before: { day: 0, added: 0, added_later: 0, finished: 0 },
        days: growingDays,
      },
    })
    const growingOverview = makeOverview([growingPiece])
    const growingSummary = computeOverviewSummary(growingOverview, [0], 30, dayStarts)
    const growingForecast = computeForecast(growingOverview, growingSummary, dayStarts, {
      isFiltered: false,
      now: today,
    })
    expect(growingForecast.kind).toBe('none')
    if (growingForecast.kind === 'none') expect(growingForecast.reason).toBe('growing')
  })
})

describe('progress filters and report', () => {
  it('filters by state (active/stuck), area, and search and sorts cleanly', () => {
    const dayStarts = buildLocalDayStarts(new Date(2026, 11, 23))
    const opts = parseOptions(new URLSearchParams())
    const project = new DemoProject(opts)
    const overview = buildDemoProgressOverview(opts, project, dayStarts)
    const allFigs = overview.pieces.map((p, i) =>
      computePieceFigures(p, i, 30, dayStarts.length - 1),
    )

    const activeOnly = filterPieces(allFigs, { ...DEFAULT_PROGRESS_FILTERS, states: ['active'] })
    expect(activeOnly.every((f) => f.hasActiveWork)).toBe(true)
    expect(activeOnly.length).toBeGreaterThanOrEqual(3)

    const dbOnly = filterPieces(allFigs, { ...DEFAULT_PROGRESS_FILTERS, areas: ['database'] })
    expect(dbOnly.every((f) => f.piece.areas.includes('database'))).toBe(true)

    const sortedByStuck = sortPieces(allFigs, 'most_stuck')
    expect(sortedByStuck[0].counts.stuck).toBeGreaterThanOrEqual(sortedByStuck[1].counts.stuck)
  })

  it('escapes Markdown metacharacters, names active filters, omits overall figure on partial error, and avoids banned words', () => {
    expect(escapeMarkdown('Fix [auth] *bug*\nwith `code` #1')).toBe('Fix \\[auth\\] \\*bug\\* with \\`code\\` \\#1')

    const today = new Date(2026, 11, 23)
    const dayStarts = buildLocalDayStarts(today)
    const opts = parseOptions(new URLSearchParams())
    const project = new DemoProject(opts)
    const overview = buildDemoProgressOverview(opts, project, dayStarts)
    const allIndices = overview.pieces.map((_, i) => i)
    const summary = computeOverviewSummary(overview, allIndices, 30, dayStarts)
    const forecast = computeForecast(overview, summary, dayStarts, { isFiltered: false, now: today })

    const plain = formatProgressReport(
      {
        projectName: 'harbor',
        date: today,
        overview,
        summary,
        forecast,
        filters: DEFAULT_PROGRESS_FILTERS,
        isFiltered: false,
        totalPieceCount: overview.pieces.length,
      },
      'plain',
    )

    expect(plain).toContain('45% done: 35 of 77 items')
    expect(plain).toContain('Working on now')
    expect(plain).toContain('Closed in the last 30 days')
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
        forecast: { kind: 'none', reason: 'partial', weeks: [], fullWeeks: 0, message: 'No estimate.' },
        filters: { ...DEFAULT_PROGRESS_FILTERS, search: 'berth' },
        isFiltered: true,
        totalPieceCount: overview.pieces.length,
      },
      'markdown',
    )
    expect(partialReport).toContain('Filtered view')
    expect(partialReport).toContain('No overall figure right now')
    expect(partialReport).not.toContain('**45% done**')
  })
})

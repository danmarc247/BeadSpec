import type {
  ActiveItem,
  ClosedPlan,
  ItemState,
  ProgressOverview,
  ProgressPiece,
  ProgressSeries,
  SharedItem,
  StateCounts,
  StuckCause,
} from '../../bindings'

export type ProgressPeriod = 7 | 30 | 90

export type PieceBasis = 'items' | 'checklist' | null

export type PieceStage = 'writing' | 'closing' | 'stuck' | 'moving' | 'notstarted'

export interface RatioCount {
  done: number
  total: number
}

export interface PieceFigures {
  piece: ProgressPiece
  pieceIndex: number
  counts: StateCounts
  totalItems: number
  tracked: RatioCount | null
  checklist: RatioCount | null
  basis: PieceBasis
  /** Unit contributed to the headline and shown on the column/row. */
  unit: RatioCount
  /** Always floored; 100 only when unit.done === unit.total && unit.total > 0. */
  pct: number
  /** True when 0 < done/total < 1% (displays "under 1%"). */
  underOnePct: boolean
  differs: boolean
  finishedInPeriod: number
  addedNewInPeriod: number
  addedLaterInPeriod: number
  stage: PieceStage
  hasActiveWork: boolean
}

export interface DailyPoint {
  /** 0 = oldest day in window, up to windowDays. */
  index: number
  /** Local midnight epoch ms for this day. */
  dayMs: number
  total: number
  done: number
}

export interface OverviewSummary {
  pieces: PieceFigures[]
  measured: PieceFigures[]
  writing: PieceFigures[]
  done: number
  total: number
  pct: number
  underOnePct: boolean
  counts: StateCounts
  finishedInPeriod: number
  finishedPrevPeriod: number
  addedNewInPeriod: number
  addedLaterInPeriod: number
  /** Total added in period (new plans + under way). */
  addedTotalInPeriod: number
  /** Checklist-only steps that have no dates and cannot appear in the trend chart. */
  undatedChecklistSteps: number
  /** Number of items included in dated trend series. */
  datedTotal: number
  /** If over half of all dated items were created on one day, that day's epoch ms. */
  singleImportDayMs: number | null
  closedInPeriod: ClosedPlan[]
  outsideOpen: number
  outsideFinished: number
  outsideAdded: number
  causes: StuckCause[]
  activeItems: ActiveItem[]
  /** True count of currently active items in scope (not truncated at the 40-item global display cap). */
  activeTotalCount: number
  activePlans: PieceFigures[]
  isFirstDay: boolean
  allDone: boolean
}

export const DAY_MS = 86_400_000
export const HISTORY_DAYS = 182

/** Generate 183 local midnight epoch-ms boundaries ending tomorrow 00:00 (covering 182 local days). */
export function buildLocalDayStarts(now: Date = new Date(), days = HISTORY_DAYS): number[] {
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const starts: number[] = []
  // Day index 0 is `days - 1` days ago; index `days` is tomorrow midnight.
  for (let offset = -(days - 1); offset <= 1; offset++) {
    const d = new Date(todayMidnight.getFullYear(), todayMidnight.getMonth(), todayMidnight.getDate() + offset)
    starts.push(d.getTime())
  }
  return starts
}

/** Never round up: 100 only when nothing is left. */
export function floorPct(done: number, total: number): number {
  if (total <= 0 || done <= 0) return 0
  if (done >= total) return 100
  return Math.min(99, Math.floor((done / total) * 100))
}

export function isUnderOnePct(done: number, total: number): boolean {
  return total > 0 && done > 0 && floorPct(done, total) === 0
}

export function formatPct(done: number, total: number): string {
  if (isUnderOnePct(done, total)) return 'under 1%'
  return `${floorPct(done, total)}%`
}

export function totalCounts(counts: StateCounts): number {
  return counts.done + counts.active + counts.ready + counts.waiting + counts.stuck + counts.postponed
}

function emptyCounts(): StateCounts {
  return { done: 0, active: 0, ready: 0, waiting: 0, stuck: 0, postponed: 0 }
}

function decrementState(counts: StateCounts, state: ItemState, by: number): void {
  const sub = (v: number) => Math.max(0, v - by)
  switch (state) {
    case 'done': counts.done = sub(counts.done); break
    case 'active': counts.active = sub(counts.active); break
    case 'ready': counts.ready = sub(counts.ready); break
    case 'waiting': counts.waiting = sub(counts.waiting); break
    case 'stuck': counts.stuck = sub(counts.stuck); break
    case 'postponed': counts.postponed = sub(counts.postponed); break
  }
}

/** Sum finished / added_new / added_later over [startDay, endDay) (0-indexed into `dayStarts`). */
export function sumSeriesRange(
  series: ProgressSeries,
  startDay: number,
  endDay: number,
): { finished: number; addedNew: number; addedLater: number } {
  let finished = 0
  let addedNew = 0
  let addedLater = 0
  for (const d of series.days) {
    if (d.day >= startDay && d.day < endDay) {
      finished += d.finished
      addedLater += d.added_later
      addedNew += Math.max(0, d.added - d.added_later)
    }
  }
  return { finished, addedNew, addedLater }
}

export function computePieceFigures(
  piece: ProgressPiece,
  pieceIndex: number,
  period: ProgressPeriod,
  dayCount: number,
): PieceFigures {
  const totalItems = totalCounts(piece.counts)
  const tracked: RatioCount | null = totalItems > 0 ? { done: piece.counts.done, total: totalItems } : null
  const checklist: RatioCount | null =
    piece.checklist && piece.checklist.total > 0
      ? { done: piece.checklist.done, total: piece.checklist.total }
      : null

  let basis: PieceBasis = null
  if (tracked && checklist) {
    const itemShare = tracked.done / tracked.total
    const checkShare = checklist.done / checklist.total
    basis = checkShare < itemShare ? 'checklist' : 'items'
  } else if (tracked) {
    basis = 'items'
  } else if (checklist) {
    basis = 'checklist'
  }

  let unit: RatioCount = { done: 0, total: 0 }
  if (basis !== null) {
    if (tracked) {
      unit =
        basis === 'items'
          ? { done: tracked.done, total: tracked.total }
          : { done: Math.floor(((checklist?.done ?? 0) / (checklist?.total ?? 1)) * tracked.total), total: tracked.total }
    } else if (checklist) {
      unit = { done: checklist.done, total: checklist.total }
    }
  }

  const differs = Boolean(
    tracked && checklist && floorPct(tracked.done, tracked.total) !== floorPct(checklist.done, checklist.total),
  )

  const endDay = dayCount
  const startDay = Math.max(0, dayCount - period)
  const range = sumSeriesRange(piece.series, startDay, endDay)

  let stage: PieceStage
  if (basis === null) {
    stage = 'writing'
  } else if (unit.total > 0 && unit.done === unit.total) {
    stage = 'closing'
  } else if (piece.counts.stuck > 0 && piece.counts.active === 0 && piece.counts.ready === 0) {
    stage = 'stuck'
  } else if (unit.done > 0 || piece.counts.active > 0) {
    stage = 'moving'
  } else {
    stage = 'notstarted'
  }

  return {
    piece,
    pieceIndex,
    counts: piece.counts,
    totalItems,
    tracked,
    checklist,
    basis,
    unit,
    pct: floorPct(unit.done, unit.total),
    underOnePct: isUnderOnePct(unit.done, unit.total),
    differs,
    finishedInPeriod: range.finished,
    addedNewInPeriod: range.addedNew,
    addedLaterInPeriod: range.addedLater,
    stage,
    hasActiveWork: piece.counts.active > 0,
  }
}

/**
 * Compute aggregate figures over a selected subset of pieces (default: all pieces),
 * deduplicating any item belonging to multiple selected pieces via `overview.shared`.
 */
export function computeOverviewSummary(
  overview: ProgressOverview,
  selectedIndices: readonly number[],
  period: ProgressPeriod,
  dayStarts: readonly number[],
): OverviewSummary {
  const dayCount = Math.max(0, dayStarts.length - 1)
  const selectedSet = new Set(selectedIndices)
  const figures = selectedIndices
    .filter((idx) => idx >= 0 && idx < overview.pieces.length)
    .map((idx) => computePieceFigures(overview.pieces[idx], idx, period, dayCount))

  const measured = figures.filter((f) => f.basis !== null)
  const writing = figures.filter((f) => f.basis === null)
  const activePlans = figures.filter((f) => f.hasActiveWork)

  const counts = emptyCounts()
  let done = 0
  let total = 0
  let finishedInPeriod = 0
  let finishedPrevPeriod = 0
  let addedNewInPeriod = 0
  let addedLaterInPeriod = 0
  let undatedChecklistSteps = 0

  const endDay = dayCount
  const startDay = Math.max(0, dayCount - period)
  const prevStartDay = Math.max(0, startDay - period)

  for (const fig of measured) {
    done += fig.unit.done
    total += fig.unit.total
    counts.done += fig.counts.done
    counts.active += fig.counts.active
    counts.ready += fig.counts.ready
    counts.waiting += fig.counts.waiting
    counts.stuck += fig.counts.stuck
    counts.postponed += fig.counts.postponed
    finishedInPeriod += fig.finishedInPeriod
    addedNewInPeriod += fig.addedNewInPeriod
    addedLaterInPeriod += fig.addedLaterInPeriod
    finishedPrevPeriod += sumSeriesRange(fig.piece.series, prevStartDay, startDay).finished
    if (!fig.tracked && fig.checklist) {
      undatedChecklistSteps += fig.checklist.total
    }
  }

  // Subtract duplicates for items present in 2+ selected pieces.
  for (const item of overview.shared) {
    const overlap = countOverlap(item, selectedSet)
    if (overlap < 2) continue
    const extra = overlap - 1
    total = Math.max(0, total - extra)
    if (item.state === 'done') {
      done = Math.max(0, done - extra)
    }
    decrementState(counts, item.state, extra)
    if (item.finished_day !== null) {
      if (item.finished_day >= startDay && item.finished_day < endDay) {
        finishedInPeriod = Math.max(0, finishedInPeriod - extra)
      } else if (item.finished_day >= prevStartDay && item.finished_day < startDay) {
        finishedPrevPeriod = Math.max(0, finishedPrevPeriod - extra)
      }
    }
    if (item.added_day !== null && item.added_day >= startDay && item.added_day < endDay) {
      if (item.added_later) {
        addedLaterInPeriod = Math.max(0, addedLaterInPeriod - extra)
      } else {
        addedNewInPeriod = Math.max(0, addedNewInPeriod - extra)
      }
    }
  }

  // Detect single-day import (>50% of dated items created on one day) & first-day state.
  const createdByDay = new Map<number, number>()
  let datedTotal = 0
  let earliestDayIndex: number | null = null
  let hasBeforeHistory = false

  for (const fig of measured) {
    const s = fig.piece.series
    if (s.before.added > 0) {
      hasBeforeHistory = true
      datedTotal += s.before.added
    }
    for (const d of s.days) {
      if (d.added > 0) {
        createdByDay.set(d.day, (createdByDay.get(d.day) ?? 0) + d.added)
        datedTotal += d.added
        earliestDayIndex = earliestDayIndex === null ? d.day : Math.min(earliestDayIndex, d.day)
      }
    }
  }
  for (const item of overview.shared) {
    const overlap = countOverlap(item, selectedSet)
    if (overlap < 2) continue
    const extra = overlap - 1
    datedTotal = Math.max(0, datedTotal - extra)
    if (item.added_day !== null) {
      createdByDay.set(item.added_day, Math.max(0, (createdByDay.get(item.added_day) ?? 0) - extra))
    }
  }

  let singleImportDayMs: number | null = null
  if (datedTotal >= 6) {
    for (const [dayIdx, count] of createdByDay.entries()) {
      if (count > datedTotal / 2 && dayIdx < dayStarts.length) {
        singleImportDayMs = dayStarts[dayIdx]
        break
      }
    }
  }

  const todayIdx = Math.max(0, dayCount - 1)
  const isFirstDay =
    datedTotal > 0 &&
    !hasBeforeHistory &&
    earliestDayIndex !== null &&
    earliestDayIndex >= todayIdx &&
    counts.done === 0 &&
    finishedInPeriod === 0

  // Closed plans within the selected period.
  const cutoffMs = (dayStarts[dayCount] ?? Date.now()) - period * DAY_MS
  const closedInPeriod = overview.closed_plans.filter(
    (plan) => plan.closed_on_ms !== null && plan.closed_on_ms >= cutoffMs,
  )

  // Outside-plan figures.
  const outsideOpen =
    overview.outside.counts.active +
    overview.outside.counts.ready +
    overview.outside.counts.waiting +
    overview.outside.counts.stuck +
    overview.outside.counts.postponed
  const outsideRange = sumSeriesRange(overview.outside, startDay, endDay)

  // Filter causes and active items when a subset filter is active.
  const isFiltered = selectedIndices.length < overview.pieces.length
  const causes = isFiltered
    ? overview.causes.filter((c) => c.pieces.some((p) => selectedSet.has(p)))
    : overview.causes

  let activeItems: ActiveItem[]
  if (isFiltered) {
    // Source from per-piece active_items so plans outside the global top-40 cap still surface when filtered.
    const seen = new Set<string>()
    const collected: ActiveItem[] = []
    for (const fig of figures) {
      for (const item of fig.piece.active_items) {
        if (!seen.has(item.id)) {
          seen.add(item.id)
          collected.push(item)
        }
      }
    }
    collected.sort(
      (a, b) =>
        a.priority - b.priority ||
        b.updated_at.localeCompare(a.updated_at) ||
        a.id.localeCompare(b.id),
    )
    activeItems = collected
  } else {
    activeItems = overview.active_items
  }

  const activeTotalCount = isFiltered
    ? counts.active
    : counts.active + overview.outside.counts.active
  done = Math.min(done, total)

  return {
    pieces: figures,
    measured,
    writing,
    done,
    total,
    pct: floorPct(done, total),
    underOnePct: isUnderOnePct(done, total),
    counts,
    finishedInPeriod,
    finishedPrevPeriod,
    addedNewInPeriod,
    addedLaterInPeriod,
    addedTotalInPeriod: addedNewInPeriod + addedLaterInPeriod,
    undatedChecklistSteps,
    datedTotal,
    singleImportDayMs,
    closedInPeriod,
    outsideOpen,
    outsideFinished: outsideRange.finished,
    outsideAdded: outsideRange.addedNew + outsideRange.addedLater,
    causes,
    activeItems,
    activeTotalCount,
    activePlans,
    isFirstDay,
    allDone: total > 0 && done === total,
  }
}

function countOverlap(item: SharedItem, selectedSet: ReadonlySet<number>): number {
  let n = 0
  for (const p of item.pieces) {
    if (selectedSet.has(p)) n++
  }
  return n
}

/** Build cumulative daily series over the last `windowDays` days (e.g. 84 = 12 weeks) for a single piece. */
export function buildPieceDailySeries(
  series: ProgressSeries,
  dayStarts: readonly number[],
  windowDays = 84,
): DailyPoint[] {
  const dayCount = Math.max(0, dayStarts.length - 1)
  if (dayCount === 0) return []
  const startDay = Math.max(0, dayCount - windowDays)
  const dayMap = new Map<number, { added: number; finished: number }>()
  for (const d of series.days) {
    dayMap.set(d.day, { added: d.added, finished: d.finished })
  }

  let runningTotal = series.before.added
  let runningDone = series.before.finished
  for (let d = 0; d < startDay; d++) {
    const entry = dayMap.get(d)
    if (entry) {
      runningTotal += entry.added
      runningDone += entry.finished
    }
  }

  const points: DailyPoint[] = []
  for (let d = startDay; d < dayCount; d++) {
    const entry = dayMap.get(d)
    if (entry) {
      runningTotal += entry.added
      runningDone += entry.finished
    }
    points.push({
      index: d - startDay,
      dayMs: dayStarts[d],
      total: runningTotal,
      done: runningDone,
    })
  }
  return points
}

/** Build combined cumulative daily series across selected pieces, subtracting shared duplicates. */
export function buildCombinedDailySeries(
  overview: ProgressOverview,
  selectedIndices: readonly number[],
  dayStarts: readonly number[],
  windowDays = 84,
): DailyPoint[] {
  const dayCount = Math.max(0, dayStarts.length - 1)
  if (dayCount === 0) return []
  const selectedSet = new Set(selectedIndices)
  const startDay = Math.max(0, dayCount - windowDays)

  let runningTotal = 0
  let runningDone = 0
  const addedByDay = new Map<number, number>()
  const finishedByDay = new Map<number, number>()

  for (const idx of selectedIndices) {
    const piece = overview.pieces[idx]
    if (!piece) continue
    runningTotal += piece.series.before.added
    runningDone += piece.series.before.finished
    for (const d of piece.series.days) {
      addedByDay.set(d.day, (addedByDay.get(d.day) ?? 0) + d.added)
      finishedByDay.set(d.day, (finishedByDay.get(d.day) ?? 0) + d.finished)
    }
  }

  for (const item of overview.shared) {
    const overlap = countOverlap(item, selectedSet)
    if (overlap < 2) continue
    const extra = overlap - 1
    if (item.added_day === null) {
      runningTotal = Math.max(0, runningTotal - extra)
    } else {
      addedByDay.set(item.added_day, (addedByDay.get(item.added_day) ?? 0) - extra)
    }
    if (item.state === 'done') {
      if (item.finished_day === null) {
        runningDone = Math.max(0, runningDone - extra)
      } else {
        finishedByDay.set(item.finished_day, (finishedByDay.get(item.finished_day) ?? 0) - extra)
      }
    }
  }

  for (let d = 0; d < startDay; d++) {
    runningTotal += addedByDay.get(d) ?? 0
    runningDone += finishedByDay.get(d) ?? 0
  }

  const points: DailyPoint[] = []
  for (let d = startDay; d < dayCount; d++) {
    runningTotal = Math.max(0, runningTotal + (addedByDay.get(d) ?? 0))
    runningDone = Math.max(0, runningDone + (finishedByDay.get(d) ?? 0))
    points.push({
      index: d - startDay,
      dayMs: dayStarts[d],
      total: runningTotal,
      done: runningDone,
    })
  }
  return points
}

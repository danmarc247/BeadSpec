import type {
  ActiveItem,
  ClosedPlan,
  DueItem,
  ItemState,
  ProgressOverview,
  ProgressPiece,
  ProgressSeries,
  SharedItem,
  StateCounts,
  StuckCause,
} from '../../bindings'
import { localDay } from '../format/date'
import { DAY_MS } from '../format/duration'
import { clockHour, isInRange, PERIODS, slotsUntil, type ProgressWindow, type SlotRange } from './time'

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

/** The state at one moment. */
export interface TrendPoint {
  at: number
  total: number
  done: number
}

/** How fast work was finished in the period. */
export interface Pace {
  /** Hours by the clock in which at least one item was finished. */
  activeHours: number
  /** Null for the last hour, in which "per hour" says nothing. */
  perActiveHour: number | null
  /** Median minutes from start to close. Null with fewer than three known times. */
  medianMinutes: number | null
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
  /** A time on the day on which over half of all dated items were created, if there is one. */
  importedOn: number | null
  pace: Pace
  closedInPeriod: ClosedPlan[]
  outsideOpen: number
  outsideFinished: number
  outsideAdded: number
  causes: StuckCause[]
  /** Overdue or due soon, the longest overdue first. */
  due: DueItem[]
  activeItems: ActiveItem[]
  /** True count of currently active items in scope (not truncated at the 40-item global display cap). */
  activeTotalCount: number
  activePlans: PieceFigures[]
  /** Everything was created in the last 24 hours, and nothing is finished. */
  isJustPlanned: boolean
  allDone: boolean
}

/** Fewer known durations than this give no median. */
const MIN_DURATIONS = 3
/** Items on one day that count as an import, at least. */
const MIN_IMPORT = 6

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

/** What was finished and added in some slots. */
export function sumSeriesRange(
  series: ProgressSeries,
  range: SlotRange,
): { finished: number; addedNew: number; addedLater: number } {
  let finished = 0
  let addedNew = 0
  let addedLater = 0
  for (const entry of series.slots) {
    if (isInRange(entry.slot, range)) {
      finished += entry.finished
      addedLater += entry.added_later
      addedNew += Math.max(0, entry.added - entry.added_later)
    }
  }
  return { finished, addedNew, addedLater }
}

export function computePieceFigures(
  piece: ProgressPiece,
  pieceIndex: number,
  window: ProgressWindow,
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

  const range = sumSeriesRange(piece.series, window.current)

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
  window: ProgressWindow,
): OverviewSummary {
  const selectedSet = new Set(selectedIndices)
  const figures = selectedIndices
    .filter((idx) => idx >= 0 && idx < overview.pieces.length)
    .map((idx) => computePieceFigures(overview.pieces[idx], idx, window))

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
    finishedPrevPeriod += sumSeriesRange(fig.piece.series, window.previous).finished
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
    if (item.finished_slot !== null) {
      if (isInRange(item.finished_slot, window.current)) {
        finishedInPeriod = Math.max(0, finishedInPeriod - extra)
      } else if (isInRange(item.finished_slot, window.previous)) {
        finishedPrevPeriod = Math.max(0, finishedPrevPeriod - extra)
      }
    }
    if (item.added_slot !== null && isInRange(item.added_slot, window.current)) {
      if (item.added_later) {
        addedLaterInPeriod = Math.max(0, addedLaterInPeriod - extra)
      } else {
        addedNewInPeriod = Math.max(0, addedNewInPeriod - extra)
      }
    }
  }

  // When items were created: for the note about an import, and for a project that just began.
  const createdBySlot = new Map<number, number>()
  let datedTotal = 0
  let hasBeforeHistory = false
  for (const fig of measured) {
    const { before, slots } = fig.piece.series
    if (before.added > 0) hasBeforeHistory = true
    datedTotal += before.added
    for (const { slot, added } of slots) {
      if (added === 0) continue
      createdBySlot.set(slot, (createdBySlot.get(slot) ?? 0) + added)
      datedTotal += added
    }
  }
  for (const item of overview.shared) {
    const extra = countOverlap(item, selectedSet) - 1
    if (extra < 1) continue
    datedTotal = Math.max(0, datedTotal - extra)
    if (item.added_slot !== null) {
      createdBySlot.set(item.added_slot, Math.max(0, (createdBySlot.get(item.added_slot) ?? 0) - extra))
    }
  }

  const importedOn = datedTotal >= MIN_IMPORT ? busiestDay(createdBySlot, window.slotStarts, datedTotal / 2) : null
  const isJustPlanned =
    datedTotal > 0 &&
    !hasBeforeHistory &&
    Math.min(...createdBySlot.keys()) >= slotsUntil(window.slotStarts, window.now - DAY_MS) &&
    counts.done === 0 &&
    finishedInPeriod === 0

  // Closed plans within the selected period.
  // They carry a local date without a time, so the whole first day counts.
  const firstDay = localDay(new Date(window.now - PERIODS[window.period].ms))
  const closedInPeriod = overview.closed_plans.filter((plan) => plan.closed_on !== null && plan.closed_on >= firstDay)

  // Outside-plan figures.
  const outsideOpen =
    overview.outside.counts.active +
    overview.outside.counts.ready +
    overview.outside.counts.waiting +
    overview.outside.counts.stuck +
    overview.outside.counts.postponed
  const outsideRange = sumSeriesRange(overview.outside, window.current)

  // Filter causes and active items when a subset filter is active.
  const isFiltered = selectedIndices.length < overview.pieces.length
  const causes = isFiltered
    ? overview.causes.filter((c) => c.pieces.some((p) => selectedSet.has(p)))
    : overview.causes
  const due = isFiltered ? overview.due.filter(item => item.pieces.some(p => selectedSet.has(p))) : overview.due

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
    importedOn,
    pace: computePace(overview, measured, selectedSet, finishedInPeriod, window),
    closedInPeriod,
    outsideOpen,
    outsideFinished: outsideRange.finished,
    outsideAdded: outsideRange.addedNew + outsideRange.addedLater,
    causes,
    due,
    activeItems,
    activeTotalCount,
    activePlans,
    isJustPlanned,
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

/** The first moment of the day on which more than `limit` items were created. */
function busiestDay(createdBySlot: ReadonlyMap<number, number>, slotStarts: readonly number[], limit: number): number | null {
  const days = new Map<string, { at: number; count: number }>()
  for (const [slot, count] of createdBySlot) {
    const at = slotStarts[slot]
    const key = new Date(at).toDateString()
    const day = days.get(key) ?? { at, count: 0 }
    days.set(key, { at: Math.min(day.at, at), count: day.count + count })
  }
  return [...days.values()].find(({ count }) => count > limit)?.at ?? null
}

function median(sorted: readonly number[]): number {
  const middle = sorted.length >> 1
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function computePace(
  overview: ProgressOverview,
  measured: readonly PieceFigures[],
  selected: ReadonlySet<number>,
  finished: number,
  { slotStarts, current, period }: ProgressWindow,
): Pace {
  const hours = new Set<number>()
  const took: number[] = []
  for (const { piece } of measured) {
    for (const entry of piece.series.slots) {
      if (entry.finished === 0 || !isInRange(entry.slot, current)) continue
      hours.add(clockHour(slotStarts[entry.slot]))
      for (const minutes of entry.took_minutes) took.push(minutes)
    }
  }
  // An item in several plans is in the list once for each of them.
  const extras = new Map<number, number>()
  for (const item of overview.shared) {
    const extra = countOverlap(item, selected) - 1
    if (extra < 1 || item.took_minutes === null || item.finished_slot === null || !isInRange(item.finished_slot, current)) continue
    extras.set(item.took_minutes, (extras.get(item.took_minutes) ?? 0) + extra)
  }
  const known = took.filter(minutes => {
    const extra = extras.get(minutes) ?? 0
    if (extra > 0) extras.set(minutes, extra - 1)
    return extra === 0
  }).sort((a, b) => a - b)
  return {
    activeHours: hours.size,
    perActiveHour: period === '1h' || hours.size === 0 ? null : finished / hours.size,
    medianMinutes: known.length < MIN_DURATIONS ? null : median(known),
  }
}

/** The state at the end of each slot of the period and of the one before it. */
function cumulate(
  total: number,
  done: number,
  added: ReadonlyMap<number, number>,
  finished: ReadonlyMap<number, number>,
  { slotStarts, now, period }: ProgressWindow,
): TrendPoint[] {
  if (slotStarts.length < 2) return []
  const { ms, slotMs } = PERIODS[period]
  const count = (2 * ms) / slotMs
  const points: TrendPoint[] = []
  let slot = 0
  for (let i = 0; i <= count; i++) {
    const at = now - (count - i) * slotMs
    // Later than the last boundary nothing is known, so nothing is added either.
    for (const end = slotsUntil(slotStarts, at); slot < end; slot++) {
      total = Math.max(0, total + (added.get(slot) ?? 0))
      done = Math.max(0, done + (finished.get(slot) ?? 0))
    }
    points.push({ at, total, done })
  }
  return points
}

/** The trend of one piece. */
export function buildPieceTrend({ before, slots }: ProgressSeries, window: ProgressWindow): TrendPoint[] {
  return cumulate(
    before.added, before.finished,
    new Map(slots.map(entry => [entry.slot, entry.added])),
    new Map(slots.map(entry => [entry.slot, entry.finished])),
    window,
  )
}

/** The trend of the selected pieces together, in which an item in several of them counts once. */
export function buildCombinedTrend(
  overview: ProgressOverview,
  selectedIndices: readonly number[],
  window: ProgressWindow,
): TrendPoint[] {
  const selected = new Set(selectedIndices)
  const added = new Map<number, number>()
  const finished = new Map<number, number>()
  const count = (map: Map<number, number>, slot: number, by: number) => map.set(slot, (map.get(slot) ?? 0) + by)
  let total = 0
  let done = 0

  for (const idx of selectedIndices) {
    const piece = overview.pieces[idx]
    if (!piece) continue
    total += piece.series.before.added
    done += piece.series.before.finished
    for (const entry of piece.series.slots) {
      count(added, entry.slot, entry.added)
      count(finished, entry.slot, entry.finished)
    }
  }
  for (const item of overview.shared) {
    const extra = countOverlap(item, selected) - 1
    if (extra < 1) continue
    if (item.added_slot === null) total = Math.max(0, total - extra)
    else count(added, item.added_slot, -extra)
    if (item.state !== 'done') continue
    if (item.finished_slot === null) done = Math.max(0, done - extra)
    else count(finished, item.finished_slot, -extra)
  }
  return cumulate(total, done, added, finished, window)
}

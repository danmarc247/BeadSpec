import type { ProgressOverview } from '../../bindings'
import { DAY_MS, type OverviewSummary } from './measures'

export interface WeeklyPace {
  /** 0 = most recent full week, 1 = week before, etc. */
  weekIndex: number
  finished: number
  addedLater: number
  net: number
}

export type ForecastNoneReason = 'done' | 'filtered' | 'partial' | 'history' | 'growing'

export type ForecastResult =
  | {
      kind: 'range'
      weeks: WeeklyPace[]
      fullWeeks: number
      fastPerWeek: number
      slowPerWeek: number
      loWeeks: number
      hiWeeks: number
      fromDate: Date
      toDate: Date
      fromLabel: string
      toLabel: string
    }
  | {
      kind: 'none'
      reason: ForecastNoneReason
      weeks: WeeklyPace[]
      fullWeeks: number
      message: string
    }

const MAX_FORECAST_WEEKS = 12
const MIN_FULL_WEEKS = 8
const MIN_FINISHED_IN_WINDOW = 10
const MAX_HORIZON_WEEKS = 52

export function formatRoughMonth(date: Date): string {
  const day = date.getDate()
  const part = day <= 10 ? 'early' : day <= 20 ? 'mid' : 'late'
  const month = date.toLocaleDateString('en-GB', { month: 'long' })
  return `${part} ${month}`
}

/**
 * Compute completion forecast range using rolling 4-week windows of net progress
 * `(finished - added_later) / 4` over the last up to 12 full weeks.
 *
 * Rules from DESIGN.md section 3.7:
 * - No forecast when filtered, partial source error, nothing left, < 8 full weeks,
 *   < 10 items finished in those weeks, worst pace <= 0, or worst case > 52 weeks.
 */
export function computeForecast(
  overview: ProgressOverview,
  summary: OverviewSummary,
  dayStarts: readonly number[],
  options: { isFiltered: boolean; now?: Date },
): ForecastResult {
  const now = options.now ?? new Date(dayStarts[dayStarts.length - 1] ?? Date.now())
  const left = Math.max(0, summary.total - summary.done)

  if (overview.items_error || overview.plans_error) {
    return {
      kind: 'none',
      reason: 'partial',
      weeks: [],
      fullWeeks: 0,
      message: 'No estimate while one source failed to load.',
    }
  }
  if (options.isFiltered) {
    return {
      kind: 'none',
      reason: 'filtered',
      weeks: [],
      fullWeeks: 0,
      message: 'Clear filters to see the overall estimate.',
    }
  }
  if (left === 0 && summary.total > 0) {
    return {
      kind: 'none',
      reason: 'done',
      weeks: [],
      fullWeeks: 0,
      message: 'Nothing left to estimate.',
    }
  }

  const dayCount = Math.max(0, dayStarts.length - 1)
  // Determine oldest item creation age in days across measured pieces with tracked items.
  let oldestDays = 0
  const todayEndMs = dayStarts[dayCount] ?? now.getTime()
  for (const fig of summary.measured) {
    if (fig.totalItems === 0) continue
    if (fig.piece.first_day !== null) {
      const ageDays = Math.floor((todayEndMs - fig.piece.first_day) / DAY_MS)
      if (ageDays > oldestDays) oldestDays = ageDays
    }
  }

  const fullWeeks = Math.min(MAX_FORECAST_WEEKS, Math.floor(oldestDays / 7))
  if (fullWeeks < MIN_FULL_WEEKS) {
    return {
      kind: 'none',
      reason: 'history',
      weeks: [],
      fullWeeks,
      message: 'No estimate: it needs 8 weeks of history.',
    }
  }

  // Bucket finished and added_later into the last `fullWeeks` full 7-day periods.
  const weeks: WeeklyPace[] = Array.from({ length: fullWeeks }, (_, w) => ({
    weekIndex: w,
    finished: 0,
    addedLater: 0,
    net: 0,
  }))

  for (const fig of summary.measured) {
    if (fig.totalItems === 0) continue
    for (const d of fig.piece.series.days) {
      const daysAgo = dayCount - 1 - d.day
      if (daysAgo < 0) continue
      const w = Math.floor(daysAgo / 7)
      if (w >= 0 && w < fullWeeks) {
        weeks[w].finished += d.finished
        weeks[w].addedLater += d.added_later
      }
    }
  }

  // Subtract shared item duplicates from weekly buckets.
  for (const item of overview.shared) {
    if (item.pieces.length < 2) continue
    const extra = item.pieces.length - 1
    if (item.finished_day !== null) {
      const w = Math.floor((dayCount - 1 - item.finished_day) / 7)
      if (w >= 0 && w < fullWeeks) {
        weeks[w].finished = Math.max(0, weeks[w].finished - extra)
      }
    }
    if (item.added_day !== null && item.added_later) {
      const w = Math.floor((dayCount - 1 - item.added_day) / 7)
      if (w >= 0 && w < fullWeeks) {
        weeks[w].addedLater = Math.max(0, weeks[w].addedLater - extra)
      }
    }
  }

  let finishedInWindow = 0
  for (const w of weeks) {
    w.net = w.finished - w.addedLater
    finishedInWindow += w.finished
  }

  if (finishedInWindow < MIN_FINISHED_IN_WINDOW) {
    return {
      kind: 'none',
      reason: 'history',
      weeks,
      fullWeeks,
      message: 'No estimate: not enough finished items in the last 8 weeks yet.',
    }
  }

  const rollingNets: number[] = []
  for (let i = 0; i + 4 <= fullWeeks; i++) {
    let netSum = 0
    for (let j = i; j < i + 4; j++) {
      netSum += weeks[j].net
    }
    rollingNets.push(netSum / 4)
  }

  const fastPerWeek = Math.max(...rollingNets)
  const slowPerWeek = Math.min(...rollingNets)

  if (slowPerWeek <= 0 || fastPerWeek <= 0) {
    return {
      kind: 'none',
      reason: 'growing',
      weeks,
      fullWeeks,
      message: 'New work arrives about as fast as work is finished.',
    }
  }

  const loWeeks = Math.ceil(left / fastPerWeek)
  const hiWeeks = Math.ceil(left / slowPerWeek)

  if (hiWeeks > MAX_HORIZON_WEEKS) {
    return {
      kind: 'none',
      reason: 'growing',
      weeks,
      fullWeeks,
      message: 'At recent pace, the remaining work stretches past a year.',
    }
  }

  const fromDate = new Date(now.getTime() + loWeeks * 7 * DAY_MS)
  const toDate = new Date(now.getTime() + hiWeeks * 7 * DAY_MS)

  return {
    kind: 'range',
    weeks,
    fullWeeks,
    fastPerWeek,
    slowPerWeek,
    loWeeks,
    hiWeeks,
    fromDate,
    toDate,
    fromLabel: formatRoughMonth(fromDate),
    toLabel: formatRoughMonth(toDate),
  }
}

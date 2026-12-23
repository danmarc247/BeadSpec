import type { ProgressOverview } from '../../bindings'
import { DAY_MS, HOUR_MS } from '../format/duration'
import type { OverviewSummary } from './measures'
import { clockHour, FORECAST_DAYS, isInRange, MIN_ACTIVE_HOURS, MIN_FINISHED, slotsUntil, type ProgressWindow } from './time'
import { plural } from './words'

/** One hour by the clock in which at least one item was finished. */
export interface ActiveHour {
  /** Start of the hour. */
  at: number
  finished: number
  /** Work added to plans under way, in this hour or since the active hour before it. */
  addedLater: number
  net: number
}

export type ForecastNoneReason = 'done' | 'filtered' | 'partial' | 'history' | 'growing' | 'far'

export type ForecastResult =
  | {
      kind: 'range'
      /** The active hours behind the estimate, oldest first. */
      hours: ActiveHour[]
      /** Active hours of work left at the faster and at the slower pace. */
      low: number
      high: number
      message: string
    }
  | {
      kind: 'none'
      reason: ForecastNoneReason
      hours: ActiveHour[]
      message: string
    }

/** Beyond this, the recent pace says too little. */
const MAX_HOURS_LEFT = 200

/** Rounds away from each other, and coarser for larger numbers, so that they do not look exact. */
function roundRange(fast: number, slow: number): { low: number; high: number } {
  const step = slow > 100 ? 10 : slow > 20 ? 5 : 1
  const high = Math.max(1, Math.ceil(slow / step) * step)
  return { low: Math.min(high, Math.max(1, Math.floor(fast / step) * step)), high }
}

function activeHours(overview: ProgressOverview, summary: OverviewSummary, { slotStarts, now }: ProgressWindow): ActiveHour[] {
  const range = {
    // Only whole clock hours, so that the first one is not cut off.
    start: slotsUntil(slotStarts, clockHour(now - FORECAST_DAYS * DAY_MS) + HOUR_MS),
    end: slotStarts.length - 1,
  }
  const byHour = new Map<number, { finished: number; addedLater: number }>()
  const count = (slot: number | null, finished: number, addedLater: number) => {
    if (slot === null || !isInRange(slot, range)) return
    const at = clockHour(slotStarts[slot])
    const hour = byHour.get(at) ?? { finished: 0, addedLater: 0 }
    byHour.set(at, { finished: hour.finished + finished, addedLater: hour.addedLater + addedLater })
  }
  for (const { piece } of summary.measured) {
    for (const { slot, finished, added_later } of piece.series.slots) count(slot, finished, added_later)
  }
  const measured = new Set(summary.measured.map(({ pieceIndex }) => pieceIndex))
  for (const item of overview.shared) {
    const extra = item.pieces.filter(piece => measured.has(piece)).length - 1
    if (extra < 1) continue
    count(item.finished_slot, -extra, 0)
    if (item.added_later) count(item.added_slot, 0, -extra)
  }

  const hours: ActiveHour[] = []
  let carried = 0
  for (const [at, { finished, addedLater }] of [...byHour].sort(([a], [b]) => a - b)) {
    carried += addedLater
    if (finished <= 0) continue
    hours.push({ at, finished, addedLater: carried, net: finished - carried })
    carried = 0
  }
  // Added after the last active hour: it is there all the same.
  const last = hours[hours.length - 1]
  if (last && carried > 0) hours[hours.length - 1] = { ...last, addedLater: last.addedLater + carried, net: last.net - carried }
  return hours
}

/**
 * How many active hours the rest may take: what is left, divided by the fastest and by the
 * slowest net progress per hour (finished minus added later) over stretches of a third of the
 * active hours of the last 7 days. It never names a date, because nothing says when the next
 * active hour will be.
 */
export function computeForecast(
  overview: ProgressOverview,
  summary: OverviewSummary,
  window: ProgressWindow,
  { isFiltered }: { isFiltered: boolean },
): ForecastResult {
  const none = (reason: ForecastNoneReason, message: string, hours: ActiveHour[] = []): ForecastResult =>
    ({ kind: 'none', reason, message, hours })

  const left = Math.max(0, summary.total - summary.done)
  if (overview.items_error || overview.plans_error) return none('partial', 'One source failed to load.')
  if (isFiltered) return none('filtered', 'Clear filters to see the overall estimate.')
  if (left === 0 && summary.total > 0) return none('done', 'Nothing left to estimate.')

  const hours = activeHours(overview, summary, window)
  const finished = hours.reduce((sum, hour) => sum + hour.finished, 0)
  if (finished < MIN_FINISHED || hours.length < MIN_ACTIVE_HOURS) {
    return none(
      'history',
      `The last ${FORECAST_DAYS} days have ${plural(finished, 'finished item')} in ${plural(hours.length, 'active hour')}. An estimate needs at least ${MIN_FINISHED} in ${MIN_ACTIVE_HOURS}.`,
      hours,
    )
  }

  const length = Math.max(2, Math.ceil(hours.length / 3))
  let net = hours.slice(0, length).reduce((sum, hour) => sum + hour.net, 0)
  let fastest = net
  let slowest = net
  for (let i = length; i < hours.length; i++) {
    net += hours[i].net - hours[i - length].net
    fastest = Math.max(fastest, net)
    slowest = Math.min(slowest, net)
  }
  if (slowest <= 0) {
    return none('growing', `For part of the last ${FORECAST_DAYS} days, new work arrived at least as fast as work was finished.`, hours)
  }
  const slow = (left * length) / slowest
  if (slow > MAX_HOURS_LEFT) {
    return none('far', `At the slowest recent pace, the rest takes more than ${MAX_HOURS_LEFT} active hours.`, hours)
  }
  const { low, high } = roundRange((left * length) / fastest, slow)
  return {
    kind: 'range', hours, low, high,
    message: low === high
      ? `About ${high} active ${high === 1 ? 'hour' : 'hours'} of work left`
      : `About ${low} to ${high} active hours of work left`,
  }
}

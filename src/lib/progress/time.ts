/**
 * The time scale of the Progress view: periods that end now, the slots they are divided into,
 * and the boundaries that the backend sorts all timestamps into.
 */
import { QUIET_MINUTES } from '../../bindings'
import { DAY_MS, formatDuration, HOUR_MS, MINUTE_MS } from '../format/duration'

export type ProgressPeriod = '1h' | '6h' | '24h' | '7d' | '30d'

interface PeriodSpec {
  ms: number
  slotMs: number
  label: string
  /** After "last" and "the": "last hour", "the 6 hours before". */
  span: string
  /** The period together with the one before it, which is what the charts show. */
  both: string
}

export const PERIODS: Record<ProgressPeriod, PeriodSpec> = {
  '1h': { ms: HOUR_MS, slotMs: 5 * MINUTE_MS, label: '1 hour', span: 'hour', both: '2 hours' },
  '6h': { ms: 6 * HOUR_MS, slotMs: 15 * MINUTE_MS, label: '6 hours', span: '6 hours', both: '12 hours' },
  '24h': { ms: DAY_MS, slotMs: HOUR_MS, label: '24 hours', span: '24 hours', both: '48 hours' },
  '7d': { ms: 7 * DAY_MS, slotMs: 6 * HOUR_MS, label: '7 days', span: '7 days', both: '14 days' },
  '30d': { ms: 30 * DAY_MS, slotMs: DAY_MS, label: '30 days', span: '30 days', both: '60 days' },
}

export const PERIOD_IDS = Object.keys(PERIODS) as ProgressPeriod[]
export const DEFAULT_PERIOD: ProgressPeriod = '24h'
/** The estimate looks at this many days, and needs this much finished work in them. */
export const FORECAST_DAYS = 7
export const MIN_FINISHED = 10
export const MIN_ACTIVE_HOURS = 4
/** Clock hours are known this far back. */
const CLOCK_HOURS_MS = 30 * DAY_MS

/** Earlier versions stored the period as a number of days: 7, 30 or 90. */
export function readPeriod(stored: unknown): ProgressPeriod {
  if (stored === 7) return '7d'
  if (stored === 30 || stored === 90) return '30d'
  return PERIOD_IDS.find(id => id === stored) ?? DEFAULT_PERIOD
}

/** The start of the hour by the local clock. Works on the time itself, because in the night when
 * the clock goes back, an hour exists twice and `setMinutes` would always pick the first. */
export function clockHour(ms: number): number {
  const date = new Date(ms)
  return ms - date.getMinutes() * MINUTE_MS - date.getSeconds() * 1000 - date.getMilliseconds()
}

/**
 * Sorted boundaries, the last of which is `now`. They contain the slots of every period and
 * of the one before it, so that another period needs no new request, plus clock hours for the
 * pace and midnights for dates.
 */
export function buildSlotStarts(now: number): number[] {
  const starts = new Set<number>([now])
  for (const { ms, slotMs } of Object.values(PERIODS)) {
    for (let back = slotMs; back <= 2 * ms; back += slotMs) starts.add(now - back)
  }
  for (let hour = clockHour(now); hour >= now - CLOCK_HOURS_MS; hour = clockHour(hour - 1)) starts.add(hour)
  const today = new Date(now)
  for (let back = 0; back < 60; back++) {
    starts.add(new Date(today.getFullYear(), today.getMonth(), today.getDate() - back).getTime())
  }
  return [...starts].sort((a, b) => a - b)
}

/** Slots from `start` up to, but without, `end`. */
export interface SlotRange {
  start: number
  end: number
}

/** The chosen period at one moment, in terms of the slots that were loaded. */
export interface ProgressWindow {
  slotStarts: readonly number[]
  period: ProgressPeriod
  now: number
  current: SlotRange
  previous: SlotRange
}

/** How many slots end by `at`. Between two boundaries, the closer one counts. */
export function slotsUntil(slotStarts: readonly number[], at: number): number {
  let low = 0
  let high = Math.max(0, slotStarts.length - 1)
  while (low < high) {
    const middle = (low + high) >> 1
    if (slotStarts[middle] < at) low = middle + 1
    else high = middle
  }
  return low > 0 && at - slotStarts[low - 1] < slotStarts[low] - at ? low - 1 : low
}

/**
 * The view stays open while time goes on, so `now` can be later than the last boundary: the
 * period then moves over the loaded slots without a new request. It never lies before the
 * last boundary, which would happen when the clock is set back.
 */
export function progressWindow(slotStarts: readonly number[], period: ProgressPeriod, at: number): ProgressWindow {
  const end = Math.max(0, slotStarts.length - 1)
  const now = Math.max(at, slotStarts[end] ?? at)
  const { ms } = PERIODS[period]
  const start = slotsUntil(slotStarts, now - ms)
  return {
    slotStarts, period, now,
    current: { start, end },
    previous: { start: slotsUntil(slotStarts, now - 2 * ms), end: start },
  }
}

export const isInRange = (slot: number, { start, end }: SlotRange) => slot >= start && slot < end

const two = (value: number) => String(value).padStart(2, '0')
const clock = (date: Date) => `${two(date.getHours())}:${two(date.getMinutes())}`
const weekday = (date: Date) => date.toLocaleDateString('en-GB', { weekday: 'short' })
const dayMonth = (date: Date) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

/** "23 Dec", or "23 Dec, 15:04" with the time. */
export function formatMoment(ms: number, withTime = true): string {
  const date = new Date(ms)
  return withTime ? `${dayMonth(date)}, ${clock(date)}` : dayMonth(date)
}

/** A point of the chart in the table below it. */
export function formatPoint(ms: number, period: ProgressPeriod): string {
  const date = new Date(ms)
  if (period === '30d') return formatMoment(ms)
  return period === '7d' ? `${weekday(date)} ${formatMoment(ms)}` : `${weekday(date)} ${clock(date)}`
}

export interface AxisTick {
  at: number
  label: string
}

/** Labels at full times of the local clock, between the start of the chart and now. */
export function axisTicks({ period, now }: Pick<ProgressWindow, 'period' | 'now'>): AxisTick[] {
  const from = now - 2 * PERIODS[period].ms
  const ticks: AxisTick[] = []
  const add = (at: number, label: (date: Date) => string) => {
    // An hour that the clock skips gives the same time twice.
    if (at >= from && at < now && at > (ticks[ticks.length - 1]?.at ?? -Infinity)) ticks.push({ at, label: label(new Date(at)) })
  }
  if (period === '1h') {
    for (let at = clockHour(from); at < now; at += 30 * MINUTE_MS) add(at, clock)
    return ticks
  }
  const first = new Date(from)
  const midnight = (day: number, hour = 0) =>
    new Date(first.getFullYear(), first.getMonth(), first.getDate() + day, hour).getTime()
  if (period === '7d' || period === '30d') {
    const step = period === '7d' ? 3 : 14
    for (let day = 1; midnight(day) < now; day += step) {
      add(midnight(day), period === '7d' ? date => `${weekday(date)} ${clock(date)}` : dayMonth)
    }
    return ticks
  }
  const step = period === '6h' ? 3 : 12
  for (let day = 0; midnight(day) < now; day++) {
    for (let hour = 0; hour < 24; hour += step) {
      add(midnight(day, hour), date => (date.getHours() < step ? `${weekday(date)} ${clock(date)}` : clock(date)))
    }
  }
  return ticks
}

/** How long an item in progress has had no recorded change, or null while that is normal. */
export function quietFor(minutesWhenLoaded: number, { slotStarts, now }: Pick<ProgressWindow, 'slotStarts' | 'now'>): string | null {
  const ms = minutesWhenLoaded * MINUTE_MS + now - (slotStarts[slotStarts.length - 1] ?? now)
  return ms < QUIET_MINUTES * MINUTE_MS ? null : formatDuration(ms)
}

/** Closed plans carry a date without a time, so short periods name the day. */
export function closedHeading({ period, now }: Pick<ProgressWindow, 'period' | 'now'>): string {
  const { ms, span } = PERIODS[period]
  if (ms > DAY_MS) return `Closed in the last ${span}`
  return new Date(now - ms).getDate() === new Date(now).getDate() ? 'Closed today' : 'Closed since yesterday'
}

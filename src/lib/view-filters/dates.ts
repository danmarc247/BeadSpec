import { formatAbsolute } from '../format/date'
import type { DateValue } from './definition'

const HOUR = 3_600_000
const DAY = 24 * HOUR

const PRESETS = {
  hour: { label: 'Last hour', length: HOUR },
  today: { label: 'Today', length: null },
  '7d': { label: 'Last 7 days', length: 7 * DAY },
  '30d': { label: 'Last 30 days', length: 30 * DAY },
  '90d': { label: 'Last 90 days', length: 90 * DAY },
} as const

export type DatePreset = keyof typeof PRESETS

/** Relative to now, or a range of local days (yyyy-mm-dd) that includes both ends. */
export type DateRange =
  | { preset: DatePreset; from?: undefined; to?: undefined }
  | { preset?: undefined; from?: string; to?: string }

export const presetLabel = (preset: DatePreset) => PRESETS[preset].label

/** Midnight at the start of a local day. The Date constructor would read year 20 as 1920. */
function localDay(year: number, month: number, day: number): Date {
  const date = new Date(2000, 0)
  date.setFullYear(year, month, day)
  return date
}

const dayStart = (date: Date, offset = 0) =>
  localDay(date.getFullYear(), date.getMonth(), date.getDate() + offset).getTime()

function parseDay(day: string): Date | null {
  const match = /^(\d{4})-(\d\d)-(\d\d)$/.exec(day)
  if (!match) return null
  const [year, month, date] = match.slice(1).map(Number)
  const parsed = localDay(year, month - 1, date)
  // Rolls over for days that do not exist, such as February 30.
  return parsed.getMonth() === month - 1 && parsed.getDate() === date ? parsed : null
}

export const isDay = (value: unknown): value is string => typeof value === 'string' && parseDay(value) !== null

/** The ends in the order people read them, whichever field they were typed in. */
function ordered({ from, to }: DateRange): { from?: string; to?: string } {
  return from && to && from > to ? { from: to, to: from } : { from, to }
}

/** Start (included) and end (left out) in milliseconds. */
export function rangeBounds(range: DateRange, now: number): [start: number, end: number] {
  if (range.preset !== undefined) {
    const today = new Date(now)
    const { length } = PRESETS[range.preset]
    return [length === null ? dayStart(today) : now - length, dayStart(today, 1)]
  }
  const { from, to } = ordered(range)
  const first = from === undefined ? null : parseDay(from)
  const last = to === undefined ? null : parseDay(to)
  return [first ? dayStart(first) : -Infinity, last ? dayStart(last, 1) : Infinity]
}

export function rangeText(range: DateRange): string {
  if (range.preset !== undefined) return presetLabel(range.preset)
  const { from, to } = ordered(range)
  const text = (day: string) => formatAbsolute(parseDay(day) ?? '')
  if (from && to) return from === to ? text(from) : `${text(from)} to ${text(to)}`
  return from ? `From ${text(from)}` : to ? `Until ${text(to)}` : ''
}

/**
 * NaN when there is no readable date, which is in no range at all. A date without a time
 * is that day here; Date.parse would take midnight in London, which can be the day before.
 */
export function toTime(value: DateValue): number {
  if (typeof value === 'number') return value
  return value ? parseDay(value)?.getTime() ?? Date.parse(value) : NaN
}

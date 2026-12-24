import { format, formatDistanceToNow, isSameDay, isToday } from 'date-fns'

export type DateInput = Date | string | number

function toValidDate(input: DateInput): Date | null {
  const date = input instanceof Date ? input : new Date(input)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatRelative(ts: DateInput): string {
  const date = toValidDate(ts)
  if (!date) return ''
  return formatDistanceToNow(date, { addSuffix: true })
}

export function formatAbsolute(ts: DateInput, opts: { includeTime?: boolean } = {}): string {
  const date = toValidDate(ts)
  if (!date) return ''
  return format(date, opts.includeTime ? 'MMM d, yyyy h:mm a' : 'MMM d, yyyy')
}

/** The time for today, and the date for other days. */
export function formatDayOrTime(ts: DateInput): string {
  const date = toValidDate(ts)
  if (!date) return ''
  return format(date, isToday(date) ? 'h:mm a' : 'MMM d, yyyy')
}

/** The day of a date in local time, as YYYY-MM-DD. */
export const localDay = (date: Date) => format(date, 'yyyy-MM-dd')

/** A day given as YYYY-MM-DD, which is a local day and not midnight in Greenwich. */
export function formatDay(day: string): string {
  return formatAbsolute(`${day}T00:00`)
}

/** The day or the time until which something is put off. The time is left out at midnight, and the day when it is today. */
export function formatUntil(until: string, now = new Date()): string {
  if (/^\d{4}-\d\d-\d\d$/.test(until)) return formatDay(until)
  const date = toValidDate(until)
  if (!date) return until
  if (date.getHours() === 0 && date.getMinutes() === 0) return formatAbsolute(date)
  return isSameDay(date, now) ? format(date, 'h:mm a') : formatAbsolute(date, { includeTime: true })
}

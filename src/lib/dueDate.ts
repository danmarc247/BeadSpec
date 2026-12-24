import { differenceInCalendarDays, format } from 'date-fns'
import { formatUntil } from './format/date'

const DAY = /^\d{4}-\d\d-\d\d$/

/** Rejects days that do not exist, such as 2027-02-31, which would otherwise become a day in March. */
export function isDay(text: string): boolean {
  if (!DAY.test(text)) return false
  const date = new Date(`${text}T00:00`)
  return !Number.isNaN(date.getTime()) && format(date, 'yyyy-MM-dd') === text
}

/** A stored date, or a day as it was entered, which starts at midnight on this computer. */
export function dateOf(value: string): Date | null {
  const date = new Date(DAY.test(value) ? `${value}T00:00` : value)
  return Number.isNaN(date.getTime()) ? null : date
}

const isWholeDay = (date: Date) => date.getHours() === 0 && date.getMinutes() === 0 && date.getSeconds() === 0

/**
 * When the time for the work is over. Beads stores a day as its first moment, so work that is
 * due on a day is overdue from the next one. Mirrors due_end_ms() in commands/issue_fields.rs.
 */
export function dueEnd(value: string): number | null {
  const date = dateOf(value)
  if (!date) return null
  return isWholeDay(date) ? new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime() : date.getTime()
}

/** Closed work is never overdue. */
export function isOverdue({ status, due_at }: { status: string; due_at: string | null }, now = new Date()): boolean {
  if (!due_at || status === 'closed') return false
  const end = dueEnd(due_at)
  return end !== null && end <= now.getTime()
}

const inDays = (count: number) => (count === 1 ? '1 day' : `${count} days`)

/** "today", "tomorrow", "in 5 days", "3 days overdue". */
export function dueDistance(value: string, now = new Date()): string {
  const date = dateOf(value)
  if (!date) return ''
  const days = differenceInCalendarDays(date, now)
  if ((dueEnd(value) ?? Infinity) <= now.getTime()) return days === 0 ? 'overdue since today' : `${inDays(-days)} overdue`
  if (days === 0) return 'today'
  return days === 1 ? 'tomorrow' : `in ${inDays(days)}`
}

/** For a row of a list: "Today", "Jan 4", and with the year when it is another one. */
export function dueShort(value: string, now = new Date()): string {
  const date = dateOf(value)
  if (!date) return value
  const days = differenceInCalendarDays(date, now)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  return format(date, date.getFullYear() === now.getFullYear() ? 'MMM d' : 'MMM d, yyyy')
}

/** "Jan 4, 2027, in 5 days". */
export const dueLong = (value: string, now = new Date()) => `${formatUntil(value, now)}, ${dueDistance(value, now)}`

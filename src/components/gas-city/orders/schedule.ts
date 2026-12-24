import type { OrderRow } from '../../../bindings'

type Timed = Pick<OrderRow, 'trigger' | 'when' | 'enabled' | 'last_run' | 'due'>

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const UNIT_MS: Record<string, number> = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }
/** Long enough to find a day that comes once in four years. */
const MAX_DAYS = 1_500

interface Cron { minutes: number[]; hours: number[]; days: Set<number>; months: Set<number>; weekdays: Set<number>; anyDay: boolean; anyWeekday: boolean }

/** The values of one cron field, sorted, or null when it is not understood. */
function valuesOf(field: string, min: number, max: number, names: string[] = [], nameOffset = 0): number[] | null {
  const number = (text: string) => {
    const name = names.indexOf(text.toLowerCase())
    if (name >= 0) return name + nameOffset
    return /^\d+$/.test(text) ? Number(text) : NaN
  }
  const found = new Set<number>()
  for (const part of field.split(',')) {
    const [range, stepText, ...rest] = part.split('/')
    const step = stepText === undefined ? 1 : /^\d+$/.test(stepText) ? Number(stepText) : 0
    if (rest.length > 0 || step < 1) return null
    const [from, to, ...more] = range === '*' ? [min, max] : range.split('-').map(number)
    const last = to ?? (stepText === undefined ? from : max)
    if (more.length > 0 || !(from >= min && last <= max && from <= last)) return null
    for (let value = from; value <= last; value += step) found.add(value)
  }
  return [...found].sort((a, b) => a - b)
}

function parseCron(text: string): Cron | null {
  const fields = text.trim().split(/\s+/)
  if (fields.length !== 5) return null
  const minutes = valuesOf(fields[0], 0, 59)
  const hours = valuesOf(fields[1], 0, 23)
  const days = valuesOf(fields[2], 1, 31)
  const months = valuesOf(fields[3], 1, 12, MONTHS, 1)
  const weekdays = valuesOf(fields[4], 0, 7, WEEKDAYS)
  if (!minutes || !hours || !days || !months || !weekdays) return null
  return {
    minutes, hours, days: new Set(days), months: new Set(months), weekdays: new Set(weekdays.map(day => day % 7)),
    anyDay: fields[2] === '*', anyWeekday: fields[4] === '*',
  }
}

function fallsOn({ days, months, weekdays, anyDay, anyWeekday }: Cron, date: Date): boolean {
  if (!months.has(date.getMonth() + 1)) return false
  const onDay = days.has(date.getDate())
  const onWeekday = weekdays.has(date.getDay())
  // As in cron: with both given, one of them is enough.
  return anyDay || anyWeekday ? onDay && onWeekday : onDay || onWeekday
}

function* cronTimes(cron: Cron, now: number): Generator<number> {
  const start = new Date(now)
  for (let offset = 0; offset < MAX_DAYS; offset++) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset)
    if (!fallsOn(cron, day)) continue
    for (const hour of cron.hours) {
      for (const minute of cron.minutes) {
        const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute)
        // An hour that the change to summer time leaves out does not come.
        if (at.getTime() > now && at.getHours() === hour) yield at.getTime()
      }
    }
  }
}

function durationMs(value: string): number | null {
  const parts = [...value.matchAll(/(\d+)([smhd])/g)]
  if (parts.length === 0 || parts.map(([text]) => text).join('') !== value) return null
  return parts.reduce((sum, [, amount, unit]) => sum + Number(amount) * UNIT_MS[unit], 0) || null
}

function* times(order: Timed, now: number): Generator<number> {
  if (!order.enabled || !order.when) return
  if (order.trigger === 'cron') {
    const cron = parseCron(order.when)
    if (cron) yield* cronTimes(cron, now)
  }
  if (order.trigger === 'cooldown') {
    const every = durationMs(order.when)
    if (!every || (!order.last_run && !order.due)) return
    const next = order.due || !order.last_run ? now : Math.max(now, Date.parse(order.last_run) + every)
    for (let at = next; ; at += every) yield at
  }
}

/** When it runs next. Null when that is not on a clock, or not known. */
export function nextRun(order: Timed, now: number): number | null {
  return times(order, now).next().value ?? null
}

/** All runs until then, but not more than `max`. */
export function runsUntil(order: Timed, now: number, until: number, max: number): number[] {
  const found: number[] = []
  for (const at of times(order, now)) {
    if (at > until || found.length >= max) break
    found.push(at)
  }
  return found
}

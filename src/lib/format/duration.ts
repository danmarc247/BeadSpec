export const MINUTE_MS = 60_000
export const HOUR_MS = 60 * MINUTE_MS
/** 24 hours. A day by the calendar can be an hour shorter or longer. */
export const DAY_MS = 24 * HOUR_MS

/** From the largest unit down, each with the length from which it is used. */
const UNITS = [
  { name: 'year', length: 365 * DAY_MS, from: 730 * DAY_MS },
  { name: 'month', length: 30 * DAY_MS, from: 60 * DAY_MS },
  { name: 'day', length: DAY_MS, from: 48 * HOUR_MS },
  { name: 'hour', length: HOUR_MS, from: HOUR_MS },
  { name: 'minute', length: MINUTE_MS, from: MINUTE_MS },
] as const

/**
 * A duration in its largest fitting unit, rounded down: "35 minutes", "5 hours", "2 days".
 * Hours go up to 47, because "1 day" would hide up to a day.
 */
export function formatDuration(ms: number): string {
  const unit = UNITS.find(({ from }) => ms >= from)
  if (!unit) return 'less than a minute'
  const count = Math.floor(ms / unit.length)
  return `${count} ${unit.name}${count === 1 ? '' : 's'}`
}

export const formatMinutes = (minutes: number) => formatDuration(minutes * MINUTE_MS)

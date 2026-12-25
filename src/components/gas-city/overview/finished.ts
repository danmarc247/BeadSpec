import type { BeadLink, CityEventRow } from '../../../bindings'

const HOURS = 12
const HOUR_MS = 3_600_000

export interface FinishedBead {
  bead: BeadLink
  at: string
}

export interface Finished {
  /** Newest first, each bead once. */
  beads: FinishedBead[]
  /** Hours the log covers. Fewer than HOURS in a young city, or when there was a lot to log. */
  hours: number
}

/** What was finished in the last hours, as far back as the events go. */
export function finishedLately(events: readonly CityEventRow[], now: number): Finished {
  const times = events.flatMap(({ at }) => at ? [Date.parse(at)] : [])
  const oldest = times.length > 0 ? Math.min(...times) : now
  const hours = Math.min(HOURS, Math.max(1, Math.ceil((now - oldest) / HOUR_MS)))
  const latest = new Map<string, FinishedBead>()
  for (const { kind, bead, at } of events) {
    if (kind !== 'bead.closed' || !bead || !at || now - Date.parse(at) >= hours * HOUR_MS) continue
    const other = latest.get(bead.id)
    if (!other || Date.parse(other.at) < Date.parse(at)) latest.set(bead.id, { bead, at })
  }
  return { beads: [...latest.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)), hours }
}

export const lastHours = (hours: number) => hours === 1 ? 'in the last hour' : `in the last ${hours} hours`

/** How many were finished in each of the last hours, the present one last. */
export function perHour(beads: readonly FinishedBead[], now: number, hours: number): number[] {
  const counts = new Array<number>(hours).fill(0)
  for (const { at } of beads) {
    const ago = Math.floor((now - Date.parse(at)) / HOUR_MS)
    if (ago >= 0 && ago < hours) counts[hours - 1 - ago]++
  }
  return counts
}

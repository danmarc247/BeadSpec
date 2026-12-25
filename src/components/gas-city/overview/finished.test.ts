import { expect, it } from 'vitest'
import type { CityEventRow } from '../../../bindings'
import { finishedLately, perHour } from './finished'

const NOW = Date.parse('2026-12-24T12:00:00Z')
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()
const event = (minutes: number | null, kind = 'controller.started', id?: string): CityEventRow => ({
  key: `${kind}-${id}-${minutes}`, city: null, at: minutes === null ? null : minutesAgo(minutes), kind, actor: null, subject: id ?? null, detail: null, failure: false,
  bead: id ? { id, title: id, status: 'closed', issue_type: 'task', rig: 'harbor', project_path: null } : null,
})
const closed = (minutes: number | null, id: string) => event(minutes, 'bead.closed', id)
const ids = (events: CityEventRow[]) => finishedLately(events, NOW).beads.map(({ bead }) => bead.id)

it('lists each closed bead once, the newest first, and nothing older than 12 hours', () => {
  expect(ids([closed(200, 'b'), closed(10, 'a'), closed(300, 'a'), event(5, 'bead.created', 'c'), closed(null, 'd'), closed(13 * 60, 'e'), event(3000)])).toEqual(['a', 'b'])
})

it('says how many hours the log covers', () => {
  expect(finishedLately([event(3000)], NOW).hours).toBe(12)
  expect(finishedLately([closed(20, 'a'), event(130)], NOW).hours).toBe(3)
  expect(finishedLately([], NOW)).toEqual({ beads: [], hours: 1 })
})

it('counts them per hour, the present hour last', () => {
  const { beads } = finishedLately([closed(0, 'a'), closed(59, 'b'), closed(61, 'c'), closed(11 * 60 + 5, 'd'), event(3000)], NOW)
  expect(perHour(beads, NOW, 12)).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2])
})

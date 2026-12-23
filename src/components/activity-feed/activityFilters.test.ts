import { describe, expect, it } from 'vitest'
import type { ActivityEvent } from '../../bindings'
import { DEFAULT_STATE, createRowIndex, toggleChoice, withDateRange, withSearch } from '../../lib/view-filters'
import { activityFilters } from './activityFilters'

const NOW = new Date(2026, 10, 5, 14, 0).getTime()
const event = (id: string, minutesAgo: number, source: string, kind: string, extra: Partial<ActivityEvent> = {}): ActivityEvent => ({
  id, ts: new Date(NOW - minutesAgo * 60_000).toISOString(), source, kind, summary: `Issue harbor-${id}: x`, detail: 'null', correlation_id: null, ...extra,
})

// Kinds and sources as in src-tauri/src/db/poller.rs and src-tauri/src/events/activity.rs.
const EVENTS = [
  event('1', 200, 'bd', 'bd.update', { correlation_id: 'harbor-9k2' }),
  event('2', 5, 'bd', 'bd.comment'),
  event('3', 30 * 60, 'gitnexus', 'gitnexus.index_refreshed', { detail: '{"symbols":1204}' }),
  event('4', 20, 'hook', 'hook.post-commit'),
  event('5', 10, 'beads', 'update'),
]
const index = createRowIndex(EVENTS, activityFilters)
const ids = (state = DEFAULT_STATE) => index.filter(state, NOW).map(({ id }) => id)

describe('activity filters', () => {
  it('shows the newest first, whatever the order in which events arrived', () => {
    expect(ids()).toEqual(['2', '5', '4', '1', '3'])
  })

  it('counts both names of the Beads source as one', () => {
    expect(index.options('source', DEFAULT_STATE, NOW)).toEqual([
      { value: 'bd', label: 'Beads', count: 3 },
      { value: 'hook', label: 'Hooks', count: 1 },
      { value: 'gitnexus', label: 'GitNexus', count: 1 },
    ])
    expect(ids(toggleChoice(DEFAULT_STATE, activityFilters, 'source', 'bd'))).toEqual(['2', '5', '1'])
  })

  it('names kinds in plain words and joins the ones that mean the same', () => {
    expect(index.options('kind', DEFAULT_STATE, NOW).map(({ label, count }) => [label, count])).toEqual([
      ['Comment', 1], ['Index refreshed', 1], ['Post commit', 1], ['Update', 2],
    ])
  })

  it('finds an event by its issue or its details', () => {
    expect(ids(withSearch(DEFAULT_STATE, '9K2'))).toEqual(['1'])
    expect(ids(withSearch(DEFAULT_STATE, '1204'))).toEqual(['3'])
  })

  it('searches the words of the rows, and not the "null" of events without details', () => {
    expect(ids(withSearch(DEFAULT_STATE, 'hooks'))).toEqual(['4'])
    expect(ids(withSearch(DEFAULT_STATE, 'post commit'))).toEqual(['4'])
    expect(ids(withSearch(DEFAULT_STATE, 'null'))).toEqual([])
  })

  it('limits the period', () => {
    expect(ids(withDateRange(DEFAULT_STATE, 'when', { preset: 'hour' }))).toEqual(['2', '5', '4'])
    expect(ids(withDateRange(DEFAULT_STATE, 'when', { preset: 'today' }))).toEqual(['2', '5', '4', '1'])
  })
})

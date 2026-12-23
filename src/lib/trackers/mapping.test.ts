import { describe, expect, it } from 'vitest'
import type { OutsideIssue, TrackerBead, TrackerReading } from '../../bindings'
import { buildMapping, countOpen, differencesOf } from './mapping'

const issue = (key: string, patch: Partial<OutsideIssue> = {}): OutsideIssue => ({
  key, title: `Title ${key}`, state: 'open', state_name: 'Todo', priority: 2, assignee: null, labels: [], updated_at: '', url: null, ...patch,
})
const bead = (id: string, key: string | null, patch: Partial<TrackerBead> = {}): TrackerBead => ({
  id, title: `Title ${key}`, status: 'open', priority: 2, task_type: 'task', updated_at: '', changes: [], external_ref: key,
  link: key ? { kind: 'issue', key } : { kind: 'none' }, ...patch,
})
const reading = (issues: OutsideIssue[], capped = false): TrackerReading => ({ issues, capped, pull_requests: [], read_at: '2026-01-01T00:00:00Z', requests: 1 })
const states = (rows: ReturnType<typeof buildMapping>) => Object.fromEntries(rows.map(row => [row.id, row.state]))

describe('buildMapping', () => {
  const beads = [
    bead('b-same', 'HAR-1'), bead('b-title', 'HAR-2', { title: 'Other' }), bead('b-lost', 'HAR-9'), bead('b-none', null),
    bead('b-away', null, { external_ref: 'https://example.com/1', link: { kind: 'elsewhere' } }),
  ]
  const issues = [issue('HAR-1'), issue('HAR-2'), issue('HAR-3')]

  it('shows what is linked, missing on either side, and different', () => {
    expect(states(buildMapping(beads, reading(issues)))).toEqual({
      'bead:b-same': 'same', 'bead:b-title': 'differs', 'bead:b-lost': 'not_found', 'bead:b-away': 'elsewhere',
      'issue:HAR-3': 'only_tracker', 'bead:b-none': 'only_project',
    })
  })

  it('knows the links before anything was read, and does not call them missing', () => {
    expect(states(buildMapping(beads, null))).toMatchObject({ 'bead:b-same': 'not_compared', 'bead:b-lost': 'not_compared' })
  })

  it('does not call an issue missing when only a part was read', () => {
    expect(states(buildMapping(beads, reading(issues, true)))['bead:b-lost']).toBe('not_compared')
  })

  it('does not look for a pull request among the issues', () => {
    const rows = buildMapping([bead('b-1', '#7')], { ...reading([issue('#1')]), pull_requests: ['#7'] })
    expect(states(rows)['bead:b-1']).toBe('elsewhere')
  })

  it('names the other beads of the same issue', () => {
    const rows = buildMapping([bead('b-1', 'HAR-1'), bead('b-2', 'HAR-1')], reading(issues))
    expect(rows.filter(row => row.key === 'HAR-1').map(row => row.sharedWith)).toEqual([['b-2'], ['b-1']])
  })

  it('counts work until both sides are closed', () => {
    const closed = { status: 'closed' }
    const rows = buildMapping(
      [bead('b-1', 'HAR-1', closed), bead('b-2', 'HAR-2', closed), bead('b-3', null, closed)],
      reading([issue('HAR-1', { state: 'closed' }), issue('HAR-2'), issue('HAR-3', { state: 'closed' })]),
    )
    expect(countOpen(rows)).toMatchObject({ linked: 1, differs: 1, only_tracker: 0, only_project: 0 })
  })

  it('pairs thousands of issues without comparing each with each', () => {
    const count = 10_000
    const many = Array.from({ length: count }, (_, i) => issue(`HAR-${i}`))
    const start = performance.now()
    const rows = buildMapping(many.map((entry, i) => bead(`b-${i}`, entry.key)), reading(many))
    expect(rows).toHaveLength(count)
    expect(performance.now() - start).toBeLessThan(1000)
  })
})

describe('differencesOf', () => {
  const fields = (outside: Partial<OutsideIssue>, inside: Partial<TrackerBead>) =>
    differencesOf(issue('HAR-1', outside), bead('b', 'HAR-1', inside)).map(difference => difference.field)

  it('compares the state only as far as both sides know it', () => {
    expect(fields({ state: 'closed', state_name: 'Done' }, {})).toEqual(['state'])
    expect(fields({}, { status: 'closed' })).toEqual(['state'])
    expect(fields({ state: 'in_progress' }, {})).toEqual(['state'])
    expect(fields({}, { status: 'in_progress' })).toEqual(['state'])
    expect(fields({ state: 'in_progress' }, { status: 'blocked' })).toEqual([])
    // GitHub has no state for work that has started.
    expect(fields({ state_name: 'open' }, { status: 'in_progress' })).toEqual([])
  })

  it('compares the priority only if the tracker has one', () => {
    expect(fields({ priority: 1 }, {})).toEqual(['priority'])
    expect(fields({ priority: null }, {})).toEqual([])
  })

  it('does not blame a title that the backend shortened', () => {
    expect(fields({ title: 'x'.repeat(500) }, { title: 'x'.repeat(600) })).toEqual([])
  })
})

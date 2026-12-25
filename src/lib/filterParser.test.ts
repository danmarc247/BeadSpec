import { describe, it, expect } from 'vitest'
import {
  groupTasks,
  serializeGroupConfig,
  deserializeGroupConfig,
  applyFilters,
  countsExcludingDim,
  filterAndCountCoreFacets,
  DUE_FILTER,
  type ActiveFilters,
  type GroupConfig,
} from './filterParser'
import type { Task } from '../bindings'

function makeTask(overrides: Partial<Task> & { id: string; title: string; status: string; priority: number }): Task {
  return {
    labels: [],
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
    description: null,
    ...overrides,
  } as unknown as Task
}

const OPEN_TASK = makeTask({ id: 't1', title: 'Open task', status: 'open', priority: 1 })
const CLOSED_TASK = makeTask({ id: 't2', title: 'Closed task', status: 'closed', priority: 2 })
const IN_PROGRESS_TASK = makeTask({ id: 't3', title: 'In progress', status: 'in_progress', priority: 3 })
const BLOCKED_TASK = makeTask({ id: 't4', title: 'Blocked', status: 'blocked', priority: 4 })

describe('groupTasks — null config (flat pass-through)', () => {
  it('returns a single __all__ section with all tasks', () => {
    const tasks = [OPEN_TASK, CLOSED_TASK]
    const result = groupTasks(tasks, null)
    expect(result).toHaveLength(1)
    expect(result[0].key).toBe('__all__')
    expect(result[0].label).toBe('')
    expect(result[0].tasks).toEqual(tasks)
  })

  it('returns single section for empty array', () => {
    const result = groupTasks([], null)
    expect(result).toHaveLength(1)
    expect(result[0].tasks).toHaveLength(0)
  })
})

describe('groupTasks — field: status', () => {
  it('returns exactly 4 sections in canonical order', () => {
    const tasks = [OPEN_TASK, CLOSED_TASK, IN_PROGRESS_TASK, BLOCKED_TASK]
    const result = groupTasks(tasks, { type: 'field', field: 'status' })
    expect(result.map(s => s.key)).toEqual(['open', 'in_progress', 'blocked', 'closed'])
  })

  it('includes empty sections', () => {
    const tasks = [OPEN_TASK]
    const result = groupTasks(tasks, { type: 'field', field: 'status' })
    expect(result).toHaveLength(4)
    const closed = result.find(s => s.key === 'closed')!
    expect(closed.tasks).toHaveLength(0)
  })

  it('puts each task in the correct section', () => {
    const tasks = [OPEN_TASK, CLOSED_TASK, IN_PROGRESS_TASK, BLOCKED_TASK]
    const result = groupTasks(tasks, { type: 'field', field: 'status' })
    expect(result.find(s => s.key === 'open')!.tasks).toEqual([OPEN_TASK])
    expect(result.find(s => s.key === 'closed')!.tasks).toEqual([CLOSED_TASK])
    expect(result.find(s => s.key === 'in_progress')!.tasks).toEqual([IN_PROGRESS_TASK])
    expect(result.find(s => s.key === 'blocked')!.tasks).toEqual([BLOCKED_TASK])
  })

  it('preserves extra statuses such as deferred instead of dropping them', () => {
    const deferred = makeTask({ id: 't5', title: 'Deferred', status: 'deferred', priority: 2 })
    const result = groupTasks([OPEN_TASK, deferred], { type: 'field', field: 'status' })
    expect(result.map(s => s.key)).toEqual(['open', 'in_progress', 'blocked', 'deferred', 'closed'])
    expect(result.find(s => s.key === 'deferred')!.tasks).toEqual([deferred])
  })
})

describe('groupTasks — nothing is dropped', () => {
  const odd = [
    makeTask({ id: 'd', title: 'Deferred', status: 'deferred', priority: 0 }),
    makeTask({ id: 'c', title: 'Custom', status: 'in_review', priority: 9 }),
    OPEN_TASK,
  ]

  it('gives other Beads statuses a section and custom ones "Other"', () => {
    const result = groupTasks(odd, { type: 'field', field: 'status' })
    expect(result.map(s => [s.label, s.tasks.length])).toEqual([
      ['Open', 1], ['In Progress', 0], ['Blocked', 0], ['Deferred', 1], ['Closed', 0], ['Other', 1],
    ])
  })

  it('keeps every issue whatever the field', () => {
    for (const field of ['status', 'priority', 'assignee', 'task_type'] as const) {
      const ids = groupTasks(odd, { type: 'field', field }).flatMap(s => s.tasks.map(t => t.id))
      expect(ids.sort()).toEqual(['c', 'd', 't1'])
    }
  })
})

describe('groupTasks — field: priority', () => {
  it('returns sections P0–P4 in ascending order', () => {
    const tasks = [
      makeTask({ id: 'p3', title: 'P3', status: 'open', priority: 3 }),
      makeTask({ id: 'p1', title: 'P1', status: 'open', priority: 1 }),
      makeTask({ id: 'p2', title: 'P2', status: 'open', priority: 2 }),
    ]
    const result = groupTasks(tasks, { type: 'field', field: 'priority' })
    expect(result.map(s => s.key)).toEqual(['0', '1', '2', '3', '4'])
  })

  it('uses correct section labels', () => {
    const result = groupTasks([], { type: 'field', field: 'priority' })
    expect(result.map(s => s.label)).toEqual(['P0 Critical', 'P1 High', 'P2 Medium', 'P3 Low', 'P4 Backlog'])
  })

  it('includes empty sections', () => {
    const tasks = [makeTask({ id: 'p2', title: 'P2', status: 'open', priority: 2 })]
    const result = groupTasks(tasks, { type: 'field', field: 'priority' })
    expect(result).toHaveLength(5)
    const p1 = result.find(s => s.key === '1')!
    expect(p1.tasks).toHaveLength(0)
  })

  it('includes P0 section when P0 tasks are present so they never disappear', () => {
    const p0 = makeTask({ id: 'p0', title: 'P0 urgent', status: 'open', priority: 0 })
    const result = groupTasks([p0, OPEN_TASK], { type: 'field', field: 'priority' })
    expect(result.map(s => s.key)).toEqual(['0', '1', '2', '3', '4'])
    expect(result[0].label).toBe('P0 Critical')
    expect(result[0].tasks).toEqual([p0])
  })
})

describe('groupTasks — label-prefix', () => {
  it('groups by suffix, alphabetical order, (none) last', () => {
    const foo1 = makeTask({ id: 'f1', title: 'Foo 1', status: 'open', priority: 1, labels: ['openspec:foo'] })
    const foo2 = makeTask({ id: 'f2', title: 'Foo 2', status: 'open', priority: 1, labels: ['openspec:foo'] })
    const bar = makeTask({ id: 'b1', title: 'Bar', status: 'open', priority: 1, labels: ['openspec:bar'] })
    const none = makeTask({ id: 'n1', title: 'None', status: 'open', priority: 1, labels: [] })

    const result = groupTasks([foo1, foo2, bar, none], { type: 'label-prefix', prefix: 'openspec' })
    expect(result.map(s => s.key)).toEqual(['bar', 'foo', '(none)'])
    expect(result.find(s => s.key === 'foo')!.tasks).toHaveLength(2)
    expect(result.find(s => s.key === 'bar')!.tasks).toHaveLength(1)
    expect(result.find(s => s.key === '(none)')!.tasks).toHaveLength(1)
  })

  it('places task with multiple matching labels in multiple sections', () => {
    const multi = makeTask({
      id: 'm1', title: 'Multi', status: 'open', priority: 1,
      labels: ['openspec:foo', 'openspec:bar'],
    })
    const result = groupTasks([multi], { type: 'label-prefix', prefix: 'openspec' })
    expect(result.find(s => s.key === 'foo')!.tasks).toContain(multi)
    expect(result.find(s => s.key === 'bar')!.tasks).toContain(multi)
  })

  it('puts task with no matching label in (none) bucket', () => {
    const task = makeTask({ id: 'x', title: 'X', status: 'open', priority: 1, labels: ['other:thing'] })
    const result = groupTasks([task], { type: 'label-prefix', prefix: 'openspec' })
    expect(result).toHaveLength(1)
    expect(result[0].key).toBe('(none)')
    expect(result[0].tasks).toContain(task)
  })

  it('excludes (none) section when all tasks match a prefix', () => {
    const task = makeTask({ id: 't', title: 'T', status: 'open', priority: 1, labels: ['openspec:x'] })
    const result = groupTasks([task], { type: 'label-prefix', prefix: 'openspec' })
    expect(result.find(s => s.key === '(none)')).toBeUndefined()
  })
})

describe('serializeGroupConfig', () => {
  it('serializes null to null', () => {
    expect(serializeGroupConfig(null)).toBe(null)
  })

  it('serializes field config', () => {
    expect(serializeGroupConfig({ type: 'field', field: 'status' })).toBe('field:status')
    expect(serializeGroupConfig({ type: 'field', field: 'priority' })).toBe('field:priority')
  })

  it('serializes label-prefix config', () => {
    expect(serializeGroupConfig({ type: 'label-prefix', prefix: 'openspec' })).toBe('label:openspec')
  })
})

describe('deserializeGroupConfig', () => {
  it('returns null for null/undefined/empty', () => {
    expect(deserializeGroupConfig(null)).toBe(null)
    expect(deserializeGroupConfig(undefined)).toBe(null)
    expect(deserializeGroupConfig('')).toBe(null)
  })

  it('deserializes field config', () => {
    expect(deserializeGroupConfig('field:status')).toEqual({ type: 'field', field: 'status' })
    expect(deserializeGroupConfig('field:priority')).toEqual({ type: 'field', field: 'priority' })
    expect(deserializeGroupConfig('field:assignee')).toEqual({ type: 'field', field: 'assignee' })
    expect(deserializeGroupConfig('field:task_type')).toEqual({ type: 'field', field: 'task_type' })
  })

  it('deserializes label-prefix config', () => {
    expect(deserializeGroupConfig('label:openspec')).toEqual({ type: 'label-prefix', prefix: 'openspec' })
  })

  it('returns null for unrecognized values (graceful degradation)', () => {
    expect(deserializeGroupConfig('xyz:unknown')).toBe(null)
    expect(deserializeGroupConfig('field:invalid_field')).toBe(null)
    expect(deserializeGroupConfig('label:')).toBe(null)
  })

  it('round-trips serialize/deserialize', () => {
    const configs: GroupConfig[] = [
      null,
      { type: 'field', field: 'status' },
      { type: 'field', field: 'priority' },
      { type: 'label-prefix', prefix: 'openspec' },
    ]
    for (const c of configs) {
      expect(deserializeGroupConfig(serializeGroupConfig(c))).toEqual(c)
    }
  })
})

// ─── applyFilters — workspace AND-filter ──────────────────────────────────────

const WS_LABELS = ['worktree:BeadSpec', 'repo:BeadSpec']

function makeFilterTask(id: string, labels: string[]): Task {
  return makeTask({ id, title: `Task ${id}`, status: 'open', priority: 2, labels })
}

describe('applyFilters — workspace AND-filter', () => {
  const taskAllLabels = makeFilterTask('all', WS_LABELS)
  const taskMissingOne = makeFilterTask('missing', ['worktree:BeadSpec'])
  const taskNoLabels = makeFilterTask('none', [])
  const taskExtraLabels = makeFilterTask('extra', [...WS_LABELS, 'openspec:foo'])

  it('scope-on: task with all three workspace labels passes', () => {
    const result = applyFilters(
      [taskAllLabels, taskMissingOne, taskNoLabels],
      {},
      { labels: WS_LABELS, enabled: true },
    )
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('all')
  })

  it('scope-on: task missing one workspace label is excluded', () => {
    const result = applyFilters(
      [taskAllLabels, taskMissingOne],
      {},
      { labels: WS_LABELS, enabled: true },
    )
    expect(result.map(t => t.id)).toEqual(['all'])
    expect(result.find(t => t.id === 'missing')).toBeUndefined()
  })

  it('scope-on: task with all labels plus extras still passes', () => {
    const result = applyFilters(
      [taskExtraLabels, taskNoLabels],
      {},
      { labels: WS_LABELS, enabled: true },
    )
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('extra')
  })

  it('scope-off: all tasks pass regardless of workspace labels', () => {
    const result = applyFilters(
      [taskAllLabels, taskMissingOne, taskNoLabels],
      {},
      { labels: WS_LABELS, enabled: false },
    )
    expect(result).toHaveLength(3)
  })

  it('scope-on with empty labels array: all tasks pass (skip filter)', () => {
    const result = applyFilters(
      [taskAllLabels, taskMissingOne, taskNoLabels],
      {},
      { labels: [], enabled: true },
    )
    expect(result).toHaveLength(3)
  })

  it('no workspaceFilter param: all tasks pass (backward compat)', () => {
    const result = applyFilters(
      [taskAllLabels, taskMissingOne, taskNoLabels],
      {},
    )
    expect(result).toHaveLength(3)
  })

  it('scope-on workspace filter applied before user filters', () => {
    // task has workspace labels AND status=open; user filter asks status=closed
    const result = applyFilters(
      [taskAllLabels, taskMissingOne],
      { status: ['closed'] },
      { labels: WS_LABELS, enabled: true },
    )
    // taskAllLabels passes workspace filter but fails user status filter
    expect(result).toHaveLength(0)
  })
})

describe('the filter for due dates', () => {
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString()
  const tasks = [
    { id: 'late', status: 'open', due_at: day(-3) }, { id: 'soon', status: 'open', due_at: day(2) },
    { id: 'later', status: 'open', due_at: day(30) }, { id: 'none', status: 'open', due_at: null },
    { id: 'done', status: 'closed', due_at: day(-3) },
  ].map(task => ({ title: task.id, priority: 2, labels: ['due:friday'], ...task }))

  it('lists open work by its date and leaves finished work out', () => {
    expect(applyFilters(tasks, { due_at: ['overdue', 'soon'] }).map(task => task.id)).toEqual(['late', 'soon'])
    expect(countsExcludingDim(tasks, { due_at: ['overdue'] }, 'due_at')).toEqual({ overdue: 1, soon: 1, later: 1, none: 1 })
  })

  it('does not get in the way of a label with that name', () => {
    expect(applyFilters(tasks, { due: ['friday'] })).toHaveLength(5)
  })
})

describe('filterAndCountCoreFacets single-pass parity', () => {
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString()
  const sample = [
    { id: 't1', title: 'Alpha', status: 'open', priority: 0, labels: ['openspec:paused', 'area:ui'], due_at: day(-2) },
    { id: 't2', title: 'Beta', status: 'in_progress', priority: 1, labels: ['area:ui'], due_at: day(3) },
    { id: 't3', title: 'Alpha two', status: 'closed', priority: 2, labels: ['openspec:paused', 'area:api'], due_at: day(-1) },
    { id: 't4', title: 'Gamma', status: 'open', priority: 1, labels: ['area:api'], due_at: null },
  ]

  it.each<ActiveFilters>([
    {},
    { status: ['open'] },
    { priority: ['1'] },
    { [DUE_FILTER]: ['overdue'] },
    { openspec: ['paused'] },
    { search: 'alpha', status: ['open'], priority: ['0'], area: ['ui'] },
    { status: ['open', 'in_progress'], [DUE_FILTER]: ['soon'], openspec: ['paused'] },
  ])('matches applyFilters and countsExcludingDim for %j', filters => {
    const { visible, facets } = filterAndCountCoreFacets(sample, filters)
    expect(visible).toEqual(applyFilters(sample, filters))
    expect(facets.status).toEqual(countsExcludingDim(sample, filters, 'status'))
    expect(facets.priority).toEqual(countsExcludingDim(sample, filters, 'priority'))
    expect(facets.due).toEqual(countsExcludingDim(sample, filters, DUE_FILTER))
    expect(facets.paused).toEqual(countsExcludingDim(sample, filters, 'openspec').paused ?? 0)
  })
})

import { describe, expect, it } from 'vitest'
import type { Task } from '../bindings'
import { boardColumns, columnCards, moveInto, nextColumn } from './board'
import { planOf } from './planLabels'
import { workflowRuns } from './workflowRuns'

const task = (id: string, over: Partial<Task> = {}): Task => ({
  id, title: id, status: 'open', priority: 2, task_type: 'task', assignee: null, due_at: null, labels: [], worker_provenance: null, run_id: null,
  is_system: false, created_at: '2026-12-24T08:00:00Z', updated_at: '2026-12-24T08:00:00Z', ...over,
})
const shape = (columns: ReturnType<typeof boardColumns>) => columns.map(({ label, tasks }) => [label, ...tasks.map(t => t.id)])

describe('the columns of the board', () => {
  it('have one for each usual status, and for every other status in use', () => {
    const columns = boardColumns([task('a'), task('b', { status: 'in_review' }), task('c', { status: 'deferred' })], 'status', {})
    expect(shape(columns)).toEqual([['Open', 'a'], ['In Progress'], ['Blocked'], ['Deferred', 'c'], ['Closed'], ['In Review', 'b']])
  })

  it('leave out the statuses that a filter hides', () => {
    expect(shape(boardColumns([task('a')], 'status', { status: ['open', 'blocked'] }))).toEqual([['Open', 'a'], ['Blocked']])
  })

  it('put the most urgent first, and in Closed the newest', () => {
    const [open, , , closed] = boardColumns([
      task('late', { priority: 3 }), task('old', { priority: 1, updated_at: '2026-12-20T08:00:00Z' }), task('new', { priority: 1 }),
      task('done-first', { status: 'closed', priority: 0, updated_at: '2026-12-20T08:00:00Z' }), task('done-last', { status: 'closed', priority: 4 }),
    ], 'status', {})
    expect(open.tasks.map(t => t.id)).toEqual(['new', 'old', 'late'])
    expect(closed.tasks.map(t => t.id)).toEqual(['done-last', 'done-first'])
  })

  it('can be people, with the unassigned issues first', () => {
    expect(shape(boardColumns([task('a', { assignee: 'priya' }), task('b'), task('c', { assignee: 'jonas' })], 'assignee', {})))
      .toEqual([['Not assigned', 'b'], ['jonas', 'c'], ['priya', 'a']])
  })

  it('can be priorities, also the ones without issues', () => {
    expect(boardColumns([task('a')], 'priority', {})).toHaveLength(5)
    expect(boardColumns([task('a')], 'priority', { priority: ['2'] })).toHaveLength(1)
  })

  it('can be plans, where "paused" is no plan', () => {
    const labels = ['openspec:paused', 'openspec:wind-warnings']
    expect(planOf(task('a', { labels }))).toBe('wind-warnings')
    expect(shape(boardColumns([task('a', { labels }), task('b', { labels: ['openspec:paused'] })], 'plan', {})))
      .toEqual([['No plan', 'b'], ['Wind warnings', 'a']])
  })
})

describe('moving a card', () => {
  const move = (by: Parameters<typeof boardColumns>[1], key: string) => moveInto(by, key)

  it('makes the same change as the menu of the list', () => {
    expect(move('status', 'blocked')).toEqual({ kind: 'change', change: { kind: 'status', status: 'blocked' } })
    expect(move('status', 'closed')).toEqual({ kind: 'change', change: { kind: 'close', reason: null, force: false } })
    expect(move('assignee', 'priya')).toEqual({ kind: 'change', change: { kind: 'assignee', assignee: 'priya' } })
    expect(move('assignee', '')).toEqual({ kind: 'change', change: { kind: 'assignee', assignee: null } })
    expect(move('priority', '0')).toEqual({ kind: 'change', change: { kind: 'priority', priority: 0 } })
    expect(move('plan', 'wind-warnings')).toEqual({ kind: 'change', change: { kind: 'plan', plan: 'wind-warnings' } })
  })

  it('asks for a date before it puts an issue off', () => {
    expect(move('status', 'deferred')).toEqual({ kind: 'put_off' })
  })

  it('is not possible into a status that only Beads and agents set', () => {
    expect(move('status', 'hooked')).toMatchObject({ kind: 'none', reason: expect.stringContaining('Hooked') })
  })

  it('by keyboard skips the columns that take no cards', () => {
    const columns = boardColumns([task('a', { status: 'hooked' }), task('b', { status: 'deferred' })], 'status', {})
    // Open, In Progress, Blocked, Deferred, Hooked, Closed
    expect(nextColumn('status', columns, 3, 1)).toBe(5)
    expect(nextColumn('status', columns, 5, -1)).toBe(3)
    expect(nextColumn('status', columns, 5, 1)).toBeNull()
  })
})

describe('the cards of a column', () => {
  const tasks = [
    task('run', { run_id: 'run', title: 'Release', task_type: 'molecule', is_system: true }),
    task('a', { run_id: 'run' }), task('b', { run_id: 'run' }), task('c', { run_id: 'run', status: 'blocked' }), task('other', { priority: 3 }),
  ]
  const [open, , blocked] = boardColumns(tasks.slice(1), 'status', {})
  const cards = (column: typeof open, isOpen: boolean) => columnCards(column, workflowRuns(tasks), () => isOpen)

  it('fold the steps of a workflow run, and open under its card', () => {
    expect(cards(open, false).map(({ key, tasks }) => [key, tasks.length])).toEqual([['run:open:run', 2], ['other', 1]])
    expect(cards(open, true).map(({ key, isStep }) => [key, isStep])).toEqual([['run:open:run', false], ['a', true], ['b', true], ['other', false]])
  })

  it('show a single step itself', () => {
    expect(cards(blocked, false).map(({ key }) => key)).toEqual(['c'])
  })
})

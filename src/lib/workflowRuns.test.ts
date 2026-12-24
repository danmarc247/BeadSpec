import { describe, expect, it } from 'vitest'
import type { Task } from '../bindings'
import { HARBOR } from '../test/app'
import { countInRuns, foldRuns, runSummary, workflowRuns } from './workflowRuns'

const issue = (id: string, patch: Partial<Task> = {}): Task => ({
  id, title: `Title of ${id}`, status: 'open', priority: 2, task_type: 'task', assignee: null, due_at: null, labels: [],
  worker_provenance: null, is_system: false, run_id: null, created_at: '', updated_at: '', ...patch,
})
const step = (id: string, run_id = 'mol', patch: Partial<Task> = {}) => issue(id, { run_id, ...patch })
const RUN = [
  issue('mol', { run_id: 'mol', task_type: 'molecule', is_system: true, title: 'Release' }),
  step('gate', 'mol', { task_type: 'gate', is_system: true, status: 'closed' }),
  step('one', 'mol', { status: 'closed' }),
  step('two', 'mol', { status: 'in_progress' }),
  step('three', 'mol', { labels: ['human'] }),
  step('four', 'mol', { status: 'blocked' }),
]

describe('workflowRuns', () => {
  it('finds the run in the recorded issues that bd poured', () => {
    expect([...workflowRuns(HARBOR.tasks).values()].map(({ title, total, done }) => ({ title, total, done }))).toEqual([
      { title: 'mol-demo', total: 2, done: 0 }, // poured
      { title: 'mol-demo', total: 2, done: 0 }, // a wisp
    ])
  })

  it('counts steps, without the run itself and its gates', () => {
    const run = workflowRuns(RUN).get('mol')!
    expect(run).toEqual({ id: 'mol', title: 'Release', total: 4, done: 1, active: 1, blocked: 1, questions: 1 })
    expect(runSummary(run)).toBe('1 of 4 steps done, 1 in progress, 1 blocked, 1 question')
    expect(runSummary({ ...run, total: 1, active: 0, blocked: 0, questions: 0 })).toBe('1 of 1 step done')
  })

  it('leaves out a run without steps, and is worked out once per list', () => {
    const list = [issue('empty', { run_id: 'empty', task_type: 'molecule' })]
    expect(workflowRuns(list).size).toBe(0)
    expect(workflowRuns(list)).toBe(workflowRuns(list))
  })
})

describe('foldRuns', () => {
  const list = [issue('a'), RUN[3], issue('b'), RUN[4], step('other', 'mol2'), issue('c')]
  const runs = workflowRuns([...RUN, ...list])

  it('puts a run where its first issue is, and loses no issue', () => {
    const rows = foldRuns(list, runs)
    expect(rows.map(row => 'task' in row ? row.task.id : `${row.run.id}:${row.tasks.map(t => t.id).join('+')}`))
      .toEqual(['a', 'mol:two+three', 'b', 'mol2:other', 'c'])
  })

  it('counts what it folds', () => {
    expect(countInRuns(list, runs)).toEqual({ issues: 3, runs: 2 })
    expect(countInRuns([issue('a')], runs)).toEqual({ issues: 0, runs: 0 })
  })

  it('takes a few milliseconds for 10,000 issues in 200 runs', () => {
    const many = Array.from({ length: 10_000 }, (_, i) => step(`s${i}`, `mol${i % 200}`))
    const start = performance.now()
    expect(foldRuns(many, workflowRuns(many))).toHaveLength(200)
    // Generous, for a busy machine: work that grows with issues times runs would take seconds.
    expect(performance.now() - start).toBeLessThan(500)
  })
})

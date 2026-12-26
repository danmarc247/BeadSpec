import { describe, expect, it } from 'vitest'
import type { Task } from '../../bindings'
import { suggest } from './startSuggestions'

const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id, title: id, status: 'open', priority: 2, task_type: 'task', assignee: null, due_at: null, labels: [], worker_provenance: null,
  is_system: false, run_id: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...patch,
})
const pick = (tasks: Task[], ready = tasks, questions = ['question']) => suggest(tasks, ready, 'me', questions).map(({ task: { id }, reason }) => `${reason} ${id}`)

describe('suggestions for an empty pane', () => {
  it('offers a decision, your own work and the most urgent free work', () => {
    const tasks = [
      task('free-low'), task('free-high', { priority: 0 }), task('taken', { priority: 0, assignee: 'maya' }),
      task('mine', { status: 'in_progress', assignee: 'me' }), task('theirs', { status: 'in_progress', assignee: 'maya' }),
      task('question', { labels: ['human'] }),
    ]
    expect(pick(tasks)).toEqual(['decision question', 'mine mine', 'ready free-high'])
  })

  it('fills free places with ready work and never names an item twice', () => {
    const question = task('question', { labels: ['human'], priority: 0 })
    expect(pick([question, task('a'), task('b'), task('c')])).toEqual(['decision question', 'ready a', 'ready b'])
  })

  it('takes the question that comes first in Needs you, whatever its priority', () => {
    const tasks = [task('urgent', { labels: ['human'], priority: 0 }), task('question', { labels: ['human'], priority: 4 })]
    expect(pick(tasks, tasks, ['question', 'urgent'])).toEqual(['decision question'])
  })

  it('never calls a question ready to start, also when Needs you does not list it', () => {
    const mine = task('put-off', { labels: ['human'], status: 'in_progress', assignee: 'me' })
    expect(pick([mine, task('other', { labels: ['human'] })], undefined, [])).toEqual([])
  })

  it('leaves out closed and internal items, and what Beads does not call ready', () => {
    const tasks = [task('done', { status: 'closed', labels: ['human'] }), task('system', { is_system: true, labels: ['human'] }), task('waiting')]
    expect(pick(tasks, [])).toEqual([])
  })

  it('goes through the issues once, however many questions there are', () => {
    let reads = 0
    const tasks = Array.from({ length: 200 }, (_, i) => Object.defineProperty(task(`t${i}`, { status: i === 150 ? 'open' : 'closed', labels: ['human'] }), 'id', { get: () => { reads++; return `t${i}` } }))
    const questions = Array.from({ length: 100 }, (_, i) => `t${i + 100}`)
    const [first] = suggest(tasks, [], 'me', questions)
    expect(first).toMatchObject({ reason: 'decision', task: tasks[150] })
    expect(reads).toBeLessThan(500)
  })
})

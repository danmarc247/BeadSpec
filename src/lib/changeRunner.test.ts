// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query'
import { afterEach, describe, expect, it } from 'vitest'
import type { ChangeResult, IssueChange, IssueState, SeenIssue } from '../bindings'
import { useChangeHistory, type IssueEntry } from '../stores/changeHistory'
import { cleanUp, mockBackend } from '../test/render'
import { CHUNK, isProjectBusy, runChange, undoChange, whenProjectIsIdle } from './changeRunner'
import type { IssueInfo } from './issueChanges'

afterEach(async () => {
  await cleanUp()
  useChangeHistory.setState({ entries: [] })
})

const PROJECT = { path: '/projects/harbor', name: 'harbor' }
const CHANGE: IssueChange = { kind: 'priority', priority: 0 }
const client = new QueryClient()

const issues = (count: number): IssueInfo[] => Array.from({ length: count }, (_, n) => (
  { id: `H-${n}`, title: `Issue ${n}`, status: 'open', priority: 2, assignee: null, labels: [], task_type: 'task' }
))

/** One issue store with revisions, like the backend. */
function backend(count: number) {
  let revision = 100
  const states = new Map<string, IssueState>(issues(count).map(({ id }) => [id, {
    id, issue_type: 'task', status: 'open', priority: 2, assignee: null, labels: [], defer_until: null,
    close_reason: null, revision: '1', updated_at: null, value: null,
  }]))
  const touch = (id: string, patch: Partial<IssueState>) => {
    const next = { ...states.get(id)!, ...patch, revision: String(++revision) }
    states.set(id, next)
    return next
  }
  return { states, touch }
}

type Args = { projectPath: string; issues: SeenIssue[]; change: Extract<IssueChange, { kind: 'priority' }> }
type UndoArgs = { projectPath: string; before: IssueState; after: IssueState }

function setup(count: number, override: (id: string) => ChangeResult['outcome'] | undefined = () => undefined) {
  const db = backend(count)
  const calls: Args[] = []
  const undone: string[] = []
  mockBackend({
    handlers: {
      change_issues: raw => {
        const args = raw as Args
        calls.push(args)
        return args.issues.map(({ id }): ChangeResult => {
          const before = db.states.get(id)!
          return { id, outcome: override(id) ?? { kind: 'changed', before, after: db.touch(id, { priority: args.change.priority }) } }
        })
      },
      undo_issue_change: raw => {
        const { before, after } = raw as UndoArgs
        const now = db.states.get(after.id)!
        if (now.revision !== after.revision) return { kind: 'changed_since', now }
        undone.push(after.id)
        return { kind: 'undone', now: db.touch(after.id, { priority: before.priority }) }
      },
    },
  })
  return { db, calls, undone }
}

describe('changing many issues', () => {
  it('sends 1,000 issues in small groups, one after another, and reports each', async () => {
    const { calls } = setup(1000)
    const progress: number[] = []
    const run = await runChange(client, { project: PROJECT, issues: issues(1000), change: CHANGE, onProgress: done => progress.push(done) })
    expect(calls).toHaveLength(1000 / CHUNK)
    expect(calls.every(call => call.projectPath === PROJECT.path && call.issues.length <= CHUNK)).toBe(true)
    expect(progress[progress.length - 1]).toBe(1000)
    expect(run.results).toHaveLength(1000)
    expect(run.entry?.steps).toHaveLength(1000)
  })

  it('shows the new values at once, so that a second change is not compared with old ones', async () => {
    setup(1)
    const [shown] = issues(1)
    client.setQueryData(['tasks', PROJECT.path], { tasks: [shown], total_count: 1, revision: 1 })
    client.setQueryData(['task', PROJECT.path, 'H-0'], { ...shown, description: 'kept' })
    await runChange(client, { project: PROJECT, issues: [shown], change: CHANGE })
    expect(client.getQueryData(['tasks', PROJECT.path])).toMatchObject({ tasks: [{ id: 'H-0', priority: 0 }] })
    expect(client.getQueryData(['task', PROJECT.path, 'H-0'])).toMatchObject({ priority: 0, description: 'kept' })
  })

  it('reads again which open issues commits mention only when an issue may have opened or closed', async () => {
    setup(1)
    const key = ['needs-you-mentioned', PROJECT.path]
    const isStale = () => client.getQueryState(key)?.isInvalidated
    client.setQueryData(key, [])
    await runChange(client, { project: PROJECT, issues: issues(1), change: CHANGE })
    expect(isStale()).toBe(false)
    await runChange(client, { project: PROJECT, issues: issues(1), change: { kind: 'close', reason: null, force: false } })
    expect(isStale()).toBe(true)
  })

  it('stops between groups and says what was not started', async () => {
    const { calls } = setup(20)
    const abort = new AbortController()
    const run = await runChange(client, {
      project: PROJECT, issues: issues(20), change: CHANGE, signal: abort.signal, onProgress: () => abort.abort(),
    })
    expect(calls).toHaveLength(1)
    expect(run.results.filter(result => result.outcome.kind === 'changed')).toHaveLength(CHUNK)
    expect(run.results.filter(result => result.outcome.kind === 'not_started')).toHaveLength(20 - CHUNK)
  })

  it('goes on after a failed group and keeps the reasons', async () => {
    const { db } = setup(CHUNK * 2)
    let first = true
    mockBackend({
      handlers: {
        change_issues: raw => {
          if (first) { first = false; throw 'connection lost' }
          return (raw as Args).issues.map(({ id }) => ({ id, outcome: { kind: 'changed', before: db.states.get(id), after: db.touch(id, {}) } }))
        },
      },
    })
    const run = await runChange(client, { project: PROJECT, issues: issues(CHUNK * 2), change: CHANGE })
    expect(run.results.slice(0, CHUNK).map(result => result.outcome)).toEqual(
      Array.from({ length: CHUNK }, () => ({ kind: 'failed', error: 'connection lost', refusal: null })))
    expect(run.results.slice(CHUNK).every(result => result.outcome.kind === 'changed')).toBe(true)
  })
})

describe('undo', () => {
  it('takes back only what succeeded and nobody changed since', async () => {
    const { db, undone } = setup(4, id => {
      if (id === 'H-0') return { kind: 'failed', error: 'no', refusal: null }
      if (id === 'H-1') return { kind: 'unchanged' }
      return undefined
    })
    const { entry } = await runChange(client, { project: PROJECT, issues: issues(4), change: CHANGE })
    db.touch('H-2', { priority: 3 })
    const result = await undoChange(client, entry!)
    expect(undone).toEqual(['H-3'])
    expect(result).toMatchObject({ undone: ['H-3'], changedSince: ['H-2'], failed: [] })
    expect(db.states.get('H-2')?.priority).toBe(3)
    expect(useChangeHistory.getState().entries).toEqual([])
  })

  it('works step by step through two changes of the same issue', async () => {
    const { db } = setup(1)
    await runChange(client, { project: PROJECT, issues: issues(1), change: CHANGE })
    const [seen] = issues(1)
    await runChange(client, { project: PROJECT, issues: [{ ...seen, priority: 0 }], change: { kind: 'priority', priority: 4 } })
    for (const priority of [0, 2]) {
      const { entries } = useChangeHistory.getState()
      expect((await undoChange(client, entries[entries.length - 1] as IssueEntry)).undone).toEqual(['H-0'])
      expect(db.states.get('H-0')?.priority).toBe(priority)
    }
  })

  it('goes on past an undone action, which gave the issue a new revision and its old time', async () => {
    const { db } = setup(1)
    const [seen] = issues(1)
    const at = (second: number) => `2026-12-24T05:00:0${second}Z`
    await runChange(client, { project: PROJECT, issues: [seen], change: CHANGE })
    const [first] = useChangeHistory.getState().entries as IssueEntry[]
    first.steps[0].after.updated_at = at(1)
    db.touch('H-0', { updated_at: at(1) })
    await runChange(client, { project: PROJECT, issues: [{ ...seen, priority: 0 }], change: { kind: 'priority', priority: 4 } })
    db.touch('H-0', { updated_at: at(2) })
    const [, second] = useChangeHistory.getState().entries as IssueEntry[]
    second.steps[0].after.revision = db.states.get('H-0')!.revision
    for (const priority of [0, 2]) {
      const { entries } = useChangeHistory.getState()
      expect((await undoChange(client, entries[entries.length - 1] as IssueEntry)).undone).toEqual(['H-0'])
      expect(db.states.get('H-0')?.priority).toBe(priority)
    }
  })

  it('keeps what could not be reached for another try, and never runs twice', async () => {
    setup(1)
    const { entry } = await runChange(client, { project: PROJECT, issues: issues(1), change: CHANGE })
    mockBackend({ handlers: { undo_issue_change: () => { throw 'connection lost' } } })
    const [first, second] = await Promise.all([undoChange(client, entry!), undoChange(client, entry!)])
    expect(first.failed).toEqual([{ id: 'H-0', error: 'connection lost' }])
    expect(second).toEqual({ undone: [], changedSince: [], failed: [] })
    expect(useChangeHistory.getState().entries).toHaveLength(1)
  })

  it('has none for a closed gate', async () => {
    setup(2)
    const [task, gate] = issues(2)
    const close: IssueChange = { kind: 'close', reason: null, force: false }
    const { entry } = await runChange(client, { project: PROJECT, issues: [task, { ...gate, task_type: 'gate' }], change: close })
    expect(entry?.steps.map(step => step.after.id)).toEqual([task.id])
  })
})

it('tells when a project is no longer being changed', async () => {
  setup(1)
  const run = runChange(client, { project: PROJECT, issues: issues(1), change: CHANGE })
  expect(isProjectBusy(PROJECT.path)).toBe(true)
  let idle = false
  const waiting = whenProjectIsIdle(PROJECT.path).then(() => { idle = true })
  expect(idle).toBe(false)
  await run
  await waiting
  expect(isProjectBusy(PROJECT.path)).toBe(false)
})

import { describe, expect, it } from 'vitest'
import type { Task } from '../bindings'
import harbor from '../test/fixtures/harbor.json'
import { DEFAULT_FILTERS } from './hashState'
import { buildTaskView, listState, readyNote, type TaskViewInput } from './taskView'

const TASKS: Task[] = harbor.tasks
const READY: Task[] = harbor.ready.map(r => r.task)
const SCOPE = ['worktree:emb', 'repo:emb']

function build(input: Partial<TaskViewInput> = {}) {
  return buildTaskView({
    tasks: TASKS, filters: {}, scopeLabels: [], scopeOn: true, showSystem: false, foldRuns: true, ...input,
  })
}
const ids = (tasks: Task[]) => tasks.map(t => t.id)

describe('system items', () => {
  it('are left out of the list, the total and the counts, but counted', () => {
    const view = build()
    expect(view.projectTasks).toHaveLength(12)
    expect(view.visible).toHaveLength(12)
    expect(view.systemCount).toBe(9)
    expect(view.visible.some(t => ['gate', 'molecule', 'message'].includes(t.task_type))).toBe(false)
  })

  it('are listed when asked for', () => {
    const view = build({ showSystem: true })
    expect(view.projectTasks).toHaveLength(21)
    expect(view.visible).toHaveLength(21)
  })
})

describe('workspace scope', () => {
  it('is ignored when no issue carries the labels', () => {
    const view = build({ scopeLabels: ['worktree:other', 'repo:other'] })
    expect(view).toMatchObject({ scopeUsable: false, scopeApplied: false, hiddenByScope: 0 })
    expect(view.visible).toHaveLength(12)
  })

  it('needs one issue with all the labels, not one of them', () => {
    expect(build({ scopeLabels: ['worktree:emb', 'repo:other'] }).scopeUsable).toBe(false)
  })

  it('is not decided by system items the reader cannot see', () => {
    const tasks = TASKS.map(t => ({ ...t, labels: t.is_system ? SCOPE : [] }))
    expect(build({ tasks, scopeLabels: SCOPE }).visible).toHaveLength(12)
    expect(build({ tasks, scopeLabels: SCOPE, showSystem: true }).visible).toHaveLength(9)
  })

  it('narrows the list and says how many matching issues it hides', () => {
    const view = build({ scopeLabels: SCOPE, filters: { status: ['open'] } })
    expect(ids(view.visible)).toEqual(['harbor-0ws'])
    expect(view.hiddenByScope).toBe(TASKS.filter(t => !t.is_system && t.status === 'open').length - 1)
    // The project does not get smaller.
    expect(view.projectTasks).toHaveLength(12)
  })

  it('can be turned off', () => {
    const view = build({ scopeLabels: SCOPE, scopeOn: false })
    expect(view).toMatchObject({ scopeUsable: true, scopeApplied: false, hiddenByScope: 0 })
    expect(view.visible).toHaveLength(12)
  })
})

describe('the Ready view', () => {
  it('lists what Beads reports, not every issue that is open', () => {
    const view = build({ ready: READY, filters: DEFAULT_FILTERS })
    expect(ids(view.visible)).toEqual(ids(READY))
    // These are open too, but wait for something.
    expect(ids(view.visible)).not.toContain('harbor-yrh')
    expect(ids(view.visible)).not.toContain('harbor-hpn')
  })

  it('still applies the other filters and a status the user picked', () => {
    expect(ids(build({ ready: READY, filters: { ...DEFAULT_FILTERS, priority: ['0', '1'] } }).visible))
      .toEqual(['harbor-0ws', 'harbor-tzl'])
    expect(ids(build({ ready: READY, filters: { search: 'plan' } }).visible)).toEqual(['harbor-tzl.1', 'harbor-jv4'])
    expect(build({ ready: READY, filters: { status: ['closed'] } }).visible).toEqual([])
  })

  it('does not lose the default status filter while it is not applied', () => {
    expect(build({ ready: READY, filters: DEFAULT_FILTERS }).filters.status).toBeUndefined()
    expect(build({ filters: DEFAULT_FILTERS }).filters.status).toEqual(['open', 'in_progress'])
  })
})

describe('the Focus view', () => {
  it('lists what is assigned to that name', () => {
    expect(ids(build({ actor: 'Rosa' }).visible)).toEqual(['harbor-a8e'])
    expect(build({ actor: '' }).visible).toEqual([])
  })
})

describe('changed issues', () => {
  const closed = TASKS.find(t => !t.is_system && t.status === 'closed')!
  const open = TASKS.find(t => !t.is_system && t.status === 'open')!
  const changed = new Set([closed.id, open.id])

  it('are counted with the other filters, also when they are closed by now', () => {
    expect(build({ changed, filters: DEFAULT_FILTERS }).changedCount).toBe(2)
    expect(build({ changed, filters: { status: ['open'] } }).changedCount).toBe(1)
    expect(build({ changed, filters: { search: closed.id } }).changedCount).toBe(1)
    expect(build().changedCount).toBe(0)
  })

  it('can be listed alone, without the usual status filter', () => {
    const view = build({ changed, only: changed, filters: DEFAULT_FILTERS })
    expect(new Set(ids(view.visible))).toEqual(changed)
    expect(view.filters.status).toBeUndefined()
    // An issue that was opened since then is seen, but does not leave the list.
    expect(build({ changed: new Set(), only: changed }).visible).toHaveLength(2)
  })

  it('have a message of their own when there are none', () => {
    const view = build({ only: new Set() })
    expect(listState({ hasProject: true, isLoading: false, failed: false, mode: 'all', view, changedOnly: true })).toBe('nothing-changed')
  })
})

describe('listState', () => {
  const state = (over: Partial<Parameters<typeof listState>[0]> = {}) =>
    listState({ hasProject: true, isLoading: false, failed: false, mode: 'all', view: build(), ...over })

  it('tells every situation apart', () => {
    expect(state()).toBe('list')
    expect(state({ hasProject: false })).toBe('no-project')
    expect(state({ isLoading: true, view: build({ tasks: [] }) })).toBe('loading')
    expect(state({ failed: true, view: build({ tasks: [] }) })).toBe('error')
    expect(state({ view: build({ tasks: [] }) })).toBe('empty-project')
    expect(state({ view: build({ filters: { search: 'nothing like this' } }) })).toBe('no-match')
    expect(state({ mode: 'ready', view: build({ ready: [] }) })).toBe('nothing-ready')
    expect(state({ mode: 'focus', view: build({ actor: 'nobody' }) })).toBe('nothing-assigned')
    expect(state({ mode: 'focus', view: build({ actor: 'rosa', filters: { status: ['closed'] } }) })).toBe('no-match')
  })

  it('knows when all work is finished and only the default filter hides it', () => {
    const closed = TASKS.map(t => ({ ...t, status: 'closed' }))
    const oneBlocked = closed.map((t, index) => index === closed.findIndex(c => !c.is_system) ? { ...t, status: 'blocked' } : t)
    expect(state({ view: build({ tasks: closed, filters: DEFAULT_FILTERS }) })).toBe('all-finished')
    expect(state({ mode: 'ready', view: build({ tasks: closed, ready: [], filters: DEFAULT_FILTERS }) })).toBe('all-finished')
    expect(state({ mode: 'focus', view: build({ tasks: closed, actor: 'rosa', filters: DEFAULT_FILTERS }) })).toBe('all-finished')
    // Somebody searched, or something is still to do.
    expect(state({ view: build({ tasks: closed, filters: { ...DEFAULT_FILTERS, search: 'x' } }) })).toBe('no-match')
    expect(state({ view: build({ tasks: closed, filters: { status: ['blocked'] } }) })).toBe('no-match')
    expect(state({ view: build({ tasks: oneBlocked, filters: DEFAULT_FILTERS }) })).toBe('no-match')
    expect(state({ mode: 'ready', view: build({ tasks: oneBlocked, ready: [], filters: DEFAULT_FILTERS }) })).toBe('nothing-ready')
    expect(state({ mode: 'focus', view: build({ tasks: closed, actor: 'nobody', filters: DEFAULT_FILTERS }) })).toBe('nothing-assigned')
  })

  it('counts a project with nothing but system items as empty', () => {
    expect(state({ view: build({ tasks: TASKS.filter(t => t.is_system) }) })).toBe('empty-project')
  })
})

describe('readyNote', () => {
  const byId = new Map(TASKS.filter(t => !t.is_system).map(t => [t.id, t]))
  const note = (id: string) => readyNote(harbor.ready.find(r => r.task.id === id)!, byId)

  it('says when nothing ever blocked it, and what waits for it', () => {
    expect(note('harbor-0ws')).toEqual({
      text: 'No blockers',
      unblockedBy: [],
      unblocks: [
        { id: 'harbor-yrh', title: 'Berth conflict report' },
        { id: 'harbor-hpn', title: 'Tide table importer' },
      ],
    })
  })

  it('names the closed blockers instead of counting them', () => {
    expect(note('harbor-jv4')).toEqual({
      text: null,
      unblockedBy: [{ id: 'harbor-bdz', title: 'Old closed work' }],
      unblocks: [],
    })
  })

  it('falls back to the words of Beads when the blockers are not known here', () => {
    expect(readyNote(harbor.ready.find(r => r.task.id === 'harbor-jv4')!, new Map()).text).toBe('1 blocker(s) resolved')
  })

  it('has nothing to say when Beads gave no reason', () => {
    expect(readyNote({ task: TASKS[0], reason: null, unblocked_by: [], unblocks: [] }, byId))
      .toEqual({ text: null, unblockedBy: [], unblocks: [] })
  })
})

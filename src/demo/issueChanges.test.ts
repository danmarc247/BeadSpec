import { describe, expect, it, vi } from 'vitest'
import type { SeenIssue_Deserialize } from '../bindings'
import { createHandlers } from './handlers'
import { parseOptions } from './options'
import { DemoProject } from './project'

const PATH = '/home/dev/code/harbor'

function setup() {
  const options = parseOptions(new URLSearchParams())
  const project = new DemoProject(options)
  const seen = (id: string): SeenIssue_Deserialize => {
    const { status, priority, assignee } = project.get(id)
    return { id, status, priority, assignee }
  }
  return { handlers: createHandlers(options, project), project, seen }
}

// These rules mirror src-tauri/src/commands/issue_changes.rs.
describe('changing issues', () => {
  it('reports a result per issue and undoes only what nobody touched since', async () => {
    const { handlers, project, seen } = setup()
    const priority = { kind: 'priority', priority: 4 } as const
    const issues = [seen('harbor-4fd'), { ...seen('harbor-e8m'), status: 'closed' }, { ...seen('harbor-4fd'), id: 'gone' }]
    const [changed, conflict, missing] = await handlers.changeIssues(PATH, issues, priority)
    expect(conflict.outcome).toMatchObject({ kind: 'conflict', now: { id: 'harbor-e8m' } })
    expect(missing.outcome).toEqual({ kind: 'conflict', now: null })
    if (changed.outcome.kind !== 'changed') throw new Error('not changed')
    const { before, after } = changed.outcome
    expect(project.get('harbor-4fd').priority).toBe(4)

    expect(await handlers.undoIssueChange(PATH, priority, before, after)).toMatchObject({ kind: 'undone' })
    expect(project.get('harbor-4fd').priority).toBe(before.priority)
    expect(await handlers.undoIssueChange(PATH, priority, before, after)).toMatchObject({ kind: 'changed_since' })
  })

  it('gives up started work in one step, and takes that back', async () => {
    const { handlers, project, seen } = setup()
    const release = { kind: 'release' } as const
    const listed = async () => (await handlers.getNeedsYou(PATH)).items.map(item => `${item.kind} ${item.id}`)
    expect(await listed()).toContain('quiet harbor-s6j')
    const [{ outcome }] = await handlers.changeIssues(PATH, [seen('harbor-s6j')], release)
    if (outcome.kind !== 'changed') throw new Error('not changed')
    expect(project.get('harbor-s6j')).toMatchObject({ status: 'open', assignee: null })
    expect(await listed()).not.toContain('quiet harbor-s6j')
    await handlers.undoIssueChange(PATH, release, outcome.before, outcome.after)
    expect(project.get('harbor-s6j')).toMatchObject({ status: 'in_progress', assignee: 'me' })
  })

  it('puts off and brings back what Needs you lists', async () => {
    const { handlers, seen } = setup()
    const state = async () => {
      const { items, put_off } = await handlers.getNeedsYou(PATH)
      return [items.some(item => item.id === 'harbor-r2k'), put_off.some(item => item.id === 'harbor-r2k')]
    }
    expect(await state()).toEqual([true, false])
    await handlers.changeIssues(PATH, [seen('harbor-r2k')], { kind: 'put_off', until: '2099-01-01' })
    expect(await state()).toEqual([false, true])
    await handlers.changeIssues(PATH, [seen('harbor-r2k')], { kind: 'status', status: 'open' })
    expect(await state()).toEqual([false, false])
  })

  it('brings an issue back at the time it was put off until', async () => {
    const { handlers, seen } = setup()
    const until = new Date(Date.now() + 3_600_000).toISOString()
    await handlers.changeIssues(PATH, [seen('harbor-r2k')], { kind: 'put_off', until })
    const listed = async () => (await handlers.getNeedsYou(PATH)).put_off.find(item => item.id === 'harbor-r2k')?.until
    expect(await listed()).toBe(until)
    vi.useFakeTimers({ now: Date.parse(until) + 1000, toFake: ['Date'] })
    try {
      expect(await listed()).toBeUndefined()
      const { items } = await handlers.getNeedsYou(PATH)
      expect(items.find(item => item.id === 'harbor-r2k')).toMatchObject({ kind: 'due', since: until })
    } finally {
      vi.useRealTimers()
    }
  })

  it('names what keeps an issue from closing', async () => {
    const { handlers, project, seen } = setup()
    const blocked = [...project.tasks.values()].find(task => task.status !== 'closed' && project.openBlockers(task).length > 0)!
    const close = (force: boolean) => ({ kind: 'close', reason: null, force }) as const
    const [refused] = await handlers.changeIssues(PATH, [seen(blocked.id)], close(false))
    expect(refused.outcome).toMatchObject({ kind: 'failed', refusal: { blockers: project.openBlockers(blocked) } })
    expect(project.get(blocked.id).status).toBe(blocked.status)
    const [closed] = await handlers.changeIssues(PATH, [seen(blocked.id)], close(true))
    expect(closed.outcome.kind).toBe('changed')
    expect(project.get(blocked.id).status).toBe('closed')
  })

  it('creates an issue with everything the form offers', async () => {
    const { handlers, project } = setup()
    const id = await handlers.createIssue(PATH, {
      title: 'Paint the office', description: 'Blue', issue_type: 'chore', priority: 1, assignee: 'ann',
      labels: ['area:paint'], parent: null,
    })
    expect(project.get(id)).toMatchObject({ task_type: 'chore', assignee: 'ann', labels: ['area:paint'] })
  })
})

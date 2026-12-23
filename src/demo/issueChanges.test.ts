import { describe, expect, it } from 'vitest'
import type { SeenIssue } from '../bindings'
import { createHandlers } from './handlers'
import { parseOptions } from './options'
import { DemoProject } from './project'

const PATH = '/home/dev/code/harbor'

function setup() {
  const options = parseOptions(new URLSearchParams())
  const project = new DemoProject(options)
  const seen = (id: string): SeenIssue => {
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

  it('names what keeps an issue from closing', async () => {
    const { handlers, project, seen } = setup()
    const blocked = [...project.tasks.values()].find(task => task.status !== 'closed' && project.openBlockers(task).length > 0)!
    const close = (force: boolean) => ({ kind: 'close', reason: null, force }) as const
    const [refused] = await handlers.changeIssues(PATH, [seen(blocked.id)], close(false))
    expect(refused.outcome).toMatchObject({ kind: 'failed', refusal: { blockers: project.openBlockers(blocked) } })
    const [closed] = await handlers.changeIssues(PATH, [seen(blocked.id)], close(true))
    expect(closed.outcome.kind).toBe('changed')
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

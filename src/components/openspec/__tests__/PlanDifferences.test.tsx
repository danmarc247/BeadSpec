// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Task, TaskDifference } from '../../../bindings'
import { invalidateProjectData } from '../../../hooks/projectInvalidation'
import { useProjectStore } from '../../../hooks/useProject'
import { useWorkspaceStore } from '../../../stores/workspace'
import { button, cleanupApps, click, findButton, mockCommands, renderApp, settle } from '../../../test/renderApp'
import { HARBOR } from '../../../test/app'
import { PlanDifferences } from '../PlanDifferences'

const PROJECT = '/projects/harbor'
const CHANGE = 'add-berth-reservations'

const issue = (id: string, status = 'open'): Task => ({ ...HARBOR.tasks[0], id, title: `Issue ${id}`, status })
const ticked = (...issue_ids: string[]): TaskDifference =>
  ({ change: CHANGE, kind: 'ticked_but_open', file: 'tasks.md', line: 8, task: '2.1 Search endpoint', issue_ids })

/** A project whose answers follow from what was closed, like the real one. */
function backend(differences: TaskDifference[], issues: Task[]) {
  const status = new Map(issues.map(({ id, status }) => [id, status]))
  const tasks = () => issues.map(task => ({ ...task, status: status.get(task.id)! }))
  return mockCommands({
    list_tasks: () => ({ tasks: tasks(), total_count: issues.length, revision: 1 }),
    list_plan_differences: () => differences
      .map(difference => ({ ...difference, issue_ids: difference.issue_ids.filter(id => status.get(id) !== 'closed') }))
      .filter(difference => difference.issue_ids.length > 0),
    change_issues: ({ issues: seen }) => (seen as { id: string }[]).map(({ id }) => {
      const { priority, assignee, labels, task_type } = issues.find(task => task.id === id)!
      const state = { id, issue_type: task_type, priority, assignee, labels, defer_until: null, close_reason: null, revision: 'r1', updated_at: null }
      const before = { ...state, status: status.get(id)! }
      status.set(id, 'closed')
      return { id, outcome: { kind: 'changed', before, after: { ...state, status: 'closed', revision: 'r2' } } }
    }),
  })
}

const rows = (host: HTMLElement) => host.querySelectorAll('section > ul > li')
const asked = (calls: { command: string }[]) => calls.filter(call => call.command === 'list_plan_differences').length

beforeEach(() => {
  useProjectStore.setState({ activeProject: PROJECT })
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState())
})
afterEach(cleanupApps)

describe('PlanDifferences', () => {
  it('states both facts and links to the task and the issue', async () => {
    backend([ticked('harbor-1')], [issue('harbor-1', 'in_progress')])
    const { host } = await renderApp(<PlanDifferences project={PROJECT} change={CHANGE} />)
    await settle()

    expect(host.textContent).toContain('2.1 Search endpoint')
    expect(host.textContent).toContain('Ticked')
    expect(host.textContent).toContain('In Progress')
    expect(host.innerHTML).not.toContain('--color-warning')

    await click(button('tasks.md, line 8'))
    await click(button('harbor-1'))
    const tabs = JSON.stringify(useWorkspaceStore.getState())
    expect(tabs).toContain('tasks.md')
    expect(tabs).toContain('harbor-1')
  })

  it('closes the issue only when somebody chooses so, and then has nothing left to show', async () => {
    const calls = backend([ticked('harbor-1')], [issue('harbor-1')])
    const { host } = await renderApp(<PlanDifferences project={PROJECT} change={CHANGE} />)
    await settle()
    expect(calls.some(call => call.command === 'change_issues')).toBe(false)

    await click(button('Close issue harbor-1'))
    await settle()
    const change = calls.find(call => call.command === 'change_issues')
    expect(change?.args).toMatchObject({ projectPath: PROJECT, change: { kind: 'close', force: false } })
    expect(host.textContent).toBe('')
  })

  it('offers no action when it is unclear what belongs together', async () => {
    backend([
      { change: CHANGE, kind: 'text_changed', file: 'tasks.md', line: 3, task: '1.1 New words', issue_ids: ['harbor-1'] },
      { change: CHANGE, kind: 'unclear', file: 'tasks.md', line: 4, task: '1.2 Twice', issue_ids: ['harbor-2', 'harbor-3'] },
      { change: CHANGE, kind: 'not_in_tasks', file: null, line: null, task: null, issue_ids: ['harbor-4'] },
    ], ['harbor-1', 'harbor-2', 'harbor-3', 'harbor-4'].map(id => issue(id)))
    const { host } = await renderApp(<PlanDifferences project={PROJECT} change={CHANGE} />)
    await settle()
    for (const id of ['harbor-1', 'harbor-2', 'harbor-3', 'harbor-4']) expect(button(id)).toBeTruthy()
    expect(host.textContent).toContain('Issue harbor-4')
    expect(findButton(/^Close issue/)).toBeUndefined()
  })

  it('names and opens the task file of another workflow', async () => {
    backend([{ ...ticked('harbor-1'), file: 'work/page.md' }], [issue('harbor-1')])
    await renderApp(<PlanDifferences project={PROJECT} change={CHANGE} />)
    await settle()
    await click(button('work/page.md, line 8'))
    expect(JSON.stringify(useWorkspaceStore.getState())).toContain('work/page.md')
  })

  it('shows only the first few of many until asked', async () => {
    const ids = Array.from({ length: 12 }, (_, i) => `harbor-${i + 1}`)
    backend(ids.map(id => ({ ...ticked(id), task: `Task of ${id}` })), ids.map(id => issue(id)))
    const { host } = await renderApp(<PlanDifferences project={PROJECT} change={CHANGE} />)
    await settle()
    expect(rows(host)).toHaveLength(5)
    await click(button('Show all 12'))
    expect(rows(host)).toHaveLength(12)
  })

  it('shows only what concerns one issue', async () => {
    backend([ticked('harbor-1', 'harbor-2'), { ...ticked('harbor-3'), task: '3.1 Other' }], ['harbor-1', 'harbor-2', 'harbor-3'].map(id => issue(id)))
    const { host } = await renderApp(<PlanDifferences project={PROJECT} change={CHANGE} issueId="harbor-1" />)
    await settle()
    expect(host.textContent).toContain('2.1 Search endpoint')
    expect(host.textContent).not.toContain('3.1 Other')
  })

  it('takes no room when tasks and issues agree', async () => {
    backend([], [])
    const { host } = await renderApp(<PlanDifferences project={PROJECT} change={CHANGE} />)
    await settle()
    expect(host.textContent).toBe('')
  })

  it('says that it could not compare, and tries again', async () => {
    let fails = true
    mockCommands({
      list_tasks: () => ({ tasks: [], total_count: 0, revision: 1 }),
      list_plan_differences: () => { if (fails) throw 'database is locked'; return [] },
    })
    const { host } = await renderApp(<PlanDifferences project={PROJECT} change={CHANGE} />)
    await settle()
    expect(host.textContent).toContain('database is locked')
    fails = false
    await click(button('Try again'))
    expect(host.textContent).toBe('')
  })

  it('follows changes of the issues', async () => {
    const calls = backend([ticked('harbor-1')], [issue('harbor-1')])
    const { client } = await renderApp(<PlanDifferences project={PROJECT} change={CHANGE} />)
    await settle()
    expect(asked(calls)).toBe(1)
    await invalidateProjectData(client, PROJECT)
    await settle()
    expect(asked(calls)).toBe(2)
  })
})

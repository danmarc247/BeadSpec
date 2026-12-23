import { describe, expect, it } from 'vitest'
import { createHandlers } from './handlers'
import { parseOptions } from './options'
import { DemoProject } from './project'

const PATH = '/home/dev/code/harbor'

function setup(query = '') {
  const options = parseOptions(new URLSearchParams(query))
  const project = new DemoProject(options)
  return { handlers: createHandlers(options, project), project }
}

function list(query: string, ...args: [status: string[] | null, labels: string[] | null]) {
  const { handlers } = setup(query)
  return Promise.resolve(handlers.listTasks(PATH, null, args[0], args[1], null, null))
}

describe('parseOptions', () => {
  it('uses safe defaults', () => {
    expect(parseOptions(new URLSearchParams())).toMatchObject({ scenario: 'default', issues: 0, changes: 0, delay: 0 })
  })

  it('names the valid values when an option is misspelt', () => {
    expect(() => parseOptions(new URLSearchParams('scenario=eror'))).toThrow(/scenario=eror.*connect-error/s)
    expect(() => parseOptions(new URLSearchParams('issues=lots'))).toThrow(/issues=lots/)
  })
})

// These rules mirror filter_tasks() in src-tauri/src/commands/read.rs.
describe('listTasks', () => {
  it('ORs statuses, ANDs labels and counts only the matches', async () => {
    const { tasks, total_count } = await list('', ['open', 'blocked'], ['area:api', 'branch:main'])
    expect(tasks.length).toBeGreaterThan(0)
    expect(total_count).toBe(tasks.length)
    for (const task of tasks) {
      expect(['open', 'blocked']).toContain(task.status)
      expect(task.labels).toEqual(expect.arrayContaining(['area:api', 'branch:main']))
    }
  })

  it('sorts by priority descending when no order is given', async () => {
    const { tasks } = await list('', null, null)
    const priorities = tasks.map(t => t.priority)
    expect(priorities).toEqual([...priorities].sort((a, b) => b - a))
  })

  it('adds generated issues and changes on request', async () => {
    const { handlers } = setup('issues=500&changes=40')
    const base = setup().handlers
    const [large, small] = await Promise.all([handlers, base].map(h => h.listTasks(PATH, null, null, null, null, null)))
    expect(large.total_count - small.total_count).toBe(500)
    const [many, few] = await Promise.all([handlers, base].map(h => h.listChanges(PATH)))
    expect(many.length - few.length).toBe(40)

    const generated = many.find(change => !few.some(other => other.name === change.name))!
    const progress = await handlers.getChangeBeadsProgress(PATH, generated.slug)
    expect(progress.total).toBeGreaterThan(0)
  })
})

describe('listReadyIssues', () => {
  it('leaves out blocked work and system records, and follows the ledger', async () => {
    const { handlers } = setup()
    const { tasks } = await handlers.listTasks(PATH, null, null, null, null, null)
    expect(tasks.filter(t => t.is_system).map(t => t.task_type).sort()).toEqual(['gate', 'message', 'molecule'])

    const ready = async () => new Map((await handlers.listReadyIssues(PATH)).map(r => [r.task.id, r]))
    const before = await ready()
    expect([...before.values()].every(r => r.task.status === 'open' && !r.task.is_system)).toBe(true)
    expect(before.has('harbor-j7n')).toBe(false)
    expect(before.get('harbor-k4p')).toMatchObject({ reason: 'no blocking dependencies', unblocks: ['harbor-j7n'] })

    await handlers.changeTaskStatus(PATH, 'harbor-k4p', 'closed', false)
    expect((await ready()).get('harbor-j7n')).toMatchObject({ reason: '1 blocker(s) resolved', unblocked_by: ['harbor-k4p'] })
  })
})

describe('writes', () => {
  it('shows a created and labelled issue in later reads', async () => {
    const { handlers } = setup()
    const { output } = await handlers.createTask(PATH, 'Paint the harbour office', null, 1, null)
    const id = output.replace('Created issue: ', '')
    await handlers.addLabel(PATH, id, 'area:paint')

    const { tasks } = await handlers.listTasks(PATH, null, null, ['area:paint'], null, null)
    expect(tasks.map(t => t.title)).toEqual(['Paint the harbour office'])
  })

  it('keeps both ends of a dependency in step', async () => {
    const { handlers } = setup()
    await handlers.linkDependency(PATH, 'harbor-e8m', 'harbor-b31')
    expect((await handlers.getTask(PATH, 'harbor-b31')).dependents).toContain('harbor-e8m')
    await handlers.unlinkDependency(PATH, 'harbor-e8m', 'harbor-b31')
    expect((await handlers.getTask(PATH, 'harbor-b31')).dependents).not.toContain('harbor-e8m')
    await handlers.linkDependency(PATH, 'harbor-e8m', 'harbor-b31')
    await handlers.deleteTask(PATH, 'harbor-b31')
    expect((await handlers.getTask(PATH, 'harbor-e8m')).dependencies).toEqual([])
  })

  it('lists decisions the way bd does and closes them when answered', async () => {
    const { handlers } = setup()
    const waiting = async () => JSON.parse(await handlers.bdHumanList(PATH)) as { id: string; description: string }[]
    const [first] = await waiting()
    expect(first.description).toBe((await handlers.getTask(PATH, first.id)).description)
    await handlers.bdHumanRespond(PATH, first.id, 'Use the north pier')
    expect((await handlers.getTask(PATH, first.id)).status).toBe('closed')
    expect((await waiting()).map(item => item.id)).not.toContain(first.id)
  })

  it('records comments in the history', async () => {
    const { handlers } = setup()
    await handlers.addComment(PATH, 'harbor-9k2.2', 'Ready for review')
    const history = await handlers.getTaskHistory(PATH, 'harbor-9k2.2')
    expect(history[history.length - 1]).toMatchObject({ entry_type: 'comment', body: 'Ready for review' })
  })

  // The statuses that the detail view, the row picker and the bulk toolbar offer.
  const OFFERED = ['open', 'in_progress', 'blocked', 'closed']

  it.each([...OFFERED, 'deferred'])('changes an issue that is %s to every offered status', async from => {
    for (const to of OFFERED) {
      const { handlers, project } = setup()
      project.setField('harbor-e8m', 'status', from)
      await handlers.changeTaskStatus(PATH, 'harbor-e8m', to, false)
      expect((await handlers.getTask(PATH, 'harbor-e8m')).status).toBe(to)
    }
  })

  it('changes several issues at once', async () => {
    const { handlers } = setup()
    const { tasks } = await handlers.listTasks(PATH, null, null, null, null, null)
    await Promise.all(tasks.map(task => handlers.changeTaskStatus(PATH, task.id, 'open', false)))
    const after = await handlers.listTasks(PATH, null, null, null, null, null)
    expect(new Set(after.tasks.map(task => task.status))).toEqual(new Set(['open']))
  })

  it('refuses to close a blocked issue unless forced', async () => {
    const { handlers } = setup()
    const close = (force: boolean) => (async () => handlers.changeTaskStatus(PATH, 'harbor-j7n', 'closed', force))()
    await expect(close(false)).rejects.toThrow('blocked by open issues [harbor-k4p]')
    expect((await handlers.getTask(PATH, 'harbor-j7n')).status).toBe('open')
    await close(true)
    expect((await handlers.getTask(PATH, 'harbor-j7n')).status).toBe('closed')
  })

  it('pages, summarizes, counts, and tracks issue revisions', async () => {
    const { handlers } = setup('issues=20&changes=5')
    const rev1 = await handlers.getIssueRevision(PATH)
    const page1 = await handlers.listTasksPage(PATH, null, ['open'], null, 'priority', 'asc', 0, 5)
    expect(page1.tasks.length).toBe(5)
    expect(page1.total_count).toBeGreaterThan(5)
    expect(page1.has_more).toBe(true)
    expect(page1.revision).toBe(rev1)

    const counts = await handlers.getTaskCounts(PATH, null)
    expect(counts.total).toBeGreaterThanOrEqual(page1.total_count)
    expect(counts.by_status.open).toBe(page1.total_count)

    const summary = await handlers.getTaskSummaries(PATH, ['harbor-9k2.1', 'harbor-9k2.1', 'nonexistent'])
    expect(summary.tasks.map(t => t.id)).toEqual(['harbor-9k2.1'])
    expect(summary.missing).toEqual(['nonexistent'])
    expect(summary.tasks[0].links).toContainEqual({ id: 'harbor-9k2', kind: 'parent-child', outgoing: true })
    expect(summary.tasks[0].links).toContainEqual({ id: 'harbor-9k2.2', kind: 'blocks', outgoing: false })

    const changeSummaries = await handlers.listChangeSummaries(PATH)
    expect(changeSummaries.beads_error).toBeNull()
    expect(changeSummaries.changes.length).toBeGreaterThan(5)

    await handlers.createTask(PATH, 'Bump revision', null, 2, null)
    const rev2 = await handlers.getIssueRevision(PATH)
    expect(rev2).toBeGreaterThan(rev1)
  })
})

// These rules mirror plan_sync() in src-tauri/src/openspec_tasks.rs.
describe('listPlanDifferences', () => {
  it('has one ticked task with an open issue, until the issue is closed', async () => {
    const { handlers, project } = setup()
    const differences = () => handlers.listPlanDifferences(PATH, 'add-berth-reservations')
    expect(await differences()).toEqual([{
      change: 'add-berth-reservations', kind: 'ticked_but_open', line: 8,
      task: '2.1 Expose reservation search endpoint', issue_ids: ['harbor-9k2.3'],
    }])
    project.setField('harbor-9k2.3', 'status', 'closed')
    expect(await differences()).toEqual([])
  })
})

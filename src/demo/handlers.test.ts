import { describe, expect, it } from 'vitest'
import type { IssueChange } from '../bindings'
import { createHandlers } from './handlers'
import { parseOptions } from './options'
import { DemoProject } from './project'

const PATH = '/home/dev/code/harbor'

function setup(query = '') {
  const options = parseOptions(new URLSearchParams(query))
  const project = new DemoProject(options)
  const handlers = createHandlers(options, project)
  /** Sets the status of issues the way the app does. */
  const setStatus = (status: string, ...ids: string[]) => {
    const change: IssueChange = status === 'closed' ? { kind: 'close', reason: null, force: true } : { kind: 'status', status }
    return handlers.changeIssues(PATH, ids.map(id => project.get(id)).map(({ id, status, priority, assignee }) => ({ id, status, priority, assignee })), change)
  }
  const create = (title: string, labels: string[] = []) => handlers.createIssue(PATH, {
    title, description: '', issue_type: 'task', priority: 1, assignee: null, labels, parent: null,
  })
  return { handlers, project, setStatus, create }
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
    const { handlers, setStatus } = setup()
    const { tasks } = await handlers.listTasks(PATH, null, null, null, null, null)
    expect(tasks.filter(t => t.is_system).map(t => t.task_type).sort()).toEqual(['gate', 'message', 'molecule'])

    const ready = async () => new Map((await handlers.listReadyIssues(PATH)).map(r => [r.task.id, r]))
    const before = await ready()
    expect([...before.values()].every(r => r.task.status === 'open' && !r.task.is_system)).toBe(true)
    expect(before.has('harbor-j7n')).toBe(false)
    expect(before.get('harbor-k4p')).toMatchObject({ reason: 'no blocking dependencies', unblocks: ['harbor-j7n'] })

    await setStatus('closed', 'harbor-k4p')
    expect((await ready()).get('harbor-j7n')).toMatchObject({ reason: '1 blocker(s) resolved', unblocked_by: ['harbor-k4p'] })
  })
})

describe('writes', () => {
  it('shows a created and labelled issue in later reads', async () => {
    const { handlers, create } = setup()
    const id = await create('Paint the harbour office')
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
    await handlers.runAction(PATH, { action: 'beads.delete', issues: ['harbor-b31'], values: {} }, null)
    expect((await handlers.getTask(PATH, 'harbor-e8m')).dependencies).toEqual([])
  })

  it('lists questions and closes them when answered', async () => {
    const { handlers } = setup()
    const waiting = async () => (await handlers.getNeedsYou(PATH)).items.filter(item => item.kind === 'question')
    const [first] = await waiting()
    expect(first.text).toBe((await handlers.getTask(PATH, first.id)).description)
    expect(await handlers.answerQuestion(PATH, first.id, 'Use the north pier', 'close', false)).toEqual({ kind: 'done' })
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
      const { handlers, project, setStatus } = setup()
      project.setField('harbor-e8m', 'status', from)
      await setStatus(to, 'harbor-e8m')
      expect((await handlers.getTask(PATH, 'harbor-e8m')).status).toBe(to)
    }
  })

  it('changes several issues at once', async () => {
    const { handlers, setStatus } = setup()
    const { tasks } = await handlers.listTasks(PATH, null, null, null, null, null)
    await setStatus('open', ...tasks.map(task => task.id))
    const after = await handlers.listTasks(PATH, null, null, null, null, null)
    expect(new Set(after.tasks.map(task => task.status))).toEqual(new Set(['open']))
  })

  it('summarizes issues and tracks their revision', async () => {
    const { handlers, create } = setup('issues=20&changes=5')
    const rev1 = await handlers.getIssueRevision(PATH)
    expect((await handlers.listTasks(PATH, null, null, null, null, null)).revision).toBe(rev1)

    const summary = await handlers.getTaskSummaries(PATH, ['harbor-9k2.1', 'harbor-9k2.1', 'nonexistent'])
    expect(summary.tasks.map(t => t.id)).toEqual(['harbor-9k2.1'])
    expect(summary.missing).toEqual(['nonexistent'])
    expect(summary.tasks[0].links).toContainEqual({ id: 'harbor-9k2', kind: 'parent-child', outgoing: true })
    expect(summary.tasks[0].links).toContainEqual({ id: 'harbor-9k2.2', kind: 'blocks', outgoing: false })

    const changeSummaries = await handlers.listChangeSummaries(PATH)
    expect(changeSummaries.beads_error).toBeNull()
    expect(changeSummaries.changes.length).toBeGreaterThan(5)

    await create('Bump revision')
    const rev2 = await handlers.getIssueRevision(PATH)
    expect(rev2).toBeGreaterThan(rev1)
  })
})

// These rules mirror check_program_path() in src-tauri/src/commands/app.rs.
describe('validateBinaryPath', () => {
  it.each([
    ['/usr/local/bin/bd', null], ['', null], ['bd', 'Enter the full path of the program.'],
    ['/usr/local/bin/', 'This is a folder. Enter the path of the program in it.'], ['/usr/local/bin/bb', 'There is no file at this path.'],
  ])('checks "%s"', async (path, problem) => {
    const { handlers } = setup()
    const check = async () => handlers.validateBinaryPath('bd', path)
    expect(await check().catch(String)).toBe(problem)
  })
})

// These rules mirror plan_sync() in src-tauri/src/openspec_tasks.rs.
describe('listPlanDifferences', () => {
  it('has a ticked task with an open issue, until the issue is closed', async () => {
    const { handlers, project } = setup()
    const differences = () => handlers.listPlanDifferences(PATH, 'add-berth-reservations')
    const others = [
      { change: 'add-berth-reservations', kind: 'text_changed', file: 'tasks.md', line: 13, task: '3.1 Reservation calendar with one row per berth', issue_ids: ['harbor-9k2.4'] },
      { change: 'add-berth-reservations', kind: 'not_in_tasks', file: null, line: null, task: null, issue_ids: ['harbor-9k2.5'] },
    ]
    expect(await differences()).toEqual([{
      change: 'add-berth-reservations', kind: 'ticked_but_open', file: 'tasks.md', line: 8,
      task: '2.1 Expose reservation search endpoint', issue_ids: ['harbor-9k2.3'],
    }, ...others])
    project.setField('harbor-9k2.3', 'status', 'closed')
    expect(await differences()).toEqual(others)
  })
})

// These rules mirror src-tauri/src/commands/openspec/import.rs.
describe('importing a change', () => {
  const CHANGE = 'add-berth-reservations'

  it('creates and renames what was chosen, once, and takes it back', async () => {
    const { handlers, project } = setup()
    const before = project.tasks.size
    const preview = await handlers.previewImport(PATH, CHANGE)
    expect(preview.tasks.map(({ number, state, after }) => [number, state, after])).toEqual([
      ['1.1', 'linked', []], ['1.2', 'linked', []], ['2.1', 'linked', []], ['2.2', 'new', [4]], ['3.1', 'rewritten', []], ['3.2', 'new', [9]],
    ])
    const choices = { fingerprint: preview.fingerprint, create: [{ line: 9, after: [4] }, { line: 14, after: [9] }], rename: ['harbor-9k2.4'] }
    const { created, undo } = await handlers.runImport(PATH, CHANGE, choices)
    expect(project.get(created[0])).toMatchObject({ title: '2.2 Return 409 with the conflicting reservation (after 1.2)', dependencies: ['harbor-9k2.2'], parent: 'harbor-9k2' })
    expect(project.get('harbor-9k2.4').title).toBe('3.1 Reservation calendar with one row per berth')
    expect(() => handlers.runImport(PATH, CHANGE, choices)).toThrow()

    const again = await handlers.previewImport(PATH, CHANGE)
    expect(again.tasks.every(({ state }) => state === 'linked')).toBe(true)
    expect(await handlers.undoImport(PATH, undo!)).toEqual({ kind: 'undone' })
    expect(project.tasks.size).toBe(before)
    expect(project.get('harbor-9k2.4').title).toBe('Reservation calendar view')
  })

  it('makes an epic for a change without one, and keeps an import that was worked on', async () => {
    const { handlers, project } = setup()
    const { fingerprint } = await handlers.previewImport(PATH, 'rotate-webhook-keys')
    const { epic_created, created, undo } = await handlers.runImport(PATH, 'rotate-webhook-keys', { fingerprint, create: [{ line: 3, after: [] }], rename: [] })
    expect(epic_created).toBe(true)
    project.setField(created[0], 'status', 'in_progress')
    expect(await handlers.undoImport(PATH, undo!)).toEqual({ kind: 'changed_since', ids: created })
    expect(project.tasks.has(created[0])).toBe(true)
  })
})

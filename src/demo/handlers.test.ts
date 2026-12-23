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
})

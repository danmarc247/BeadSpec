// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TaskDetail, TaskSummary } from '../../bindings'
import { DemoProject } from '../../demo/project'
import { PROJECT, button, cleanup, click, queryButton, renderApp } from '../gitnexus/__tests__/harness'
import { DependencyGraphTab } from './DependencyGraphTab'

const stored = new Map<string, string>()
const storage = { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value) } }

beforeEach(() => stored.clear())
afterEach(cleanup)

const demo = new DemoProject({ scenario: 'default', issues: 0, changes: 0, requirements: 0, runs: 0 })
const FOCUS = 'harbor-9k2.2'

async function show(id = FOCUS, summaries: (ids: string[]) => unknown = ids => demo.summaries(ids), width = 900) {
  const task = demo.get(id) as TaskDetail
  vi.stubGlobal('localStorage', storage)
  const app = await renderApp(<DependencyGraphTab task={task} project={PROJECT} />, {
    get_task_summaries: ({ ids }) => summaries(ids as string[]),
  }, { width })
  return { ...app, card: (title: string) => [...app.host.querySelectorAll('.react-flow__node')].find(node => node.textContent?.includes(title))! }
}

/** The project of the demo with one item changed. */
const withItem = (id: string, patch: Partial<TaskSummary>) => (ids: string[]) => {
  const response = demo.summaries(ids)
  return { ...response, tasks: response.tasks.map(task => (task.id === id ? { ...task, ...patch } : task)) }
}

describe('dependency graph', () => {
  it('explains itself in one sentence and names its columns', async () => {
    const { host } = await show()
    expect(host.textContent).toContain('Nothing stands in its way. One item can start when it is closed, and one more also waits for something else.')
    expect([...host.querySelectorAll('h3')].map(heading => heading.textContent)).toEqual(['Needed first', 'This item', 'Can start after it'])
    expect(host.textContent).not.toContain('Two clerks can reserve')
  })

  it('has no overview map when everything fits', async () => {
    const { host } = await show()
    expect(host.querySelectorAll('.react-flow__node-card')).toHaveLength(4)
    expect(host.querySelector('.react-flow__minimap')).toBeNull()
  })

  it('uses amber for nothing that only waits, is closed or has a middle priority', async () => {
    const { host, card } = await show()
    expect(host.innerHTML).not.toMatch(/color-warning|amber|orange/)
    expect(card('Email the skipper').textContent).toMatch(/Waits for this$/)
    expect(card('Reservation calendar').textContent).toContain('Waits for this +1')
    expect(card('Add reservation table').textContent).toContain('Closed')
    expect(card('Add reservation table').innerHTML).not.toContain('opacity-5')
  })

  it('marks an item that is blocked without anything to wait for', async () => {
    const { card } = await show(FOCUS, withItem('harbor-9k2.1', { status: 'blocked' }))
    expect(card('Add reservation table').textContent).toContain('Blocked')
    expect(card('Add reservation table').innerHTML).toContain('color-warning')
  })

  it('names the item it is part of without drawing it as needed first', async () => {
    const { card } = await show()
    expect(card('Berth reservations v2')).toBeUndefined()
    expect(button('Berth reservations v2')).toBeTruthy()
  })

  it('opens an item from its card, which is a button', async () => {
    const { card } = await show()
    await click(card('Email the skipper').querySelector('button')!)
    expect(window.location.hash).not.toBe('#')
    expect(card('Reject overlapping').querySelector('button')).toBeNull()
    expect(card('Reject overlapping').querySelector('[aria-current="true"]')).not.toBeNull()
  })

  it('shows the same items as a list, also the links that hold nothing up, and remembers the choice', async () => {
    const { host } = await show()
    await click(button('Show as list'))
    expect(host.querySelector('.react-flow')).toBeNull()
    const groups = [...host.querySelectorAll('section')].map(group => [group.getAttribute('aria-label'), group.querySelectorAll('li').length])
    expect(groups).toEqual([['Needed first', 1], ['This item', 1], ['Can start after it', 2], ['Part of', 1]])
    await cleanup()
    const again = await show()
    expect(again.host.querySelector('.react-flow')).toBeNull()
    expect(button('Show as graph')).toBeTruthy()
  })

  it('starts as a list in a narrow pane', async () => {
    const { host } = await show(FOCUS, undefined, 420)
    expect(host.querySelector('.react-flow')).toBeNull()
    expect(button('Show as graph')).toBeTruthy()
  })

  it('starts as a list when many items hang on it', async () => {
    const many = Array.from({ length: 60 }, (_, i) => `harbor-m${i}`)
    const { host } = await show(FOCUS, ids => ({
      revision: 1,
      missing: [],
      tasks: ids.map(id => ({
        id, title: `Item ${id}`, status: 'open', priority: 2, task_type: 'task', dependencies: [], dependents: [],
        links: id === FOCUS ? many.map(other => ({ id: other, kind: 'blocks', outgoing: false })) : [{ id: FOCUS, kind: 'blocks', outgoing: true }],
      })),
    }))
    expect(host.querySelector('.react-flow')).toBeNull()
    expect(host.querySelectorAll('li')).toHaveLength(61)
    await click(button('Show as graph'))
    expect(host.querySelector('.react-flow')).not.toBeNull()
  })

  it('shows and hides what is further away', async () => {
    const { host } = await show('harbor-9k2.4')
    expect(host.textContent).not.toContain('Add reservation table')
    await click(button(/^Show 1 more needed before 9k2\.2/))
    expect(host.textContent).toContain('Add reservation table')
    await click(button(/^Hide the items needed before 9k2\.2/))
    expect(host.textContent).not.toContain('Add reservation table')
  })

  it('says when loading failed and tries again', async () => {
    let fail = true
    const { host } = await show(FOCUS, ids => {
      if (fail) throw 'connection lost'
      return demo.summaries(ids)
    })
    // The query itself tries again a few times before it gives up.
    await new Promise(resolve => setTimeout(resolve, 8000))
    expect(host.textContent).toContain('Could not load the dependencies')
    fail = false
    await click(button('Try again'))
    expect(host.textContent).toContain('Nothing stands in its way.')
  }, 20_000)

  it('has a plain empty state', async () => {
    const free = [...demo.tasks.values()].find(task => task.dependencies.length + task.dependents.length === 0)!
    const { host } = await show(free.id)
    expect(host.textContent).toContain('No dependencies')
    expect(queryButton('Show as list')).toBeUndefined()
  })
})

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HARBOR, closeApp, click, find, renderApp } from '../../test/app'

afterEach(closeApp)

const pane = () => document.querySelector('[data-tour="start-here"]')!

describe('the start page of an empty pane', () => {
  it('offers three items and opens the one that is picked', async () => {
    const app = await renderApp()
    const buttons = [...pane().querySelectorAll('li button')]
    expect(buttons).toHaveLength(3)
    expect(pane().textContent).toContain('Where do you want to start?')
    await click(buttons[0] as HTMLElement)
    const opened = HARBOR.tasks.find(task => buttons[0].textContent!.includes(task.title))!
    expect(app.activeTab()).toBe(opened.id)
  })

  it('offers the question that comes first in Needs you, and none that is put off', async () => {
    const [first, second, third] = HARBOR.tasks
    const question = (task: typeof first, holds: number) => ({
      kind: 'question', id: task.id, title: task.title, issue_type: 'task', status: 'open', assignee: null, priority: task.priority,
      since: null, holds, text: null, reason: null, circle: [], finished_children: 0,
    })
    const tasks = [first, second, third].map(task => ({ ...task, status: 'open', labels: ['human'] }))
    await renderApp({
      tasks,
      handlers: {
        list_ready_issues: () => [],
        get_needs_you: () => ({ items: [question(first, 0), question(second, 3)], put_off: [], waiting_total: 0, revision: 1 }),
      },
    })
    await vi.waitFor(() => expect(pane()?.querySelector('li')).toBeTruthy())
    const rows = [...pane().querySelectorAll('li')]
    expect(rows).toHaveLength(1)
    expect(rows[0].textContent).toContain(second.title)
    expect(rows[0].textContent).toContain('Waits for your answer')
  })

  it('has no suggestions for a project without issues', async () => {
    await renderApp({ tasks: [], handlers: { list_ready_issues: () => [] } })
    await vi.waitFor(() => expect(pane()?.textContent).toContain('Nothing here yet'))
    expect(pane().querySelector('li')).toBeNull()
    await click(find('button', 'Create the first issue'))
    expect(find('[role=dialog]', /New issue/)).toBeTruthy()
  })

  it('leads on when no project is open', async () => {
    await renderApp({ project: null, handlers: { look_at_environment: () => ({ home: null, projects: [] }), list_ssh_hosts: () => [], list_wsl_distributions: () => ({ supported: false, distributions: [] }) } })
    await click(find('button', 'Add a project', pane()))
    expect(document.querySelector('[data-tour="add-project"]')).not.toBeNull()
  })

  it('offers Beads to a project that has only plans', async () => {
    const plans = { has_beads: false, has_openspec: true, has_gas_city: false, has_gitnexus: false, has_git: true, detected_trackers: [] }
    const doc = 'doc:berth-plan:proposal'
    const split = {
      kind: 'split', id: 's', direction: 'horizontal', sizes: [50, 50],
      children: [{ kind: 'leaf', id: 'a', tabs: [doc], activeTabId: doc, pinned: {} }, { kind: 'leaf', id: 'b', tabs: [], activeTabId: null, pinned: {} }],
    }
    const app = await renderApp({
      hash: { view: 'all' },
      stored: { workspace: { root: split, activePaneId: 'b', recentlyClosed: [] } },
      handlers: {
        detect_project_capabilities: () => plans, check_project_location: ({ address }) => ({ address, name: 'harbor', capabilities: plans }),
        list_ssh_hosts: () => [], list_wsl_distributions: () => ({ supported: false, distributions: [] }),
      },
    })
    await click(find('button', 'Set up Beads', pane()))
    expect(app.calls.filter(call => call.command === 'check_project_location').map(call => call.args)).toEqual([{ address: '/projects/harbor' }])
  })

  it('does not claim that no project is open while one is being opened', async () => {
    await renderApp({ handlers: { connect_project: () => new Promise(() => {}) } })
    expect(document.body.textContent).toContain('Connecting to harbor')
    expect(pane().textContent).not.toContain('No project is open')
  })

  it('marks the active pane only when there are several', async () => {
    const leaf = (id: string) => ({ kind: 'leaf', id, tabs: [], activeTabId: null, pinned: {} })
    await renderApp()
    expect(document.querySelector('[aria-label="Active pane"]')).toBeNull()
    await closeApp()
    const split = { kind: 'split', id: 's', direction: 'horizontal', sizes: [50, 50], children: [leaf('a'), leaf('b')] }
    await renderApp({ stored: { workspace: { root: split, activePaneId: 'a', recentlyClosed: [] } } })
    expect(document.querySelectorAll('[aria-label="Active pane"]')).toHaveLength(1)
    // An item opens in the pane whose suggestion was used, not in the one that was active.
    const other = find('div', 'Pane')
    const button = other.querySelector<HTMLElement>('li button')!
    await click(button)
    expect(find('div', 'Active pane').querySelector('[aria-label="Tabs"]')).not.toBeNull()
    expect(document.querySelector('[aria-label="Pane"] [data-tour="start-here"]')).not.toBeNull()
  })
})

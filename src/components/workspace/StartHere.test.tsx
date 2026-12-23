// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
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

  it('has no suggestions for a project without issues', async () => {
    await renderApp({ tasks: [], handlers: { list_ready_issues: () => [] } })
    expect(pane().textContent).toContain('Nothing here yet')
    expect(pane().querySelector('li')).toBeNull()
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
    expect(find('div', 'Active pane').querySelector('[role="tab"]')).not.toBeNull()
    expect(document.querySelector('[aria-label="Pane"] [data-tour="start-here"]')).not.toBeNull()
  })
})

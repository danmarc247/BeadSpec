// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { click, closeApp, find, press, renderApp, row, settle, text, type AppOptions } from '../../test/app'

afterEach(closeApp)

const names = (selector: string) => [...document.querySelectorAll(selector)].map(tab => tab.textContent!.replace(/ \(\d+\)$/, ''))
const nav = () => names('nav[aria-label="Main views"] button')
const issueTabs = () => names('[data-tour=issue-tab]')
const healthTabs = () => names('[data-tab^="health."]')
const openTab = () => document.querySelector('nav[aria-label="Main views"] [aria-current=page]')?.textContent
const saved = () => JSON.parse(window.localStorage.getItem('beadspec:module-settings') ?? '{}') as { hidden?: string[] }
const tab = (key: string) => document.querySelector<HTMLElement>(`[data-tab="${key}"]`)!

async function hide(key: string) {
  await act(async () => { tab(key).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })) })
  await settle()
  await click(find('[role=menuitem]', 'Hide this tab'))
  await settle(10)
}
const hiddenModules = (hidden: string[]) => ({ hidden } as AppOptions['modules'])

describe('hiding a tab of the navigation', () => {
  it('opens the next one, gives it the focus, and brings everything back with Undo', async () => {
    await renderApp({ hash: { view: 'focus' } })
    await hide('view.focus')
    expect(nav()).not.toContain('Focus')
    expect(openTab()).toBe('Ready')
    expect(document.activeElement).toBe(tab('view.ready'))
    expect(saved().hidden).toEqual(['view.focus'])
    expect(text()).toContain('“Focus” is hidden')

    await click(find('button', 'Undo'))
    await settle(10)
    expect(openTab()).toBe('Focus')
    expect(document.activeElement).toBe(tab('view.focus'))
    expect(saved().hidden).toEqual([])
  })

  it('stays where it is when another tab is hidden', async () => {
    await renderApp({ hash: { view: 'all' } })
    await hide('view.ready')
    expect(openTab()).toBe('All')
  })

  it('has its menu on Shift+F10 and the menu key', async () => {
    await renderApp()
    for (const key of [{ key: 'F10', shiftKey: true }, { key: 'ContextMenu' }]) {
      await act(async () => tab('view.progress').focus())
      expect(await press(key)).toBe(true)
      expect(document.activeElement?.textContent).toBe('Hide this tab')
      await press({ key: 'Escape' })
      expect(document.querySelector('[role=menu]')).toBeNull()
    }
  })

  it('keeps the last tab and says why', async () => {
    const hidden = ['needs-you', 'focus', 'ready', 'board', 'progress', 'costs', 'health', 'activity', 'processes', 'memory', 'changes', 'gascity'].map(id => `view.${id}`)
    await renderApp({ modules: hiddenModules(hidden) })
    expect(nav()).toEqual(['All'])
    await act(async () => { tab('view.all').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })) })
    await settle()
    const entry = find('[role=menuitem]', /^Hide this tab/)
    expect(entry.getAttribute('aria-disabled')).toBe('true')
    expect(entry.textContent).toContain('The last tab stays.')
  })

  it('opens from a link, says that it is hidden, and can be shown again there', async () => {
    await renderApp({ hash: { view: 'activity' }, modules: hiddenModules(['view.activity']) })
    expect(openTab()).toBe('Activity')
    expect(text()).toContain('You hid this tab.')
    await click(find('button', 'All', find('nav', 'Main views')))
    expect(nav()).not.toContain('Activity')
    expect(text()).not.toContain('You hid this tab.')
    await click(document.querySelector('[aria-label="Choose tabs"]')!)
    expect(document.querySelector<HTMLElement>('[data-settings-section]')?.dataset.settingsSection).toBe('Your view')
  })

  it('opens the plans of a project without Beads, also with All hidden', async () => {
    let connected = () => {}
    await renderApp({
      modules: hiddenModules(['view.all']),
      handlers: {
        // Connecting takes a moment, and what the project has is unknown until then.
        connect_project: () => new Promise(resolve => { connected = () => resolve({ project_path: '/projects/harbor', project_id: 'p1', name: 'harbor', prefix: 'harbor', compatible: true, schema_message: '' }) }),
        detect_project_capabilities: () => ({ has_beads: false, has_openspec: true, has_gas_city: false, has_gitnexus: false, has_git: true, detected_trackers: [] }),
      },
    })
    await act(async () => connected())
    await settle()
    expect(openTab()).toBe('OpenSpec')
    expect(nav()).not.toContain('Focus')
  })

  it('shows it again from the note', async () => {
    await renderApp({ hash: { view: 'activity' }, modules: hiddenModules(['view.activity']) })
    await click(find('button', 'Show it again'))
    expect(text()).not.toContain('You hid this tab.')
    expect(saved().hidden).toEqual([])
    await settle(10)
    expect(document.activeElement).toBe(tab('view.activity'))
  })
})

describe('hiding a tab of an issue', () => {
  it('goes back to the details, which always stay', async () => {
    await renderApp()
    await click(row(document.querySelector('[data-issue-row]')!.getAttribute('data-issue-row')!))
    await press({ key: 'Enter' }, tab('issue.activity'))
    await act(async () => { tab('issue.activity').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })) })
    await settle()
    expect(tab('issue.activity').getAttribute('aria-selected')).toBe('true')
    await hide('issue.activity')
    expect(issueTabs()).toEqual(['Details', 'Dependencies', 'Code changes', 'Impact'])
    expect(tab('issue.details').getAttribute('aria-selected')).toBe('true')
    expect(text()).toContain('“Activity” is hidden in issues')
    expect(nav()).toContain('Activity')

    await click(find('button', 'Undo'))
    // The tab gets the focus back.
    await settle(10)
    expect(tab('issue.activity').getAttribute('aria-selected')).toBe('true')

    await act(async () => { tab('issue.details').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })) })
    await settle()
    expect(find('[role=menuitem]', /^Hide this tab/).textContent).toContain('This tab always stays.')
  })
})

const select = async (key: string) => {
  await act(async () => { tab(key).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })) })
  await settle()
}
const isOpen = (key: string) => tab(key).getAttribute('aria-selected') === 'true'

describe('hiding a tab that is not open', () => {
  it('stays on the open tab of an issue, also after Undo', async () => {
    await renderApp()
    await click(row(document.querySelector('[data-issue-row]')!.getAttribute('data-issue-row')!))
    await select('issue.code')
    await hide('issue.activity')
    expect(isOpen('issue.code')).toBe(true)
    expect(document.activeElement).toBe(tab('issue.code'))
    await click(find('button', 'Undo'))
    await settle(10)
    expect(isOpen('issue.code')).toBe(true)
    expect(issueTabs()).toContain('Activity')
  })

  it('stays on the open tab of Health, also after Undo', async () => {
    await renderApp({ hash: { view: 'health', healthTab: 'reviews' } })
    await hide('health.checks')
    expect(isOpen('health.reviews')).toBe(true)
    await click(find('button', 'Undo'))
    await settle(10)
    expect(isOpen('health.reviews')).toBe(true)
    expect(healthTabs()).toContain('Checks')
  })
})

describe('hiding a tab of Health', () => {
  it('opens the first one that is left', async () => {
    await renderApp({ hash: { view: 'health' }, modules: hiddenModules(['health.findings']) })
    expect(healthTabs()).toEqual(['Checks', 'Formulas', 'Sessions', 'Reviews'])
    await hide('health.checks')
    expect(healthTabs()).toEqual(['Formulas', 'Sessions', 'Reviews'])
    expect(tab('health.formulas').getAttribute('aria-selected')).toBe('true')
  })
})

describe('the switches in Settings', () => {
  const toggle = (name: string) => find('[role=switch]', name)
  const isOn = (name: string) => toggle(name).getAttribute('aria-checked') === 'true'
  const openSettings = () => click(find('button', 'Settings'))

  it('hide a tab, move on from an open one, and go back to the usual ones', async () => {
    await renderApp({ hash: { view: 'focus' } })
    await openSettings()
    await click(toggle('Focus tab'))
    await click(toggle('Impact in issues'))
    expect(openTab()).toBe('Ready')
    expect(saved().hidden).toEqual(['view.focus', 'issue.impact'])
    expect(text()).toContain('You changed some of the parts or tabs below.')
    await click(find('button', 'Use the usual ones again'))
    expect(isOn('Focus tab')).toBe(true)
    expect(saved().hidden).toEqual([])
  })

  it('show the tabs of a part that is off as off, and keep their own setting', async () => {
    await renderApp({ modules: hiddenModules(['issue.impact']) })
    await openSettings()
    await click(toggle('Git & PR / Code views'))
    for (const name of ['Code flows tab', 'Code changes in issues', 'Impact in issues']) {
      expect(isOn(name), name).toBe(false)
      expect(toggle(name).getAttribute('aria-disabled')).toBe('true')
    }
    await click(toggle('Git & PR / Code views'))
    expect(isOn('Code flows tab')).toBe(true)
    expect(isOn('Impact in issues')).toBe(false)
  })

  it('keep the last tab, also when it belongs to a part', async () => {
    const hidden = ['needs-you', 'all', 'focus', 'ready', 'board', 'progress', 'costs', 'health', 'activity', 'processes', 'memory', 'changes'].map(id => `view.${id}`)
    await renderApp({ modules: hiddenModules(hidden) })
    await openSettings()
    for (const name of ['Gas City', 'Gas City tab']) {
      await click(toggle(name))
      expect(isOn(name), name).toBe(true)
      expect(toggle(name).getAttribute('aria-disabled')).toBe('true')
    }
    expect(text()).toContain('It has the last tab, so it stays on.')
  })
})

describe('the count of a hidden Needs you', () => {
  const issue = (id: string) => ({
    kind: 'question', id, title: `Question ${id}`, issue_type: 'task', status: 'open', assignee: null, priority: 1,
    since: '2026-01-05T10:00:00Z', holds: 0, text: 'Which berth?', reason: null, circle: [], finished_children: 0,
  })
  const waits = { get_needs_you: () => ({ items: [issue('H-1'), issue('H-2')], put_off: [], waiting_total: 0, revision: 1 }) }

  it('moves to the bell, which opens the view', async () => {
    await renderApp({ hash: { view: 'all' }, modules: hiddenModules(['view.needs-you']), handlers: waits })
    expect(nav()).not.toContain('Needs you')
    const bell = find('button', /^Notifications/)
    expect(bell.getAttribute('aria-label')).toContain('2 items need you')
    await click(bell)
    await click(find('button', 'Open Needs you'))
    expect(text()).toContain('You hid this tab.')
  })

  it('stays at the tab while that is listed', async () => {
    await renderApp({ hash: { view: 'all' }, handlers: waits })
    expect(find('button', /^Notifications/).getAttribute('aria-label')).not.toContain('need you')
    expect(find('nav button', /^Needs you, 2 items/)).toBeTruthy()
  })
})

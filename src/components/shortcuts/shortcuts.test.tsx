// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HARBOR, click, closeApp, find, focus, press, renderApp, row, rowIds, settle, text, type } from '../../test/app'
import { changeableIssues, refusal } from '../../test/issues'
import type { PaneNode } from '../../stores/workspace'

afterEach(closeApp)

const FIRST = 'harbor-0ws'
const SECOND = 'harbor-tzl'
const THIRD = 'harbor-yrh'

const ctrl = (key: string, code: string, more: KeyboardEventInit = {}) => press({ key, code, ctrlKey: true, ...more })

function leaves(node: PaneNode): Array<Extract<PaneNode, { kind: 'leaf' }>> {
  return node.kind === 'leaf' ? [node] : node.children.flatMap(leaves)
}

function dialog(): HTMLElement | null {
  return document.querySelector('[role=dialog][data-state=open]')
}

const help = () => document.querySelector('aside[aria-label="Help"]')!.textContent

async function openShortcutList() {
  await ctrl('k', 'KeyK')
  await click(find('[role=dialog] button', 'Keyboard shortcuts'))
}

describe('app shortcuts', () => {
  it('opens the palette while typing, and Settings from there on', async () => {
    await renderApp()
    const search = document.querySelector<HTMLInputElement>('#filter-search')!
    await focus(search)
    expect(await ctrl('k', 'KeyK')).toBe(true)
    expect(find('[role=dialog] h2, [role=dialog] div', 'Command palette')).toBeTruthy()
    await press({ key: 'Escape', code: 'Escape' })
    expect(dialog()).toBeNull()
    expect(await ctrl(',', 'Comma')).toBe(true)
    expect(find('[role=dialog] h2', 'Settings')).toBeTruthy()
  })

  it('lists every shortcut with Ctrl on this computer', async () => {
    await renderApp()
    await openShortcutList()
    expect(help()).toContain('Split pane downCtrl+Shift+\\')
    expect(help()).toContain('Quick CaptureCtrl+Shift+N')
    expect(help()).toContain('Open help? or F1')
    expect(help()).toContain('Back to the issue you came from')
    expect(help()).not.toContain('⌘')
  })

  it('offers the shortcut list in the palette', async () => {
    await renderApp()
    await ctrl('k', 'KeyK')
    await click(find('[role=dialog] [role=option]', /^Keyboard shortcuts/))
    expect(help()).toContain('Back to the issue you came from')
  })

  it('says when another app holds the Quick Capture keys', async () => {
    await renderApp({ handlers: { get_shortcut_status: () => ({ shortcut: 'CmdOrCtrl+Shift+N', available: false }) } })
    await openShortcutList()
    expect(help()).toContain('Another app uses these keys')
  })

  it('shows the Mac symbols on a Mac', async () => {
    vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('MacIntel')
    await renderApp()
    await press({ key: 'k', code: 'KeyK', metaKey: true })
    await click(find('[role=dialog] button', 'Keyboard shortcuts'))
    expect(help()).toContain('Open settings⌘,')
    vi.restoreAllMocks()
  })

  it('zooms with = + - and 0', async () => {
    const app = await renderApp()
    const zoom = () => (app.stored.settings as { zoom: number } | undefined)?.zoom ?? 1
    await ctrl('=', 'Equal')
    const larger = zoom()
    expect(larger).toBeGreaterThan(1)
    await ctrl('+', 'Equal', { shiftKey: true })
    expect(zoom()).toBeGreaterThan(larger)
    await ctrl('-', 'Minus')
    expect(zoom()).toBe(larger)
    await ctrl('0', 'Digit0')
    expect(zoom()).toBe(1)
  })

  it('refreshes instead of reloading the window', async () => {
    const app = await renderApp()
    const loads = () => app.calls.filter(c => c.command === 'list_tasks').length
    const before = loads()
    expect(await ctrl('r', 'KeyR')).toBe(true)
    expect(loads()).toBeGreaterThan(before)
  })
})

describe('list shortcuts', () => {
  it('moves with j and k without opening, and with the arrows opening a preview', async () => {
    const app = await renderApp()
    await press({ key: 'j', code: 'KeyJ' })
    await press({ key: 'j', code: 'KeyJ' })
    await press({ key: 'k', code: 'KeyK' })
    expect(app.activeTab()).toBeNull()
    await press({ key: 'ArrowDown', code: 'ArrowDown' })
    expect(app.activeTab()).toBe(SECOND)
    await press({ key: 'ArrowUp', code: 'ArrowUp' })
    expect(app.activeTab()).toBe(FIRST)
  })

  it('focuses the search with / and then leaves the letters to it', async () => {
    const app = await renderApp()
    expect(await press({ key: '/', code: 'Slash' })).toBe(true)
    expect(document.activeElement?.id).toBe('filter-search')
    for (const [key, code] of [['j', 'KeyJ'], ['/', 'Slash'], ['?', 'Slash'], ['ArrowDown', 'ArrowDown'], ['Backspace', 'Backspace']]) {
      expect(await press({ key, code }), key).toBe(false)
    }
    expect(app.activeTab()).toBeNull()
  })

  it('stays out of dialogs and of focused buttons', async () => {
    const app = await renderApp()
    await press({ key: 'j', code: 'KeyJ' })
    await focus(find('nav button', 'All'))
    expect(await press({ key: 'Enter', code: 'Enter' })).toBe(false)
    expect(await press({ key: ' ', code: 'Space' })).toBe(false)
    await ctrl(',', 'Comma')
    expect(await press({ key: 'ArrowDown', code: 'ArrowDown' }, dialog()!)).toBe(false)
    expect(app.activeTab()).toBeNull()
  })

  it('changes the status from the keyboard, and reports a refusal', async () => {
    const issues = changeableIssues()
    issues.refuse.set(SECOND, refusal({ blockers: [FIRST] }))
    await renderApp({ handlers: issues.handlers })
    await press({ key: 'j', code: 'KeyJ' })
    await focus(row(SECOND))
    await press({ key: ' ', code: 'Space' })
    const menu = find('[role=group]', 'Change status')
    expect(menu.contains(document.activeElement)).toBe(true)
    await click(find('button', 'Closed', menu))
    expect(find('[role=dialog]', /Close anyway\?/).textContent).toContain(`Blocked by ${FIRST}`)
    expect(issues.get(SECOND).status).toBe('open')
    expect(document.querySelector('[aria-label="Change status"]')).toBeNull()
  })

  it('keeps the highlight and the status menu on their issue when the list changes', async () => {
    let tasks = HARBOR.tasks
    const app = await renderApp({
      handlers: { list_tasks: () => ({ tasks, total_count: tasks.length }), change_issues: () => [] },
    })
    await press({ key: 'j', code: 'KeyJ' })
    await press({ key: 'j', code: 'KeyJ' })
    await press({ key: ' ', code: 'Space' })
    // Someone files a more urgent issue, which moves every row down.
    tasks = [{ ...HARBOR.tasks[0], id: 'harbor-new', title: 'Harbour is on fire', priority: 0, status: 'open' }, ...tasks]
    await ctrl('r', 'KeyR')
    expect(rowIds()[0]).toBe('harbor-new')
    expect(find('[role=group]', 'Change status').parentElement!.contains(row(SECOND))).toBe(true)
    await click(find('button', 'Blocked', find('[role=group]', 'Change status')))
    expect(app.calls.find(c => c.command === 'change_issues')?.args).toMatchObject({ issues: [{ id: SECOND }], change: { kind: 'status', status: 'blocked' } })
    await press({ key: 'Enter', code: 'Enter' })
    expect(app.activeTab()).toBe(SECOND)
  })

  it('does not pick a status while Space is still held down', async () => {
    await renderApp()
    await press({ key: 'j', code: 'KeyJ' })
    await press({ key: ' ', code: 'Space' })
    expect(await press({ key: ' ', code: 'Space', repeat: true })).toBe(true)
    expect(find('[role=group]', 'Change status')).toBeTruthy()
    expect(await press({ key: ' ', code: 'Space' })).toBe(false)
  })

  it('closes the status menu before it clears the selection', async () => {
    await renderApp()
    await click(row(FIRST))
    await click(row(SECOND), { shiftKey: true })
    expect(text()).toContain('2 selected')
    await press({ key: ' ', code: 'Space' }, row(FIRST))
    await press({ key: 'Escape', code: 'Escape' })
    expect(document.querySelector('[aria-label="Change status"]')).toBeNull()
    expect(text()).toContain('2 selected')
    await press({ key: 'Escape', code: 'Escape' })
    expect(text()).not.toContain('2 selected')
  })
})

describe('tab shortcuts', () => {
  async function openThree() {
    const app = await renderApp()
    for (let i = 0; i < 3; i++) {
      await press({ key: 'j', code: 'KeyJ' })
      await press({ key: 'Enter', code: 'Enter' })
    }
    return app
  }

  it('switches, closes and reopens tabs', async () => {
    const app = await openThree()
    expect(app.activeTab()).toBe(THIRD)
    await ctrl('Tab', 'Tab')
    expect(app.activeTab()).toBe(FIRST)
    await ctrl('Tab', 'Tab', { shiftKey: true })
    expect(app.activeTab()).toBe(THIRD)
    await ctrl('2', 'Digit2')
    expect(app.activeTab()).toBe(SECOND)
    await ctrl('w', 'KeyW')
    expect(leaves(app.workspace().root)[0].tabs.map(t => t.id)).toEqual([FIRST, THIRD])
    await ctrl('T', 'KeyT', { shiftKey: true })
    expect(app.activeTab()).toBe(SECOND)
  })

  it('keeps working in the pane in use after a split', async () => {
    const app = await openThree()
    await ctrl('\\', 'Backslash')
    expect(leaves(app.workspace().root)).toHaveLength(2)
    await click(row(FIRST))
    await press({ key: 'j', code: 'KeyJ' })
    await press({ key: 'Enter', code: 'Enter' })
    const pane = () => leaves(app.workspace().root).find(l => l.id === app.workspace().activePaneId)!
    const other = () => leaves(app.workspace().root).find(l => l.id !== app.workspace().activePaneId)!
    const untouched = other()
    const [one, two] = pane().tabs.map(t => t.id)
    await ctrl('1', 'Digit1')
    expect(app.activeTab()).toBe(one)
    await ctrl('Tab', 'Tab')
    expect(app.activeTab()).toBe(two)
    await ctrl('w', 'KeyW')
    expect(pane().tabs.map(t => t.id)).not.toContain(two)
    expect(other()).toEqual(untouched)
    // The list marks the issue of the active pane, also after a split.
    expect(document.querySelector('[data-issue-row][aria-current]')?.getAttribute('data-issue-row')).toBe(app.activeTab())
    await ctrl('|', 'Backslash', { shiftKey: true })
    expect(leaves(app.workspace().root)).toHaveLength(3)
  })
})

it('leaves typed text alone', async () => {
  await renderApp()
  const search = document.querySelector<HTMLInputElement>('#filter-search')!
  await type(search, 'berth')
  await settle()
  expect(search.value).toBe('berth')
})

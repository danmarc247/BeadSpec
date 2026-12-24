// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { HARBOR, click, closeApp, find, press, renderApp, row, settle, text, type, type AppOptions } from '../test/app'
import { changeableIssues } from '../test/issues'

afterEach(closeApp)

const C = 'harbor-hpn'

const input = () => document.querySelector<HTMLInputElement>('[role=combobox][aria-controls]')!
const options = () => [...document.querySelectorAll<HTMLElement>('[role=listbox] [role=option]')]
const labels = () => options().map(option => option.textContent ?? '')
const group = (name: string | RegExp) => find('[role=group]', name)
const key = (name: string) => press({ key: name, code: name })
/** Search waits a moment for the next letter. */
const search = async (query: string) => { await type(input(), query); await settle(40) }

async function openPalette(options: AppOptions = {}) {
  const issues = changeableIssues()
  const app = await renderApp({ ...options, handlers: { ...issues.handlers, ...options.handlers } })
  await press({ key: 'k', code: 'KeyK', ctrlKey: true })
  return { ...app, issues }
}

const reopen = () => press({ key: 'k', code: 'KeyK', ctrlKey: true })

describe('keys typed before the palette is there', () => {
  /** Its code is still loading, so nothing of it has the focus. */
  async function typeEarly(...keys: string[]) {
    await renderApp({ handlers: changeableIssues().handlers })
    const { usePalette } = await import('./actions/uiState')
    await act(async () => {
      usePalette.setState({ open: true, actionId: null, issues: null })
      for (const name of keys) window.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))
    })
    await settle(40)
  }

  it('arrive in its field', async () => {
    await typeEarly(...'progrez', 'Backspace', ...'ss')
    expect(input().value).toBe('progress')
  })

  it('also start the action when Enter was among them', async () => {
    await typeEarly(...'progress', 'Enter')
    expect(input()).toBeNull()
    expect(window.location.hash).toContain('progress')
  })

  it('close it again with Escape, and are not kept for the next time', async () => {
    await typeEarly(...'pro', 'Escape')
    expect(input()).toBeNull()
    await reopen()
    expect(input().value).toBe('')
  })
})

describe('the command palette', () => {
  it('starts "New issue", which did nothing before', async () => {
    await openPalette()
    await search('create new')
    expect(options()[0].textContent).toContain('New issue')
    await key('Enter')
    await settle()
    expect(find('[role=dialog] h2, [role=dialog] div', /^New issue/)).toBeTruthy()
  })

  it('goes to every view and to a single setting', async () => {
    await openPalette()
    await search('progress')
    await key('Enter')
    await settle()
    expect(window.location.hash).toContain('progress')
    await reopen()
    await search('theme')
    await click(options()[0])
    await settle(20)
    expect(find('[role=dialog] h2, [role=dialog] div', 'Settings')).toBeTruthy()
  })

  it('acts on the ticked issues, and shows the change first', async () => {
    const app = await openPalette()
    await key('Escape')
    await click(row('harbor-yrh'), { ctrlKey: true })
    await click(row(C), { ctrlKey: true })
    await reopen()
    expect(group('2 issues selected')).toBeTruthy()
    await search('set priority')
    await key('Enter')
    expect(input().getAttribute('aria-label')).toBe('Set priority')
    await search('backlog')
    await key('Enter')
    await settle()
    expect(find('[role=dialog]', /2 issues will change/)).toBeTruthy()
    expect(app.calls.some(call => call.command === 'change_issues')).toBe(false)
  })

  it('takes a typed value as text, whatever it contains', async () => {
    const app = await openPalette()
    await key('Escape')
    await click(row(C))
    await press({ key: 'l', code: 'KeyL' })
    await search('$(touch x); `id`')
    await key('Enter')
    await settle()
    expect(app.issues.get(C).labels).toEqual(['$(touch x); `id`'])
  })

  it('says why an action cannot be used, and does not run it', async () => {
    await openPalette()
    await search('undo')
    const undo = find('[role=option]', /^Undo/)
    expect(undo.textContent).toMatch(/Nothing was changed/)
    expect(undo.getAttribute('aria-disabled')).toBe('true')
    await click(undo)
    expect(input()).not.toBeNull()
  })

  it('shows what was used last first, with issues of this project only', async () => {
    await openPalette()
    await search('tide table')
    await click(find('[role=option]', /Tide table importer/))
    await settle()
    await reopen()
    expect(group('Recent').textContent).toContain('Tide table importer')
    expect(labels().filter(label => label.includes('Tide table importer'))).toHaveLength(1)
    const { useProjectStore } = await import('../hooks/useProject')
    await act(async () => { useProjectStore.getState().setActiveProject('/projects/quay') })
    await settle()
    await reopen()
    expect(document.querySelector('[role=group][aria-label=Recent]')?.textContent ?? '').not.toContain('Tide table importer')
  })

  it('finds issues through the backend, never by loading them all, and says when that fails', async () => {
    let fail = false
    const { calls } = await openPalette({
      handlers: {
        search_tasks: () => {
          if (fail) throw 'database is locked'
          return [{ ...HARBOR.tasks[0], id: 'far-1', title: 'Far away issue' }]
        },
      },
    })
    const loads = calls.filter(call => call.command === 'list_tasks').length
    await search('#far')
    expect(labels()).toEqual([expect.stringContaining('Far away issue')])
    expect(calls.filter(call => call.command === 'search_tasks').map(call => call.args.query)).toEqual(['far'])
    expect(calls.filter(call => call.command === 'list_tasks')).toHaveLength(loads)
    fail = true
    await search('#lost')
    await settle(200)
    expect(text()).toContain('Could not search the issues.')
  })

  it('leaves the arrow choice alone when results arrive, and names it for screen readers', async () => {
    await openPalette()
    await search('issue')
    await key('ArrowDown')
    const active = () => document.getElementById(input().getAttribute('aria-activedescendant')!)
    expect(active()?.getAttribute('aria-selected')).toBe('true')
    const before = active()!.textContent
    await settle(40)
    expect(active()!.textContent).toBe(before)
    expect(document.querySelectorAll('[role=option][aria-selected=true]')).toHaveLength(1)
  })

  it('closes when the project changes under it', async () => {
    await openPalette()
    const { useProjectStore } = await import('../hooks/useProject')
    await act(async () => { useProjectStore.getState().setActiveProject('/projects/quay') })
    await settle()
    expect(input()).toBeNull()
  })

  it('offers nothing of Beads or of modules that are off', async () => {
    await openPalette({ modules: { enableGitCodeViews: false, preset: 'pm' } })
    for (const query of ['git', 'worktree']) {
      await search(`>${query}`)
      expect(labels().filter(label => /\b(git|worktree)\b/i.test(label) && !/settings|module/i.test(label)), query).toEqual([])
    }
  })
})

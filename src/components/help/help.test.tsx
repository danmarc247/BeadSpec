// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { click, closeApp, find, focus, press, renderApp, settle, text, type } from '../../test/app'

afterEach(closeApp)

const F1 = { key: 'F1', code: 'F1' }
const QUESTION = { key: '?', code: 'Slash', shiftKey: true }
const ESCAPE = { key: 'Escape', code: 'Escape' }

const sheet = () => document.querySelector<HTMLElement>('aside[aria-label="Help"]')
const heading = () => sheet()!.querySelector('h2')!
const searchField = () => sheet()!.querySelector<HTMLInputElement>('input[type=search]')!
const helpButton = () => document.querySelector<HTMLElement>('[data-help-button]')!
const announced = () => sheet()!.querySelector('[role=status]')!.textContent

describe('opening the help', () => {
  it('opens from the button at the topic of the current view and keeps the work in place', async () => {
    await renderApp({ hash: { view: 'focus' } })
    expect(helpButton().getAttribute('aria-expanded')).toBe('false')
    await click(helpButton())
    expect(heading().textContent).toBe('Focus: your own issues')
    expect(document.activeElement).toBe(heading())
    expect(helpButton().getAttribute('aria-expanded')).toBe('true')
    // Nothing is covered or locked: this is no dialog.
    expect(document.querySelector('[role=dialog]')).toBeNull()
    expect(find('nav button', 'All').closest('[aria-hidden=true], [inert]')).toBeNull()
  })

  it('follows ? and F1, but leaves ? to a text field', async () => {
    await renderApp()
    await press(QUESTION)
    expect(heading().textContent).toBe('The issue list')
    await press(QUESTION)
    expect(sheet()).toBeNull()

    const search = document.querySelector<HTMLInputElement>('#filter-search')!
    await focus(search)
    expect(await press(QUESTION)).toBe(false)
    expect(sheet()).toBeNull()
    expect(await press(F1)).toBe(true)
    expect(sheet()).toBeTruthy()
    await press(ESCAPE)
    expect(sheet()).toBeNull()
    expect(document.activeElement).toBe(search)
  })

  it('closes with Escape without clearing the selection in the list', async () => {
    await renderApp()
    const rows = document.querySelectorAll('[data-issue-row]')
    await click(rows[0])
    await click(rows[1], { shiftKey: true })
    expect(text()).toContain('2 selected')
    await press(F1)
    await press(ESCAPE)
    expect(sheet()).toBeNull()
    expect(text()).toContain('2 selected')
  })

  it('opens from the palette after the palette is gone', async () => {
    await renderApp()
    await press({ key: 'k', code: 'KeyK', ctrlKey: true })
    await click(find('[role=dialog] [role=option]', /^Help/))
    expect(document.querySelector('[role=dialog]')).toBeNull()
    expect(document.activeElement).toBe(heading())
    await press(ESCAPE)
    expect(document.activeElement).toBe(helpButton())
  })
})

describe('reading', () => {
  it('goes to a related topic and back, with the focus on the heading', async () => {
    await renderApp({ hash: { view: 'ready' } })
    await press(F1)
    const first = heading().textContent
    await click(sheet()!.querySelector('[data-related] button')!)
    expect(heading().textContent).not.toBe(first)
    expect(document.activeElement).toBe(heading())
    await click(find('button', 'Back', sheet()!))
    expect(heading().textContent).toBe(first)
  })

  it('names the version, the date and the official page', async () => {
    const app = await renderApp({ hash: { view: 'ready' }, handlers: { 'plugin:opener|open_url': () => null } })
    await press(F1)
    expect(sheet()!.textContent).toContain('Checked with Beads 1.4.1')
    await click(sheet()!.querySelector('[data-source] button')!)
    expect(app.calls.find(call => call.command === 'plugin:opener|open_url')).toBeTruthy()
  })

  it('leads back to the current view after the reader has moved on', async () => {
    await renderApp()
    await press(F1)
    expect(sheet()!.textContent).not.toContain('Help for this view')
    await click(find('nav button', 'Focus'))
    await click(find('button', /^Help for this view/, sheet()!))
    expect(heading().textContent).toBe('Focus: your own issues')
  })

  it('lists all topics', async () => {
    await renderApp()
    await press(F1)
    await click(find('button', 'All topics', sheet()!))
    for (const name of ['BeadSpec+', 'Beads', 'OpenSpec', 'Gas City', 'GitNexus']) {
      expect(find('summary', new RegExp(`^${name}`), sheet()!)).toBeTruthy()
    }
  })
})

describe('"What is this?" links', () => {
  it('opens the topic next to the word, and goes on from there when the help is open', async () => {
    await renderApp({ hash: { view: 'activity' } })
    const link = find('button', 'Help: Activity: what happened lately')
    await click(link)
    expect(heading().textContent).toBe('Activity: what happened lately')
    await click(find('button', 'All topics', sheet()!))
    await click(link)
    await click(find('button', 'Back', sheet()!))
    expect(heading().textContent).toBe('All topics')
  })
})

describe('search', () => {
  it('announces the number of results, opens one and returns to the list', async () => {
    await renderApp()
    await press(F1)
    await type(searchField(), 'convoy')
    expect(announced()).toMatch(/^\d+ results?$/)
    await click(find('button', /^What is a convoy\?/, sheet()!))
    expect(heading().textContent).toBe('What is a convoy?')
    expect(searchField().value).toBe('')
    await click(find('button', 'Back', sheet()!))
    expect(searchField().value).toBe('convoy')
  })

  it('opens the best result with Enter', async () => {
    await renderApp()
    await press(F1)
    await type(searchField(), 'what is an epic')
    await act(async () => { searchField().form!.requestSubmit() })
    await settle()
    expect(heading().textContent).toBe('What is an epic?')
  })

  it('says so when nothing fits', async () => {
    await renderApp()
    await press(F1)
    await type(searchField(), 'zzqx')
    expect(announced()).toBe('No results')
    expect(sheet()!.textContent).toContain('Nothing matches “zzqx”')
  })

  it('shows a word in the glossary', async () => {
    await renderApp()
    await press(F1)
    await type(searchField(), 'bead')
    await click(sheet()!.querySelector('[data-hit=term]')!)
    expect(heading().textContent).toBe('Words')
    expect(document.activeElement?.tagName).toBe('DT')
  })
})

describe('who reads', () => {
  it('marks topics of a module that is off and switches it on', async () => {
    await renderApp({ modules: { enableGasCity: false, preset: 'custom' } })
    await press(F1)
    await type(searchField(), 'convoy')
    const hit = find('button', /^What is a convoy\?/, sheet()!)
    expect(hit.textContent).toContain('Switched off')
    await click(hit)
    await click(find('button', 'Switch on Gas City', sheet()!))
    expect(sheet()!.textContent).not.toContain('is switched off')
    const { useModuleSettingsStore } = await import('../../stores/moduleSettings')
    expect(useModuleSettingsStore.getState().enableGasCity).toBe(true)
  })

  it('hides code and commands from managers', async () => {
    await renderApp({ hash: { view: 'ready' }, modules: { preset: 'pm', enableGitCodeViews: false } })
    await press(F1)
    expect(heading().textContent).toBe('What does “ready” mean?')
    expect(sheet()!.textContent).not.toContain('bd ready')
    await type(searchField(), 'gitnexus')
    expect(sheet()!.querySelectorAll('[data-hit=topic]')).toHaveLength(0)
    await click(find('button', 'All topics', sheet()!))
    expect(sheet()!.textContent).not.toContain('GitNexus')
  })

  it('keeps the manager wording after a single module was switched', async () => {
    await renderApp({ hash: { view: 'ready' }, modules: { preset: 'pm', enableGitCodeViews: false, enableGasCity: false } })
    await press(F1)
    await type(searchField(), 'convoy')
    await click(find('button', /^What is a convoy\?/, sheet()!))
    await click(find('button', 'Switch on Gas City', sheet()!))
    expect(sheet()!.textContent).not.toContain('gc convoy')
    await click(find('button', 'All topics', sheet()!))
    expect(sheet()!.textContent).not.toContain('GitNexus')
  })

  it('shows developers the commands and whether they change something', async () => {
    await renderApp({ hash: { view: 'ready' } })
    await press(F1)
    expect(sheet()!.textContent).toContain('bd ready')
    expect(sheet()!.textContent).toContain('Only reads')
  })
})

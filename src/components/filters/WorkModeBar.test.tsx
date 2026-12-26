// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { click, closeApp, find, renderApp } from '../../test/app'

afterEach(closeApp)

describe('WorkModeBar', () => {
  it('switches between All, Focus, Ready, and Board inline', async () => {
    await renderApp()
    const bar = document.querySelector<HTMLElement>('[data-testid="work-mode-bar"]')
    expect(bar).toBeTruthy()
    expect(find('button', 'All', bar!).getAttribute('aria-pressed')).toBe('true')

    await click(find('button', 'Ready', bar!))
    expect(decodeURIComponent(window.location.hash)).toContain('"view":"ready"')

    await click(find('button', 'Board', bar!))
    expect(decodeURIComponent(window.location.hash)).toContain('"view":"board"')
  })
})

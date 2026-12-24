// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { click, closeApp, find, renderApp, settle } from '../../test/app'

const load = async () => await import('../../stores/workspace')
let stores: Awaited<ReturnType<typeof load>>
const workspace = () => stores.useWorkspaceStore.getState()
const setMobileMode = (mobile: boolean) => act(async () => {
  workspace().setNarrow(mobile)
  workspace().setMobile(mobile)
})

beforeEach(async () => {
  await renderApp()
  stores = await load()
})

afterEach(async () => {
  await setMobileMode(false)
  await closeApp()
})

describe('mobile portrait representations', () => {
  it('classifies portrait phone widths below 640px as mobile', () => {
    expect(stores.isMobileWidth(390)).toBe(true)
    expect(stores.isMobileWidth(639)).toBe(true)
    expect(stores.isMobileWidth(640)).toBe(false)
    expect(stores.isMobileWidth(1280)).toBe(false)
  })

  it('replaces the desktop ViewSwitcher with a bottom MobileNavBar and More menu in portrait', async () => {
    expect(document.querySelector('nav[aria-label="Main views"]')).not.toBeNull()
    expect(document.querySelector('[data-mobile-nav]')).toBeNull()

    await setMobileMode(true)
    expect(document.querySelector('nav[aria-label="Main views"]')).toBeNull()
    const nav = document.querySelector('[data-mobile-nav]')
    expect(nav).not.toBeNull()

    // Switch to Board via bottom bar and verify portrait single-column board switcher renders.
    await click(find('button', 'Board', nav!))
    await settle()
    expect(document.querySelector('[data-mobile-board]')).not.toBeNull()
    const columnTabs = document.querySelectorAll('[data-mobile-board] [role="tab"]')
    expect(columnTabs.length).toBeGreaterThan(1)

    // Switch active column pill in portrait board.
    await click(columnTabs[1] as HTMLElement)
    expect(columnTabs[1].getAttribute('aria-selected')).toBe('true')
  })

  it('keeps refresh, live mode and help within reach', async () => {
    await setMobileMode(true)
    await click(find('button', 'More views', document.querySelector('[data-mobile-nav]')!))
    const menu = document.querySelector('[role="dialog"][aria-label="More views"]')!
    expect(find('button', 'Refresh', menu)).toBeTruthy()
    expect(menu.querySelector('[data-tour="live-mode-toggle"]')).not.toBeNull()
    await click(find('button', 'Help', menu))
    await settle()
    expect(document.querySelector('aside[aria-label="Help"]')!.contains(document.activeElement)).toBe(true)
  })
})

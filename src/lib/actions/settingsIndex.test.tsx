// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { click, closeApp, find, press, renderApp, settle, type } from '../../test/app'
import { SETTINGS_INDEX, searchSettings } from './settingsIndex'

afterEach(closeApp)

const nav = () => document.querySelector('nav[aria-label="Settings pages"]')!
const pageButtons = () => [...nav().querySelectorAll('button')].map(button => button.textContent)
const current = () => nav().querySelector('[aria-current=page]')?.textContent

async function openSettings() {
  await renderApp()
  await click(find('button', 'Settings'))
}

describe('the settings window', () => {
  it('has the pages and settings that search and the command palette know', async () => {
    await openSettings()
    expect(pageButtons()).toEqual(SETTINGS_INDEX.map(({ section }) => section))
    for (const { section, settings } of SETTINGS_INDEX) {
      await click(find('button', section, nav()))
      const page = document.querySelector<HTMLElement>('[data-settings-section]')!
      expect(page.dataset.settingsSection).toBe(section)
      const shown = [...page.querySelectorAll<HTMLElement>('[data-setting]')].map(row => row.dataset.setting)
      expect(shown, section).toEqual(settings.map(({ label }) => label))
    }
  })

  it('finds a setting by another word for it and goes to it', async () => {
    await openSettings()
    await type(document.querySelector<HTMLInputElement>('[aria-label="Search settings"]')!, 'dark')
    expect(pageButtons()).toEqual(['ThemeAppearance'])
    await click(nav().querySelector('button')!)
    await settle(10)
    expect(current()).toBe('Appearance')
    expect(document.activeElement?.closest<HTMLElement>('[data-setting]')?.dataset.setting).toBe('Theme')
  })

  it('says so when nothing fits', async () => {
    await openSettings()
    await type(document.querySelector<HTMLInputElement>('[aria-label="Search settings"]')!, 'xyzzy')
    expect(nav().textContent).toBe('No setting has this name')
  })

  it('opens at one setting for the rest of the app', async () => {
    await renderApp()
    const { openSettingsPage } = await import('../../components/settings/SettingsDialog')
    await act(async () => openSettingsPage('paths', 'gitnexus'))
    await settle(10)
    expect(current()).toBe('Binary Paths')
    expect(document.activeElement?.id).toBe('settings-path-gitnexus')
    await press({ key: 'Escape' })
    expect(document.querySelector('[data-tour=settings][data-state=open]')).toBeNull()
  })
})

describe('searchSettings', () => {
  it('puts names before other words, and wants every word', () => {
    expect(searchSettings('gitnexus')[0]).toEqual({ page: 'Binary Paths', setting: 'gitnexus' })
    expect(searchSettings('quick key')).toEqual([{ page: 'Quick Capture', setting: 'Shortcut' }])
    expect(searchSettings('  ')).toEqual([])
  })
})

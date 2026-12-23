// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { act } from 'react'
import { closeApp, renderApp, settle } from '../../test/app'
import { SETTINGS_INDEX } from './settingsIndex'

afterEach(closeApp)

it('lists the sections and settings that the settings window has', async () => {
  await renderApp()
  const { openSettingsDialog } = await import('../../components/settings/SettingsDialog')
  await act(async () => openSettingsDialog())
  await settle()
  const dialog = document.querySelector('[role=dialog]')!
  const sections = [...dialog.querySelectorAll('[data-settings-section]')]
  expect(sections.map(section => section.getAttribute('data-settings-section'))).toEqual(SETTINGS_INDEX.map(({ section }) => section))
  for (const { section, settings } of SETTINGS_INDEX) {
    const content = sections.find(element => element.getAttribute('data-settings-section') === section)!.parentElement!
    for (const { label } of settings) expect(content.textContent, `${section}: ${label}`).toContain(label)
  }
})

// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, expect, it } from 'vitest'
import { cleanUp, mockBackend, render } from '../test/render'
import { SettingsProvider, useSettings } from './SettingsContext'

afterEach(cleanUp)

it('waits for the saved settings and merges edits made while loading', async () => {
  let finish!: () => void
  const loading = new Promise<void>(resolve => { finish = resolve })
  const stored = mockBackend({
    handlers: {
      'plugin:store|get': async ({ key }) => {
        if (key !== 'settings') return [null, false]
        await loading
        return [{ actor: 'Rae', zoom: 1.2 }, true]
      },
    },
  })
  function Preferences() {
    const { settings, updateSettings } = useSettings()
    return <button onClick={() => {
      updateSettings({ theme: 'cream' })
      updateSettings({ density: 'compact' })
    }}>{settings.actor}</button>
  }
  await render(<SettingsProvider><Preferences /></SettingsProvider>, { parts: false })
  await act(async () => { document.querySelector('button')!.click() })
  expect(stored).toEqual({})
  await act(async () => { finish() })
  expect(stored.settings).toMatchObject({ actor: 'Rae', zoom: 1.2, theme: 'cream', density: 'compact' })
  expect(document.querySelector('button')!.textContent).toBe('Rae')
})

// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, expect, it } from 'vitest'
import { SettingsProvider } from '../../../contexts/SettingsContext'
import { DEFAULT_SETTINGS, type AppSettings } from '../../../stores/settingsStore'
import { cleanUp, find, mockBackend, render, type, wait } from '../../../test/render'
import { QuickCapturePage } from './QuickCapturePage'

afterEach(cleanUp)

const OLD = DEFAULT_SETTINGS.quickCaptureShortcut
const field = () => find<HTMLInputElement>('input', 'Shortcut')
const leave = async () => {
  await act(async () => { field().focus(); field().blur() })
  await wait()
}

it('keeps the old shortcut and says why when the new one is refused, until the field is right again', async () => {
  const stored = mockBackend({
    stored: { settings: DEFAULT_SETTINGS },
    handlers: { register_quick_capture_shortcut: ({ shortcut }) => { if (shortcut !== 'Alt+K') throw '“Nonsense” is not a valid shortcut.'; return null } },
  })
  const saved = () => (stored.settings as AppSettings).quickCaptureShortcut
  await render(<SettingsProvider><QuickCapturePage /></SettingsProvider>)
  await wait()

  await type(field(), 'Nonsense')
  await leave()
  const alert = document.querySelector('[role=alert]')!
  expect(alert.textContent).toBe('The shortcut was not changed. “Nonsense” is not a valid shortcut.')
  expect(field().getAttribute('aria-describedby')).toBe(alert.id)
  expect(saved()).toBe(OLD)

  await type(field(), OLD)
  await leave()
  expect(document.querySelector('[role=alert]')).toBeNull()

  await type(field(), 'Alt+K')
  await leave()
  expect(document.querySelector('[role=alert]')).toBeNull()
  expect(saved()).toBe('Alt+K')
})

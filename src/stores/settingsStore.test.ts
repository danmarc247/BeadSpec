// @vitest-environment jsdom
import { listen } from '@tauri-apps/api/event'
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const storeState = new Map<string, unknown>()
const save = vi.fn(async () => {})

vi.mock('@tauri-apps/plugin-store', () => ({
  load: vi.fn(async () => ({
    get: vi.fn(async (key: string) => storeState.get(key)),
    set: vi.fn(async (key: string, value: unknown) => {
      storeState.set(key, value)
    }),
    save,
  })),
}))

import { DEFAULT_SETTINGS, loadSettings, saveSettings } from './settingsStore'

describe('settingsStore theme settings', () => {
  beforeEach(() => {
    storeState.clear()
    save.mockClear()
  })

  it('defaults theme to system', () => {
    expect(DEFAULT_SETTINGS.theme).toBe('system')
  })

  it('migrates older settings without a theme to system', async () => {
    storeState.set('settings', { density: 'compact' })

    const settings = await loadSettings()

    expect(settings.theme).toBe('system')
    expect(settings.density).toBe('compact')
  })

  it('persists explicit theme selections', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, theme: 'light' })

    expect(storeState.get('settings')).toMatchObject({ theme: 'light' })
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('tells the backend after the file is written, so new paths work without a restart', async () => {
    mockIPC(() => null, { shouldMockEvents: true })
    const onChange = vi.fn(() => expect(save).toHaveBeenCalledTimes(1))
    await listen('settings-changed', onChange)

    await saveSettings({ ...DEFAULT_SETTINGS, theme: 'light' })

    expect(onChange).toHaveBeenCalledTimes(1)
    clearMocks()
  })
})

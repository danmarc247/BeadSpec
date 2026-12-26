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

  it('starts with the OLED black theme', () => {
    expect(DEFAULT_SETTINGS.theme).toBe('oled')
  })

  it('migrates older settings without a theme to OLED black', async () => {
    storeState.set('settings', { density: 'compact' })

    const settings = await loadSettings()

    expect(settings.theme).toBe('oled')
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

describe('settingsStore notification settings', () => {
  beforeEach(() => { storeState.clear() })
  const load = async (notificationPrefs?: unknown) => {
    storeState.set('settings', { density: 'compact', ...(notificationPrefs === undefined ? {} : { notificationPrefs }) })
    return (await loadSettings()).notificationPrefs
  }

  it('tells about finished issues and plans unless switched off', async () => {
    expect(await load()).toEqual({ enabled: true, issues: true, plans: true })
    expect(await load({ enabled: true, issues: false })).toEqual({ enabled: true, issues: false, plans: true })
  })

  it('keeps an older global mute and drops the switches that never did anything', async () => {
    expect(await load({ assignment: true, unblock: false, comment: true, globalMute: true })).toEqual({ enabled: false, issues: true, plans: true })
    expect(await load({ assignment: false, unblock: false, comment: false, globalMute: false })).toEqual({ enabled: true, issues: true, plans: true })
  })

  it('survives damaged values', async () => {
    expect(await load(null)).toEqual({ enabled: true, issues: true, plans: true })
    expect(await load({ enabled: 'yes', issues: 1 })).toEqual({ enabled: true, issues: true, plans: true })
  })
})

describe('settingsStore governance settings', () => {
  beforeEach(() => { storeState.clear(); save.mockClear() })

  it('persists and sanitizes projectPermissions, projectIntegrations, and projectExtensions', async () => {
    await saveSettings({
      ...DEFAULT_SETTINGS,
      projectPermissions: { 'ssh://build-box/srv/city/lighthouse': 'normal', '/home/dev/code/harbor': 'view_only' },
      projectIntegrations: { '/home/dev/code/harbor': { openspec: false, gitnexus: true } },
      projectExtensions: { '/home/dev/code/harbor': { stringer: true } },
    })

    const loaded = await loadSettings()
    expect(loaded.projectPermissions).toEqual({
      'ssh://build-box/srv/city/lighthouse': 'normal',
      '/home/dev/code/harbor': 'view_only',
    })
    expect(loaded.projectIntegrations).toEqual({
      '/home/dev/code/harbor': { openspec: false, gitnexus: true },
    })
    expect(loaded.projectExtensions).toEqual({
      '/home/dev/code/harbor': { stringer: true },
    })
  })

  it('ignores malformed governance entries from disk', async () => {
    storeState.set('settings', {
      projectPermissions: { '/a': 'invalid', '/b': 'full' },
      projectIntegrations: { '/a': { openspec: 'off', ruflo: false, bogus: true } },
      projectExtensions: 'not-an-object',
    })
    const loaded = await loadSettings()
    expect(loaded.projectPermissions).toEqual({ '/b': 'full' })
    expect(loaded.projectIntegrations).toEqual({ '/a': { ruflo: false } })
    expect(loaded.projectExtensions).toEqual({})
  })
})

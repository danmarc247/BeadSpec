import { describe, expect, it } from 'vitest'
import type { StorageLike } from '../lib/storage'
import {
  createModuleSettingsStore,
  DEFAULT_MODULE_SETTINGS,
  isGitContextLabel,
  MODULE_SETTINGS_STORAGE_KEY,
  readPersistedModuleSettings,
} from './moduleSettings'

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial }
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => { data[key] = value },
  }
}

describe('useModuleSettingsStore', () => {
  it('starts in Developer preset with all core modules enabled', () => {
    const store = createModuleSettingsStore(memoryStorage())
    expect(store.getState()).toMatchObject({
      enableOpenSpec: true,
      enableGasCity: true,
      enableGitCodeViews: true,
      preset: 'developer',
    })
  })

  it('applies PM Mode preset by hiding Git/code views while keeping OpenSpec and Gas City on', () => {
    const storage = memoryStorage()
    const store = createModuleSettingsStore(storage)

    store.getState().applyPreset('pm')
    expect(store.getState()).toMatchObject({
      enableGitCodeViews: false,
      enableOpenSpec: true,
      enableGasCity: true,
      preset: 'pm',
    })

    // Rehydrates cleanly from persisted storage
    const rehydrated = createModuleSettingsStore(storage)
    expect(rehydrated.getState()).toMatchObject({
      enableGitCodeViews: false,
      enableOpenSpec: true,
      enableGasCity: true,
      preset: 'pm',
    })
  })

  it('switches preset to custom when any individual module toggle is changed after applying a preset', () => {
    const store = createModuleSettingsStore(memoryStorage())
    store.getState().applyPreset('pm')
    expect(store.getState().preset).toBe('pm')

    store.getState().setEnableGasCity(false)
    expect(store.getState()).toMatchObject({
      enableGasCity: false,
      enableGitCodeViews: false,
      enableOpenSpec: true,
      preset: 'custom',
    })

    store.getState().applyPreset('developer')
    expect(store.getState()).toMatchObject({
      enableOpenSpec: true,
      enableGasCity: true,
      enableGitCodeViews: true,
      preset: 'developer',
    })

    store.getState().setEnableOpenSpec(false)
    expect(store.getState().preset).toBe('custom')
    expect(store.getState().enableOpenSpec).toBe(false)

    store.getState().setEnableGitCodeViews(false)
    expect(store.getState().preset).toBe('custom')
    expect(store.getState().enableGitCodeViews).toBe(false)
  })

  it('remembers the chosen role when single modules are switched, also after a restart', () => {
    const storage = memoryStorage()
    const store = createModuleSettingsStore(storage)
    expect(store.getState().role).toBe('developer')
    store.getState().applyPreset('pm')
    store.getState().setEnableGasCity(false)
    store.getState().setEnableOpenSpec(false)
    store.getState().setEnableGitCodeViews(true)
    expect(store.getState()).toMatchObject({ preset: 'custom', role: 'manager' })
    expect(createModuleSettingsStore(storage).getState()).toMatchObject({ preset: 'custom', role: 'manager' })
    store.getState().applyPreset('developer')
    expect(store.getState().role).toBe('developer')
  })

  it.each([
    [{ preset: 'pm' }, 'manager'],
    [{ preset: 'developer' }, 'developer'],
    [{ preset: 'custom', enableGitCodeViews: false }, 'developer'],
    [{ preset: 'custom', role: 'manager' }, 'manager'],
    [{ preset: 'custom', role: 'pirate' }, 'developer'],
    [{ preset: 'pm', role: 'developer' }, 'manager'],
    [{}, 'developer'],
  ])('reads the role from stored settings %o', (stored, role) => {
    const storage = memoryStorage({ [MODULE_SETTINGS_STORAGE_KEY]: JSON.stringify(stored) })
    expect(readPersistedModuleSettings(storage).role).toBe(role)
  })

  it('falls back to safe defaults on corrupted storage data', () => {
    const bad = memoryStorage({ [MODULE_SETTINGS_STORAGE_KEY]: '{not-json' })
    expect(readPersistedModuleSettings(bad)).toEqual(DEFAULT_MODULE_SETTINGS)

    const invalidFields = memoryStorage({
      [MODULE_SETTINGS_STORAGE_KEY]: JSON.stringify({
        enableOpenSpec: 'yes',
        preset: 'invalid',
      }),
    })
    expect(readPersistedModuleSettings(invalidFields)).toEqual(DEFAULT_MODULE_SETTINGS)

    const arrayPayload = memoryStorage({
      [MODULE_SETTINGS_STORAGE_KEY]: '["not","an","object"]',
    })
    expect(readPersistedModuleSettings(arrayPayload)).toEqual(DEFAULT_MODULE_SETTINGS)

  })

  it('hides the board from managers once, and leaves it on after they switched it on', () => {
    const storage = memoryStorage({ [MODULE_SETTINGS_STORAGE_KEY]: JSON.stringify({ preset: 'pm', enableGitCodeViews: false, hidden: [] }) })
    const store = createModuleSettingsStore(storage)
    expect(store.getState()).toMatchObject({ preset: 'pm', hidden: ['view.board'] })
    store.getState().setTabHidden('view.board', false)
    expect(createModuleSettingsStore(storage).getState()).toMatchObject({ preset: 'custom', role: 'manager', hidden: [] })
    store.getState().applyPreset('developer')
    expect(store.getState()).toMatchObject({ preset: 'developer', hidden: [] })
  })

  it('shows the other tabs after an update from a version without tab switches, and keeps what was chosen there', () => {
    const storage = memoryStorage({
      [MODULE_SETTINGS_STORAGE_KEY]: JSON.stringify({ enableOpenSpec: true, enableGasCity: false, enableGitCodeViews: false, preset: 'custom', role: 'manager' }),
    })
    const store = createModuleSettingsStore(storage)
    expect(store.getState()).toMatchObject({ enableGasCity: false, enableGitCodeViews: false, preset: 'custom', role: 'manager', hidden: ['view.board'] })
    store.getState().setTabHidden('view.focus', true)
    expect(createModuleSettingsStore(storage).getState()).toMatchObject({ enableGasCity: false, role: 'manager', hidden: ['view.board', 'view.focus'] })
  })

  it('counts a hidden tab as a change of the usual view, until it is shown again', () => {
    const store = createModuleSettingsStore(memoryStorage())
    store.getState().applyPreset('pm')
    store.getState().setTabHidden('view.ready', true)
    store.getState().setTabHidden('view.ready', true)
    expect(store.getState()).toMatchObject({ preset: 'custom', role: 'manager', hidden: ['view.board', 'view.ready'] })
    store.getState().setTabHidden('view.ready', false)
    expect(store.getState()).toMatchObject({ preset: 'pm', role: 'manager', hidden: ['view.board'] })
    store.getState().setEnableGasCity(false)
    store.getState().setEnableGasCity(true)
    expect(store.getState().preset).toBe('pm')
  })

  it('shows the usual tabs again with a role, and after a reset', () => {
    const store = createModuleSettingsStore(memoryStorage())
    store.getState().setTabHidden('health.reviews', true)
    store.getState().applyPreset('developer')
    expect(store.getState()).toMatchObject({ preset: 'developer', hidden: [] })
    store.getState().setTabHidden('issue.impact', true)
    store.getState().reset()
    expect(store.getState().hidden).toEqual([])
  })

  it('drops the tracker choice of older versions, which applied to every project and did nothing', () => {
    const old = memoryStorage({
      [MODULE_SETTINGS_STORAGE_KEY]: JSON.stringify({ enableUpstreamTracker: true, upstreamTracker: 'linear' }),
    })
    expect(readPersistedModuleSettings(old)).toEqual(DEFAULT_MODULE_SETTINGS)
  })

  it('detects git context labels accurately', () => {
    expect(isGitContextLabel('branch:main')).toBe(true)
    expect(isGitContextLabel('worktree:harbor')).toBe(true)
    expect(isGitContextLabel('repo:harbor')).toBe(true)
    expect(isGitContextLabel('area:api')).toBe(false)
    expect(isGitContextLabel('openspec:add-berth-reservations')).toBe(false)
    expect(isGitContextLabel('human')).toBe(false)
  })
})

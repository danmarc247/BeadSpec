import { describe, expect, it } from 'vitest'
import {
  createModuleSettingsStore,
  DEFAULT_MODULE_SETTINGS,
  isGitContextLabel,
  MODULE_SETTINGS_STORAGE_KEY,
  readPersistedModuleSettings,
  type StorageLike,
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
  it('starts in Developer preset with all core modules enabled and None upstream tracker', () => {
    const store = createModuleSettingsStore(memoryStorage())
    expect(store.getState()).toMatchObject({
      enableOpenSpec: true,
      enableGasCity: true,
      enableGitCodeViews: true,
      enableUpstreamTracker: false,
      upstreamTracker: 'none',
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

  it('supports None upstream tracker with zero config and switches cleanly between trackers', () => {
    const store = createModuleSettingsStore(memoryStorage())
    expect(store.getState().upstreamTracker).toBe('none')
    expect(store.getState().enableUpstreamTracker).toBe(false)

    store.getState().setUpstreamTracker('linear')
    expect(store.getState().upstreamTracker).toBe('linear')
    expect(store.getState().enableUpstreamTracker).toBe(true)

    store.getState().setUpstreamTracker('none')
    expect(store.getState().upstreamTracker).toBe('none')
    expect(store.getState().enableUpstreamTracker).toBe(false)

    store.getState().setUpstreamTracker('jira')
    expect(store.getState().enableUpstreamTracker).toBe(true)
    store.getState().setEnableUpstreamTracker(false)
    expect(store.getState().enableUpstreamTracker).toBe(false)
    expect(store.getState().upstreamTracker).toBe('none')
  })

  it('falls back to safe defaults on corrupted storage data', () => {
    const bad = memoryStorage({ [MODULE_SETTINGS_STORAGE_KEY]: '{not-json' })
    expect(readPersistedModuleSettings(bad)).toEqual(DEFAULT_MODULE_SETTINGS)

    const invalidFields = memoryStorage({
      [MODULE_SETTINGS_STORAGE_KEY]: JSON.stringify({
        enableOpenSpec: 'yes',
        upstreamTracker: 'unknown',
        preset: 'invalid',
      }),
    })
    expect(readPersistedModuleSettings(invalidFields)).toEqual(DEFAULT_MODULE_SETTINGS)

    const arrayPayload = memoryStorage({
      [MODULE_SETTINGS_STORAGE_KEY]: '["not","an","object"]',
    })
    expect(readPersistedModuleSettings(arrayPayload)).toEqual(DEFAULT_MODULE_SETTINGS)

    const inconsistentTracker = memoryStorage({
      [MODULE_SETTINGS_STORAGE_KEY]: JSON.stringify({
        enableUpstreamTracker: true,
        upstreamTracker: 'none',
      }),
    })
    expect(readPersistedModuleSettings(inconsistentTracker)).toMatchObject({
      enableUpstreamTracker: false,
      upstreamTracker: 'none',
    })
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

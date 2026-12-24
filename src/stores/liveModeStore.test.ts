// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StorageLike } from '../lib/storage'
import {
  DEFAULT_LIVE_MODE_INTERVAL_MS,
  LIVE_MODE_INTERVALS,
  LIVE_MODE_STORAGE_KEY,
  createLiveModeStore,
  formatSyncAge,
  readPersistedLiveMode,
  useLiveModeStore,
} from './liveModeStore'

function createMemoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
  }
}

describe('liveModeStore', () => {
  let storage: ReturnType<typeof createMemoryStorage>

  beforeEach(() => {
    storage = createMemoryStorage()
    useLiveModeStore.getState().reset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('starts disabled with a 5s default interval and empty runtime state', () => {
    const state = createLiveModeStore(storage).getState()
    expect(state.enabled).toBe(false)
    expect(state.intervalMs).toBe(5_000)
    expect(DEFAULT_LIVE_MODE_INTERVAL_MS).toBe(5_000)
    expect(LIVE_MODE_INTERVALS).toEqual([5_000, 15_000, 30_000])
    expect(state.lastSyncedAt).toBeNull()
    expect(state.isPausedHidden).toBe(false)
  })

  it('toggles enabled state and persists it to storage', () => {
    const store = createLiveModeStore(storage)
    store.getState().toggle()
    expect(store.getState().enabled).toBe(true)

    const persisted = JSON.parse(storage.getItem(LIVE_MODE_STORAGE_KEY) ?? '{}')
    expect(persisted).toEqual({ enabled: true, intervalMs: 5_000 })

    store.getState().toggle()
    expect(store.getState().enabled).toBe(false)
    expect(JSON.parse(storage.getItem(LIVE_MODE_STORAGE_KEY) ?? '{}')).toEqual({
      enabled: false,
      intervalMs: 5_000,
    })
  })

  it('sets enabled and intervalMs explicitly and rehydrates them on restart', () => {
    const first = createLiveModeStore(storage)
    first.getState().setEnabled(true)
    first.getState().setIntervalMs(15_000)
    first.getState().markSynced(1_700_000_000_000)
    first.getState().setPausedHidden(true)

    // A fresh store instance simulates an app restart.
    const restarted = createLiveModeStore(storage)
    expect(restarted.getState().enabled).toBe(true)
    expect(restarted.getState().intervalMs).toBe(15_000)
    // Runtime state must not be persisted across restarts.
    expect(restarted.getState().lastSyncedAt).toBeNull()
    expect(restarted.getState().isPausedHidden).toBe(false)
  })

  it('supports all configured cadence choices and ignores invalid values', () => {
    const store = createLiveModeStore(storage)
    for (const ms of LIVE_MODE_INTERVALS) {
      store.getState().setIntervalMs(ms)
      expect(store.getState().intervalMs).toBe(ms)
    }

    // Invalid interval written directly to storage falls back to default.
    storage.setItem(
      LIVE_MODE_STORAGE_KEY,
      JSON.stringify({ enabled: true, intervalMs: 1_234 }),
    )
    expect(readPersistedLiveMode(storage)).toEqual({ enabled: true, intervalMs: 5_000 })
  })

  it('recovers cleanly from corrupted or inaccessible storage', () => {
    storage.setItem(LIVE_MODE_STORAGE_KEY, '{not-valid-json')
    expect(readPersistedLiveMode(storage)).toEqual({ enabled: false, intervalMs: 5_000 })

    const throwingStorage: StorageLike = {
      getItem: () => {
        throw new Error('storage blocked')
      },
      setItem: () => {
        throw new Error('storage full')
      },
    }

    const store = createLiveModeStore(throwingStorage)
    expect(store.getState().enabled).toBe(false)
    expect(() => store.getState().setEnabled(true)).not.toThrow()
    expect(store.getState().enabled).toBe(true)
  })

  it('records lastSyncedAt using provided timestamp or current time', () => {
    const store = createLiveModeStore(storage)
    store.getState().markSynced(1_700_000_123_456)
    expect(store.getState().lastSyncedAt).toBe(1_700_000_123_456)

    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_999_000)
    store.getState().markSynced()
    expect(store.getState().lastSyncedAt).toBe(1_700_000_999_000)
    nowSpy.mockRestore()
  })

  it('formats sync age clearly across time ranges', () => {
    const now = 1_700_000_100_000
    expect(formatSyncAge(null, now)).toBe('Not synced yet')
    expect(formatSyncAge(now - 500, now)).toBe('Updated just now')
    expect(formatSyncAge(now - 12_400, now)).toBe('Updated 12s ago')
    expect(formatSyncAge(now - 125_000, now)).toBe('Updated 2m ago')
    expect(formatSyncAge(now + 5_000, now)).toBe('Updated just now')
  })
})

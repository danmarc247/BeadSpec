import { create } from 'zustand'
import { formatRelative } from '../lib/format/date'

export const LIVE_MODE_STORAGE_KEY = 'beadspec:live-mode'
export const LIVE_MODE_INTERVALS = [5_000, 15_000, 30_000] as const
export type LiveModeIntervalMs = (typeof LIVE_MODE_INTERVALS)[number]
export const DEFAULT_LIVE_MODE_INTERVAL_MS: LiveModeIntervalMs = 5_000

export interface StorageLike {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
}

interface PersistedLiveMode {
  enabled: boolean
  intervalMs: LiveModeIntervalMs
}

export interface LiveModeState extends PersistedLiveMode {
  lastSyncedAt: number | null
  isPausedHidden: boolean
  toggle: () => void
  setEnabled: (enabled: boolean) => void
  setIntervalMs: (ms: LiveModeIntervalMs) => void
  markSynced: (ts?: number) => void
  setPausedHidden: (paused: boolean) => void
  reset: () => void
}

function isValidInterval(value: unknown): value is LiveModeIntervalMs {
  return typeof value === 'number' && (LIVE_MODE_INTERVALS as readonly number[]).includes(value)
}

function isStorageLike(candidate: unknown): candidate is StorageLike {
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    typeof (candidate as Partial<StorageLike>).getItem === 'function' &&
    typeof (candidate as Partial<StorageLike>).setItem === 'function'
  )
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined') return null
    return isStorageLike(window.localStorage) ? window.localStorage : null
  } catch {
    return null
  }
}

export function readPersistedLiveMode(storage: StorageLike | null = getDefaultStorage()): PersistedLiveMode {
  const defaults: PersistedLiveMode = {
    enabled: false,
    intervalMs: DEFAULT_LIVE_MODE_INTERVAL_MS,
  }
  if (!storage) return defaults
  try {
    const raw = storage.getItem(LIVE_MODE_STORAGE_KEY)
    if (!raw) return defaults
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return defaults
    const record = parsed as Record<string, unknown>
    return {
      enabled: typeof record.enabled === 'boolean' ? record.enabled : defaults.enabled,
      intervalMs: isValidInterval(record.intervalMs) ? record.intervalMs : defaults.intervalMs,
    }
  } catch {
    return defaults
  }
}

function writePersistedLiveMode(value: PersistedLiveMode, storage: StorageLike | null): void {
  if (!storage) return
  try {
    storage.setItem(LIVE_MODE_STORAGE_KEY, JSON.stringify(value))
  } catch {
    // Ignore quota or storage-denied errors so Live Mode keeps working in memory.
  }
}

export function createLiveModeStore(storageOverride?: StorageLike | null) {
  const resolveStorage = () => (storageOverride !== undefined ? storageOverride : getDefaultStorage())
  const initial = readPersistedLiveMode(resolveStorage())
  return create<LiveModeState>((set, get) => ({
    enabled: initial.enabled,
    intervalMs: initial.intervalMs,
    lastSyncedAt: null,
    isPausedHidden: false,
    toggle: () => {
      const nextEnabled = !get().enabled
      const intervalMs = get().intervalMs
      set({ enabled: nextEnabled })
      writePersistedLiveMode({ enabled: nextEnabled, intervalMs }, resolveStorage())
    },
    setEnabled: (enabled) => {
      const intervalMs = get().intervalMs
      set({ enabled })
      writePersistedLiveMode({ enabled, intervalMs }, resolveStorage())
    },
    setIntervalMs: (ms) => {
      if (!isValidInterval(ms)) return
      const enabled = get().enabled
      set({ intervalMs: ms })
      writePersistedLiveMode({ enabled, intervalMs: ms }, resolveStorage())
    },
    markSynced: (ts) => {
      set({ lastSyncedAt: ts ?? Date.now() })
    },
    setPausedHidden: (paused) => {
      set({ isPausedHidden: paused })
    },
    reset: () => {
      set({
        enabled: false,
        intervalMs: DEFAULT_LIVE_MODE_INTERVAL_MS,
        lastSyncedAt: null,
        isPausedHidden: false,
      })
    },
  }))
}

export const useLiveModeStore = createLiveModeStore()

export function formatSyncAge(lastSyncedAt: number | null, now = Date.now()): string {
  if (lastSyncedAt === null) return 'Not synced yet'
  const diffMs = Math.max(0, now - lastSyncedAt)
  if (diffMs < 2_000) return 'Updated just now'
  if (diffMs < 60_000) return `Updated ${Math.floor(diffMs / 1_000)}s ago`
  if (diffMs < 3_600_000) return `Updated ${Math.floor(diffMs / 60_000)}m ago`
  const relative = formatRelative(lastSyncedAt)
  return relative ? `Updated ${relative}` : 'Updated recently'
}

import { load } from '@tauri-apps/plugin-store'
import { browserStore, type AppStore } from './browserStore'
import { isWebCompanionBrowser } from './ipcTransport'

const storeCache = new Map<string, Promise<AppStore>>()

/**
 * Loads a Tauri plugin-store file at most once per filename and reuses the shared promise.
 * Failed loads are evicted so subsequent callers can retry cleanly.
 */
export function getStore(file: string): Promise<AppStore> {
  if (isWebCompanionBrowser()) return Promise.resolve(browserStore(file))
  const cached = storeCache.get(file)
  if (cached) return cached

  const pending = load(file, { defaults: {}, autoSave: false }).catch((error: unknown) => {
    if (storeCache.get(file) === pending) storeCache.delete(file)
    throw error
  })
  storeCache.set(file, pending)
  return pending
}

/** Clears cached store promises (for test isolation or full teardown). */
export function resetStoreCache(): void {
  storeCache.clear()
}

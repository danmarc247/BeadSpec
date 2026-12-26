import type { Store } from '@tauri-apps/plugin-store'

/** What BeadSpec+ uses of a store. */
export type AppStore = Pick<Store, 'get' | 'set' | 'delete' | 'save'>

const PREFIX = 'beadspec:store:'

/** Keeps in the browser what the app keeps in a file. Each browser has its own settings. */
export function browserStore(file: string, storage: Storage = window.localStorage): AppStore {
  const key = PREFIX + file
  // Read each time: another tab of the browser may have written since.
  const read = (): Record<string, unknown> => {
    try {
      const value: unknown = JSON.parse(storage.getItem(key) ?? '{}')
      return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
    } catch {
      return {}
    }
  }
  return {
    get: async <T>(name: string) => read()[name] as T | undefined,
    set: async (name, value) => storage.setItem(key, JSON.stringify({ ...read(), [name]: value })),
    delete: async name => {
      const { [name]: removed, ...rest } = read()
      if (removed === undefined) return false
      storage.setItem(key, JSON.stringify(rest))
      return true
    },
    save: async () => {},
  }
}

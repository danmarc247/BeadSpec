/**
 * Persistence for layout preferences in layout.json via @tauri-apps/plugin-store.
 * Handles groupBy (serialized GroupConfig) and any future layout keys.
 */
import { getStore } from '../lib/storeCache'

const STORE_FILE = 'layout.json'
const GROUP_BY_KEY = 'groupBy'
const SIDEBAR_COLLAPSED_KEY = 'sidebar-collapsed'

function getLayoutStore() {
  return getStore(STORE_FILE)
}

/** Read the persisted sidebar collapsed state. Returns false if not set or on error. */
export async function readSidebarCollapsed(): Promise<boolean> {
  try {
    const store = await getLayoutStore()
    return (await store.get<boolean>(SIDEBAR_COLLAPSED_KEY)) === true
  } catch (e) {
    console.warn('[layoutStore] readSidebarCollapsed failed:', e)
    return false
  }
}

/** Persist the sidebar collapsed state. Fire-and-forget safe. */
export async function writeSidebarCollapsed(collapsed: boolean): Promise<void> {
  try {
    const store = await getLayoutStore()
    await store.set(SIDEBAR_COLLAPSED_KEY, collapsed)
    await store.save()
  } catch (e) {
    console.warn('[layoutStore] writeSidebarCollapsed failed:', e)
  }
}

/** Read the persisted groupBy value. Returns null if not set or on error. */
export async function readGroupBy(): Promise<string | null> {
  try {
    const store = await getLayoutStore()
    const value = await store.get<string | null>(GROUP_BY_KEY)
    return value ?? null
  } catch (e) {
    console.warn('[layoutStore] readGroupBy failed:', e)
    return null
  }
}

/** Persist the groupBy value. null removes it. Fire-and-forget safe. */
export async function writeGroupBy(value: string | null): Promise<void> {
  try {
    const store = await getLayoutStore()
    if (value === null) {
      await store.delete(GROUP_BY_KEY)
    } else {
      await store.set(GROUP_BY_KEY, value)
    }
    await store.save()
  } catch (e) {
    console.warn('[layoutStore] writeGroupBy failed:', e)
  }
}


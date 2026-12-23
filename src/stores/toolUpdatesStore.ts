import { create } from 'zustand'
import type { AppRelease, ToolsEnvironmentReport } from '../bindings'
import { updatesOf, type ToolUpdate } from '../lib/toolUpdates'
import type { StorageLike } from './liveModeStore'

export const TOOL_UPDATES_STORAGE_KEY = 'beadspec:tool-updates'
export const DAY_MS = 24 * 60 * 60_000
const MAX_PLACES = 10
const MAX_ANNOUNCED = 200

interface Saved {
  /** Updates by the place that was looked at: a project address, or `local`. The one used last is at the end. */
  places: Record<string, ToolUpdate[]>
  /** When the newest versions for a place were last read without a problem. */
  checkedAt: Record<string, number>
  app: ToolUpdate | null
  /** Versions that the list under the bell named already, by computer and tool. */
  announced: string[]
}

interface ToolUpdatesState extends Saved {
  recordTools: (targetPath: string | null, report: ToolsEnvironmentReport, now?: number) => void
  recordRelease: (release: AppRelease) => void
  isDue: (targetPath: string | null, now?: number) => boolean
  /** The updates that were not named before. They count as named from now on. */
  announce: (computer: string, updates: ToolUpdate[]) => ToolUpdate[]
}

const EMPTY: Saved = { places: {}, checkedAt: {}, app: null, announced: [] }
const placeOf = (targetPath: string | null) => targetPath ?? 'local'

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isUpdate = (value: unknown): value is ToolUpdate => isRecord(value) && [value.id, value.name, value.version].every(text => typeof text === 'string')

function read(storage: StorageLike | null): Saved {
  try {
    const stored: unknown = JSON.parse(storage?.getItem(TOOL_UPDATES_STORAGE_KEY) ?? '{}')
    if (!isRecord(stored)) return EMPTY
    const { places, checkedAt, app, announced } = stored
    return {
      places: isRecord(places) ? Object.fromEntries(Object.entries(places).map(([place, list]) => [place, Array.isArray(list) ? list.filter(isUpdate) : []])) : {},
      checkedAt: isRecord(checkedAt) ? Object.fromEntries(Object.entries(checkedAt).filter((entry): entry is [string, number] => Number.isFinite(entry[1]))) : {},
      app: isUpdate(app) ? app : null,
      announced: Array.isArray(announced) ? announced.filter(key => typeof key === 'string') : [],
    }
  } catch {
    return EMPTY
  }
}

function browserStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage ?? null
  } catch {
    return null
  }
}

/** Puts an entry at the end and lets go of the ones that were not used for longest. */
function putLast<T>(record: Record<string, T>, key: string, value: T): Record<string, T> {
  const { [key]: _old, ...others } = record
  return Object.fromEntries([...Object.entries(others).slice(-(MAX_PLACES - 1)), [key, value]])
}

export function createToolUpdatesStore(storage: StorageLike | null) {
  return create<ToolUpdatesState>((set, get) => {
    const save = (patch: Partial<Saved>) => {
      set(patch)
      const { places, checkedAt, app, announced } = get()
      try {
        storage?.setItem(TOOL_UPDATES_STORAGE_KEY, JSON.stringify({ places, checkedAt, app, announced }))
      } catch {
        // Storage is full or blocked. The count still works until the app closes.
      }
    }
    return {
      ...read(storage),
      recordTools: (targetPath, report, now = Date.now()) => {
        const place = placeOf(targetPath)
        const { places, checkedAt } = get()
        // The oldest answer counts: without a connection it stays old, and the next try comes sooner.
        const isFresh = report.latest_checked_at !== null && Math.abs(now - report.latest_checked_at) < DAY_MS
        save({
          places: putLast(places, place, updatesOf(report)),
          ...(isFresh && report.latest_checked_at !== null && { checkedAt: putLast(checkedAt, place, report.latest_checked_at) }),
        })
      },
      recordRelease: release => save({
        app: release.update_available && release.latest_version ? { id: 'beadspec', name: 'BeadSpec', version: release.latest_version } : null,
      }),
      isDue: (targetPath, now = Date.now()) => {
        const last = get().checkedAt[placeOf(targetPath)]
        // A clock that was set back must not stop the check for good.
        return last === undefined || now < last || now - last >= DAY_MS
      },
      announce: (computer, updates) => {
        const { announced } = get()
        const keyOf = ({ id, version }: ToolUpdate) => `${id === 'beadspec' ? '' : computer}|${id}|${version}`
        const fresh = updates.filter(update => !announced.includes(keyOf(update)))
        if (fresh.length > 0) save({ announced: [...announced, ...fresh.map(keyOf)].slice(-MAX_ANNOUNCED) })
        return fresh
      },
    }
  })
}

export const useToolUpdatesStore = createToolUpdatesStore(browserStorage())

/** Shown at Tools & Updates: BeadSpec itself and the tools where the open project lives. */
export const useUpdateCount = (targetPath: string | null) =>
  useToolUpdatesStore(state => (state.places[placeOf(targetPath)]?.length ?? 0) + (state.app ? 1 : 0))

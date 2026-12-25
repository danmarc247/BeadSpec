import { create } from 'zustand'
import type { AppRelease, ToolsEnvironmentReport } from '../bindings'
import { outdatedToolsOf, updatesOf, type OutdatedTool, type ToolUpdate } from '../lib/toolUpdates'
import { isRecord } from '../lib/isRecord'
import { browserStorage, type StorageLike } from '../lib/storage'

export const TOOL_UPDATES_STORAGE_KEY = 'beadspec:tool-updates'
export const DAY_MS = 24 * 60 * 60_000
const MAX_PLACES = 10
const MAX_ANNOUNCED = 200
const NO_OUTDATED: readonly OutdatedTool[] = []

interface Saved {
  /** Updates by the place that was looked at: a project address, or `local`. The one used last is at the end. */
  places: Record<string, ToolUpdate[]>
  /** Outdated tools with severity by place, for the top bar indicator. */
  outdated: Record<string, OutdatedTool[]>
  /** When the newest versions for a place were last read without a problem. */
  checkedAt: Record<string, number>
  app: ToolUpdate | null
  /** Versions that the list under the bell named already, by computer and tool. */
  announced: string[]
  /** Far-behind tool states that already triggered a notification, by computer and tool. */
  announcedFarBehind: string[]
}

interface ToolUpdatesState extends Saved {
  recordTools: (targetPath: string | null, report: ToolsEnvironmentReport, now?: number) => void
  recordRelease: (release: AppRelease) => void
  isDue: (targetPath: string | null, now?: number) => boolean
  /** The updates that were not named before. They count as named from now on. */
  announce: (computer: string, updates: ToolUpdate[]) => ToolUpdate[]
  /** The far-behind tools that were not notified before. They count as notified from now on. */
  announceFarBehind: (computer: string, tools: OutdatedTool[]) => OutdatedTool[]
}

const EMPTY: Saved = { places: {}, outdated: {}, checkedAt: {}, app: null, announced: [], announcedFarBehind: [] }
const placeOf = (targetPath: string | null) => targetPath ?? 'local'

const isUpdate = (value: unknown): value is ToolUpdate =>
  isRecord(value) && [value.id, value.name, value.version].every(text => typeof text === 'string')

const isStringOrNull = (value: unknown): value is string | null => value === null || typeof value === 'string'

const isOutdatedTool = (value: unknown): value is OutdatedTool =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  typeof value.name === 'string' &&
  isStringOrNull(value.installedVersion) &&
  isStringOrNull(value.latestVersion) &&
  isStringOrNull(value.minSupportedVersion) &&
  (value.level === 'slightly' || value.level === 'far_behind') &&
  typeof value.required === 'boolean'

function read(storage: StorageLike | null): Saved {
  try {
    const stored: unknown = JSON.parse(storage?.getItem(TOOL_UPDATES_STORAGE_KEY) ?? '{}')
    if (!isRecord(stored)) return EMPTY
    const { places, outdated, checkedAt, app, announced, announcedFarBehind } = stored
    return {
      places: isRecord(places) ? Object.fromEntries(Object.entries(places).map(([place, list]) => [place, Array.isArray(list) ? list.filter(isUpdate) : []])) : {},
      outdated: isRecord(outdated) ? Object.fromEntries(Object.entries(outdated).map(([place, list]) => [place, Array.isArray(list) ? list.filter(isOutdatedTool) : []])) : {},
      checkedAt: isRecord(checkedAt) ? Object.fromEntries(Object.entries(checkedAt).filter((entry): entry is [string, number] => Number.isFinite(entry[1]))) : {},
      app: isUpdate(app) ? app : null,
      announced: Array.isArray(announced) ? announced.filter(key => typeof key === 'string') : [],
      announcedFarBehind: Array.isArray(announcedFarBehind) ? announcedFarBehind.filter(key => typeof key === 'string') : [],
    }
  } catch {
    return EMPTY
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
      const { places, outdated, checkedAt, app, announced, announcedFarBehind } = get()
      try {
        storage?.setItem(TOOL_UPDATES_STORAGE_KEY, JSON.stringify({ places, outdated, checkedAt, app, announced, announcedFarBehind }))
      } catch {
        // Storage is full or blocked. The count still works until the app closes.
      }
    }
    return {
      ...read(storage),
      recordTools: (targetPath, report, now = Date.now()) => {
        const place = placeOf(targetPath)
        const { places, outdated, checkedAt } = get()
        // The oldest answer counts: without a connection it stays old, and the next try comes sooner.
        const isFresh = report.latest_checked_at !== null && Math.abs(now - report.latest_checked_at) < DAY_MS
        save({
          places: putLast(places, place, updatesOf(report)),
          outdated: putLast(outdated, place, outdatedToolsOf(report)),
          ...(isFresh && report.latest_checked_at !== null && { checkedAt: putLast(checkedAt, place, report.latest_checked_at) }),
        })
      },
      recordRelease: release => save({
        app: release.update_available && release.latest_version ? { id: 'beadspec', name: 'BeadSpec+', version: release.latest_version } : null,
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
      announceFarBehind: (computer, tools) => {
        const { announcedFarBehind } = get()
        const keyOf = (tool: OutdatedTool) =>
          `${computer}|${tool.id}|${tool.installedVersion ?? ''}|${tool.latestVersion ?? tool.minSupportedVersion ?? ''}`
        const fresh = tools.filter(tool => !announcedFarBehind.includes(keyOf(tool)))
        if (fresh.length > 0) save({ announcedFarBehind: [...announcedFarBehind, ...fresh.map(keyOf)].slice(-MAX_ANNOUNCED) })
        return fresh
      },
    }
  })
}

export const useToolUpdatesStore = createToolUpdatesStore(browserStorage())

/** Shown at Tools & Updates: BeadSpec+ itself and the tools where the open project lives. */
export const useUpdateCount = (targetPath: string | null) =>
  useToolUpdatesStore(state => (state.places[placeOf(targetPath)]?.length ?? 0) + (state.app ? 1 : 0))

/** Known outdated tools where the open project lives, with a stable empty reference. */
export const useOutdatedTools = (targetPath: string | null): readonly OutdatedTool[] =>
  useToolUpdatesStore(state => state.outdated[placeOf(targetPath)] ?? NO_OUTDATED)

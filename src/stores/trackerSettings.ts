import { create } from 'zustand'
import type { TrackerConnection, TrackerKind } from '../bindings'
import { isTrackerKind, TRACKER_KINDS } from '../lib/trackers/trackers'
import type { StorageLike } from './moduleSettings'

export const TRACKER_SETTINGS_KEY = 'beadspec:trackers'

export type TrackerChoice = 'none' | TrackerKind
type Place = Omit<TrackerConnection, 'kind'>

/** Settings of one project. There is no field for a token, and there must never be one. */
export interface TrackerSettings {
  /** Off by default. While it is off, nothing is shown, read or asked. */
  enabled: boolean
  tracker: TrackerChoice
  /** Kept per tracker, so that trying another one loses nothing. */
  places: Partial<Record<TrackerKind, Place>>
}

export const DEFAULT_TRACKER_SETTINGS: TrackerSettings = { enabled: false, tracker: 'none', places: {} }

interface TrackerSettingsState {
  projects: Record<string, TrackerSettings>
  update: (project: string, change: Partial<Pick<TrackerSettings, 'enabled' | 'tracker'>>) => void
  /** Saves where the issues are, and uses that tracker from now on. */
  connect: (project: string, connection: TrackerConnection) => void
  /** Forgets where the issues of the current tracker are. */
  disconnect: (project: string) => void
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function parsePlace(value: unknown): Place | null {
  if (!isRecord(value)) return null
  const { address, project, account } = value
  // Field by field, so that nothing else in the file is carried along.
  return typeof address === 'string' && typeof project === 'string' && typeof account === 'string'
    ? { address, project, account }
    : null
}

function parse(value: unknown): TrackerSettings {
  if (!isRecord(value)) return DEFAULT_TRACKER_SETTINGS
  const saved = isRecord(value.places) ? value.places : {}
  const places: TrackerSettings['places'] = {}
  for (const kind of TRACKER_KINDS) {
    const place = parsePlace(saved[kind])
    if (place) places[kind] = place
  }
  return { enabled: value.enabled === true, tracker: isTrackerKind(value.tracker) ? value.tracker : 'none', places }
}

function browserStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

function read(storage: StorageLike | null): Record<string, TrackerSettings> {
  try {
    const saved: unknown = JSON.parse(storage?.getItem(TRACKER_SETTINGS_KEY) ?? '{}')
    return isRecord(saved) ? Object.fromEntries(Object.entries(saved).map(([project, value]) => [project, parse(value)])) : {}
  } catch {
    return {}
  }
}

export function createTrackerSettingsStore(storage: () => StorageLike | null = browserStorage) {
  return create<TrackerSettingsState>((set, get) => {
    function change(project: string, edit: (settings: TrackerSettings) => TrackerSettings) {
      const projects = { ...get().projects, [project]: edit(get().projects[project] ?? DEFAULT_TRACKER_SETTINGS) }
      set({ projects })
      try {
        storage()?.setItem(TRACKER_SETTINGS_KEY, JSON.stringify(projects))
      } catch { /* The choice still holds until the app closes. */ }
    }
    return {
      projects: read(storage()),
      update: (project, patch) => change(project, settings => ({ ...settings, ...patch })),
      connect: (project, { kind, address, project: name, account }) => change(project, settings => ({
        enabled: true, tracker: kind, places: { ...settings.places, [kind]: { address, project: name, account } },
      })),
      disconnect: project => change(project, settings => {
        if (settings.tracker === 'none') return settings
        const { [settings.tracker]: _forgotten, ...places } = settings.places
        return { ...settings, tracker: 'none', places }
      }),
    }
  })
}

export const useTrackerSettingsStore = createTrackerSettingsStore()

export function connectionOf({ enabled, tracker, places }: TrackerSettings): TrackerConnection | null {
  const place = enabled && tracker !== 'none' ? places[tracker] : undefined
  return place && tracker !== 'none' ? { kind: tracker, ...place } : null
}

import { create } from 'zustand'
import type { TrackerConnection, TrackerError, TrackerReading } from '../bindings'
import { commands, unwrap } from '../ipc'
import { connectionOf, useTrackerSettingsStore } from './trackerSettings'

/** What was last read from one tracker. Kept in memory only. */
export interface ReadingState {
  isReading: boolean
  /** The last complete reading. It stays when a later one fails. */
  reading: TrackerReading | null
  error: TrackerError | null
}

const NOT_READ: ReadingState = { isReading: false, reading: null, error: null }

const keyOf = ({ kind, address, project, account }: TrackerConnection) => JSON.stringify([kind, address, project, account])

const asTrackerError = (error: unknown): TrackerError =>
  typeof error === 'object' && error !== null && 'kind' in error && 'message' in error
    ? error as TrackerError
    : { kind: 'unexpected', message: 'BeadSpec+ could not read the issues.', detail: String(error), retry_after_seconds: null }

/**
 * Not a query of the cache: queries are repeated by themselves, for example by Live Mode,
 * and a tracker is asked only when the user wants it.
 */
export const useTrackerReadings = create<{ readings: Record<string, ReadingState> }>(() => ({ readings: {} }))

const patch = (key: string, change: Partial<ReadingState>) => useTrackerReadings.setState(({ readings }) => ({
  readings: { ...readings, [key]: { ...(readings[key] ?? NOT_READ), ...change } },
}))

/** The readings that are going on. An answer counts only while its reading is still here. */
const running = new Map<string, TrackerConnection>()

export function useReading(connection: TrackerConnection | null): ReadingState {
  return useTrackerReadings(({ readings }) => (connection && readings[keyOf(connection)]) || NOT_READ)
}

/** Asks the tracker for its issues. A second call waits for nothing and sends nothing. */
export async function readTracker(connection: TrackerConnection): Promise<void> {
  const key = keyOf(connection)
  if (running.has(key)) return
  const own = { ...connection }
  running.set(key, own)
  patch(key, { isReading: true })
  const finish = (change: Partial<ReadingState>) => {
    if (running.get(key) !== own) return
    running.delete(key)
    patch(key, { ...change, isReading: false })
  }
  try {
    finish({ error: null, reading: await unwrap(commands.readTrackerIssues(connection)) })
  } catch (error) {
    finish({ error: asTrackerError(error) })
  }
}

/** Ends a reading. What was read before stays. */
export function stopReading(connection: TrackerConnection) {
  const key = keyOf(connection)
  if (!running.delete(key)) return
  patch(key, { isReading: false })
  // The answer does not matter: whatever still arrives is ignored.
  void commands.stopTrackerReading(connection).catch(() => {})
}

// Nothing is read for a tracker that is switched off, disconnected or replaced.
useTrackerSettingsStore.subscribe(({ projects }) => {
  if (running.size === 0) return
  const wanted = new Set(Object.values(projects).map(connectionOf).map(connection => connection && keyOf(connection)))
  for (const [key, connection] of [...running]) if (!wanted.has(key)) stopReading(connection)
})

export function forgetReading(connection: TrackerConnection) {
  stopReading(connection)
  useTrackerReadings.setState(({ readings: { [keyOf(connection)]: _forgotten, ...readings } }) => ({ readings }))
}

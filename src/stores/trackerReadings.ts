import { create } from 'zustand'
import type { TrackerConnection, TrackerError, TrackerReading } from '../bindings'
import { commands, unwrap } from '../ipc'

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
    : { kind: 'unexpected', message: 'BeadSpec could not read the issues.', detail: String(error), retry_after_seconds: null }

/**
 * Not a query of the cache: queries are repeated by themselves, for example by Live Mode,
 * and a tracker is asked only when the user wants it.
 */
export const useTrackerReadings = create<{ readings: Record<string, ReadingState> }>(() => ({ readings: {} }))

const patch = (key: string, change: Partial<ReadingState>) => useTrackerReadings.setState(({ readings }) => ({
  readings: { ...readings, [key]: { ...(readings[key] ?? NOT_READ), ...change } },
}))

export function useReading(connection: TrackerConnection | null): ReadingState {
  return useTrackerReadings(({ readings }) => (connection && readings[keyOf(connection)]) || NOT_READ)
}

/** Asks the tracker for its issues. A second call waits for nothing and sends nothing. */
export async function readTracker(connection: TrackerConnection): Promise<void> {
  const key = keyOf(connection)
  if (useTrackerReadings.getState().readings[key]?.isReading) return
  patch(key, { isReading: true })
  try {
    patch(key, { isReading: false, error: null, reading: await unwrap(commands.readTrackerIssues(connection)) })
  } catch (error) {
    patch(key, { isReading: false, error: asTrackerError(error) })
  }
}

export function forgetReading(connection: TrackerConnection) {
  useTrackerReadings.setState(({ readings: { [keyOf(connection)]: _forgotten, ...readings } }) => ({ readings }))
}

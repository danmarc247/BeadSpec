import { create } from 'zustand'

/** The item whose write is running, and the name of that write. */
export interface RunningWrite {
  key: string
  name: string
}

/**
 * The write that runs in each project. It is kept outside the view: somebody who leaves and
 * comes back while bd is still busy must not send the same answer again.
 */
export const useNeedWrites = create<{ running: Record<string, RunningWrite | undefined> }>(() => ({ running: {} }))

export const setRunningWrite = (project: string, write: RunningWrite | undefined) =>
  useNeedWrites.setState(({ running }) => ({ running: { ...running, [project]: write } }))

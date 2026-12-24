import { create } from 'zustand'
import type { CliOutcome } from '../bindings'

/** A command that was started from the list. Kept until the app closes, never saved. */
export interface CliRun {
  token: string
  /** Program and command, such as `gc rig add`. */
  name: string
  line: string
  state: 'running' | 'ended' | 'failed'
  outcome?: CliOutcome
  error?: string
}

const KEPT = 20

interface CliRuns {
  runs: CliRun[]
  add: (run: CliRun) => void
  end: (token: string, change: Partial<CliRun>) => void
}

export const useCliRuns = create<CliRuns>(set => ({
  runs: [],
  add: run => set(({ runs }) => {
    const kept = [run, ...runs]
    // One that still runs is never dropped, because it could not be stopped any more.
    return { runs: kept.filter((other, at) => at < KEPT || other.state === 'running') }
  }),
  end: (token, change) => set(({ runs }) => ({ runs: runs.map(run => (run.token === token ? { ...run, ...change } : run)) })),
}))

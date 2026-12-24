import { create } from 'zustand'

interface ChangedOnly {
  project: string | null
  ids: ReadonlySet<string>
  /** Adds issues. Those of another project are dropped. */
  keep: (project: string, ids: Iterable<string>) => void
  reset: () => void
}

/**
 * The issues that the list shows while it is limited to changed ones. An issue that was opened
 * is seen, but it stays in the list until the limit is taken off, so the rows do not move away.
 */
export const useChangedOnly = create<ChangedOnly>((set, get) => ({
  project: null,
  ids: new Set(),
  keep: (project, added) => {
    const known = get().project === project ? get().ids : new Set<string>()
    const ids = new Set([...known, ...added])
    if (get().project !== project || ids.size !== known.size) set({ project, ids })
  },
  reset: () => set({ project: null, ids: new Set() }),
}))

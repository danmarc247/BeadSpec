import { useMemo } from 'react'
import { create } from 'zustand'
import { useActiveProject } from '../hooks/useProject'

interface SelectionState {
  /** The project the ids belong to: the same id can exist in another one. */
  project: string | null
  ids: ReadonlySet<string>
  select: (project: string, ids: Iterable<string>) => void
  toggle: (project: string, id: string) => void
  /** Take issues out, for example because they are done. */
  drop: (project: string, ids: Iterable<string>) => void
  clear: () => void
}

const NONE: ReadonlySet<string> = new Set()

/** The issues ticked in the list. */
export const useSelection = create<SelectionState>((set, get) => {
  const idsOf = (project: string) => (get().project === project ? get().ids : NONE)
  return {
    project: null,
    ids: NONE,
    select: (project, ids) => set({ project, ids: new Set(ids) }),
    toggle: (project, id) => {
      const ids = new Set(idsOf(project))
      if (!ids.delete(id)) ids.add(id)
      set({ project, ids })
    },
    drop: (project, dropped) => {
      const current = idsOf(project)
      if (current.size === 0) return
      const ids = new Set(current)
      for (const id of dropped) ids.delete(id)
      set({ project, ids })
    },
    clear: () => set({ ids: NONE }),
  }
})

export function useSelectedIds(): ReadonlySet<string> {
  const active = useActiveProject()
  const project = useSelection(state => state.project)
  const ids = useSelection(state => state.ids)
  return useMemo(() => (project !== null && project === active ? ids : NONE), [active, project, ids])
}

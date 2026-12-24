import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { readBoardBy, type BoardBy } from '../lib/board'
import { draftStorage } from '../lib/draftStorage'

/** Folded columns can be names of people and plans, which come and go. */
const MAX_FOLDED = 200

interface Kept {
  /** What the columns stand for. */
  by: BoardBy
  /** Folded columns, as "assignee:priya", the newest last. */
  folded: string[]
}

interface BoardState extends Kept {
  /** Whether the open issue is shown next to the board. */
  panelOpen: boolean
  setBy: (by: BoardBy) => void
  toggleFolded: (column: string) => void
  setPanelOpen: (open: boolean) => void
}

/** How the board is set up. Stays on this computer, for every project. */
export const useBoard = create<BoardState>()(persist((set, get) => ({
  by: 'status',
  folded: [],
  panelOpen: false,
  setBy: by => set({ by }),
  toggleFolded: column => {
    const others = get().folded.filter(key => key !== column)
    set({ folded: others.length < get().folded.length ? others : [...others, column].slice(-MAX_FOLDED) })
  },
  setPanelOpen: panelOpen => set({ panelOpen }),
}), {
  name: 'beadspec:board',
  storage: draftStorage<Kept>(),
  partialize: ({ by, folded }) => ({ by, folded }),
  // Saved text can be from another version.
  merge: (stored, state) => {
    const { by, folded } = (stored ?? {}) as Partial<Record<keyof Kept, unknown>>
    return { ...state, by: readBoardBy(by), folded: Array.isArray(folded) ? folded.filter(key => typeof key === 'string') : [] }
  },
}))

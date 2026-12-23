import { create } from 'zustand'

const LIMIT = 20

interface NavigationHistoryStore {
  /** Issues followed one from another; the last one is the issue on screen. */
  trail: string[]
  /** Record a move to `id`. Without `from`, a new trail starts there. */
  visit: (id: string, from?: string) => void
  /** Drop everything after `index` and return the issue there. */
  returnTo: (index: number) => string | null
  clear: () => void
}

export const useNavigationHistory = create<NavigationHistoryStore>((set, get) => ({
  trail: [],
  visit: (id, from) => set(({ trail }) => {
    if (!from || from === id) return { trail: [id] }
    const base = trail[trail.length - 1] === from ? trail : [from]
    return { trail: [...base, id].slice(-LIMIT) }
  }),
  returnTo: (index) => {
    const { trail } = get()
    if (index < 0 || index >= trail.length) return null
    set({ trail: trail.slice(0, index + 1) })
    return trail[index]
  },
  clear: () => set({ trail: [] }),
}))

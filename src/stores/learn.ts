import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { HelpAudience } from '../lib/help'
import { draftStorage } from '../lib/draftStorage'

export type LearnPage =
  /** What each tool does and how they work together. */
  | { kind: 'tools' }
  | { kind: 'introductions' }

interface LearnState {
  open: boolean
  page: LearnPage
  /** Chosen on the Learn page. Null follows the role in Settings. */
  audience: HelpAudience | null
}

export const useLearnStore = create<LearnState>()(persist(
  (): LearnState => ({ open: false, page: { kind: 'tools' }, audience: null }),
  { name: 'beadspec:learn', version: 1, storage: draftStorage(), partialize: ({ audience }) => ({ audience }) },
))

export function openLearn(page: LearnPage = { kind: 'tools' }) {
  useLearnStore.setState({ open: true, page })
}

export const closeLearn = () => useLearnStore.setState({ open: false })

/** Only the wording on the Learn page. The role in Settings also decides which views there are. */
export const readLearnAs = (audience: HelpAudience) => useLearnStore.setState({ audience })

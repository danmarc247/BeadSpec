import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { HelpAudience } from '../lib/help'
import { draftStorage } from '../lib/draftStorage'
import type { IntroductionId } from '../lib/learn'

export type LearnPage =
  /** What each tool does and how they work together. */
  | { kind: 'tools' }
  /** The list of introductions, or one of them. */
  | { kind: 'introductions'; id?: IntroductionId }

export interface IntroductionProgress {
  /** Where the reader stopped. */
  readonly step: string
  readonly done: readonly string[]
}

interface LearnState {
  open: boolean
  page: LearnPage
  /** Chosen on the Learn page. Null follows the role in Settings. */
  audience: HelpAudience | null
  progress: Partial<Record<IntroductionId, IntroductionProgress>>
}

const START: LearnState = { open: false, page: { kind: 'tools' }, audience: null, progress: {} }

export const useLearnStore = create<LearnState>()(persist(
  (): LearnState => START,
  { name: 'beadspec:learn', version: 1, storage: draftStorage(), partialize: ({ audience, progress }) => ({ audience, progress }) },
))

export function openLearn(page: LearnPage = { kind: 'tools' }) {
  useLearnStore.setState({ open: true, page })
}

/** Open an introduction where the reader stopped. Without an id: the list of all introductions. */
export const openIntroduction = (id?: IntroductionId) => openLearn({ kind: 'introductions', id })

export const closeLearn = () => useLearnStore.setState({ open: false })

/** Only the wording on the Learn page. The role in Settings also decides which views there are. */
export const readLearnAs = (audience: HelpAudience) => useLearnStore.setState({ audience })

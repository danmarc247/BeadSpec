import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { HelpAudience } from '../lib/help'
import { draftStorage } from '../lib/draftStorage'
import { introduction, stepsFor, type IntroductionId } from '../lib/learn'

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

function update(id: IntroductionId, change: (old: IntroductionProgress) => IntroductionProgress) {
  useLearnStore.setState(({ progress }) => {
    const old = progress[id] ?? { step: introduction(id).steps[0].id, done: [] }
    return { progress: { ...progress, [id]: change(old) } }
  })
}

export const goToStep = (id: IntroductionId, step: string) => update(id, old => ({ ...old, step }))

export const finishStep = (id: IntroductionId, step: string) =>
  update(id, old => (old.done.includes(step) ? old : { ...old, done: [...old.done, step] }))

/** What the progress means for one reader. Steps that no longer exist do not count. */
export function readProgress(id: IntroductionId, progress: IntroductionProgress | undefined, audience: HelpAudience) {
  const steps = stepsFor(introduction(id), audience)
  const done = new Set(steps.filter(step => progress?.done.includes(step.id)).map(step => step.id))
  const index = Math.max(0, steps.findIndex(step => step.id === progress?.step))
  return { steps, done, index, isStarted: progress !== undefined, isFinished: done.size === steps.length }
}

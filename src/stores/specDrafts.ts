import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { draftStorage } from '../lib/draftStorage'

/**
 * Unsaved comments and edits. They live here and not in the cards, because a card is
 * removed from the page when it scrolls out of view. They also outlive a restart.
 */
export interface SpecDraft {
  text: string
  /** The requirement text an edit started from. */
  base?: string
}

interface SpecDraftStore {
  drafts: Record<string, SpecDraft>
  /** An empty draft means that the field is open. */
  setDraft: (id: string, draft: SpecDraft) => void
  removeDraft: (id: string) => void
}

export const useSpecDrafts = create<SpecDraftStore>()(persist(set => ({
  drafts: {},
  setDraft: (id, draft) => set(state => ({ drafts: { ...state.drafts, [id]: draft } })),
  removeDraft: id => set(state => {
    const { [id]: _removed, ...drafts } = state.drafts
    return { drafts }
  }),
}), {
  name: 'beadspec-spec-drafts',
  storage: draftStorage(),
  // Fields that are open without anything typed stay closed after a restart.
  partialize: ({ drafts }) => ({
    drafts: Object.fromEntries(Object.entries(drafts).filter(([, { text, base }]) => text.trim() && text.trimEnd() !== base?.trimEnd())),
  }),
}))

export type DraftTarget = { kind: 'edit' } | { kind: 'comment'; scenario: string | null } | { kind: 'existing'; id: string }

export const draftId = (project: string, change: string, requirement: string, target: DraftTarget) =>
  JSON.stringify([project, change, requirement, target.kind, 'scenario' in target ? target.scenario : 'id' in target ? target.id : null])

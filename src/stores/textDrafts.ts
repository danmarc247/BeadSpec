import { useCallback } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { draftStorage } from '../lib/draftStorage'

interface TextDraftsState {
  drafts: Record<string, string>
  setDraft: (key: string, text: string) => void
}

/** Text the user is writing but has not sent. It outlives closed tabs, popovers and restarts. */
export const useTextDrafts = create<TextDraftsState>()(persist(set => ({
  drafts: {},
  setDraft: (key, text) => set(({ drafts: { [key]: _previous, ...others } }) => ({
    drafts: text ? { ...others, [key]: text } : others,
  })),
}), { name: 'beadspec-text-drafts', storage: draftStorage() }))

export function useTextDraft(key: string) {
  const text = useTextDrafts(s => s.drafts[key] ?? '')
  const setDraft = useTextDrafts(s => s.setDraft)
  return [text, useCallback((next: string) => setDraft(key, next), [key, setDraft])] as const
}

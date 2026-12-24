import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { draftStorage } from '../lib/draftStorage'

export const QUICK_CAPTURE_KEY = 'beadspec-quick-capture'

/**
 * What is typed in Quick Capture. It has a storage entry of its own, because each window writes
 * its whole store: sharing one with the main window would bring old drafts back.
 */
export const useQuickCaptureTitle = create<{ title: string }>()(persist(
  () => ({ title: '' }), { name: QUICK_CAPTURE_KEY, storage: draftStorage() },
))

export const setQuickCaptureTitle = (title: string) => useQuickCaptureTitle.setState({ title })

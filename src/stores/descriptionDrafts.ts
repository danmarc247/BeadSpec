import { notifyManager, type QueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { TaskDetail } from '../bindings'
import { commands, unwrap } from '../ipc'
import { draftStorage } from '../lib/draftStorage'
import { errorMessage } from '../lib/errorMessage'

export interface DescriptionDraft {
  text: string
  /** The stored description this draft started from. A save never overwrites anything else. */
  base: string
  status: 'editing' | 'saving' | 'failed'
  error?: string
}

/** `conflict`: the description was changed elsewhere, so nothing was written. */
export type SaveOutcome = 'saved' | 'unchanged' | 'conflict' | 'failed'

interface DescriptionDraftsState {
  drafts: Record<string, DescriptionDraft>
  /** The description that was saved a moment ago, for the "Saved" note. */
  justSaved: string | null
}

export const SAVED_NOTE_MS = 4000

/**
 * Descriptions being edited. They live outside the editor, and in local storage, so that
 * closing a tab, a failed save or a restart does not lose what the user typed.
 */
export const useDescriptionDrafts = create<DescriptionDraftsState>()(persist(
  (): DescriptionDraftsState => ({ drafts: {}, justSaved: null }),
  {
    name: 'beadspec-description-drafts',
    storage: draftStorage(),
    partialize: ({ drafts }) => ({
      drafts: Object.fromEntries(Object.entries(drafts)
        .filter(([, draft]) => isDirty(draft))
        // A save that was running when the app closed may not have finished.
        .map(([key, draft]) => [key, { ...draft, status: draft.status === 'saving' ? 'editing' : draft.status }])),
    }),
  },
))

const projectPrefix = (project: string) => `${project}\n`
export const draftKey = (project: string, taskId: string) => projectPrefix(project) + taskId
export const isDirty = (draft: DescriptionDraft) => draft.text !== draft.base
export const getDraft = (key: string): DescriptionDraft | undefined => useDescriptionDrafts.getState().drafts[key]

export function hasUnsavedDescriptions(project: string | null) {
  return project !== null && Object.entries(useDescriptionDrafts.getState().drafts)
    .some(([key, draft]) => key.startsWith(projectPrefix(project)) && isDirty(draft))
}

export function setDraft(key: string, draft: DescriptionDraft | null) {
  useDescriptionDrafts.setState(({ drafts: { [key]: _previous, ...others } }) => ({
    drafts: draft ? { ...others, [key]: draft } : others,
  }))
}

export function startDraft(key: string, description: string) {
  setDraft(key, { text: description, base: description, status: 'editing' })
  useDescriptionDrafts.setState({ justSaved: null })
}

export function editDraft(key: string, text: string) {
  const draft = getDraft(key)
  if (draft) setDraft(key, { ...draft, text, status: draft.status === 'saving' ? 'saving' : 'editing', error: undefined })
}

const running = new Map<string, Promise<SaveOutcome>>()

interface SaveOptions {
  /** Leave edit mode after a successful save, unless the user typed more in the meantime. */
  close: boolean
}

/** Saves a draft. Saves of the same description run one after another. */
export function saveDraft(client: QueryClient, project: string, taskId: string, options: SaveOptions): Promise<SaveOutcome> {
  const key = draftKey(project, taskId)
  const save = (running.get(key) ?? Promise.resolve()).then(() => runSave(client, project, taskId, options))
  running.set(key, save)
  void save.finally(() => { if (running.get(key) === save) running.delete(key) })
  return save
}

async function runSave(client: QueryClient, project: string, taskId: string, { close }: SaveOptions): Promise<SaveOutcome> {
  const key = draftKey(project, taskId)
  const queryKey = ['task', project, taskId]
  const draft = getDraft(key)
  if (!draft) return 'unchanged'
  if (!isDirty(draft)) {
    if (close) setDraft(key, null)
    return 'unchanged'
  }

  const { text, base } = draft
  setDraft(key, { ...draft, status: 'saving', error: undefined })
  try {
    // Live updates can be off or late, so look before overwriting.
    const stored = await unwrap(commands.getTask(project, taskId))
    const storedText = stored.description ?? ''
    if (storedText !== base && storedText !== text) {
      client.setQueryData(queryKey, stored)
      patchDraft(key, { status: 'editing' })
      return 'conflict'
    }
    if (storedText !== text) await unwrap(commands.updateTaskField(project, taskId, 'description', text))
  } catch (error) {
    patchDraft(key, { status: 'failed', error: errorMessage(error) })
    return 'failed'
  }

  client.setQueryData<TaskDetail>(queryKey, old => old && { ...old, description: text })
  // Let the views receive the new text before the draft goes away, or the old text would flash up.
  await new Promise<void>(resolve => notifyManager.schedule(resolve))
  const current = getDraft(key)
  if (current) setDraft(key, close && current.text === text ? null : { text: current.text, base: text, status: 'editing' })
  noteSaved(key)
  void client.invalidateQueries({ queryKey })
  return 'saved'
}

/** Brings a discarded draft back, unless a newer one would be lost. Text saved since then shows up as a conflict. */
export async function restoreDraft(project: string, taskId: string, discarded: DescriptionDraft): Promise<boolean> {
  const key = draftKey(project, taskId)
  await running.get(key)
  const newer = getDraft(key)
  if (newer && isDirty(newer)) return false
  setDraft(key, discarded)
  return true
}

function patchDraft(key: string, patch: Partial<DescriptionDraft>) {
  const draft = getDraft(key)
  if (draft) setDraft(key, { ...draft, ...patch })
}

let savedNoteTimer: ReturnType<typeof setTimeout> | undefined

function noteSaved(key: string) {
  // An earlier note's timer would cut this one short.
  clearTimeout(savedNoteTimer)
  useDescriptionDrafts.setState({ justSaved: key })
  savedNoteTimer = setTimeout(() => useDescriptionDrafts.setState({ justSaved: null }), SAVED_NOTE_MS)
}

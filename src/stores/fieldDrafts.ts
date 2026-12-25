import { notifyManager, type QueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { runChange } from '../lib/changeRunner'
import { draftStorage } from '../lib/draftStorage'
import { isSameValue, type IssueInfo } from '../lib/issueChanges'
import { parseField, typedValue, type IssueField } from '../lib/issueFields'
import { projectRef, type ChangeEntry } from './changeHistory'

export interface FieldDraft {
  text: string
  /** The stored value this draft started from. A save never overwrites anything else. */
  base: string
  status: 'editing' | 'saving' | 'failed'
  error?: string
  /** A version from elsewhere, kept in sight while the user merges it into the text. */
  other?: string
}

/** `conflict`: the field was changed elsewhere, so nothing was written. */
export type SaveOutcome =
  /** `entry` takes it back. It is missing when the same value was stored already. */
  | { kind: 'saved'; entry: ChangeEntry | null; value: string | null }
  | { kind: 'unchanged' | 'conflict' | 'failed' }

interface FieldDraftsState {
  drafts: Record<string, FieldDraft>
  /** The field that was saved a moment ago, for the "Saved" note. */
  justSaved: string | null
}

export const SAVED_NOTE_MS = 4000

const projectPrefix = (project: string) => `${project}\n`
/** A description has no name in its key, because at first only descriptions had drafts. */
export const draftKey = (project: string, taskId: string, field: IssueField = 'description') =>
  projectPrefix(project) + taskId + (field === 'description' ? '' : `\n${field}`)
const fieldOf = (key: string) => (key.split('\n')[2] ?? 'description') as IssueField

/** Whether there is something in the draft that is not stored. */
export const isDirty = (key: string, draft: FieldDraft) => draft.text !== typedValue(fieldOf(key), draft.base)
/** Whether the field was changed elsewhere since the draft was started. */
export const isConflict = (key: string, draft: FieldDraft, stored: string) =>
  draft.status !== 'saving' && isDirty(key, draft) && !isSameValue(fieldOf(key), stored, draft.base)

/**
 * Fields being edited. They live outside the editor, and in local storage, so that closing a
 * tab, a failed save or a restart does not lose what the user typed.
 */
export const useFieldDrafts = create<FieldDraftsState>()(persist(
  (): FieldDraftsState => ({ drafts: {}, justSaved: null }),
  {
    name: 'beadspec-description-drafts',
    storage: draftStorage(),
    partialize: ({ drafts }) => ({
      drafts: Object.fromEntries(Object.entries(drafts)
        .filter(([key, draft]) => isDirty(key, draft))
        // A save that was running when the app closed may not have finished.
        .map(([key, draft]) => [key, { ...draft, status: draft.status === 'saving' ? 'editing' : draft.status }])),
    }),
  },
))

export const getDraft = (key: string): FieldDraft | undefined => useFieldDrafts.getState().drafts[key]

export function hasUnsavedFields(project: string | null) {
  return unsavedTaskIds(project).length > 0
}

/** Unique issue IDs with unsaved field drafts in `project`, in insertion order. */
export function unsavedTaskIds(project: string | null): string[] {
  if (project === null) return []
  const prefix = projectPrefix(project)
  const ids: string[] = []
  const seen = new Set<string>()
  for (const [key, draft] of Object.entries(useFieldDrafts.getState().drafts)) {
    if (!key.startsWith(prefix) || !isDirty(key, draft)) continue
    const taskId = key.slice(prefix.length).split('\n')[0]
    if (taskId && !seen.has(taskId)) {
      seen.add(taskId)
      ids.push(taskId)
    }
  }
  return ids
}

export function setDraft(key: string, draft: FieldDraft | null) {
  useFieldDrafts.setState(({ drafts: { [key]: _previous, ...others } }) => ({
    drafts: draft ? { ...others, [key]: draft } : others,
  }))
}

export function startDraft(key: string, stored: string) {
  setDraft(key, { text: typedValue(fieldOf(key), stored), base: stored, status: 'editing' })
  useFieldDrafts.setState({ justSaved: null })
}

export function editDraft(key: string, text: string) {
  const draft = getDraft(key)
  if (draft) setDraft(key, { ...draft, text, status: draft.status === 'saving' ? 'saving' : 'editing', error: undefined })
}

/** Keeps a chosen value that could not be written, so that the issue shows it next to the one there now. */
export function keepAsDraft(project: string, issue: IssueInfo, field: IssueField, value: string | null, base: string) {
  const key = draftKey(project, issue.id, field)
  const draft = getDraft(key)
  if (!draft || !isDirty(key, draft)) setDraft(key, { text: typedValue(field, value ?? ''), base, status: 'editing' })
}

const running = new Map<string, Promise<SaveOutcome>>()

interface SaveOptions {
  /** Leave edit mode after a successful save, unless the user typed more in the meantime. */
  close: boolean
}

/** Saves a draft. Saves of the same field run one after another. */
export function saveDraft(client: QueryClient, project: string, issue: IssueInfo, field: IssueField, options: SaveOptions): Promise<SaveOutcome> {
  const key = draftKey(project, issue.id, field)
  const save = (running.get(key) ?? Promise.resolve()).then(() => runSave(client, project, issue, field, options))
  running.set(key, save)
  void save.finally(() => { if (running.get(key) === save) running.delete(key) })
  return save
}

async function runSave(client: QueryClient, project: string, issue: IssueInfo, field: IssueField, { close }: SaveOptions): Promise<SaveOutcome> {
  const key = draftKey(project, issue.id, field)
  const draft = getDraft(key)
  if (!draft) return { kind: 'unchanged' }
  const { text, base } = draft
  const fail = (error: string): SaveOutcome => {
    patchDraft(key, { status: 'failed', error })
    return { kind: 'failed' }
  }
  const parsed = parseField(field, text)
  if (isDirty(key, draft) && 'error' in parsed) return fail(parsed.error)
  if (!isDirty(key, draft) || 'error' in parsed || isSameValue(field, parsed.value, base)) {
    if (close) setDraft(key, null)
    return { kind: 'unchanged' }
  }

  const { value } = parsed
  setDraft(key, { ...draft, status: 'saving', error: undefined })
  // The backend compares the field with `base` right before it writes, and bd the revision.
  const { results: [{ outcome }], entry } = await runChange(client, {
    project: projectRef(project), issues: [{ ...issue, value: base || null }], change: { kind: 'edit', field, value },
  })
  if (outcome.kind === 'conflict') {
    if (!outcome.now) return fail('The issue no longer exists')
    patchDraft(key, { status: 'editing' })
    return { kind: 'conflict' }
  }
  if (outcome.kind === 'failed') return fail(outcome.error)

  if (outcome.kind === 'unchanged') void client.invalidateQueries({ queryKey: ['task', project, issue.id] })
  // Let the views receive the new text before the draft goes away, or the old text would flash up.
  await new Promise<void>(resolve => notifyManager.schedule(resolve))
  const current = getDraft(key)
  if (current) setDraft(key, close && current.text === text ? null : { text: current.text, base: value ?? '', status: 'editing' })
  noteSaved(key)
  return { kind: 'saved', entry, value }
}

/** Brings a discarded draft back, unless a newer one would be lost. Text saved since then shows up as a conflict. */
export async function restoreDraft(key: string, discarded: FieldDraft): Promise<boolean> {
  await running.get(key)
  const newer = getDraft(key)
  if (newer && isDirty(key, newer)) return false
  setDraft(key, discarded)
  return true
}

function patchDraft(key: string, patch: Partial<FieldDraft>) {
  const draft = getDraft(key)
  if (draft) setDraft(key, { ...draft, ...patch })
}

let savedNoteTimer: ReturnType<typeof setTimeout> | undefined

function noteSaved(key: string) {
  // An earlier note's timer would cut this one short.
  clearTimeout(savedNoteTimer)
  useFieldDrafts.setState({ justSaved: key })
  savedNoteTimer = setTimeout(() => useFieldDrafts.setState({ justSaved: null }), SAVED_NOTE_MS)
}

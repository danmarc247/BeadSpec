import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { TaskDetail } from '../../bindings'
import { UNDO_MS, useIssueChanges } from '../../hooks/useIssueChanges'
import { changedText } from '../../lib/issueChanges'
import { FIELD_LABELS, storedValue, type IssueField } from '../../lib/issueFields'
import {
  draftKey, editDraft, getDraft, isConflict, isDirty, restoreDraft, saveDraft, setDraft, startDraft, useFieldDrafts, type FieldDraft,
} from '../../stores/fieldDrafts'
import { useToast } from '../../stores/toasts'

export interface FieldEditing {
  /** Null while the field is only shown. */
  draft: FieldDraft | null
  /** What is stored now. */
  current: string
  /** The user started this here and now, so the field takes the keyboard. A draft from an earlier visit does not. */
  startedHere: boolean
  isDirty: boolean
  /** The field was changed elsewhere, and there is typed text that would replace it. */
  conflict: boolean
  /** For the note next to the name of the field. */
  statusText: string
  start: () => void
  change: (text: string) => void
  /** `close` leaves the editor when the text is saved. */
  save: (close?: boolean) => Promise<void>
  discard: () => void
  /** Saves the typed text over the version from elsewhere. */
  keepMine: () => void
  /** Goes on editing with the other version in sight. The next save replaces it. */
  merge: () => void
}

/** Editing one field of an issue. The text is kept until it is saved or discarded, whatever happens to the editor. */
export function useFieldDraft(task: TaskDetail, project: string, field: IssueField): FieldEditing {
  const key = draftKey(project, task.id, field)
  const current = storedValue(task, field)
  const draft = useFieldDrafts(state => state.drafts[key]) ?? null
  const justSaved = useFieldDrafts(state => state.justSaved === key)
  const client = useQueryClient()
  const { toast } = useToast()
  const { undo } = useIssueChanges()
  const mounted = useRef(true)
  const [startedHere, setStartedHere] = useState(false)
  const label = FIELD_LABELS[field]
  const dirty = draft !== null && isDirty(key, draft)

  const save = async (close = true) => {
    const outcome = await saveDraft(client, project, task, field, { close })
    if (outcome.kind === 'saved') {
      const { entry, value } = outcome
      // While the editor stays open, its own undo is closer.
      if (entry && !getDraft(key)) {
        toast(changedText({ kind: 'edit', field, value }, task.id), { undoFn: () => void undo(entry), undoes: entry.id, duration: UNDO_MS })
      }
    } else if (!mounted.current && outcome.kind !== 'unchanged') {
      toast(`${label} of ${task.id} was not saved. Open the issue to finish; your text is kept.`, { duration: 10_000 })
    }
  }

  const undoDiscard = async (discarded: FieldDraft) => {
    if (await restoreDraft(key, discarded)) return
    toast(`${task.id} has newer unsaved changes. Save or cancel them, then undo.`, {
      undoFn: () => void undoDiscard(discarded), duration: 15_000,
    })
  }

  const discard = () => {
    const discarded = getDraft(key)
    if (!discarded || discarded.status === 'saving') return
    setDraft(key, null)
    if (isDirty(key, discarded)) toast(`${label}: changes discarded`, { undoFn: () => void undoDiscard(discarded) })
  }

  // Leaving by keyboard or by closing the tab does not always blur the field first.
  const latestSave = useRef(save)
  useEffect(() => { latestSave.current = save })
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (getDraft(key)?.status === 'editing') void latestSave.current()
    }
  }, [key])

  // Follow outside changes as long as nothing the user typed would be lost.
  const canFollow = draft !== null && draft.status !== 'saving' && draft.base !== current && (!dirty || draft.text === current)
  useEffect(() => {
    if (canFollow) startDraft(key, current)
  }, [canFollow, key, current])

  return {
    draft,
    current,
    startedHere,
    isDirty: dirty,
    conflict: draft !== null && isConflict(key, draft, current),
    statusText: draft?.status === 'saving' ? 'Saving…'
      : draft?.status === 'failed' ? 'Not saved'
      : dirty ? 'Unsaved changes'
      : !draft && justSaved ? 'Saved' : '',
    start: () => {
      setStartedHere(true)
      // Text that was being written is worth more than a fresh start.
      if (!getDraft(key)) startDraft(key, current)
    },
    change: text => editDraft(key, text),
    save,
    discard,
    keepMine: () => {
      if (!draft) return
      setDraft(key, { ...draft, base: current, other: undefined })
      void save()
    },
    merge: () => { if (draft) setDraft(key, { ...draft, base: current, other: current }) },
  }
}

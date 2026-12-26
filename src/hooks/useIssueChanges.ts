import { useCallback, useMemo } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { IssueChange } from '../bindings'
import { dismissUndoOf, useToast } from '../components/ui/useToast'
import { runChange, showValues, undoChange } from '../lib/changeRunner'
import { errorMessage } from '../lib/errorMessage'
import { undoImport } from '../lib/importRunner'
import {
  changedText, countIssues, noUndoReason, willChange, withChange, withoutChange, seenIssue, type IssueInfo,
} from '../lib/issueChanges'
import { isWebCompanionBrowser } from '../lib/ipcTransport'
import { FIELD_LABELS } from '../lib/issueFields'
import { priorityLabel } from '../lib/priority'
import { statusLabel } from '../lib/status'
import { useChangeDialog } from '../stores/changeDialog'
import { projectRef, useChangeHistory, type ChangeEntry, type ImportEntry } from '../stores/changeHistory'
import { keepAsDraft } from '../stores/fieldDrafts'
import { useProjectStore } from './useProject'

export { projectRef }

/** Long enough to read the message and to reach for the button. */
export const UNDO_MS = 8000

const named = (ids: readonly string[]) => (ids.length === 1 ? ids[0] : countIssues(ids.length))

/** Take an import back. Resolves to what to say about it, if anything. */
async function importUndone(client: QueryClient, entry: ImportEntry): Promise<string | null> {
  try {
    const outcome = await undoImport(client, entry)
    switch (outcome?.kind) {
      case 'undone': return `Undone: the import of ${entry.name}.`
      case 'changed_since':
        return `The import of ${entry.name} was not undone, because ${named(outcome.ids)} changed since then. All issues stay as they are.`
      case 'incomplete': return `The import of ${entry.name} is undone, but ${named(outcome.ids)} did not get the old title back: ${outcome.error}`
      default: return null
    }
  } catch (error) {
    return `Could not undo the import of ${entry.name}: ${errorMessage(error)}`
  }
}

/** The one way the main window changes issues, and takes changes back. */
export function useIssueChanges() {
  const client = useQueryClient()
  const { toast } = useToast()

  const undo = useCallback(async (entry?: ChangeEntry) => {
    const active = useProjectStore.getState().activeProject
    const { entries } = useChangeHistory.getState()
    const latest = entry ?? [...entries].reverse().find(({ project }) => project.path === active) ?? entries[entries.length - 1]
    if (!latest) return toast('Nothing to undo')
    if (latest.project.path !== active) {
      return toast(`That change was made in ${latest.project.name}. Open that project to undo it.`)
    }
    if (latest.kind === 'import') {
      const message = await importUndone(client, latest)
      if (message) toast(message, { duration: UNDO_MS })
      return
    }
    const { undone, changedSince, failed } = await undoChange(client, latest)
    dismissUndoOf(latest.id)
    if (undone.length + changedSince.length + failed.length === 0) return
    toast([
      undone.length > 0 && `Undone: ${named(undone)}.`,
      changedSince.length > 0 && `Not undone: ${named(changedSince)} changed again since then.`,
      failed.length > 0 && `Could not undo ${named(failed.map(({ id }) => id))}: ${failed[0].error}`,
    ].filter(Boolean).join(' '), failed.length > 0 ? { undoFn: () => void undo(latest), undoes: latest.id, duration: UNDO_MS } : { duration: UNDO_MS })
  }, [client, toast])

  const review = useCallback((path: string | null, issues: readonly IssueInfo[], change: IssueChange) => {
    if (path && issues.length > 0) useChangeDialog.getState().review({ project: projectRef(path), issues: [...issues], change })
  }, [])

  /**
   * One issue changes at once, with undo in the message. Several issues, and a change without a
   * way back, are shown first. `path` is the project the issues were read from: the user may
   * have opened another one since. Resolves to whether the change was made here and now.
   */
  const apply = useCallback(async (path: string | null, issues: readonly IssueInfo[], change: IssueChange): Promise<boolean> => {
    if (!path || issues.length === 0) return false
    if (issues.length > 1 || noUndoReason(issues, change) !== null) {
      review(path, issues, change)
      return false
    }
    const [issue] = issues
    if (!willChange(issue, change)) return false

    const project = projectRef(path)
    // Shown at once: the round trip takes a second or two when bd works on the files itself.
    const run = runChange(client, { project, issues, change })
    await showValues(client, path, [withChange(issue, change)])
    const { results: [{ outcome }], entry } = await run
    if (outcome.kind === 'failed' || outcome.kind === 'unchanged') await showValues(client, path, [withoutChange(issue, change)])
    switch (outcome.kind) {
      case 'changed':
        toast(changedText(change, issue.id), entry ? { undoFn: () => void undo(entry), undoes: entry.id, duration: UNDO_MS } : undefined)
        return true
      case 'conflict':
        if (change.kind === 'edit' && outcome.now) {
          // Kept with the issue, where both values are shown and one of them can be chosen.
          keepAsDraft(path, issue, change.field, change.value, seenIssue(issue, change).value ?? '')
          toast(`${issue.id} was not changed: ${FIELD_LABELS[change.field]} was changed elsewhere in the meantime. Your value is kept in the issue.`, { duration: UNDO_MS })
          return false
        }
        if (change.kind === 'add_link' && outcome.now) {
          toast(`${issue.id} was not changed: there is another link to ${change.link.id} already. Remove that one first.`, { duration: UNDO_MS })
          return false
        }
        toast(outcome.now
          ? `${issue.id} was not changed, because it changed in the meantime: it is ${statusLabel(outcome.now.status)}, ${priorityLabel(outcome.now.priority)}, ${outcome.now.assignee ? `assigned to ${outcome.now.assignee}` : 'not assigned'}.`
          : `${issue.id} no longer exists.`, { duration: UNDO_MS })
        return false
      case 'failed':
        if (outcome.refusal && change.kind === 'close' && !isWebCompanionBrowser()) {
          useChangeDialog.getState().review({
            project, issues: [issue], change: { ...change, force: true }, refusals: new Map([[issue.id, outcome.refusal]]),
          })
        } else {
          toast(`Could not change ${issue.id}: ${outcome.error}`, { duration: UNDO_MS })
        }
        return false
      default:
        return false
    }
  }, [client, review, toast, undo])

  return useMemo(() => ({ apply, review, undo }), [apply, review, undo])
}

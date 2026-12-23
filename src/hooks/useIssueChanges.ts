import { useCallback, useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { IssueChange } from '../bindings'
import { dismissUndoOf, useToast } from '../components/ui/useToast'
import { runChange, showValues, undoChange } from '../lib/changeRunner'
import {
  changedText, countIssues, noUndoReason, willChange, withChange, type IssueInfo,
} from '../lib/issueChanges'
import { priorityLabel } from '../lib/priority'
import { projectBaseName } from '../lib/projectPath'
import { statusLabel } from '../lib/status'
import { useChangeDialog } from '../stores/changeDialog'
import { useChangeHistory, type ChangeEntry, type ProjectRef } from '../stores/changeHistory'
import { useProjectStore } from './useProject'

export const projectRef = (path: string): ProjectRef => ({ path, name: projectBaseName(path) })

/** Long enough to read the message and to reach for the button. */
const UNDO_MS = 8000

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
    const { undone, changedSince, failed } = await undoChange(client, latest)
    dismissUndoOf(latest.id)
    if (undone.length + changedSince.length + failed.length === 0) return
    const what = (ids: string[]) => (ids.length === 1 ? ids[0] : countIssues(ids.length))
    toast([
      undone.length > 0 && `Undone: ${what(undone)}.`,
      changedSince.length > 0 && `Not undone: ${what(changedSince)} changed again since then.`,
      failed.length > 0 && `Could not undo ${what(failed.map(({ id }) => id))}: ${failed[0].error}`,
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
    if (outcome.kind === 'failed' || outcome.kind === 'unchanged') await showValues(client, path, [issue])
    switch (outcome.kind) {
      case 'changed':
        toast(changedText(change, issue.id), entry ? { undoFn: () => void undo(entry), undoes: entry.id, duration: UNDO_MS } : undefined)
        return true
      case 'conflict':
        toast(outcome.now
          ? `${issue.id} was not changed, because it changed in the meantime: it is ${statusLabel(outcome.now.status)}, ${priorityLabel(outcome.now.priority)}, ${outcome.now.assignee ? `assigned to ${outcome.now.assignee}` : 'not assigned'}.`
          : `${issue.id} no longer exists.`, { duration: UNDO_MS })
        return false
      case 'failed':
        if (outcome.refusal && change.kind === 'close') {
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

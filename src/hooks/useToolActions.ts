import { useMemo } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { ActionRequest, ActionUndoOutcome } from '../bindings'
import { dismissUndoOf, useToastStore, type Toast } from '../components/ui/useToast'
import { commands, unwrap } from '../ipc'
import { toolAction } from '../lib/actions/toolActions'
import { inTurn } from '../lib/changeRunner'
import { errorMessage } from '../lib/errorMessage'
import { countIssues, type IssueInfo } from '../lib/issueChanges'
import type { ProjectRef } from '../stores/changeHistory'
import { useSelection } from '../stores/selection'
import { useToolActionDialog } from '../stores/toolActionDialog'
import { useWorkspaceStore } from '../stores/workspace'
import { leavesOf } from '../utils/paneTree'
import { invalidateProjectData, refreshMentioned } from './projectInvalidation'

const MESSAGE_MS = 10_000
/** The message about work under way stays until its result takes its place. */
const WORKING_MS = 10 * 60_000

export const undoListKey = (project: string | null) => ['undo-list', project] as const

const refresh = (client: QueryClient, project: string) => {
  void invalidateProjectData(client, project)
  void refreshMentioned(client, project)
  void client.invalidateQueries({ queryKey: undoListKey(project) })
}

/** Issues that no longer exist have nothing to show in a tab. */
function closeTabsOf(project: string, ids: readonly string[]) {
  useSelection.getState().drop(project, ids)
  const { root, closeTab } = useWorkspaceStore.getState()
  for (const pane of leavesOf(root)) for (const id of ids) closeTab(pane.id, id)
}

export interface ToolActions {
  /** Runs at once, or opens the form for its values first. */
  start: (project: ProjectRef, action: string, issues: readonly IssueInfo[]) => Promise<void>
  /** Resolves to what went wrong, for the form with the values, or null. A question opens the dialog. */
  run: (project: ProjectRef, request: ActionRequest, token?: string) => Promise<string | null>
  undo: (project: ProjectRef, entry: string, token?: string) => Promise<ActionUndoOutcome['kind'] | 'failed'>
}

let nextMessage = 1

function createToolActions(client: QueryClient): ToolActions {
  const { open } = useToolActionDialog.getState()

  /** One message for one action: first that it is under way, then the result. */
  const message = () => {
    const key = `tool-action-${nextMessage++}`
    let shown: string | null = null
    return {
      show: (text: string, more: Partial<Toast> = {}) => {
        shown = useToastStore.getState().add({ key, message: text, duration: MESSAGE_MS, ...more })
      },
      hide: () => { if (shown) useToastStore.getState().remove(shown) },
    }
  }

  const undo: ToolActions['undo'] = async (project, entry, token) => {
    const { show, hide } = message()
    dismissUndoOf(entry)
    show('Undoing…', { duration: WORKING_MS })
    try {
      const outcome = await inTurn(project.path, () => unwrap(commands.undoAction(project.path, entry, token ?? null)))
      if (outcome.kind === 'asks') {
        hide()
        open({ step: 'question', project, question: outcome.question, run: { undo: entry } })
      } else if (outcome.kind === 'changed_since') {
        show(`Not undone: ${outcome.title} ${outcome.issues.join(', ')} changed since then.`)
      } else {
        const different = outcome.different.length > 0 && `Not exactly as before: ${outcome.different.join(', ')}.`
        show(['Undone:', outcome.title, different].filter(Boolean).join(' '))
      }
      return outcome.kind
    } catch (error) {
      show(`Could not undo: ${errorMessage(error)}`, { undoFn: () => void undo(project, entry), undoes: entry })
      return 'failed'
    } finally {
      refresh(client, project.path)
    }
  }

  const run: ToolActions['run'] = async (project, request, token) => {
    const { show, hide } = message()
    const { label } = toolAction(request.action)
    const what = request.issues.length === 0
      ? project.name
      : request.issues.length === 1
        ? request.issues[0]
        : countIssues(request.issues.length)
    show(`${what}: ${label.developer.replace(/…$/, '')}…`, { duration: WORKING_MS })
    try {
      const outcome = await inTurn(project.path, () => unwrap(commands.runAction(project.path, request, token ?? null)))
      if (outcome.kind === 'asks') {
        hide()
        open({ step: 'question', project, question: outcome.question, run: { action: request } })
        return null
      }
      if (request.action === 'beads.delete' && !outcome.error) closeTabsOf(project.path, request.issues)
      const { undo: entry, error } = outcome
      show(error ? `${outcome.message} Beads also reported: ${error}` : outcome.message,
        entry ? { undoFn: () => void undo(project, entry), undoes: entry } : {})
      return null
    } catch (error) {
      hide()
      return errorMessage(error)
    } finally {
      refresh(client, project.path)
    }
  }

  return {
    run,
    undo,
    start: async (project, action, issues) => {
      if (toolAction(action).parameters.length > 0) return open({ step: 'form', project, action, issues })
      const error = await run(project, { action, issues: issues.map(({ id }) => id), values: {} })
      if (error) message().show(error)
    },
  }
}

/** Runs the actions of the tools, and undoes them. See src-tauri/src/actions. */
export function useToolActions(): ToolActions {
  const client = useQueryClient()
  return useMemo(() => createToolActions(client), [client])
}

import { create } from 'zustand'
import type { ActionQuestion, ActionRequest } from '../bindings'
import type { IssueInfo } from '../lib/issueChanges'
import type { ProjectRef } from './changeHistory'

/** What the dialog shows. The project is fixed when it opens. */
export type ToolActionDialogRequest =
  /** Asks for the values of an action. */
  | { step: 'form'; project: ProjectRef; action: string; issues: readonly IssueInfo[] }
  /** Shows a question of the backend before something is run. */
  | { step: 'question'; project: ProjectRef; question: ActionQuestion; run: { action: ActionRequest } | { undo: string } }

interface ToolActionDialogState {
  request: ToolActionDialogRequest | null
  open: (request: ToolActionDialogRequest) => void
  close: () => void
}

export const useToolActionDialog = create<ToolActionDialogState>(set => ({
  request: null,
  open: request => set({ request }),
  close: () => set({ request: null }),
}))

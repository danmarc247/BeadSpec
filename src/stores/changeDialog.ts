import { create } from 'zustand'
import type { CloseRefusal, IssueChange } from '../bindings'
import type { IssueInfo } from '../lib/issueChanges'
import type { ProjectRef } from './changeHistory'

/** A change that is shown before it is made. The project is fixed when the dialog opens. */
export interface ChangeRequestToReview {
  project: ProjectRef
  issues: IssueInfo[]
  change: IssueChange
  /** What bd refused, by issue, when this is about closing them anyway. */
  refusals?: ReadonlyMap<string, CloseRefusal>
}

interface ChangeDialogState {
  request: ChangeRequestToReview | null
  review: (request: ChangeRequestToReview) => void
  close: () => void
}

export const useChangeDialog = create<ChangeDialogState>(set => ({
  request: null,
  review: request => set({ request }),
  close: () => set({ request: null }),
}))

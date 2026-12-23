import { create } from 'zustand'
import type { IssueInfo } from '../../lib/issueChanges'

interface PaletteState {
  open: boolean
  /** Starts at the values of this action instead of the whole list. */
  actionId: string | null
  /** What the actions are about, when that is not what is ticked or open. */
  issues: readonly IssueInfo[] | null
}

export const usePalette = create<PaletteState>(() => ({ open: false, actionId: null, issues: null }))

export function openPalette({ actionId = null, issues = null }: Partial<Omit<PaletteState, 'open'>> = {}) {
  usePalette.setState({ open: true, actionId, issues })
}

interface CurrentIssueState {
  project: string | null
  id: string | null
  /** The list or the tab the user was in last decides which issue the keys are about. */
  from: 'list' | 'tab'
}

export const useCurrentIssue = create<CurrentIssueState>(() => ({ project: null, id: null, from: 'tab' }))

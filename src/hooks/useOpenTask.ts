import { useCallback } from 'react'
import { useAppStateValue, useSetAppState } from '../contexts/HashStateContext'
import type { AppView } from '../lib/hashState'
import { useBoard } from '../stores/board'
import { activeTabId, useWorkspaceStore } from '../stores/workspace'
import { useNavigationHistory } from './useNavigationHistory'

/** Views that show the workspace tabs. Opening something elsewhere has to switch to one. */
const WORK_VIEWS: ReadonlySet<AppView | undefined> = new Set<AppView | undefined>([undefined, 'all', 'focus', 'ready', 'board'])

export interface OpenTaskOptions {
  /** Keep the tab instead of reusing the preview tab. */
  pin?: boolean
  /** The issue the link was on, so "back" can return to it. */
  from?: string
}

/** How components open an issue, epic dashboard or document, from whichever view they are in. */
export function useOpenTask() {
  const setState = useSetAppState()
  const isWorkView = useAppStateValue(state => WORK_VIEWS.has(state.view))
  const isBoard = useAppStateValue(state => state.view === 'board')

  // Comes before the tab is opened: a change of the view brings a narrow window back to its list.
  const showWorkspace = useCallback(() => {
    if (isBoard) useBoard.getState().setPanelOpen(true)
    else if (!isWorkView) setState({ view: 'all' })
  }, [isBoard, isWorkView, setState])

  const openTask = useCallback((id: string, { pin = false, from }: OpenTaskOptions = {}) => {
    useNavigationHistory.getState().visit(id, from)
    showWorkspace()
    const workspace = useWorkspaceStore.getState()
    if (pin) workspace.openPinned(id)
    else workspace.openPreview(id)
  }, [showWorkspace])

  const openEpic = useCallback((change: string, epicId: string) => {
    showWorkspace()
    useWorkspaceStore.getState().openEpicTab(change, epicId)
  }, [showWorkspace])

  const openDoc = useCallback((change: string, artifact: string) => {
    showWorkspace()
    useWorkspaceStore.getState().openDocTab(change, artifact)
  }, [showWorkspace])

  /** Return to an earlier issue of the trail; by default the previous one. */
  const goBack = useCallback((index?: number) => {
    const { trail, returnTo } = useNavigationHistory.getState()
    const workspace = useWorkspaceStore.getState()
    // The trail describes the issue it ended on, not whatever tab is active now.
    if (activeTabId(workspace) !== trail[trail.length - 1]) return
    const id = returnTo(index ?? trail.length - 2)
    if (id === null) return
    showWorkspace()
    workspace.openPreview(id)
  }, [showWorkspace])

  return { openTask, openEpic, openDoc, goBack }
}

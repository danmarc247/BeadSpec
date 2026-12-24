// Keyboard shortcuts for tabs and panes. Mounted once by the app layout.
import { useQueryClient } from '@tanstack/react-query'
import { useFeatureFlag } from '../contexts/SettingsContext'
import { useAppStateValue } from '../contexts/HashStateContext'
import { useShortcut } from '../components/shortcuts/useShortcut'
import { useBoard } from '../stores/board'
import { activeTabId, areTabsAlone, useWorkspaceStore } from '../stores/workspace'
import { findLeaf, isOpenSpecTab } from '../utils/paneTree'
import { useNavigationHistory } from './useNavigationHistory'
import { useOpenTask } from './useOpenTask'
import { useHasBeads } from './useProject'

/** The active pane with the tabs that are shown; tabs of a module that is off cannot be reached. */
function activeLeaf(openspecEnabled: boolean) {
  const { root, activePaneId } = useWorkspaceStore.getState()
  const leaf = findLeaf(root, activePaneId)
  return leaf && { ...leaf, tabs: openspecEnabled ? leaf.tabs : leaf.tabs.filter(tab => !isOpenSpecTab(tab)) }
}

function showTab(openspecEnabled: boolean, pick: (activeIndex: number, count: number) => number) {
  const leaf = activeLeaf(openspecEnabled)
  if (!leaf) return
  const active = leaf.tabs.findIndex((t) => t.id === leaf.activeTabId)
  const tab = leaf.tabs[pick(active, leaf.tabs.length)]
  if (tab) useWorkspaceStore.getState().setActiveTab(leaf.id, tab.id)
}

export function useWorkspaceShortcuts() {
  const queryClient = useQueryClient()
  const openspecEnabled = useFeatureFlag('openspec')
  const { goBack } = useOpenTask()
  const canGoBack = useNavigationHistory((s) => s.trail.length > 1)

  const tabsAlone = useWorkspaceStore(areTabsAlone)
  const hasBeads = useHasBeads()
  // A narrow window can hide the tabs behind the list. Nobody should close or split what they do not see.
  const isNarrow = useWorkspaceStore(s => s.isNarrow)
  const isBoard = useAppStateValue(s => s.view === 'board')
  const panelOpen = useBoard(s => s.panelOpen)
  const seesTabs = (!isNarrow || tabsAlone || !hasBeads) && (!isBoard || panelOpen)

  useShortcut('goBack', () => {
    const { trail } = useNavigationHistory.getState()
    const workspace = useWorkspaceStore.getState()
    const cameFromIssue = trail.length > 1 && activeTabId(workspace) === trail[trail.length - 1]
    if (cameFromIssue || !tabsAlone) goBack()
    else workspace.showList()
  }, canGoBack || tabsAlone)
  useShortcut('refresh', () => { void queryClient.invalidateQueries() })
  useShortcut('closeTab', () => {
    const leaf = activeLeaf(openspecEnabled)
    const tab = leaf?.tabs.find(t => t.id === leaf.activeTabId)
    if (leaf && tab) useWorkspaceStore.getState().closeTab(leaf.id, tab.id)
  }, seesTabs)
  useShortcut('reopenTab', () => {
    useWorkspaceStore.getState().reopenLast()
    if (isBoard) useBoard.getState().setPanelOpen(true)
  })
  useShortcut('splitRight', () => {
    const { activePaneId, splitPane } = useWorkspaceStore.getState()
    splitPane(activePaneId, 'horizontal')
  }, seesTabs)
  useShortcut('splitDown', () => {
    const { activePaneId, splitPane } = useWorkspaceStore.getState()
    splitPane(activePaneId, 'vertical')
  }, seesTabs)
  useShortcut('nextTab', () => showTab(openspecEnabled, (active, count) => (active + 1) % count))
  useShortcut('previousTab', () => showTab(openspecEnabled, (active, count) => (active - 1 + count) % count))
  useShortcut('jumpToTab', (index) => showTab(openspecEnabled, () => index))
}

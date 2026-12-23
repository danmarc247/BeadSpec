// Keyboard shortcuts for tabs and panes. Mounted once by the app layout.
import { useQueryClient } from '@tanstack/react-query'
import { useFeatureFlag } from '../contexts/SettingsContext'
import { useShortcut } from '../components/shortcuts/useShortcut'
import { useWorkspaceStore } from '../stores/workspace'
import { findLeaf, isOpenSpecTab } from '../utils/paneTree'
import { useNavigationHistory } from './useNavigationHistory'
import { useOpenTask } from './useOpenTask'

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

  useShortcut('goBack', () => goBack(), canGoBack)
  useShortcut('refresh', () => { void queryClient.invalidateQueries() })
  useShortcut('closeTab', () => {
    const leaf = activeLeaf(openspecEnabled)
    const tab = leaf?.tabs.find(t => t.id === leaf.activeTabId)
    if (leaf && tab) useWorkspaceStore.getState().closeTab(leaf.id, tab.id)
  })
  useShortcut('reopenTab', () => useWorkspaceStore.getState().reopenLast())
  useShortcut('splitRight', () => {
    const { activePaneId, splitPane } = useWorkspaceStore.getState()
    splitPane(activePaneId, 'horizontal')
  })
  useShortcut('splitDown', () => {
    const { activePaneId, splitPane } = useWorkspaceStore.getState()
    splitPane(activePaneId, 'vertical')
  })
  useShortcut('nextTab', () => showTab(openspecEnabled, (active, count) => (active + 1) % count))
  useShortcut('previousTab', () => showTab(openspecEnabled, (active, count) => (active - 1 + count) % count))
  useShortcut('jumpToTab', (index) => showTab(openspecEnabled, () => index))
}

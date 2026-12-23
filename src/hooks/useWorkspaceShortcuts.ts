// Keyboard shortcuts for tabs and panes. Mounted once by the app layout.
import { useQueryClient } from '@tanstack/react-query'
import { useShortcut } from '../components/shortcuts/useShortcut'
import { useWorkspaceStore } from '../stores/workspace'
import { findLeaf } from '../utils/paneTree'
import { useNavigationHistory } from './useNavigationHistory'
import { useOpenTask } from './useOpenTask'

function activeLeaf() {
  const { root, activePaneId } = useWorkspaceStore.getState()
  return findLeaf(root, activePaneId)
}

function showTab(pick: (activeIndex: number, count: number) => number) {
  const leaf = activeLeaf()
  if (!leaf) return
  const active = leaf.tabs.findIndex((t) => t.id === leaf.activeTabId)
  const tab = leaf.tabs[pick(active, leaf.tabs.length)]
  if (tab) useWorkspaceStore.getState().setActiveTab(leaf.id, tab.id)
}

export function useWorkspaceShortcuts() {
  const queryClient = useQueryClient()
  const { goBack } = useOpenTask()
  const canGoBack = useNavigationHistory((s) => s.trail.length > 1)

  useShortcut('goBack', () => goBack(), canGoBack)
  useShortcut('refresh', () => { void queryClient.invalidateQueries() })
  useShortcut('closeTab', () => {
    const leaf = activeLeaf()
    if (leaf?.activeTabId) useWorkspaceStore.getState().closeTab(leaf.id, leaf.activeTabId)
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
  useShortcut('nextTab', () => showTab((active, count) => (active + 1) % count))
  useShortcut('previousTab', () => showTab((active, count) => (active - 1 + count) % count))
  useShortcut('jumpToTab', (index) => showTab(() => index))
}

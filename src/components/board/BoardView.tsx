import { useEffect } from 'react'
import { cn } from '../../lib/cn'
import { useTaskView } from '../../hooks/useTasks'
import { useBoard } from '../../stores/board'
import { useSelectedIds, useSelection } from '../../stores/selection'
import { areTabsAlone, hasOpenTab, useWorkspaceStore } from '../../stores/workspace'
import { useShortcut } from '../shortcuts/useShortcut'
import { useFocusShownPart } from '../layout/useFocusShownPart'
import { BulkActionToolbar } from '../task-list/BulkActionToolbar'
import { IssuesFrame } from '../task-list/IssuesFrame'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { WorkspaceRoot } from '../workspace/WorkspacePane'
import { Board } from './Board'

function closePanel() {
  useBoard.getState().setPanelOpen(false)
  useWorkspaceStore.getState().showList()
}

/** The issues as cards in columns, with the open issue next to them. A narrow window shows one of the two. */
export function BoardView() {
  const view = useTaskView()
  const by = useBoard(state => state.by)
  const selectedIds = useSelectedIds()
  const panelOpen = useBoard(state => state.panelOpen)
  const setPanelOpen = useBoard(state => state.setPanelOpen)
  const hasTabs = useWorkspaceStore(hasOpenTab)

  // Closing the last tab closes the panel, and it does not open again with the view.
  useEffect(() => { if (!hasTabs) setPanelOpen(false) }, [hasTabs, setPanelOpen])
  const isNarrow = useWorkspaceStore(state => state.isNarrow)
  const tabsAlone = useWorkspaceStore(areTabsAlone)
  const showsPanel = panelOpen && hasTabs && (!isNarrow || tabsAlone)
  const panelAlone = showsPanel && isNarrow
  const { listRef, tabsRef, rememberFocus } = useFocusShownPart(isNarrow, panelAlone)

  return (
    <div data-tour="board" className="relative flex h-full overflow-hidden">
      <div ref={listRef} inert={panelAlone} onFocus={rememberFocus} className={cn('min-w-0 flex-1', panelAlone && 'out-of-sight')}>
        <IssuesFrame view={view} label="Board" layout="board">
          <BulkActionToolbar visible={view.visible} />
          <Board key={by} tasks={view.visible} by={by} filters={view.filters} runs={view.runs} isSearching={Boolean(view.filters.search) || view.changedOnly} showsPanel={showsPanel} panelAlone={panelAlone} />
        </IssuesFrame>
      </div>
      {showsPanel && (
        <aside
          ref={tabsRef}
          aria-label="Open issue"
          className={cn(
            'flex flex-col outline-none',
            panelAlone ? 'absolute inset-0'
              // The tabs leave room for the button at the end of their line.
              : 'relative w-[45%] max-w-3xl min-w-88 flex-shrink-0 border-l border-(--color-border) [&_[data-tab-bar]]:pr-9',
          )}
        >
          {panelAlone ? (
            <div className="flex-shrink-0 border-b border-(--color-border) px-2 py-1">
              <Button variant="ghost" size="xs" leadingIcon={<Icon name="ArrowLeft" size="sm" />} onClick={closePanel}>Back to the board</Button>
            </div>
          ) : (
            <IconButton size="sm" label="Close the open issue" onClick={closePanel} className="absolute top-2 right-1.5 z-10 bg-(--color-bg)">
              <Icon name="X" size="sm" />
            </IconButton>
          )}
          <div className="min-h-0 flex-1"><WorkspaceRoot /></div>
        </aside>
      )}
      <Escape enabled={showsPanel} onEscape={closePanel} />
      <Escape enabled={selectedIds.size > 0 && !panelAlone} onEscape={useSelection.getState().clear} />
    </div>
  )
}

/** Mounted after the board, so Esc closes an open status menu before anything else. */
function Escape({ enabled, onEscape }: { enabled: boolean; onEscape: () => void }) {
  useShortcut('dismiss', onEscape, enabled)
  return null
}

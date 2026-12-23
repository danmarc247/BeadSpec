// LeafPane — composes TabBar + TaskDetailPanel for a single pane slot.
import { useQueries } from '@tanstack/react-query'
import { commands, unwrap } from '../../ipc'
import { useWorkspaceStore } from '../../stores/workspace'
import { useTasks } from '../../hooks/useTasks'
import { useActiveProject, useHasBeads } from '../../hooks/useProject'
import { TabBar } from './TabBar'
import { TaskDetailPanel } from '../task-detail/TaskDetailPanel'
import { OpenSpecDocPanel } from './OpenSpecDocPanel'
import { EpicDashboard } from '../epic-dashboard/EpicDashboard'
import { useFeatureFlag } from '../../contexts/SettingsContext'
import { isOpenSpecTab, parseDocTabId, type LeafPane as LeafPaneType, type TabId } from '../../utils/paneTree'
import { useDroppable } from '@dnd-kit/core'
import { useDragActive } from './WorkspaceDndProvider'
import { Button } from '../ui/Button'
import { Icon, type IconName } from '../ui/Icon'

interface LeafPaneProps {
  node: LeafPaneType
  isRoot?: boolean
}

export function LeafPane({ node, isRoot = false }: LeafPaneProps) {
  const { activePaneId, setActivePane } = useWorkspaceStore()
  const isActive = activePaneId === node.id
  const project = useActiveProject()

  // Resolve task titles for the tab bar labels via query cache.
  const tabMeta = useTabTitles(node.tabs, project)
  // Tabs of a module that is off stay in the workspace, so they return when it is switched on.
  const openspecEnabled = useFeatureFlag('openspec')
  const shownTabs = openspecEnabled ? node.tabs : node.tabs.filter(tab => !isOpenSpecTab(tab))
  const activeTab = shownTabs.find(tab => tab.id === node.activeTabId)

  return (
    <div
      onClick={() => setActivePane(node.id)}
      className={[
        'relative h-full flex flex-col overflow-hidden',
        // 2px accent border on the active pane.
        isActive ? 'ring-2 ring-inset ring-blue-600/50' : '',
      ].join(' ')}
    >
      <EdgeDropZone paneId={node.id} edge="left" />
      <EdgeDropZone paneId={node.id} edge="right" />
      <EdgeDropZone paneId={node.id} edge="top" />
      <EdgeDropZone paneId={node.id} edge="bottom" />
      {shownTabs.length > 0 && (
        <TabBar paneId={node.id} tabs={shownTabs} tasks={tabMeta} />
      )}
      <div className="flex-1 min-h-0 overflow-hidden">
        {activeTab ? (
          <ActiveTab tab={activeTab} paneId={node.id} />
        ) : (
          <EmptyPlaceholder paneId={node.id} isRoot={isRoot} />
        )}
      </div>
    </div>
  )
}

function ActiveTab({ tab, paneId }: { tab: TabId; paneId: string }) {
  if (tab.kind === 'doc') return <OpenSpecDocPanel change={tab.change} artifact={tab.artifact} />
  if (tab.kind === 'epic') return <EpicDashboard change={tab.change} epicId={tab.epicId} />
  const doc = parseDocTabId(tab.id)
  if (doc) return <OpenSpecDocPanel change={doc.change} artifact={doc.artifact} />
  return <TaskDetailPanel taskId={tab.id} paneId={paneId} />
}

type EdgeSide = 'left' | 'right' | 'top' | 'bottom'

function EdgeDropZone({ paneId, edge }: { paneId: string; edge: EdgeSide }) {
  const { setNodeRef, isOver } = useDroppable({ id: `edge:${paneId}:${edge}` })
  const isDragging = useDragActive()
  const arrow: Record<EdgeSide, IconName> = { left: 'ArrowLeft', right: 'ArrowRight', top: 'ArrowUp', bottom: 'ArrowDown' }
  const posClass: Record<EdgeSide, string> = {
    left: 'top-0 left-0 h-full w-1/5',
    right: 'top-0 right-0 h-full w-1/5',
    top: 'top-0 left-0 w-full h-1/5',
    bottom: 'bottom-0 left-0 w-full h-1/5',
  }

  return (
    <div
      ref={setNodeRef}
      className={[
        'absolute z-10 flex items-center justify-center transition-all duration-150',
        posClass[edge],
        isDragging ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none',
        isOver
          ? 'bg-blue-600/30 border border-blue-400'
          : 'bg-blue-900/20 border border-dashed border-blue-700/40',
      ].join(' ')}
    >
      {isDragging && <Icon name={arrow[edge]} size="sm" className="select-none text-blue-300" />}
    </div>
  )
}

export function EmptyPlaceholder({ paneId, isRoot }: { paneId: string; isRoot: boolean }) {
  const { closePane } = useWorkspaceStore()
  const hasBeads = useHasBeads()
  return (
    <div className="h-full flex flex-col items-center justify-center gap-3 text-(--color-fg-subtle)">
      <span className="text-sm">{hasBeads ? 'Select a task to open' : 'Open a document from OpenSpec'}</span>
      {!isRoot && (
        <Button
          variant="ghost"
          size="xs"
          onClick={(e) => { e.stopPropagation(); closePane(paneId) }}
          className="border-(--color-border) text-(--color-fg-subtle) hover:text-(--color-fg-muted)"
        >
          Close pane
        </Button>
      )}
    </div>
  )
}

/** Titles for the tab bar, from what is already loaded. An issue still loading shows its id. */
function useTabTitles(tabs: TabId[], project: string | null): { taskId: string; title: string }[] {
  const { allTasks } = useTasks()
  // Observe the detail of each open issue without fetching, so an edited title shows at once.
  const details = useQueries({
    queries: tabs.map((tab) => ({
      queryKey: ['task', project, tab.id],
      queryFn: () => unwrap(commands.getTask(project!, tab.id)),
      enabled: false,
    })),
  })
  return tabs.map((tab, i) => {
    if (tab.kind === 'epic') return { taskId: tab.id, title: `${tab.change} · dashboard` }
    const doc = tab.kind === 'doc' ? tab : parseDocTabId(tab.id)
    if (doc) return { taskId: tab.id, title: `${doc.change}/${doc.artifact.split('/').pop() ?? doc.artifact}` }
    const title = details[i].data?.title ?? allTasks.find((t) => t.id === tab.id)?.title
    return { taskId: tab.id, title: title ?? tab.id }
  })
}

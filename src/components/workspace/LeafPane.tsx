// LeafPane — composes TabBar + TaskDetailPanel for a single pane slot.
import { useQueries } from '@tanstack/react-query'
import { commands, unwrap } from '../../ipc'
import { useWorkspaceStore } from '../../stores/workspace'
import { useTasksValue } from '../../hooks/useTasks'
import { useActiveProject } from '../../hooks/useProject'
const StartHere = onDemand(async () => (await import('./StartHere')).StartHere)
import { TabBar } from './TabBar'
import { onDemand } from '../onDemand'
import { useFeatureFlag } from '../../contexts/SettingsContext'
import { isOpenSpecTab, parseDocTabId, type LeafPane as LeafPaneType, type TabId } from '../../utils/paneTree'
import { useDroppable } from '@dnd-kit/core'
import { useDragActive } from './WorkspaceDndProvider'
import { Icon, type IconName } from '../ui/Icon'
import { cn } from '../../lib/cn'

const TaskDetailPanel = onDemand(async () => (await import('../task-detail/TaskDetailPanel')).TaskDetailPanel)
const OpenSpecDocPanel = onDemand(async () => (await import('./OpenSpecDocPanel')).OpenSpecDocPanel)
const EpicDashboard = onDemand(async () => (await import('../epic-dashboard/EpicDashboard')).EpicDashboard)

interface LeafPaneProps {
  node: LeafPaneType
  isRoot?: boolean
}

export function LeafPane({ node, isRoot = false }: LeafPaneProps) {
  const setActivePane = useWorkspaceStore(state => state.setActivePane)
  const isActive = useWorkspaceStore(state => state.activePaneId === node.id)
  // Tabs of a module that is off stay in the workspace, so they return when it is switched on.
  const openspecEnabled = useFeatureFlag('openspec')
  const shownTabs = openspecEnabled ? node.tabs : node.tabs.filter(tab => !isOpenSpecTab(tab))
  const activeTab = shownTabs.find(tab => tab.id === node.activeTabId)

  return (
    <div
      // Also when keyboard focus moves in, so the next item opens where the user is.
      onPointerDown={() => setActivePane(node.id)}
      onFocus={() => setActivePane(node.id)}
      role="group"
      aria-label={isRoot ? 'Open items' : isActive ? 'Active pane' : 'Pane'}
      className="relative h-full flex flex-col overflow-hidden"
    >
      {/* Only a split needs to say which pane the next item opens in. */}
      {!isRoot && (
        <div aria-hidden className={cn('h-0.5 shrink-0', isActive && 'bg-(--color-accent-text)')} />
      )}
      <EdgeDropZone paneId={node.id} edge="left" />
      <EdgeDropZone paneId={node.id} edge="right" />
      <EdgeDropZone paneId={node.id} edge="top" />
      <EdgeDropZone paneId={node.id} edge="bottom" />
      {shownTabs.length > 0 && <TitledTabBar paneId={node.id} tabs={shownTabs} />}
      <div className="flex-1 min-h-0 overflow-hidden">
        {activeTab ? (
          <ActiveTab tab={activeTab} paneId={node.id} />
        ) : (
          <StartHere paneId={node.id} isRoot={isRoot} />
        )}
      </div>
    </div>
  )
}

/** Apart from the pane, so that a new title does not render the open issue. */
function TitledTabBar({ paneId, tabs }: { paneId: string; tabs: TabId[] }) {
  return <TabBar paneId={paneId} tabs={tabs} tasks={useTabTitles(tabs, useActiveProject())} />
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
          ? 'bg-(--color-accent)/30 border border-(--color-accent-text)'
          : 'bg-(--color-accent)/10 border border-dashed border-(--color-accent-border)',
      ].join(' ')}
    >
      {isDragging && <Icon name={arrow[edge]} size="sm" className="select-none text-(--color-accent-text)" />}
    </div>
  )
}

/** Titles for the tab bar, from what is already loaded. An issue still loading shows its id. */
function useTabTitles(tabs: TabId[], project: string | null): { taskId: string; title: string }[] {
  const listed = useTasksValue(tasks => {
    const open = new Set(tabs.map(tab => tab.id))
    return Object.fromEntries(tasks.filter(task => open.has(task.id)).map(task => [task.id, task.title]))
  })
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
    const title = details[i].data?.title ?? listed[tab.id]
    return { taskId: tab.id, title: title ?? tab.id }
  })
}

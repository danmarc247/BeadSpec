// Horizontal tab bar with dnd-kit drag-to-reorder.
// DndContext lives in WorkspaceDndProvider (parent); SortableContext is per-pane.
import { Fragment, useState } from 'react'
import {
  SortableContext,
  horizontalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable'
import { useDroppable } from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import { Tab } from './Tab'
import { TabContextMenu } from './TabContextMenu'
import { useWorkspaceStore } from '../../stores/workspace'
import { findLeaf, type TabId } from '../../utils/paneTree'

interface TabBarProps {
  paneId: string
  /** The tabs to show; the pane can hold more that belong to a module that is off. */
  tabs: TabId[]
  tasks: { taskId: string; title: string }[]
}

interface ContextMenuState {
  taskId: string
  x: number
  y: number
}

interface TabSlotDropzoneProps {
  paneId: string
  index: number
}

function TabSlotDropzone({ paneId, index }: TabSlotDropzoneProps) {
  const { setNodeRef, isOver } = useDroppable({ id: `tabslot:${paneId}:${index}` })
  return (
    <div
      ref={setNodeRef}
      className={`w-2 self-stretch flex-shrink-0 transition-colors
        ${isOver ? 'bg-(--color-accent)' : 'bg-transparent'}`}
      style={{ pointerEvents: 'none' }}
      role="none"
    />
  )
}

export function TabBar({ paneId, tabs, tasks }: TabBarProps) {
  const leaf = useWorkspaceStore(state => findLeaf(state.root, paneId))
  const isActivePane = useWorkspaceStore(state => state.activePaneId === paneId)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const { setNodeRef: setBarRef, isOver: isBarOver } = useDroppable({ id: `tabbar:${paneId}` })

  function handleContextMenu(e: React.MouseEvent, taskId: string) {
    e.preventDefault()
    setContextMenu({ taskId, x: e.clientX, y: e.clientY })
  }

  if (!leaf) return null

  return (
    <div
      ref={setBarRef}
      data-scroll-row
      role="list"
      aria-label="Tabs"
      data-tab-bar
      className={`flex overflow-x-auto overflow-y-hidden border-b border-(--color-border) bg-(--color-bg) shrink-0 relative transition-colors
        ${isBarOver ? 'ring-1 ring-(--color-accent-border) bg-(--color-accent-subtle)' : ''}`}
    >
      <SortableContext items={tabs.map((t) => t.id)} strategy={horizontalListSortingStrategy}>
        {tabs.map((tab) => {
          const tabId = tab.id
          // Drop positions count every tab of the pane, also the ones not shown.
          const index = leaf.tabs.findIndex(t => t.id === tabId)
          return (
            <Fragment key={`tab-${tabId}`}>
              <TabSlotDropzone key={`slot-${index}`} paneId={paneId} index={index} />
              <SortableTab
                key={tabId}
                taskId={tabId}
                paneId={paneId}
                label={getTabLabel(tabId, tasks)}
                isPreview={!leaf.pinned[tabId]}
                isActive={leaf.activeTabId === tabId && isActivePane}
                onContextMenu={(e) => handleContextMenu(e, tabId)}
              />
            </Fragment>
          )
        })}
        <TabSlotDropzone paneId={paneId} index={leaf.tabs.length} />
      </SortableContext>

      {contextMenu && (
        <TabContextMenu
          taskId={contextMenu.taskId}
          paneId={paneId}
          x={contextMenu.x}
          y={contextMenu.y}
          onDismiss={() => setContextMenu(null)}
        />
      )}
    </div>
  )
}

function getTabLabel(taskId: string, tasks: { taskId: string; title: string }[]): string {
  if (taskId.startsWith('doc:')) {
    const rest = taskId.slice(4)
    const colonIdx = rest.indexOf(':')
    if (colonIdx !== -1) {
      const change = rest.slice(0, colonIdx)
      const artifact = rest.slice(colonIdx + 1)
      const basename = artifact.split('/').pop()?.replace('.md', '') ?? artifact
      return `${change}/${basename}`
    }
  }
  if (taskId.startsWith('epic:')) {
    return `${taskId.slice(5)} dashboard`
  }
  return tasks.find((t) => t.taskId === taskId)?.title ?? taskId
}

function SortableTab({ onContextMenu, ...props }: React.ComponentProps<typeof Tab> & { onContextMenu: (e: React.MouseEvent) => void }) {
  // Not its `attributes`: they announce a button that the keyboard can move, and only the pointer can.
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.taskId,
    data: { label: props.label },
  })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }}
      role="listitem"
      onContextMenu={onContextMenu}
      {...listeners}
    >
      <Tab {...props} />
    </div>
  )
}

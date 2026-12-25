// Provides the single root DndContext for cross-pane tab drag.
import { createContext, useContext, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  pointerWithin,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { useWorkspaceStore } from '../../stores/workspace'
import { findLeaf } from '../../utils/paneTree'
import type { PaneNode } from '../../utils/paneTree'
import { Tab } from './Tab'

const DragActiveCtx = createContext(false)
export function useDragActive() { return useContext(DragActiveCtx) }

/** Tabs and the gaps between them lie on the tab bar, and the bar lies under the top edge of its pane. */
const rank = (id: string) => id.startsWith('edge:') ? 2 : id.startsWith('tabbar:') ? 1 : 0

/** The target under the pointer. There is none outside the panes, so a tab dropped there stays where it was. */
const targetUnderPointer: CollisionDetection = args =>
  pointerWithin(args).sort((a, b) => rank(String(a.id)) - rank(String(b.id))).slice(0, 1)

export function WorkspaceDndProvider({ children }: { children: React.ReactNode }) {
  const [activeTabId, setActiveTabId] = useState<string | null>(null)
  const [activeSrcPaneId, setActiveSrcPaneId] = useState<string | null>(null)
  const [activeLabel, setActiveLabel] = useState('')
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))

  function handleDragStart(e: DragStartEvent) {
    const taskId = String(e.active.id)
    setActiveTabId(taskId)
    setActiveLabel(String(e.active.data.current?.label ?? taskId))
    setActiveSrcPaneId(findPaneForTab(useWorkspaceStore.getState().root, taskId))
  }

  function endDrag() {
    setActiveTabId(null)
    setActiveSrcPaneId(null)
  }

  /** `gap` counts the places in front of the tabs, so the last one is behind the last tab. */
  function moveToGap(paneId: string, taskId: string, gap: number) {
    const { root } = useWorkspaceStore.getState()
    const from = findLeaf(root, paneId)?.tabs.findIndex(tab => tab.id === taskId) ?? -1
    // Taking the tab out moves the ones behind it forward.
    if (from !== -1) moveWithin(paneId, taskId, from, gap > from ? gap - 1 : gap)
  }

  function moveWithin(paneId: string, taskId: string, from: number, to: number) {
    if (from === to) return
    const { root, promoteToPinned, reorderTab } = useWorkspaceStore.getState()
    if (!findLeaf(root, paneId)?.pinned[taskId]) promoteToPinned(taskId)
    reorderTab(paneId, from, to)
  }

  function handleDragEnd(e: DragEndEvent) {
    const { active, over } = e
    const { root, moveTab, splitWithTab } = useWorkspaceStore.getState()
    const srcPaneId = activeSrcPaneId
    endDrag()
    if (!over || !srcPaneId) return

    const taskId = String(active.id)
    const overId = String(over.id)

    if (overId.startsWith('edge:')) {
      const parts = overId.split(':')
      const destLeafId = parts[1]
      const edge = parts[2] as 'left' | 'right' | 'top' | 'bottom'
      splitWithTab(srcPaneId, taskId, destLeafId, edge)
    } else if (overId.startsWith('tabbar:')) {
      const destPaneId = overId.slice('tabbar:'.length)
      if (destPaneId !== srcPaneId) moveTab(srcPaneId, taskId, destPaneId)
      else moveToGap(srcPaneId, taskId, findLeaf(root, srcPaneId)?.tabs.length ?? 0)
    } else if (overId.startsWith('tabslot:')) {
      const parts = overId.split(':')
      const destPaneId = parts[1]
      const destIndex = parseInt(parts[2], 10)
      if (destPaneId !== srcPaneId) {
        moveTab(srcPaneId, taskId, destPaneId, destIndex)
      } else {
        moveToGap(srcPaneId, taskId, destIndex)
      }
    } else {
      // over is a taskId — intra-pane reorder or cross-pane move
      const destPaneId = findPaneForTab(root, overId)
      if (!destPaneId) return
      if (destPaneId === srcPaneId) {
        const leaf = findLeaf(root, srcPaneId)
        if (!leaf) return
        const from = leaf.tabs.findIndex((t) => t.id === taskId)
        const to = leaf.tabs.findIndex((t) => t.id === overId)
        if (from !== -1 && to !== -1) moveWithin(srcPaneId, taskId, from, to)
      } else {
        const destLeaf = findLeaf(root, destPaneId)
        if (!destLeaf) return
        const destIndex = destLeaf.tabs.findIndex((t) => t.id === overId)
        moveTab(srcPaneId, taskId, destPaneId, destIndex === -1 ? undefined : destIndex)
      }
    }
  }

  return (
    <DragActiveCtx.Provider value={activeTabId !== null}>
      <DndContext
        sensors={sensors}
        collisionDetection={targetUnderPointer}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={endDrag}
      >
        {children}
        <DragOverlay>
          {activeTabId && activeSrcPaneId && (
            <Tab
              taskId={activeTabId}
              paneId={activeSrcPaneId}
              label={activeLabel}
              isPreview={false}
              isActive={true}
            />
          )}
        </DragOverlay>
      </DndContext>
    </DragActiveCtx.Provider>
  )
}

function findPaneForTab(root: PaneNode, taskId: string): string | null {
  if (root.kind === 'leaf') return root.tabs.some((t) => t.id === taskId) ? root.id : null
  for (const child of root.children) {
    const found = findPaneForTab(child, taskId)
    if (found) return found
  }
  return null
}

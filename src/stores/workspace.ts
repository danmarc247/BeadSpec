// Workspace store — multi-tab IDE-style pane management.
// Actions 3.2–3.5 implemented here; persistence (3.4) deferred to boot hook.
import { create } from 'zustand'
import {
  parseDocTabId,
  findLeaf,
  replaceLeaf,
  splitLeaf,
  collapseEmptyParents,
  nextTabAfterClose,
  docTabId,
  epicTabId,
} from '../utils/paneTree'
import type { LeafPane, PaneNode, TabId, DocTab, EpicTab } from '../utils/paneTree'
import type { IssueTab } from '../lib/tabs'

export type { LeafPane, SplitPane, PaneNode } from '../utils/paneTree'

// ── Types ─────────────────────────────────────────────────────────────────────

export type RecentlyClosed = { taskId: string; tab: TabId; paneId: string; index: number; pinned: boolean }

export type { IssueTab }

export interface WorkspaceState {
  root: PaneNode
  activePaneId: string
  recentlyClosed: RecentlyClosed[]
  innerSubTab: Record<string, IssueTab> // key: `${paneId}:${taskId}`
  openspecExpanded: Record<string, boolean> // key: `${paneId}:${taskId}` → is expanded
  /** The window has no room for the issue list next to the tabs. */
  /** Viewport is below SIDE_BY_SIDE: list and detail tabs take turns. */
  isNarrow: boolean
  /** Viewport is below MOBILE_WIDTH (portrait phone): switches to mobile-native representations. */
  isMobile: boolean
  /** What was asked for last. A narrow window shows only this part. */
  side: 'list' | 'tabs'
}

export interface WorkspaceActions {
  // Tab open
  openPreview: (taskId: string) => void
  openPinned:  (taskId: string) => void
  promoteToPinned: (taskId: string) => void
  openDocTab:  (change: string, artifact: string) => void
  openEpicTab: (change: string, epicId: string) => void
  // Tab close
  closeTab:    (paneId: string, taskId: string) => void
  closeOthers: (paneId: string, taskId: string) => void
  closeToRight:(paneId: string, taskId: string) => void
  closeAll:    (paneId: string) => void
  // Reorder
  reorderTab:  (paneId: string, fromIndex: number, toIndex: number) => void
  // Cross-pane move / edge split
  moveTab:     (srcPaneId: string, taskId: string, destPaneId: string, destIndex?: number) => void
  splitWithTab:(srcPaneId: string, taskId: string, destLeafId: string, edge: 'left' | 'right' | 'top' | 'bottom') => void
  // Split
  splitPane:   (paneId: string, direction: 'horizontal' | 'vertical') => void
  closePane:   (paneId: string) => void
  // Focus
  setActivePane: (paneId: string) => void
  setActiveTab:  (paneId: string, taskId: string) => void
  // Recently closed
  reopenLast:  () => void
  // Splits
  updateSplitSizes: (splitId: string, sizes: number[]) => void
  // Inner sub-tab
  setInnerSubTab: (paneId: string, taskId: string, tab: IssueTab) => void
  /** Every issue that shows this tab goes back to its details. */
  leaveInnerSubTab: (tab: IssueTab) => void
  // OpenSpec section expanded state (persists across tab switches within session)
  setOpenspecExpanded: (paneId: string, taskId: string, open: boolean) => void
  setNarrow: (isNarrow: boolean) => void
  setMobile: (isMobile: boolean) => void
  showList: () => void
  // Reset all workspace state (called on project switch)
  resetAll: () => void
}

// ── Store ─────────────────────────────────────────────────────────────────────

const RECENTLY_CLOSED_LIMIT = 20
/** Below this width of the page, in pixels, the list and the tabs take turns. */
const SIDE_BY_SIDE = 800
/** Below this width, in pixels, views switch to portrait-native mobile representations. */
const MOBILE_WIDTH = 640

export const isNarrowWidth = (width: number) => width < SIDE_BY_SIDE
export const isMobileWidth = (width: number) => width < MOBILE_WIDTH

function makeLeaf(): LeafPane {
  return { kind: 'leaf', id: crypto.randomUUID(), tabs: [], pinned: {}, activeTabId: null }
}

export const useWorkspaceStore = create<WorkspaceState & WorkspaceActions>((set, _get) => {
  const initialLeaf = makeLeaf()

  return {
    // State
    root: initialLeaf,
    activePaneId: initialLeaf.id,
    recentlyClosed: [],
    innerSubTab: {},
    openspecExpanded: {},
    isNarrow: false,
    isMobile: false,
    side: 'list',

    // ── Open ────────────────────────────────────────────────────────────────

    openPreview(taskId) {
      set((s) => {
        const paneId = s.activePaneId
        const leaf = findLeaf(s.root, paneId)
        if (!leaf) return s

        // Already open here: show it, and leave a pinned tab pinned.
        if (leaf.tabs.some((t) => t.id === taskId)) {
          if (leaf.activeTabId === taskId) return s.side === 'tabs' ? s : { side: 'tabs' }
          return { side: 'tabs', root: replaceLeaf(s.root, paneId, (l) => ({ ...l, activeTabId: taskId })) }
        }

        // Remove any existing preview tab (unpinned) and insert the new one.
        const existingPreview = leaf.tabs.find((t) => !leaf.pinned[t.id])
        const tabs = leaf.tabs.filter((t) => t.id !== existingPreview?.id)
        // Insert preview after the last pinned tab.
        const lastPinnedIdx = tabs.reduce((acc, t, i) => (leaf.pinned[t.id] ? i : acc), -1)
        tabs.splice(lastPinnedIdx + 1, 0, { kind: 'task', id: taskId })

        const newLeaf: LeafPane = { ...leaf, tabs, activeTabId: taskId }

        return { side: 'tabs', root: replaceLeaf(s.root, paneId, () => newLeaf) }
      })
    },

    openPinned(taskId) {
      set((s) => {
        const paneId = s.activePaneId
        const leaf = findLeaf(s.root, paneId)
        if (!leaf) return s

        if (leaf.tabs.some((t) => t.id === taskId)) {
          // Already open — just promote and activate.
          const newPinned = { ...leaf.pinned, [taskId]: true }
          return { side: 'tabs', root: replaceLeaf(s.root, paneId, (l) => ({ ...l, pinned: newPinned, activeTabId: taskId })) }
        }

        // Remove existing preview of the same task (if any) and append as pinned.
        const tabs = [...leaf.tabs.filter((t) => t.id !== taskId), { kind: 'task', id: taskId } as TabId]
        const newPinned = { ...leaf.pinned, [taskId]: true }
        return { side: 'tabs', root: replaceLeaf(s.root, paneId, (l) => ({ ...l, tabs, pinned: newPinned, activeTabId: taskId })) }
      })
    },

    promoteToPinned(taskId) {
      set((s) => {
        const paneId = s.activePaneId
        return {
          root: replaceLeaf(s.root, paneId, (l) => ({
            ...l,
            pinned: { ...l.pinned, [taskId]: true },
          })),
        }
      })
    },

    openDocTab(change, artifact) {
      set((s) => {
        const id = docTabId(change, artifact)
        const docTab: DocTab = { kind: 'doc', id, change, artifact }

        // Bring to focus if already open in any pane
        const existing = findTabInTree(s.root, id)
        if (existing) {
          return {
            side: 'tabs',
            root: replaceLeaf(s.root, existing.paneId, (l) => ({ ...l, activeTabId: id })),
            activePaneId: existing.paneId,
          }
        }

        // Open as pinned in active pane
        return {
          side: 'tabs',
          root: replaceLeaf(s.root, s.activePaneId, (l) => ({
            ...l,
            tabs: [...l.tabs, docTab],
            pinned: { ...l.pinned, [id]: true },
            activeTabId: id,
          })),
        }
      })
    },

    openEpicTab(change, epicId) {
      set((s) => {
        const id = epicTabId(change)
        const epicTab: EpicTab = { kind: 'epic', id, change, epicId }
        const existing = findTabInTree(s.root, id)
        if (existing) {
          return {
            side: 'tabs',
            root: replaceLeaf(s.root, existing.paneId, (l) => ({ ...l, activeTabId: id })),
            activePaneId: existing.paneId,
          }
        }
        return {
          side: 'tabs',
          root: replaceLeaf(s.root, s.activePaneId, (l) => ({
            ...l,
            tabs: [...l.tabs, epicTab],
            pinned: { ...l.pinned, [id]: true },
            activeTabId: id,
          })),
        }
      })
    },

    // ── Close ───────────────────────────────────────────────────────────────

    closeTab(paneId, taskId) {
      set((s) => {
        const leaf = findLeaf(s.root, paneId)
        if (!leaf || !leaf.tabs.some((t) => t.id === taskId)) return s

        const index = leaf.tabs.findIndex((t) => t.id === taskId)
        const nextActive = nextTabAfterClose(leaf, taskId)
        const tabs = leaf.tabs.filter((t) => t.id !== taskId)
        const pinned = { ...leaf.pinned }
        delete pinned[taskId]

        const newLeaf: LeafPane = { ...leaf, tabs, pinned, activeTabId: nextActive }
        const recentlyClosed = [
          { taskId, tab: leaf.tabs[index], paneId, index, pinned: !!leaf.pinned[taskId] },
          ...s.recentlyClosed,
        ].slice(0, RECENTLY_CLOSED_LIMIT)

        return { root: replaceLeaf(s.root, paneId, () => newLeaf), recentlyClosed }
      })
    },

    closeOthers(paneId, taskId) {
      set((s) => {
        const leaf = findLeaf(s.root, paneId)
        if (!leaf) return s

        const closing = leaf.tabs.filter((t) => t.id !== taskId)
        const recentlyClosed = [
          ...closing.map((t, i) => ({ taskId: t.id, tab: t, paneId, index: i, pinned: !!leaf.pinned[t.id] })),
          ...s.recentlyClosed,
        ].slice(0, RECENTLY_CLOSED_LIMIT)

        const newPinned = taskId in leaf.pinned ? { [taskId]: leaf.pinned[taskId] } : {}
        const keep = leaf.tabs.find((t) => t.id === taskId) ?? { kind: 'task', id: taskId } as TabId
        const newLeaf: LeafPane = {
          ...leaf,
          tabs: [keep],
          pinned: newPinned,
          activeTabId: taskId,
        }

        return {
          root: collapseEmptyParents(replaceLeaf(s.root, paneId, () => newLeaf), ''),
          recentlyClosed,
        }
      })
    },

    closeToRight(paneId, taskId) {
      set((s) => {
        const leaf = findLeaf(s.root, paneId)
        if (!leaf) return s

        const idx = leaf.tabs.findIndex((t) => t.id === taskId)
        if (idx === -1) return s

        const closing = leaf.tabs.slice(idx + 1)
        const tabs = leaf.tabs.slice(0, idx + 1)
        const recentlyClosed = [
          ...closing.map((t, i) => ({ taskId: t.id, tab: t, paneId, index: idx + 1 + i, pinned: !!leaf.pinned[t.id] })),
          ...s.recentlyClosed,
        ].slice(0, RECENTLY_CLOSED_LIMIT)

        const pinned: Record<string, boolean> = {}
        tabs.forEach((t) => { if (leaf.pinned[t.id]) pinned[t.id] = true })

        const newLeaf: LeafPane = {
          ...leaf,
          tabs,
          pinned,
          activeTabId: leaf.activeTabId && tabs.some((t) => t.id === leaf.activeTabId) ? leaf.activeTabId : taskId,
        }
        return {
          root: collapseEmptyParents(replaceLeaf(s.root, paneId, () => newLeaf), ''),
          recentlyClosed,
        }
      })
    },

    closeAll(paneId) {
      set((s) => {
        const leaf = findLeaf(s.root, paneId)
        if (!leaf) return s

        const recentlyClosed = [
          ...leaf.tabs.map((t, i) => ({ taskId: t.id, tab: t, paneId, index: i, pinned: !!leaf.pinned[t.id] })),
          ...s.recentlyClosed,
        ].slice(0, RECENTLY_CLOSED_LIMIT)

        const newLeaf: LeafPane = { ...leaf, tabs: [], pinned: {}, activeTabId: null }
        return {
          root: replaceLeaf(s.root, paneId, () => newLeaf),
          recentlyClosed,
        }
      })
    },

    // ── Reorder ─────────────────────────────────────────────────────────────

    reorderTab(paneId, fromIndex, toIndex) {
      set((s) => ({
        root: replaceLeaf(s.root, paneId, (l) => {
          const tabs = [...l.tabs]
          const [moved] = tabs.splice(fromIndex, 1)
          tabs.splice(toIndex, 0, moved)
          return { ...l, tabs }
        }),
      }))
    },

    // ── Cross-pane move / edge split ─────────────────────────────────────────

    moveTab(srcPaneId, taskId, destPaneId, destIndex) {
      set((s) => {
        const srcLeaf = findLeaf(s.root, srcPaneId)
        const destLeaf = findLeaf(s.root, destPaneId)
        if (!srcLeaf || !destLeaf || !srcLeaf.tabs.some((t) => t.id === taskId)) return s

        // Remove from source
        const srcTabs = srcLeaf.tabs.filter((t) => t.id !== taskId)
        const srcPinned = { ...srcLeaf.pinned }
        delete srcPinned[taskId]
        const newSrcLeaf: LeafPane = {
          ...srcLeaf,
          tabs: srcTabs,
          pinned: srcPinned,
          activeTabId: nextTabAfterClose(srcLeaf, taskId),
        }

        let newRoot = replaceLeaf(s.root, srcPaneId, () => newSrcLeaf)
        if (srcTabs.length === 0) newRoot = collapseEmptyParents(newRoot, srcPaneId)

        // Insert into dest (re-find in case collapse shifted refs)
        const currentDest = findLeaf(newRoot, destPaneId)
        if (!currentDest) return s

        const destTabs = [...currentDest.tabs]
        const insertAt = destIndex !== undefined ? Math.min(destIndex, destTabs.length) : destTabs.length
        const moving = srcLeaf.tabs.find((t) => t.id === taskId) ?? { kind: 'task', id: taskId } as TabId
        destTabs.splice(insertAt, 0, moving)

        newRoot = replaceLeaf(newRoot, destPaneId, (l) => ({
          ...l,
          tabs: destTabs,
          pinned: { ...l.pinned, [taskId]: true }, // always pinned on arrival
          activeTabId: taskId,
        }))

        return { root: newRoot, activePaneId: destPaneId }
      })
    },

    splitWithTab(srcPaneId, taskId, destLeafId, edge) {
      set((s) => {
        const srcLeaf = findLeaf(s.root, srcPaneId)
        if (!srcLeaf || !srcLeaf.tabs.some((t) => t.id === taskId)) return s

        const direction: 'horizontal' | 'vertical' =
          edge === 'left' || edge === 'right' ? 'horizontal' : 'vertical'
        const position: 'before' | 'after' =
          edge === 'left' || edge === 'top' ? 'before' : 'after'

        const newPaneId = crypto.randomUUID()
        const samePaneEdge = srcPaneId === destLeafId

        // Remove tab from source
        const srcTabs = srcLeaf.tabs.filter((t) => t.id !== taskId)
        const srcPinned = { ...srcLeaf.pinned }
        delete srcPinned[taskId]
        let newRoot = replaceLeaf(s.root, srcPaneId, (l) => ({
          ...l,
          tabs: srcTabs,
          pinned: srcPinned,
          activeTabId: nextTabAfterClose(srcLeaf, taskId),
        }))

        // Collapse empty source only if it's not the dest we're about to split
        if (srcTabs.length === 0 && !samePaneEdge) {
          newRoot = collapseEmptyParents(newRoot, srcPaneId)
        }

        // Split dest leaf and place tab in new pane
        newRoot = splitLeaf(newRoot, destLeafId, direction, newPaneId, position)
        newRoot = replaceLeaf(newRoot, newPaneId, (l) => ({
          ...l,
          tabs: [srcLeaf.tabs.find((t) => t.id === taskId) ?? { kind: 'task', id: taskId } as TabId],
          pinned: { [taskId]: true },
          activeTabId: taskId,
        }))

        // Collapse the now-empty source when it was the same pane as dest
        if (srcTabs.length === 0 && samePaneEdge) {
          newRoot = collapseEmptyParents(newRoot, srcPaneId)
        }

        return { root: newRoot, activePaneId: newPaneId }
      })
    },

    // ── Split ────────────────────────────────────────────────────────────────

    splitPane(paneId, direction) {
      const newPaneId = crypto.randomUUID()
      set((s) => ({
        root: splitLeaf(s.root, paneId, direction, newPaneId),
        activePaneId: newPaneId,
      }))
    },

    closePane(paneId) {
      set((s) => ({
        root: collapseEmptyParents(s.root, paneId),
        activePaneId: s.activePaneId === paneId ? findFirstLeafId(s.root, paneId) : s.activePaneId,
      }))
    },

    // ── Focus ────────────────────────────────────────────────────────────────

    setActivePane(paneId) {
      // Working in the tabs asks for them too, so that a window that gets narrow does not hide them.
      set((s) => (s.activePaneId === paneId && s.side === 'tabs' ? s : { activePaneId: paneId, side: 'tabs' }))
    },

    setActiveTab(paneId, taskId) {
      set((s) => ({
        side: 'tabs',
        root: replaceLeaf(s.root, paneId, (l) => ({ ...l, activeTabId: taskId })),
      }))
    },

    // ── Reopen ───────────────────────────────────────────────────────────────

    reopenLast() {
      set((s) => {
        if (s.recentlyClosed.length === 0) return s
        const [{ taskId, tab, paneId, index, pinned }, ...rest] = s.recentlyClosed

        // Target the original pane if still alive, else the active pane.
        const targetId = findLeaf(s.root, paneId) ? paneId : s.activePaneId

        const root = replaceLeaf(s.root, targetId, (l) => {
          const tabs = [...l.tabs]
          tabs.splice(Math.min(index, tabs.length), 0, tab)
          return { ...l, tabs, pinned: { ...l.pinned, ...(pinned ? { [taskId]: true } : {}) }, activeTabId: taskId }
        })

        return { side: 'tabs', root, recentlyClosed: rest }
      })
    },

    // ── Sizes ────────────────────────────────────────────────────────────────

    updateSplitSizes(splitId, sizes) {
      set((s) => ({ root: updateSizes(s.root, splitId, sizes) }))
    },

    // ── Inner sub-tab ────────────────────────────────────────────────────────

    setInnerSubTab(paneId, taskId, tab) {
      set((s) => ({
        innerSubTab: { ...s.innerSubTab, [`${paneId}:${taskId}`]: tab },
      }))
    },

    leaveInnerSubTab(tab) {
      set((s) => ({
        innerSubTab: Object.fromEntries(Object.entries(s.innerSubTab).filter(([, open]) => open !== tab)),
      }))
    },

    setOpenspecExpanded(paneId, taskId, open) {
      set((s) => ({
        openspecExpanded: { ...s.openspecExpanded, [`${paneId}:${taskId}`]: open },
      }))
    },

    setNarrow(isNarrow) {
      set((s) => (s.isNarrow === isNarrow ? s : { isNarrow }))
    },
    setMobile(isMobile) {
      set((s) => (s.isMobile === isMobile ? s : { isMobile }))
    },

    showList() {
      set((s) => (s.side === 'list' ? s : { side: 'list' }))
    },

    resetAll() {
      const leaf = makeLeaf()
      set({
        root: leaf,
        activePaneId: leaf.id,
        recentlyClosed: [],
        innerSubTab: {},
        openspecExpanded: {},
        side: 'list',
      })
    },
  }
})

// ── Selectors ─────────────────────────────────────────────────────────────────

/** The tab shown in the focused pane, wherever that pane is in the split tree. */
export function activeTabId(state: Pick<WorkspaceState, 'root' | 'activePaneId'>): string | null {
  return findLeaf(state.root, state.activePaneId)?.activeTabId ?? null
}

/** Whether any tab is open, in any pane. */
export function hasOpenTab({ root }: Pick<WorkspaceState, 'root'>): boolean {
  return root.kind === 'split' ? root.children.some(child => hasOpenTab({ root: child })) : root.tabs.length > 0
}

/** Whether a narrow window shows the tabs in place of the issue list. Without tabs it shows the list. */
export function areTabsAlone({ isNarrow, side, root }: Pick<WorkspaceState, 'isNarrow' | 'side' | 'root'>): boolean {
  return isNarrow && side === 'tabs' && hasOpenTab({ root })
}

/** Whether a plan document is open in any pane. */
export function hasDocumentTab({ root }: Pick<WorkspaceState, 'root'>): boolean {
  if (root.kind === 'split') return root.children.some(child => hasDocumentTab({ root: child }))
  return root.tabs.some(tab => tab.kind === 'doc' || parseDocTabId(tab.id) !== null)
}

/** The active tab if it can be restored from its id alone. Epic dashboards cannot. */
export function activeTabForHash(state: Pick<WorkspaceState, 'root' | 'activePaneId'>): string | null {
  const leaf = findLeaf(state.root, state.activePaneId)
  const tab = leaf?.tabs.find((t) => t.id === leaf.activeTabId)
  return tab && tab.kind !== 'epic' ? tab.id : null
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function findFirstLeafId(root: PaneNode, excludeId: string): string {
  if (root.kind === 'leaf') return root.id !== excludeId ? root.id : ''
  for (const child of root.children) {
    const id = findFirstLeafId(child, excludeId)
    if (id) return id
  }
  return ''
}

function updateSizes(root: PaneNode, splitId: string, sizes: number[]): PaneNode {
  if (root.kind === 'leaf') return root
  if (root.id === splitId) return { ...root, sizes }
  const newChildren = root.children.map((c) => updateSizes(c, splitId, sizes))
  if (newChildren.every((c, i) => c === root.children[i])) return root
  return { ...root, children: newChildren }
}

function findTabInTree(root: PaneNode, tabId: string): { paneId: string } | null {
  if (root.kind === 'leaf') {
    return root.tabs.some((t) => t.id === tabId) ? { paneId: root.id } : null
  }
  for (const child of root.children) {
    const found = findTabInTree(child, tabId)
    if (found) return found
  }
  return null
}

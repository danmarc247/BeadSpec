// Debounced persistence for the workspace store → Tauri plugin-store layout.json.
// Implements tasks 3.4 (persistence adapter) and 3.5 (boot-seed from hash).
import { load } from '@tauri-apps/plugin-store'
import { useWorkspaceStore } from './workspace'
import type { WorkspaceState } from './workspace'
import { parseDocTabId } from '../utils/paneTree'
import type { PaneNode, TabId } from '../utils/paneTree'
import { decodeHash } from '../lib/hashState'

const STORE_FILE = 'layout.json'
const WORKSPACE_KEY = 'workspace'
const DEBOUNCE_MS = 250

let debounceTimer: ReturnType<typeof setTimeout> | null = null

// ── Task 3.4 — write (debounced) ─────────────────────────────────────────────

export function cancelPendingWorkspaceSave(): void {
  if (debounceTimer !== null) clearTimeout(debounceTimer)
  debounceTimer = null
}

export function schedulePersist(): void {
  cancelPendingWorkspaceSave()
  debounceTimer = setTimeout(async () => {
    debounceTimer = null
    await persistNow()
  }, DEBOUNCE_MS)
}

async function persistNow(): Promise<void> {
  try {
    const store = await load(STORE_FILE, { defaults: {}, autoSave: false })
    const { root, activePaneId, recentlyClosed } = useWorkspaceStore.getState()
    await store.set(WORKSPACE_KEY, { root, activePaneId, recentlyClosed })
    await store.save()
  } catch (e) {
    console.warn('[workspace] persist failed:', e)
  }
}

// ── Migration: coerce legacy string tabs to TabId objects ────────────────────

function migrateTabIds(node: PaneNode): PaneNode {
  if (node.kind === 'leaf') {
    const tabs = (node.tabs as unknown[])
      .map((t): TabId | null => {
        if (typeof t === 'string') return { kind: 'task', id: t }
        if (t && typeof t === 'object' && 'kind' in t && 'id' in t) {
          const tab = t as TabId
          if (tab.kind === 'task' || tab.kind === 'doc' || tab.kind === 'epic') return tab
        }
        return null
      })
      .filter((t): t is TabId => t !== null)
    const pinned = Object.fromEntries(Object.entries(node.pinned ?? {}).filter(([id]) => tabs.some(t => t.id === id)))
    const activeTabId = node.activeTabId && tabs.some(t => t.id === node.activeTabId) ? node.activeTabId : tabs[0]?.id ?? null
    return { ...node, tabs, pinned, activeTabId }
  }
  return { ...node, children: node.children.map(migrateTabIds) }
}

// ── Task 3.4 — read (cold boot) ───────────────────────────────────────────────

export async function loadWorkspace(): Promise<void> {
  try {
    const store = await load(STORE_FILE, { defaults: {}, autoSave: false })
    const persisted = await store.get<Partial<WorkspaceState>>(WORKSPACE_KEY)
    if (persisted && persisted.root && persisted.activePaneId) {
      useWorkspaceStore.setState({
        root: migrateTabIds(persisted.root as PaneNode),
        activePaneId: persisted.activePaneId,
        recentlyClosed: (persisted.recentlyClosed ?? []).map((r) => ({
          ...r,
          tab: r.tab ?? { kind: 'task' as const, id: r.taskId },
        })),
      })
    }
  } catch (e) {
    console.warn('[workspace] load failed — starting with empty workspace:', e)
  }
}

// ── Task 3.5 — boot-seed from URL hash ────────────────────────────────────────

/** The hash names the tab that was active; show it on top of the restored workspace. */
export function seedFromHash(taskId: string | null): void {
  if (!taskId) return
  const { openDocTab, openPreview } = useWorkspaceStore.getState()
  const doc = parseDocTabId(taskId)
  if (doc) openDocTab(doc.change, doc.artifact)
  else openPreview(taskId)
}

// ── Wire store subscriptions on init ─────────────────────────────────────────

let started: Promise<void> | null = null
let unsubscribe: (() => void) | undefined

/** Stop the old workspace from saving into the next window's store. */
export async function stopWorkspacePersistence() {
  await started
  unsubscribe?.()
  unsubscribe = undefined
  started = null
  cancelPendingWorkspaceSave()
}

/** Runs once per window, however often the layout mounts. */
export function initWorkspacePersistence(): Promise<void> {
  started ??= restoreWorkspace(window.location.hash)
  return started
}

export async function restoreWorkspace(hash: string): Promise<void> {
  // Read the hash first: loading the workspace makes the hash follow the restored tab.
  const { taskId } = decodeHash(hash)
  await loadWorkspace()
  seedFromHash(taskId)

  // Subscribe to state changes — schedule a debounced write on each mutation.
  unsubscribe?.()
  unsubscribe = useWorkspaceStore.subscribe(() => schedulePersist())
}

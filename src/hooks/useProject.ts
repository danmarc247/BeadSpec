import { create } from 'zustand'
import { getStore } from '../lib/storeCache'
import { emitTo } from '@tauri-apps/api/event'
import { commands, unwrap } from '../ipc'
import { isWebCompanionBrowser } from '../lib/ipcTransport'
import type { ProjectCapabilities, ProjectMeta, WorkspaceContext } from '../bindings'

const STORE_KEY = 'last-active-project'
const STORE_FILE = 'app.json'

export const ACTIVE_PROJECT_EVENT = 'active-project://changed'
export interface ActiveProjectChangedPayload {
  path: string | null
  projectId: string | null
}

async function saveActiveProject(path: string | null) {
  try {
    const store = await getStore(STORE_FILE)
    await store.set(STORE_KEY, path)
    await store.save()
  } catch { /* ignore if store not available */ }
}

export interface ConnectingState {
  path: string
  startedAt: number
  status: string
}

/** The project of the last session did not open. */
export interface ConnectionFailure {
  path: string
  /** The message as the backend gave it. */
  error: string
  /** The try before this one ended with the same message. */
  repeated: boolean
}

interface ProjectState {
  activeProject: string | null
  activeProjectId: string | null
  workspaceContext: WorkspaceContext | null
  capabilities: ProjectCapabilities | null
  connecting: ConnectingState | null
  failure: ConnectionFailure | null
  /** Whether the project menu in the top bar is open. */
  switcherOpen: boolean
  setActiveProject: (path: string | null, projectId?: string | null, options?: { persist?: boolean }) => void
  setWorkspaceContext: (ctx: WorkspaceContext | null) => void
  setCapabilities: (caps: ProjectCapabilities | null) => void
  setConnecting: (state: ConnectingState | null) => void
  setSwitcherOpen: (open: boolean) => void
}

export const useProjectStore = create<ProjectState>((set) => ({
  activeProject: null,
  activeProjectId: null,
  workspaceContext: null,
  capabilities: null,
  connecting: null,
  failure: null,
  switcherOpen: false,
  setActiveProject: (path, projectId = null, options) => {
    set(path === null
      ? { activeProject: null, activeProjectId: null, capabilities: null, workspaceContext: null }
      : { activeProject: path, activeProjectId: projectId, failure: null })
    if (options?.persist !== false) void saveActiveProject(path)
    emitTo('quick-capture', ACTIVE_PROJECT_EVENT, { path, projectId } satisfies ActiveProjectChangedPayload).catch(() => {})
  },
  setWorkspaceContext: (ctx) => set({ workspaceContext: ctx }),
  setCapabilities: (capabilities) => set({ capabilities }),
  setConnecting: (state) => set({ connecting: state }),
  setSwitcherOpen: (open) => set({ switcherOpen: open }),
}))

export function useActiveProject() {
  return useProjectStore(s => s.activeProject)
}

export function useWorkspaceContext() {
  return useProjectStore(s => s.workspaceContext)
}

export function useProjectCapabilities() {
  return useProjectStore(s => s.capabilities)
}

/** Whether to use Beads. Unknown capabilities count as yes, so a failed check never hides issues. */
export function useHasBeads(): boolean {
  return useProjectStore(s => s.capabilities?.has_beads ?? true)
}

/** Call once on app init to restore last project */
export async function restoreLastProject(): Promise<string | null> {
  try {
    const store = await getStore(STORE_FILE)
    const last = await store.get<string>(STORE_KEY)
    if (last || !isWebCompanionBrowser()) return last ?? null
    // The server was started for certain projects. With a single one, there is nothing to choose.
    const projects = await unwrap(commands.listProjects())
    return projects.length === 1 ? projects[0].project_path : null
  } catch {
    return null
  }
}

/**
 * Connect to a project: call connect_project, fetch workspace context,
 * and populate the store synchronously before any render sees "connected".
 */
export async function connectProjectWithContext(
  path: string,
  options?: { restoredFrom?: string },
): Promise<ProjectMeta> {
  const store = useProjectStore.getState()
  store.setConnecting({
    path,
    startedAt: Date.now(),
    status: 'Opening project…',
  })
  try {
    // Fetch workspace context and capabilities in parallel with connect_project
    const [meta, ctx, caps] = await Promise.all([
      unwrap(commands.connectProject(path)),
      unwrap(commands.getWorkspaceContext(path)).catch(() => null),
      unwrap(commands.detectProjectCapabilities(path)).catch(() => null),
    ])
    useProjectStore.getState().setWorkspaceContext(ctx)
    useProjectStore.getState().setCapabilities(caps)
    useProjectStore.getState().setActiveProject(meta.project_path, meta.project_id, {
      persist: meta.project_path !== options?.restoredFrom,
    })
    return meta
  } finally {
    useProjectStore.getState().setConnecting(null)
  }
}

/** Open the project of the last session. When that fails, `failure` says why. */
export async function openLastProject(path: string): Promise<void> {
  const before = useProjectStore.getState().failure
  try {
    await connectProjectWithContext(path, { restoredFrom: path })
  } catch (reason) {
    const error = reason instanceof Error ? reason.message : String(reason)
    useProjectStore.getState().setActiveProject(null)
    useProjectStore.setState({ failure: { path, error, repeated: before?.path === path && before.error === error } })
  }
}

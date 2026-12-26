import { useCallback, useContext } from 'react'
import { QueryClientContext } from '@tanstack/react-query'
import { commands } from '../ipc'
import type { ProjectMeta, TaskDetail } from '../bindings'
import { useSetAppState } from '../contexts/HashStateContext'
import { whenProjectIsIdle } from '../lib/changeRunner'
import { NEW_PROJECT_STATE } from '../lib/hashState'
import { unsavedTaskIds } from '../stores/fieldDrafts'
import { useSelection } from '../stores/selection'
import { useWorkspaceStore } from '../stores/workspace'
import { writeGroupBy } from '../stores/layoutStore'
import { useNavigationHistory } from './useNavigationHistory'
import { connectProjectWithContext, useProjectStore } from './useProject'
import { loadedIssueList } from '../lib/issueCache'

export function connectError(e: unknown): Error {
  if (e instanceof Error) return e
  if (typeof e !== 'string') return new Error('Failed to connect to project')
  if (e.startsWith('port_not_configured')) {
    return new Error('No Dolt port is configured. Start the server with: bd dolt start')
  }
  if (e.startsWith('server_not_running:')) {
    const port = e.slice('server_not_running:'.length)
    return new Error(`The Dolt server is not running on port ${port}. Start it with: bd dolt start`)
  }
  if (e.startsWith('connection_failed:')) {
    return new Error(`Cannot connect to Dolt: ${e.slice('connection_failed:'.length)}`)
  }
  return new Error(e)
}

export interface UnsavedIssueRef {
  id: string
  title?: string | null
}

const MAX_NAMED_DRAFTS = 3

/** Builds a confirmation prompt naming the issue(s) with unsaved drafts. */
export function formatUnsavedDraftWarning(issues: readonly UnsavedIssueRef[]): string {
  const formatOne = ({ id, title }: UnsavedIssueRef) => (title ? `${id} (${title})` : id)
  if (issues.length === 1) {
    return `Unsaved changes on ${formatOne(issues[0])}. They are kept as a draft on that issue. Switch project anyway?`
  }
  const shown = issues.slice(0, MAX_NAMED_DRAFTS).map(formatOne).join(', ')
  const rest = issues.length - MAX_NAMED_DRAFTS
  const list = rest > 0 ? `${shown} and ${rest} more` : shown
  return `Unsaved changes on ${list}. They are kept as drafts on those issues. Switch project anyway?`
}

/** Resolves when no project is being opened. */
async function whenNothingConnects(): Promise<void> {
  if (!useProjectStore.getState().connecting) return
  await new Promise<void>(resolve => {
    const stop = useProjectStore.subscribe(({ connecting }) => {
      if (connecting) return
      stop()
      resolve()
    })
  })
}

/** Close the connection of a project that was left, once its running changes are done. */
async function releaseProject(project: string) {
  await whenProjectIsIdle(project)
  // The user may be coming back: the project can have its new connection before it is the active one.
  await whenNothingConnects()
  if (useProjectStore.getState().activeProject !== project) await commands.disconnectProject(project)
}

/**
 * Returns a function that opens another project and clears everything that
 * belonged to the previous one. It resolves to null when the user decides to
 * stay, and rejects with a readable Error when connecting fails.
 */
export function useSwitchProject() {
  const setState = useSetAppState()
  const queryClient = useContext(QueryClientContext)

  return useCallback(async (path: string): Promise<ProjectMeta | null> => {
    const {
      activeProject: previous,
      activeProjectId,
      capabilities: previousCapabilities,
      workspaceContext: previousWorkspaceContext,
      setActiveProject,
      setCapabilities,
      setWorkspaceContext,
    } = useProjectStore.getState()
    const dirtyIds = unsavedTaskIds(previous)
    if (dirtyIds.length > 0 && previous !== null) {
      const cachedTasks = queryClient && loadedIssueList(queryClient, previous)
      const byId = cachedTasks ? new Map(cachedTasks.map(task => [task.id, task])) : null
      // Skip stale drafts belonging to issues that were already deleted.
      const liveIds = byId ? dirtyIds.filter(id => byId.has(id)) : dirtyIds
      if (liveIds.length > 0) {
        const named = liveIds.map(id => {
          const title = byId?.get(id)?.title
            ?? queryClient?.getQueryData<TaskDetail>(['task', previous, id])?.title
          return { id, title }
        })
        if (!window.confirm(formatUnsavedDraftWarning(named))) return null
      }
    }
    // Clear the active project before connecting, so React Query stops asking the
    // old pool (prevents connection contention).
    setActiveProject(null)
    try {
      const meta = await connectProjectWithContext(path)
      setState(NEW_PROJECT_STATE)
      useWorkspaceStore.getState().resetAll()
      useNavigationHistory.getState().clear()
      writeGroupBy(null)
      useSelection.getState().clear()
      if (previous && previous !== meta.project_path) void releaseProject(previous)
      return meta
    } catch (e) {
      console.error('Failed to connect:', e)
      // Restore previous project and its metadata so the user is not stranded
      setWorkspaceContext(previousWorkspaceContext)
      setCapabilities(previousCapabilities)
      setActiveProject(previous, activeProjectId)
      throw connectError(e)
    }
  }, [queryClient, setState])
}

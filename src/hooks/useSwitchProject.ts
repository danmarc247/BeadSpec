import { useCallback } from 'react'
import { commands } from '../ipc'
import type { ProjectMeta } from '../bindings'
import { useAppState } from '../contexts/HashStateContext'
import { DEFAULT_FILTERS } from '../lib/hashState'
import { hasUnsavedDescriptions } from '../stores/descriptionDrafts'
import { useWorkspaceStore } from '../stores/workspace'
import { writeGroupBy } from '../stores/layoutStore'
import { useNavigationHistory } from './useNavigationHistory'
import { connectProjectWithContext, useProjectStore } from './useProject'

export function connectError(e: unknown): Error {
  if (e instanceof Error) return e
  if (typeof e !== 'string') return new Error('Failed to connect to project')
  if (e.startsWith('port_not_configured')) {
    return new Error('No Dolt port configured — start the server with `bd dolt start`')
  }
  if (e.startsWith('server_not_running:')) {
    const port = e.slice('server_not_running:'.length)
    return new Error(`Dolt server not running on port ${port} — run \`bd dolt start\``)
  }
  if (e.startsWith('connection_failed:')) {
    return new Error(`Cannot connect to Dolt: ${e.slice('connection_failed:'.length)}`)
  }
  return new Error(e)
}

/**
 * Returns a function that opens another project and clears everything that
 * belonged to the previous one. It resolves to null when the user decides to
 * stay, and rejects with a readable Error when connecting fails.
 */
export function useSwitchProject() {
  const { setState } = useAppState()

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
    if (hasUnsavedDescriptions(previous)) {
      const message = 'A description in this project has unsaved changes. They are kept as a draft on that issue. Switch project anyway?'
      if (!window.confirm(message)) return null
    }
    // Clear the active project before connecting, so React Query stops asking the
    // old pool (prevents connection contention).
    setActiveProject(null)
    try {
      const meta = await connectProjectWithContext(path)
      setState({
        view: undefined,
        processId: undefined,
        symbolId: undefined,
        impactSymbol: undefined,
        filters: DEFAULT_FILTERS,
        groupBy: null,
        healthTab: undefined,
        workspaceScope: undefined,
        systemItems: undefined,
        gasCity: undefined,
        gasCityTab: undefined,
      })
      useWorkspaceStore.getState().resetAll()
      useNavigationHistory.getState().clear()
      writeGroupBy(null)
      // Release the previous project's pool; fire-and-forget
      if (previous && previous !== meta.project_path) void commands.disconnectProject(previous)
      return meta
    } catch (e) {
      console.error('Failed to connect:', e)
      // Restore previous project and its metadata so the user is not stranded
      setWorkspaceContext(previousWorkspaceContext)
      setCapabilities(previousCapabilities)
      setActiveProject(previous, activeProjectId)
      throw connectError(e)
    }
  }, [setState])
}

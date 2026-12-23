import { useCallback } from 'react'
import { commands } from '../ipc'
import type { ProjectMeta } from '../bindings'
import { useAppState } from '../contexts/HashStateContext'
import { useWorkspaceStore } from '../stores/workspace'
import { writeGroupBy } from '../stores/layoutStore'
import { connectProjectWithContext, useProjectStore } from './useProject'
import { usePendingEdits } from './usePendingEdits'

function connectError(e: unknown): Error {
  if (typeof e !== 'string') return new Error('Failed to connect to project')
  if (e.startsWith('port_not_configured')) {
    return new Error('No Dolt port configured — start the server with `bd dolt-start`')
  }
  if (e.startsWith('server_not_running:')) {
    const port = e.slice('server_not_running:'.length)
    return new Error(`Dolt server not running on port ${port} — run \`bd dolt-start\``)
  }
  if (e.startsWith('connection_failed:')) {
    return new Error(`Cannot connect to Dolt: ${e.slice('connection_failed:'.length)}`)
  }
  return new Error(e)
}

/**
 * Returns a function that opens another project and clears everything that
 * belonged to the previous one. It resolves to null when the user keeps their
 * unsaved changes, and rejects with a readable Error when connecting fails.
 */
export function useSwitchProject() {
  const { setState } = useAppState()

  return useCallback(async (path: string): Promise<ProjectMeta | null> => {
    const pending = usePendingEdits.getState()
    if (pending.hasPendingEdits) {
      if (!window.confirm('You have unsaved changes. Discard and switch project?')) return null
      pending.setHasPendingEdits(false)
    }
    const { activeProject: previous, activeProjectId, setActiveProject } = useProjectStore.getState()
    // Clear the active project before connecting, so React Query stops asking the
    // old pool (prevents connection contention).
    setActiveProject(null)
    try {
      const meta = await connectProjectWithContext(path)
      setState({
        view: undefined,
        taskId: undefined,
        filters: { status: ['open', 'in_progress'] },
        groupBy: null,
        healthTab: undefined,
        workspaceScope: undefined,
        gasCity: undefined,
        gasCityTab: undefined,
      })
      useWorkspaceStore.getState().resetAll()
      writeGroupBy(null)
      // Release the previous project's pool; fire-and-forget
      if (previous && previous !== meta.project_path) void commands.disconnectProject(previous)
      return meta
    } catch (e) {
      console.error('Failed to connect:', e)
      // Restore previous project so the user is not stranded
      setActiveProject(previous, activeProjectId)
      throw connectError(e)
    }
  }, [setState])
}

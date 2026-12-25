import { useQueryClient } from '@tanstack/react-query'
import type { ProjectBackendStatus } from '../bindings'
import { useSettings } from '../contexts/SettingsContext'
import { isProjectViewOnly } from '../lib/projectGovernance'
import { useActiveProject } from './useProject'

/** Lightweight read-only check for first-load UI controls (disabling writes in View only). */
export function useIsViewOnly(explicitProject?: string | null): boolean {
  const activeProject = useActiveProject()
  const project = explicitProject !== undefined ? explicitProject : activeProject
  const { settings } = useSettings()
  const queryClient = useQueryClient()
  const sharedServer = Boolean(
    project && queryClient.getQueryData<ProjectBackendStatus>(['project-backend-status', project])?.shared_server,
  )
  return project !== null && isProjectViewOnly(settings, project, { sharedServer })
}

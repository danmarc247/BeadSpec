import { useSettings } from '../contexts/SettingsContext'
import { isProjectViewOnly, viewOnlyExplanation } from '../lib/projectGovernance'
import { useWebEditor } from './useWebEditor'
import { useActiveProject } from './useProject'
import { useIsSharedServer } from './useProjectBackendStatus'

/** Lightweight read-only check for first-load UI controls (disabling writes in View only). */
export function useIsViewOnly(explicitProject?: string | null): boolean {
  const activeProject = useActiveProject()
  const project = explicitProject !== undefined ? explicitProject : activeProject
  const { settings } = useSettings()
  const sharedServer = useIsSharedServer(project)
  return project !== null && isProjectViewOnly(settings, project, { sharedServer })
}

/** Only for creating one issue and editing the fields allowed by web_companion/editor.rs. */
export function useIsIssueViewOnly(project: string | null): boolean {
  const editor = useWebEditor(project)
  return useIsViewOnly(project) && !editor
}

/** For a button that writes. Comes after its other properties, so that it wins over them. */
export function useViewOnlyProps(explicitProject?: string | null): { disabled?: true; title?: string } {
  return useIsViewOnly(explicitProject) ? { disabled: true, title: viewOnlyExplanation() } : {}
}

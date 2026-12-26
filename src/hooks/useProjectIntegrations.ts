import { useMemo } from 'react'
import { useSettings } from '../contexts/SettingsContext'
import { isWebCompanionBrowser } from '../lib/ipcTransport'
import { isIntegrationEnabled } from '../lib/projectGovernance'
import { useModuleSettingsStore } from '../stores/moduleSettings'
import { DEFAULT_TRACKER_SETTINGS, useTrackerSettingsStore } from '../stores/trackerSettings'
import { useActiveProject } from './useProject'

export interface EffectiveProjectIntegrations {
  openspec: boolean
  gascity: boolean
  gitnexus: boolean
  ruflo: boolean
  git: boolean
  trackers: boolean
}

/**
 * Effective integration visibility for a project (defaults to the active project),
 * combining global switches with per-project overrides saved in `settings.projectIntegrations`.
 */
export function useProjectIntegrations(explicitProject?: string | null): EffectiveProjectIntegrations {
  const activeProject = useActiveProject()
  const project = explicitProject !== undefined ? explicitProject : activeProject
  const { settings } = useSettings()
  const enableOpenSpec = useModuleSettingsStore(s => s.enableOpenSpec)
  const enableGasCity = useModuleSettingsStore(s => s.enableGasCity)
  const enableGitCodeViews = useModuleSettingsStore(s => s.enableGitCodeViews)
  const trackerEnabled = useTrackerSettingsStore(
    ({ projects }) => (project ? projects[project]?.enabled : undefined) ?? DEFAULT_TRACKER_SETTINGS.enabled,
  )

  return useMemo(() => {
    // Web View has its own branch summary. Code changes and symbol lookups
    // require desktop commands, even when enabled in the project settings.
    const desktop = !isWebCompanionBrowser()
    const modules = { enableOpenSpec, enableGasCity, enableGitCodeViews }
    return {
      openspec: isIntegrationEnabled(settings, project, 'openspec', modules, trackerEnabled),
      gascity: isIntegrationEnabled(settings, project, 'gascity', modules, trackerEnabled),
      gitnexus: desktop && isIntegrationEnabled(settings, project, 'gitnexus', modules, trackerEnabled),
      ruflo: isIntegrationEnabled(settings, project, 'ruflo', modules, trackerEnabled),
      git: desktop && isIntegrationEnabled(settings, project, 'git', modules, trackerEnabled),
      trackers: isIntegrationEnabled(settings, project, 'trackers', modules, trackerEnabled),
    }
  }, [settings, project, enableOpenSpec, enableGasCity, enableGitCodeViews, trackerEnabled])
}

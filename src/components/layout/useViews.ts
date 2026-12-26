import { isWebCompanionBrowser } from '../../lib/ipcTransport'
import { useMemo } from 'react'
import { useAppStateValue } from '../../contexts/HashStateContext'
import { useSettings } from '../../contexts/SettingsContext'
import { useActiveProject, useProjectCapabilities } from '../../hooks/useProject'
import { useProjectIntegrations } from '../../hooks/useProjectIntegrations'
import { useTracker } from '../../hooks/useTracker'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { useSessionSearchStore } from '../../stores/sessionSearch'
import { hasDocumentTab, useWorkspaceStore } from '../../stores/workspace'
import { useRufloAvailable } from '../memory-browser/useRufloAvailable'
import { chooseViews, getAvailableViews, type ChosenViews, type ViewContext } from '../../lib/viewSelection'

/** The views on offer, and the one to show: never one whose part is off. */
export function useViews(): ChosenViews {
  const requested = useAppStateValue(state => state.view)
  const { settings } = useSettings()
  const project = useActiveProject()
  const capabilities = useProjectCapabilities()
  const integrations = useProjectIntegrations(project)
  const role = useModuleSettingsStore(s => s.role)
  const hidden = useModuleSettingsStore(s => s.hidden)
  const hasOpenDocuments = useWorkspaceStore(hasDocumentTab)
  const { available: rufloAvailable } = useRufloAvailable()
  const trackerName = useTracker().facts?.name ?? null
  const sessionSearchEnabled = useSessionSearchStore(s => s.enabled)

  return useMemo(() => {
    const context: ViewContext = {
      browser: isWebCompanionBrowser(),
      hasProject: Boolean(project),
      openspecEnabled: integrations.openspec,
      gasCityEnabled: integrations.gascity,
      gitCodeViewsEnabled: integrations.git,
      gitnexusEnabled: integrations.gitnexus,
      rufloEnabled: integrations.ruflo,
      rufloAvailable,
      role,
      trackerName: integrations.trackers ? trackerName : null,
      sessionSearchEnabled,
      hasOpenDocuments,
      advancedMode: settings.advancedMode,
      unifiedWorkNav: settings.unifiedWorkNav,
      capabilities,
    }
    const chosen = chooseViews(context, { requested, hidden })
    // A project that is still connecting must not lose the requested view.
    const waits = !project && requested && getAvailableViews({ ...context, hasProject: true }).some(view => view.id === requested)
    return waits ? { ...chosen, activeView: requested } : chosen
  }, [
    project,
    integrations.openspec,
    integrations.gascity,
    integrations.git,
    integrations.gitnexus,
    integrations.ruflo,
    integrations.trackers,
    rufloAvailable,
    trackerName,
    sessionSearchEnabled,
    hasOpenDocuments,
    settings.advancedMode,
    settings.unifiedWorkNav,
    capabilities,
    role,
    hidden,
    requested,
  ])
}

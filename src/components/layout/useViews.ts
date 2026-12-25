import { useMemo } from 'react'
import { useAppStateValue } from '../../contexts/HashStateContext'
import { useFeatureFlag } from '../../contexts/SettingsContext'
import { useActiveProject, useProjectCapabilities } from '../../hooks/useProject'
import { useTracker } from '../../hooks/useTracker'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { useSessionSearchStore } from '../../stores/sessionSearch'
import { hasDocumentTab, useWorkspaceStore } from '../../stores/workspace'
import { useRufloAvailable } from '../memory-browser/useRufloAvailable'
import { chooseViews, getAvailableViews, type ChosenViews, type ViewContext } from './viewSelection'

/** The views on offer, and the one to show: never one whose part is off. */
export function useViews(): ChosenViews {
  const requested = useAppStateValue(state => state.view)
  const project = useActiveProject()
  const capabilities = useProjectCapabilities()
  const openspecEnabled = useFeatureFlag('openspec')
  const rufloEnabled = useFeatureFlag('ruflo')
  const gasCityEnabled = useModuleSettingsStore(s => s.enableGasCity)
  const gitCodeViewsEnabled = useModuleSettingsStore(s => s.enableGitCodeViews)
  const role = useModuleSettingsStore(s => s.role)
  const hidden = useModuleSettingsStore(s => s.hidden)
  const hasOpenDocuments = useWorkspaceStore(hasDocumentTab)
  const { available: rufloAvailable } = useRufloAvailable()
  const trackerName = useTracker().facts?.name ?? null
  const sessionSearchEnabled = useSessionSearchStore(s => s.enabled)

  return useMemo(() => {
    const context: ViewContext = {
      hasProject: Boolean(project), openspecEnabled, gasCityEnabled, gitCodeViewsEnabled, rufloEnabled, rufloAvailable,
      role, trackerName, sessionSearchEnabled, hasOpenDocuments, capabilities,
    }
    const chosen = chooseViews(context, { requested, hidden })
    // A project that is still connecting must not lose the requested view.
    const waits = !project && requested && getAvailableViews({ ...context, hasProject: true }).some(view => view.id === requested)
    return waits ? { ...chosen, activeView: requested } : chosen
  }, [
    project, openspecEnabled, gasCityEnabled, gitCodeViewsEnabled, rufloEnabled, rufloAvailable,
    trackerName, sessionSearchEnabled, hasOpenDocuments, capabilities, role, hidden, requested,
  ])
}

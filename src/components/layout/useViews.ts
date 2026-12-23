import { useMemo } from 'react'
import { useAppState } from '../../contexts/HashStateContext'
import { useFeatureFlag } from '../../contexts/SettingsContext'
import { useActiveProject, useProjectCapabilities } from '../../hooks/useProject'
import { useTracker } from '../../hooks/useTracker'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { hasDocumentTab, useWorkspaceStore } from '../../stores/workspace'
import { useRufloAvailable } from '../memory-browser/useRufloAvailable'
import { getVisibleViews, resolveBestView, type TopLevelView, type ViewItem } from './viewSelection'

/** The views on offer, and the one to show: never one whose module is off or absent. */
export function useViews(): { views: ViewItem[]; activeView: TopLevelView } {
  const { state } = useAppState()
  const project = useActiveProject()
  const capabilities = useProjectCapabilities()
  const openspecEnabled = useFeatureFlag('openspec')
  const gasCityEnabled = useModuleSettingsStore(s => s.enableGasCity)
  const gitCodeViewsEnabled = useModuleSettingsStore(s => s.enableGitCodeViews)
  const preset = useModuleSettingsStore(s => s.preset)
  const hasOpenDocuments = useWorkspaceStore(hasDocumentTab)
  const ruflo = useRufloAvailable()
  const trackerName = useTracker().facts?.name ?? null
  const requested = state.view ?? 'all'

  return useMemo(() => {
    const context = {
      hasProject: Boolean(project),
      openspecEnabled,
      gasCityEnabled,
      gitCodeViewsEnabled,
      rufloAvailable: ruflo.available,
      trackerName,
      hasOpenDocuments,
      capabilities,
    }
    const views = getVisibleViews(context)
    // A project that is still connecting, or a Ruflo probe that is still running, must not lose the requested view.
    const allowed = getVisibleViews({ ...context, hasProject: true, rufloAvailable: ruflo.available || ruflo.loading })
    const activeView = allowed.some(view => view.id === requested)
      ? requested
      : resolveBestView(views, { capabilities, preset })
    return { views, activeView }
  }, [
    project, openspecEnabled, gasCityEnabled, gitCodeViewsEnabled, ruflo.available, ruflo.loading,
    trackerName, hasOpenDocuments, capabilities, preset, requested,
  ])
}

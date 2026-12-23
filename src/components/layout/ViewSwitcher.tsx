import { useEffect, useMemo } from 'react'
import { useAppState } from '../../contexts/HashStateContext'
import { useFeatureFlag } from '../../contexts/SettingsContext'
import { Tooltip } from '../ui/Tooltip'
import { useActiveProject, useProjectCapabilities } from '../../hooks/useProject'
import { useRufloAvailable } from '../memory-browser/useRufloAvailable'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import {
  getVisibleViews,
  resolveBestView,
  type TopLevelView,
  viewSelectionState,
} from './viewSelection'
import { Button } from '../ui/Button'

export function ViewSwitcher() {
  const { state, setState } = useAppState()
  const project = useActiveProject()
  const capabilities = useProjectCapabilities()
  const openspecEnabled = useFeatureFlag('openspec')
  const enableGasCity = useModuleSettingsStore(s => s.enableGasCity)
  const enableGitCodeViews = useModuleSettingsStore(s => s.enableGitCodeViews)
  const preset = useModuleSettingsStore(s => s.preset)
  const ruflo = useRufloAvailable()
  const activeView = (state.view ?? 'all') as TopLevelView

  const views = useMemo(
    () => getVisibleViews({
      hasProject: Boolean(project),
      openspecEnabled,
      gasCityEnabled: enableGasCity,
      gitCodeViewsEnabled: enableGitCodeViews,
      rufloAvailable: ruflo.available,
      capabilities,
    }),
    [project, openspecEnabled, enableGasCity, enableGitCodeViews, ruflo.available, capabilities],
  )

  useEffect(() => {
    // Wait for Ruflo probe to settle before redirecting off Memory
    if (activeView === 'memory' && ruflo.loading) return
    const isVisible = views.some(v => v.id === activeView)
    if (!isVisible) {
      const next = resolveBestView(views, { capabilities, preset })
      if (next !== activeView) {
        setState({ view: next })
      }
    }
  }, [activeView, views, ruflo.loading, capabilities, preset, setState])

  return (
    <nav aria-label="Main views" className="min-w-0 overflow-x-auto">
      <div className="flex w-max items-center gap-1 rounded-lg bg-(--color-surface)/70 p-0.5">
        {views.map(v => (
          <Tooltip key={v.id} label={v.label} description={v.description}>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => setState(viewSelectionState(v.id))}
              className={[
                'h-auto whitespace-nowrap border-0 px-2.5 py-1',
                activeView === v.id
                  ? 'bg-(--color-surface-hi) text-(--color-fg)'
                  : 'text-(--color-fg-subtle) hover:text-(--color-fg-muted)',
              ].join(' ')}
            >
              {v.label}
            </Button>
          </Tooltip>
        ))}
      </div>
    </nav>
  )
}

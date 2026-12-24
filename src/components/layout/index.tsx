import { memo, useState, useCallback, useRef, useEffect, type ComponentType } from 'react'
import { load } from '@tauri-apps/plugin-store'
import { ProjectSwitcher } from './ProjectSwitcher'
import { ViewSwitcher } from './ViewSwitcher'
import { ConnectionFailed } from '../projects/ConnectionFailed'
import { WorkspaceRoot } from '../workspace/WorkspacePane'
import { useWorkspaceShortcuts } from '../../hooks/useWorkspaceShortcuts'
import { initWorkspacePersistence } from '../../stores/workspacePersist'
import { KpiBar } from '../filters/KpiBar'
import { usePersistedGroupBy } from '../../hooks/usePersistedGroupBy'
import { TaskListPanel } from '../task-list/TaskListPanel'
import { NotificationBell } from '../notifications/NotificationBell'
import { RigBadge } from '../gas-city/RigBadge'
import { GitnexusBadge } from '../gitnexus/GitnexusBadge'
import { RefreshButton } from './RefreshButton'
import { LiveModeToggle } from './LiveModeToggle'
import { onDemand } from '../onDemand'
import { useViews } from './useViews'
import { hasDocumentTab, useWorkspaceStore } from '../../stores/workspace'
import { HiddenTabNote } from './useTabMenu'
import { tabKey } from '../../lib/tabs'
import type { TopLevelView } from './viewSelection'
import { SettingsButton } from './SettingsButton'
import { HelpButton } from './HelpButton'
import { useSettings } from '../../contexts/SettingsContext'
import { useActiveProject, useHasBeads, useProjectCapabilities, useProjectStore } from '../../hooks/useProject'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { useThemeEffect } from '../../lib/theme'
import { Icon } from '../ui/Icon'

/** Views that fill the window. Their code is not in the first load. The others show the issue list next to the tabs. */
const PAGES: Partial<Record<TopLevelView, ComponentType>> = {
  'needs-you': onDemand(async () => (await import('../needs-you/NeedsYouView')).NeedsYouView),
  progress: onDemand(async () => (await import('../progress/ProgressView')).ProgressView),
  health: onDemand(async () => (await import('../health/HealthPanel')).HealthPanel),
  changes: onDemand(async () => (await import('../openspec/OpenSpecView')).OpenSpecView),
  activity: onDemand(async () => (await import('../activity-feed/ActivityFeed')).ActivityFeed),
  processes: onDemand(async () => (await import('../process-browser/ProcessBrowser')).ProcessBrowser),
  memory: onDemand(async () => (await import('../memory-browser/MemoryBrowser')).MemoryBrowser),
  gascity: onDemand(async () => (await import('../gas-city/GasCityView')).GasCityView),
  tracker: onDemand(async () => (await import('../trackers/TrackerView')).TrackerView),
}

const BeadsSetup = onDemand(async () => (await import('../setup/BeadsSetup')).BeadsSetup)
/** Views that need the issues of the project. */
const ISSUE_VIEWS: ReadonlySet<TopLevelView> = new Set<TopLevelView>(['all', 'focus', 'ready', 'health'])

export function AppLayout() {
  const [leftWidth, setLeftWidth] = useState(30)
  const [isLoaded, setIsLoaded] = useState(false)
  const [isNarrow, setIsNarrow] = useState(() => window.innerWidth < 800)
  const dragging = useRef(false)
  const { settings } = useSettings()
  useThemeEffect(settings.theme)

  // Task 9.2 — mount workspace shortcuts once at the layout root.
  useWorkspaceShortcuts()
  usePersistedGroupBy()

  useEffect(() => {
    // Task 8.1 — init workspace persistence on mount (loads from layout.json + seeds from hash).
    initWorkspacePersistence()
    load('layout.json')
      .then(store => store.get<number>('pane-left-width'))
      .then(val => { if (val != null) setLeftWidth(val) })
      .catch(() => { /* intentionally silent: default layout width is acceptable */ })
      .finally(() => setIsLoaded(true))
  }, [])

  useEffect(() => {
    const obs = new ResizeObserver(entries => {
      setIsNarrow(entries[0].contentRect.width < 800)
    })
    obs.observe(document.documentElement)
    return () => obs.disconnect()
  }, [])

  const saveWidth = useCallback(async (w: number) => {
    const store = await load('layout.json')
    await store.set('pane-left-width', w)
  }, [])

  const onMouseDown = useCallback(() => { dragging.current = true }, [])
  const onMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragging.current) return
    const pct = (e.clientX / e.currentTarget.clientWidth) * 100
    const clamped = Math.max(15, Math.min(60, pct))
    setLeftWidth(clamped)
    saveWidth(clamped)
  }, [saveWidth])
  const onMouseUp = useCallback(() => { dragging.current = false }, [])

  const hasBeads = useHasBeads()
  const project = useActiveProject()
  const hasDocuments = useWorkspaceStore(hasDocumentTab)
  const { activeView } = useViews()
  const needsSetup = !hasBeads && ISSUE_VIEWS.has(activeView) && !(activeView === 'all' && hasDocuments)
  const Page = PAGES[activeView]
  const failure = useProjectStore(s => s.failure)

  if (!isLoaded) return <div className="h-full bg-(--color-bg)" />

  return (
    <div
      className="flex h-full flex-col overflow-hidden bg-(--color-bg) text-(--color-fg)"
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
    >
        <TopBar />
        {!failure && <HiddenTabNote tab={tabKey('view', activeView)} />}
        {failure ? (
          <div className="flex-1 overflow-hidden">
            <ConnectionFailed failure={failure} />
          </div>
        ) : project && needsSetup ? (
          <div className="flex-1 overflow-hidden">
            <BeadsSetup key={project} project={project} view={activeView} />
          </div>
        ) : Page ? (
          <div className="flex-1 overflow-hidden">
            <Page />
          </div>
        ) : (
          <div className="flex flex-1 overflow-hidden">
            {!hasBeads ? null : isNarrow ? (
              <div className="w-12 flex-shrink-0 border-r border-(--color-border) bg-(--color-surface) flex flex-col items-center py-3">
                <span className="text-(--color-fg-muted) text-lg">≡</span>
              </div>
            ) : (
              <>
                <div
                  className="flex-shrink-0 overflow-hidden border-r border-(--color-border)"
                  style={{ width: `${leftWidth}%` }}
                >
                  <TaskListPanel />
                </div>
                <ResizableDivider onMouseDown={onMouseDown} />
              </>
            )}
            <div className="flex-1 overflow-hidden">
              <DetailPanel />
            </div>
          </div>
        )}
      </div>
  )
}

/** Its parts follow what they show, so another view does not render all of it. */
const TopBar = memo(function TopBar() {
  const enableGasCity = useModuleSettingsStore(s => s.enableGasCity)
  const enableGitCodeViews = useModuleSettingsStore(s => s.enableGitCodeViews)
  const capabilities = useProjectCapabilities()
  const hasBeads = useHasBeads()
  const showRigBadge = enableGasCity && (capabilities === null || capabilities.has_beads || capabilities.has_gas_city)
  const showGitnexusBadge = enableGitCodeViews && (capabilities === null || capabilities.has_beads || capabilities.has_gitnexus || capabilities.has_git)

  return (
    <div className="flex-shrink-0 border-b border-(--color-border)/80 bg-(--color-bg)">
      <div className="flex min-h-12 flex-wrap items-center gap-x-2 gap-y-1.5 px-4 py-2">
        {/* Brand + project */}
        <div className="flex min-w-0 items-center gap-3 flex-shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-full bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center flex-shrink-0">
              <Icon name="Grid2X2" size="sm" className="text-white" />
            </div>
            <span className="text-sm font-semibold text-(--color-fg) tracking-tight">BeadSpec</span>
          </div>
          <div className="w-px h-5 bg-(--color-surface-hi)" />
          <ProjectSwitcher />
          {showRigBadge && <RigBadge />}
        </div>

        {/* KpiBar — fills middle, and wraps before it would lie under its neighbours */}
        <div className="min-w-min flex-1">
          {hasBeads && <KpiBar />}
        </div>

        {/* Live mode + notifications + refresh + settings */}
        <div className="ml-auto flex flex-shrink-0 flex-wrap items-center gap-1 max-w-full">
          {showGitnexusBadge && <GitnexusBadge />}
          <LiveModeToggle />
          <div className="flex items-center">
            <NotificationBell />
            <RefreshButton />
            <HelpButton />
            <SettingsButton />
          </div>
        </div>
      </div>
      <div className="border-t border-(--color-border) px-4 py-1.5">
        <ViewSwitcher />
      </div>
    </div>
  )
})

const DetailPanel = memo(function DetailPanel() {
  return (
    <div className="h-full overflow-hidden">
      <WorkspaceRoot />
    </div>
  )
})

function ResizableDivider({ onMouseDown }: { onMouseDown: () => void }) {
  return (
    <div
      className="w-1 flex-shrink-0 bg-(--color-surface-hi)/50 hover:bg-(--color-accent)/60 cursor-col-resize transition-colors"
      onMouseDown={onMouseDown}
    />
  )
}

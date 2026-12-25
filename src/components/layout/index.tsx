import { memo, useState, useRef, useEffect, type ComponentType, type KeyboardEvent } from 'react'
import { getStore } from '../../lib/storeCache'
import { ProjectSwitcher } from './ProjectSwitcher'
import { ViewSwitcher } from './ViewSwitcher'
import { WorkspaceRoot } from '../workspace/WorkspacePane'
import { useWorkspaceShortcuts } from '../../hooks/useWorkspaceShortcuts'
import { useFocusShownPart } from './useFocusShownPart'
import { initWorkspacePersistence } from '../../stores/workspacePersist'
import { KpiBar } from '../filters/KpiBar'
import { usePersistedGroupBy } from '../../hooks/usePersistedGroupBy'
import { TaskListPanel } from '../task-list/TaskListPanel'
import { NotificationBell } from '../notifications/NotificationBell'
import { RigBadge } from '../gas-city/RigBadge'
import { GitnexusBadge } from '../gitnexus/GitnexusBadge'
import { OutdatedToolsIndicator } from './OutdatedToolsIndicator'
import { RefreshButton } from './RefreshButton'
import { LiveModeToggle } from './LiveModeToggle'
import { onDemand } from '../onDemand'
import { useViews } from './useViews'
import { activeTabId, areTabsAlone, hasDocumentTab, isMobileWidth, isNarrowWidth, useWorkspaceStore } from '../../stores/workspace'
import { MobileNavBar } from './MobileNavBar'
import { HiddenTabNote } from './useTabMenu'
import { tabKey } from '../../lib/tabs'
import type { TopLevelView } from './viewSelection'
import { SettingsButton } from './SettingsButton'
import { HelpButton } from './HelpButton'
import { useSettings } from '../../contexts/SettingsContext'
import { useActiveProject, useHasBeads, useProjectCapabilities, useProjectStore } from '../../hooks/useProject'
import { useProjectIntegrations } from '../../hooks/useProjectIntegrations'
import { useIsViewOnly } from '../../hooks/useProjectPermission'
import { VIEW_ONLY_EXPLANATION } from '../../lib/projectGovernance'
import { openSettingsPage } from '../settings/SettingsDialog'
import { useThemeEffect } from '../../lib/theme'
import { cn } from '../../lib/cn'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Logo } from '../ui/Logo'
import { Tooltip } from '../ui/Tooltip'

/** Views that fill the window. Their code is not in the first load. The others show the issue list next to the tabs. */
const PAGES: Partial<Record<TopLevelView, ComponentType>> = {
  'needs-you': onDemand(async () => (await import('../needs-you/NeedsYouView')).NeedsYouView),
  board: onDemand(async () => (await import('../board/BoardView')).BoardView),
  progress: onDemand(async () => (await import('../progress/ProgressView')).ProgressView),
  health: onDemand(async () => (await import('../health/HealthPanel')).HealthPanel),
  changes: onDemand(async () => (await import('../openspec/OpenSpecView')).OpenSpecView),
  activity: onDemand(async () => (await import('../activity-feed/ActivityFeed')).ActivityFeed),
  processes: onDemand(async () => (await import('../process-browser/ProcessBrowser')).ProcessBrowser),
  memory: onDemand(async () => (await import('../memory-browser/MemoryBrowser')).MemoryBrowser),
  gascity: onDemand(async () => (await import('../gas-city/GasCityView')).GasCityView),
  tracker: onDemand(async () => (await import('../trackers/TrackerView')).TrackerView),
  'past-sessions': onDemand(async () => (await import('../past-sessions/PastSessionsView')).PastSessionsView),
}

const BeadsSetup = onDemand(async () => (await import('../setup/BeadsSetup')).BeadsSetup)
const ConnectionFailed = onDemand(async () => (await import('../projects/ConnectionFailed')).ConnectionFailed)
/** Views that need the issues of the project. */
const ISSUE_VIEWS: ReadonlySet<TopLevelView> = new Set<TopLevelView>(['all', 'focus', 'ready', 'board', 'health'])

/** Share of the issue list, in percent. */
const LIST_WIDTH = { min: 15, max: 60, usual: 30, step: 5 }

export function AppLayout() {
  const [listWidth, setListWidth] = useState(LIST_WIDTH.usual)
  const [isLoaded, setIsLoaded] = useState(false)
  const { settings } = useSettings()
  useThemeEffect(settings.theme)

  // Task 9.2 — mount workspace shortcuts once at the layout root.
  useWorkspaceShortcuts()
  usePersistedGroupBy()

  useEffect(() => {
    // Task 8.1 — init workspace persistence on mount (loads from layout.json + seeds from hash).
    initWorkspacePersistence()
    getStore('layout.json')
      .then(store => store.get<number>('pane-left-width'))
      .then(val => { if (val != null) setListWidth(val) })
      .catch(() => { /* intentionally silent: default layout width is acceptable */ })
      .finally(() => setIsLoaded(true))
  }, [])

  useEffect(() => {
    const obs = new ResizeObserver(entries => {
      const width = entries[0].contentRect.width
      const store = useWorkspaceStore.getState()
      store.setNarrow(isNarrowWidth(width))
      if (width > 0) store.setMobile(isMobileWidth(width))
    })
    obs.observe(document.documentElement)
    return () => obs.disconnect()
  }, [])

  const hasBeads = useHasBeads()
  const isMobile = useWorkspaceStore(s => s.isMobile)
  const project = useActiveProject()
  const hasDocuments = useWorkspaceStore(hasDocumentTab)
  const { activeView } = useViews()
  const needsSetup = !hasBeads && ISSUE_VIEWS.has(activeView) && !(activeView === 'all' && hasDocuments)
  const Page = PAGES[activeView]
  const failure = useProjectStore(s => s.failure)

  if (!isLoaded) return <div className="h-full bg-(--color-bg)" />

  return (
    <div className="flex h-full flex-col overflow-hidden bg-(--color-bg) text-(--color-fg)">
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
          <WorkArea hasList={hasBeads} listWidth={listWidth} onResize={setListWidth} />
        )}
        {isMobile && <MobileNavBar />}
      </div>
  )
}

/** Its parts follow what they show, so another view does not render all of it. */
const TopBar = memo(function TopBar() {
  const project = useActiveProject()
  const { gascity: enableGasCity, gitnexus: enableGitnexus } = useProjectIntegrations(project)
  const isViewOnly = useIsViewOnly(project)
  const capabilities = useProjectCapabilities()
  const hasBeads = useHasBeads()
  const isNarrow = useWorkspaceStore(s => s.isNarrow)
  const isMobile = useWorkspaceStore(s => s.isMobile)
  const showRigBadge = !isMobile && enableGasCity && (capabilities === null || capabilities.has_beads || capabilities.has_gas_city)
  const showGitnexusBadge = !isMobile && enableGitnexus && (capabilities === null || capabilities.has_beads || capabilities.has_gitnexus || capabilities.has_git)

  return (
    <div className="flex-shrink-0 border-b border-(--color-border)/80 bg-(--color-bg)">
      <div className={cn('flex min-h-12 items-center gap-x-2 gap-y-1.5 py-2', isMobile ? 'flex-nowrap px-3' : 'flex-wrap px-4')}>
        {/* Brand + project */}
        <div className="flex min-w-0 items-center gap-2.5 flex-shrink-0">
          <div className="flex items-center gap-2">
            <Logo className="size-6" />
            {!isMobile && <span className="text-sm font-semibold text-(--color-fg) tracking-tight">BeadSpec+</span>}
          </div>
          {!isMobile && <div className="w-px h-5 bg-(--color-surface-hi)" />}
          <ProjectSwitcher />
          {isViewOnly && (
            <Tooltip label="View only" description={VIEW_ONLY_EXPLANATION}>
              <Button
                variant="secondary"
                size="xs"
                data-testid="project-permission-pill"
                aria-label="Project permission: View only"
                leadingIcon={<Icon name="Eye" size="sm" />}
                onClick={() => openSettingsPage('view', 'Project permission')}
                className="text-(--color-fg-muted)"
              >
                View only
              </Button>
            </Tooltip>
          )}
          {showRigBadge && <RigBadge />}
        </div>

        {/* KpiBar — fills middle, and collapses on narrow viewports so the header stays single-row */}
        {!isNarrow && (
          <div className="min-w-min flex-1">
            {hasBeads && <KpiBar />}
          </div>
        )}

        {/* Live mode + notifications + refresh + settings */}
        <div className="ml-auto flex flex-shrink-0 flex-wrap items-center gap-1 max-w-full">
          {!isMobile && <OutdatedToolsIndicator />}
          {showGitnexusBadge && <GitnexusBadge />}
          {!isMobile && <LiveModeToggle />}
          <div className="flex items-center">
            <NotificationBell />
            {!isMobile && <RefreshButton />}
            {!isMobile && <HelpButton />}
            <SettingsButton />
          </div>
        </div>
      </div>
      {!isMobile && (
        <div className="border-t border-(--color-border) px-4 py-1.5">
          <ViewSwitcher />
        </div>
      )}
    </div>
  )
})

/** How long the second click of a double click can take, as on Windows. */
const DOUBLE_CLICK_MS = 500

/**
 * The issue list next to the open tabs. A narrow window shows one of them at a time. The other one keeps
 * its place and size, and with it the scroll position and texts that are not saved.
 */
function WorkArea({ hasList, listWidth, onResize }: { hasList: boolean; listWidth: number; onResize: (width: number) => void }) {
  const isNarrow = useWorkspaceStore(state => state.isNarrow) && hasList
  const tabsAlone = useWorkspaceStore(areTabsAlone) && hasList
  const listAlone = isNarrow && !tabsAlone
  const { listRef, tabsRef, rememberFocus } = useFocusShownPart(isNarrow, tabsAlone)
  const [firstClick, setFirstClick] = useState<{ id: string; x: number; y: number } | null>(null)

  useEffect(() => {
    if (!firstClick) return
    const timer = setTimeout(() => setFirstClick(null), DOUBLE_CLICK_MS)
    return () => clearTimeout(timer)
  }, [firstClick])

  return (
    <div className="relative flex flex-1 overflow-hidden">
      {hasList && (
        <div
          ref={listRef}
          inert={tabsAlone}
          onFocus={event => {
            rememberFocus(event)
            if (!isNarrow) useWorkspaceStore.getState().showList()
          }}
          onPointerUp={event => {
            if (!isNarrow || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return
            const row = event.target instanceof Element && event.target.closest<HTMLElement>('[data-issue-row]')
            if (row && row.dataset.issueRow) setFirstClick({ id: row.dataset.issueRow, x: event.clientX, y: event.clientY })
          }}
          className={cn('overflow-hidden', isNarrow ? 'absolute inset-0' : 'flex-shrink-0 border-r border-(--color-border)', tabsAlone && 'out-of-sight')}
          style={isNarrow ? undefined : { width: `${listWidth}%` }}
        >
          <TaskListPanel />
        </div>
      )}
      {hasList && !isNarrow && <ListDivider width={listWidth} onResize={onResize} />}
      <section
        ref={tabsRef}
        aria-label="Open tabs"
        inert={listAlone}
        className={cn('flex flex-col overflow-hidden outline-none', isNarrow ? 'absolute inset-0' : 'flex-1', listAlone && 'out-of-sight')}
      >
        {tabsAlone && (
          <div className="flex-shrink-0 border-b border-(--color-border) px-2 py-1">
            <Button variant="ghost" size="xs" leadingIcon={<Icon name="ArrowLeft" size="sm" />} onClick={() => useWorkspaceStore.getState().showList()}>
              Back to the list
            </Button>
          </div>
        )}
        <div className="min-h-0 flex-1"><DetailPanel /></div>
      </section>
      {/* Only the spot of the first click still belongs to the row. Other controls work immediately. */}
      {firstClick && tabsAlone && (
        <div
          aria-hidden
          className="fixed z-20 size-3 -translate-1/2"
          style={{ left: firstClick.x, top: firstClick.y }}
          onPointerDown={event => {
            event.preventDefault()
            const workspace = useWorkspaceStore.getState()
            if (activeTabId(workspace) === firstClick.id) workspace.promoteToPinned(firstClick.id)
          }}
        />
      )}
    </div>
  )
}

const DetailPanel = memo(function DetailPanel() {
  return (
    <div className="h-full overflow-hidden">
      <WorkspaceRoot />
    </div>
  )
})

function saveListWidth(width: number) {
  getStore('layout.json')
    .then(async store => {
      await store.set('pane-left-width', width)
      await store.save()
    })
    .catch(() => { /* The width is only a convenience. The next start uses the last one that was saved. */ })
}

/** Moves with the pointer, and with the arrow keys, Home and End. */
function ListDivider({ width, onResize }: { width: number; onResize: (width: number) => void }) {
  const isDragging = useRef(false)
  const { min, max, step } = LIST_WIDTH
  const clamp = (value: number) => Math.max(min, Math.min(max, value))

  function onKeyDown(event: KeyboardEvent) {
    const next = { ArrowLeft: width - step, ArrowRight: width + step, Home: min, End: max }[event.key]
    if (next === undefined) return
    event.preventDefault()
    onResize(clamp(next))
    saveListWidth(clamp(next))
  }

  return (
    // A separator that can be moved is a control. The rules only know the kind that divides texts.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Width of the issue list"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(width)}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      className="w-1 flex-shrink-0 cursor-col-resize touch-none bg-(--color-surface-hi)/50 transition-colors hover:bg-(--color-accent)/60 focus-visible:bg-(--color-accent)"
      onKeyDown={onKeyDown}
      onPointerDown={event => {
        if (event.button !== 0) return
        isDragging.current = true
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={event => {
        if (!isDragging.current) return
        const area = event.currentTarget.parentElement!.getBoundingClientRect()
        onResize(clamp(((event.clientX - area.left) / area.width) * 100))
      }}
      onLostPointerCapture={() => {
        isDragging.current = false
        saveListWidth(width)
      }}
    />
  )
}

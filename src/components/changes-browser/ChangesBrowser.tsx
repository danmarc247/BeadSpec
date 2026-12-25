import { useMemo, useRef, useState } from 'react'
import { useIsFetching, useQuery } from '@tanstack/react-query'
import { useVirtualizer } from '@tanstack/react-virtual'
import { listChangeSummaries } from '../../ipc'
import { useActiveProject } from '../../hooks/useProject'
import { useTasksValue } from '../../hooks/useTasks'
import { useWorkCosts } from '../../hooks/useWorkCosts'
import { useMarkAllSeen, useUnseenPlans } from '../../hooks/useUnseen'
import { useViewFilters, type ViewFiltersHandle } from '../../hooks/useViewFilters'
import type { ChangeInfo, ChangeSummary } from '../../bindings'
import { errorMessage } from '../../lib/errorMessage'
import { isSshProject, isWslProject } from '../../lib/projectPath'
import { withSearch } from '../../lib/view-filters'
import { ChangeCard } from './ChangeCard'
import { activeChangeFilters, archivedChangeFilters } from './changeFilters'
import { NoMatches } from '../filters/NoMatches'
import { ViewFilterBar } from '../filters/ViewFilterBar'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { Toolbar } from '../ui/Toolbar'
import { ViewHeader } from '../ui/ViewHeader'

type ChangesTab = 'active' | 'archived'

const NO_CHANGES: ChangeSummary[] = []

/** The search counts for both tabs, so that their numbers show where the matches are. */
function sharingSearch(view: ViewFiltersHandle<ChangeSummary>, other: ViewFiltersHandle<ChangeSummary>): ViewFiltersHandle<ChangeSummary> {
  return {
    ...view,
    update: change => {
      view.update(change)
      const { search } = change(view.state)
      if (search !== other.state.search) other.update(state => withSearch(state, search))
    },
    clear: () => {
      other.update(state => withSearch(state, ''))
      view.clear()
    },
  }
}

/** On its own, so that a refresh in the background does not render the whole list again. */
function RefreshState({ project, refetch }: { project: string; refetch: () => void }) {
  const isFetching = useIsFetching({ queryKey: ['openspec-change-summaries', project] }) > 0
  if (isSshProject(project) || isWslProject(project)) {
    return <Button size="xs" variant="secondary" disabled={isFetching} onClick={refetch}>Refresh changes</Button>
  }
  return isFetching && (
    <span className="block h-4 w-4 rounded-full border-2 border-(--color-accent) border-t-transparent motion-safe:animate-spin" />
  )
}

export function ChangesBrowser() {
  const project = useActiveProject()
  const allTasks = useTasksValue(tasks => tasks)
  const workCosts = useWorkCosts(project, allTasks)
  const unseen = useUnseenPlans()
  const markAllSeen = useMarkAllSeen()
  const [tab, setTab] = useState<ChangesTab>('active')
  const scrollRef = useRef<HTMLDivElement>(null)

  const {
    data,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['openspec-change-summaries', project],
    queryFn: () => listChangeSummaries(project!),
    enabled: !!project,
    staleTime: 30_000,
    retry: false,
  })

  const allSummaries = useMemo(() => data?.changes ?? NO_CHANGES, [data?.changes])
  const beadsError = data?.beads_error ?? null

  const changesBySlug = useMemo(() => {
    const map = new Map<string, ChangeInfo>()
    for (const s of allSummaries) map.set(s.info.slug, s.info)
    return map
  }, [allSummaries])

  const { activeAll, archivedAll } = useMemo(() => {
    const activeAll: ChangeSummary[] = []
    const archivedAll: ChangeSummary[] = []
    for (const s of allSummaries) {
      if (s.info.is_archived) archivedAll.push(s)
      else activeAll.push(s)
    }
    return { activeAll, archivedAll }
  }, [allSummaries])

  const changedCount = useMemo(() => allSummaries.filter(({ info }) => unseen.has(info.slug)).length, [allSummaries, unseen])

  // Filter BEFORE virtualizing
  const active = useViewFilters('openspec-changes', activeChangeFilters, activeAll)
  const archived = useViewFilters('openspec-archive', archivedChangeFilters, archivedAll)
  const view = tab === 'active' ? sharingSearch(active, archived) : sharingSearch(archived, active)
  const visibleItems = view.rows

  const virtualizer = useVirtualizer({
    count: visibleItems.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 136,
    overscan: 6,
    initialRect: { width: 800, height: 600 },
  })

  if (!project) {
    return (
      <div className="flex h-full flex-col">
        <ViewHeader title="OpenSpec Changes" />
        <EmptyState
          icon={<Icon name="FileText" size="lg" />}
          title="No project connected"
          description="Connect a project to see its OpenSpec changes"
        />
      </div>
    )
  }

  if (isLoading && allSummaries.length === 0) {
    return (
      <div className="flex h-full items-center justify-center">
        <span className="block h-6 w-6 rounded-full border-2 border-(--color-accent) border-t-transparent motion-safe:animate-spin" />
      </div>
    )
  }

  const loadError = error ? errorMessage(error, 'Could not load changes.') : null

  if (loadError && allSummaries.length === 0) {
    return (
      <div className="px-(--space-page-x) py-(--space-page-y)">
        <ErrorState
          title="Could not load OpenSpec changes"
          description={loadError}
          action={<Button size="xs" variant="secondary" onClick={() => void refetch()}>Retry</Button>}
        />
      </div>
    )
  }

  if (allSummaries.length === 0) {
    return (
      <div className="flex h-full flex-col">
        <ViewHeader title="OpenSpec Changes" />
        <EmptyState
          icon={<Icon name="FileText" size="lg" />}
          title="No OpenSpec changes found"
          description="Run openspec new change to create one"
          action={(isSshProject(project) || isWslProject(project)) ? (
            <Button size="xs" variant="secondary" onClick={() => void refetch()}>
              Refresh changes
            </Button>
          ) : undefined}
        />
      </div>
    )
  }

  const summary = `${activeAll.length} active ${activeAll.length === 1 ? 'change' : 'changes'}${archivedAll.length > 0 ? ` · ${archivedAll.length} archived` : ''}`

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <ViewHeader
        title="OpenSpec Changes"
        description={summary}
        actions={<RefreshState project={project} refetch={() => void refetch()} />}
      />

      {loadError && (
        <p role="alert" className="border-b border-(--color-border) px-(--space-page-x) py-2 text-xs text-(--color-danger-fg) break-words">
          {loadError}
        </p>
      )}

      {beadsError && (
        <div role="alert" className="flex items-center justify-between gap-2 border-b border-(--color-warning)/40 bg-(--color-warning-subtle) px-(--space-page-x) py-2 text-xs text-(--color-warning-fg)">
          <span className="truncate">Beads status unavailable: {beadsError}</span>
          <Button size="xs" variant="ghost" onClick={() => void refetch()}>Retry</Button>
        </div>
      )}

      <Toolbar
        label="Change views"
        end={changedCount > 0 ? (
          <p className="flex flex-wrap items-center gap-x-2 text-xs text-(--color-fg-muted)">
            <span role="status">{changedCount} changed since you last looked</span>
            <Button variant="link" size="xs" className="h-auto p-0" onClick={() => void markAllSeen()}>Mark all as seen</Button>
          </p>
        ) : undefined}
      >
        <div role="tablist" aria-label="Change state" className="flex items-center rounded-lg border border-(--color-border) bg-(--color-surface-hi)/40 p-0.5">
          <Button
            role="tab"
            aria-selected={tab === 'active'}
            variant="ghost"
            size="xs"
            onClick={() => setTab('active')}
            className={[
              'h-auto rounded-md border-0 px-3 py-1',
              tab === 'active'
                ? 'bg-(--color-surface) text-(--color-fg)'
                : 'text-(--color-fg-subtle) hover:text-(--color-fg-muted)',
            ].join(' ')}
          >
            Active ({active.rows.length})
          </Button>
          <Button
            role="tab"
            aria-selected={tab === 'archived'}
            variant="ghost"
            size="xs"
            onClick={() => setTab('archived')}
            className={[
              'h-auto rounded-md border-0 px-3 py-1',
              tab === 'archived'
                ? 'bg-(--color-surface) text-(--color-fg)'
                : 'text-(--color-fg-subtle) hover:text-(--color-fg-muted)',
            ].join(' ')}
          >
            Archived ({archived.rows.length})
          </Button>
        </div>
      </Toolbar>
      <ViewFilterBar view={view} className="px-(--space-page-x) py-2" />

      {/* Virtualized scrollable content */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-(--space-page-x) py-(--space-page-y)">
        {visibleItems.length === 0 ? (
          view.total > 0 ? <NoMatches view={view} /> : (
            <EmptyState
              icon={<Icon name="FileText" size="lg" />}
              title={tab === 'archived' ? 'No archived changes' : 'No active changes'}
              description={tab === 'archived' ? 'Finished changes appear here after they are archived.' : 'All changes of this project are archived.'}
            />
          )
        ) : (
          <div
            style={{
              height: `${virtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {virtualizer.getVirtualItems().map(virtualRow => {
              const summary = visibleItems[virtualRow.index]
              return (
                <div
                  key={summary.info.name}
                  data-index={virtualRow.index}
                  ref={virtualizer.measureElement}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                  className="pb-2"
                >
                  <ChangeCard
                    summary={summary}
                    isReadOnly={tab === 'archived'}
                    changesBySlug={changesBySlug}
                    cost={workCosts.byChange.get(summary.info.slug)}
                    news={unseen.get(summary.info.slug)}
                  />
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

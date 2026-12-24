import { useEffect, useMemo, useRef, useState } from 'react'
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query'
import { useVirtualizer } from '@tanstack/react-virtual'
import { listen } from '@tauri-apps/api/event'
import { listChangeSummaries } from '../../ipc'
import { useActiveProject } from '../../hooks/useProject'
import { useMarkAllSeen, useUnseenPlans } from '../../hooks/useUnseen'
import { useViewFilters, type ViewFiltersHandle } from '../../hooks/useViewFilters'
import type { ChangeInfo, ChangeSummary } from '../../bindings'
import { isSshProject, isWslProject } from '../../lib/projectPath'
import { withSearch } from '../../lib/view-filters'
import { ChangeCard } from './ChangeCard'
import { activeChangeFilters, archivedChangeFilters } from './changeFilters'
import { NoMatches } from '../filters/NoMatches'
import { ViewFilterBar } from '../filters/ViewFilterBar'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { Icon } from '../ui/Icon'

interface ChangesListChangedPayload {
  project: string
}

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
    <span className="w-4 h-4 rounded-full border-2 border-(--color-accent) border-t-transparent motion-safe:animate-spin block" />
  )
}

// ── ChangesBrowser ────────────────────────────────────────────────────────────

export function ChangesBrowser() {
  const project = useActiveProject()
  const queryClient = useQueryClient()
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

  // Listen for filesystem events from OpenSpecWatcher
  useEffect(() => {
    if (!project) return
    let active = true
    let unlisten: (() => void) | undefined
    void listen<ChangesListChangedPayload>('changes_list_changed', event => {
      if (event.payload.project === project) {
        void queryClient.invalidateQueries({ queryKey: ['openspec-change-summaries', project] })
      }
    }).then(fn => {
      if (active) unlisten = fn
      else fn()
    })
    return () => {
      active = false
      unlisten?.()
    }
  }, [project, queryClient])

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
      <div className="h-full flex items-center justify-center px-6">
        <div className="text-center">
          <div className="w-10 h-10 rounded-full bg-(--color-surface-hi) flex items-center justify-center mx-auto mb-3">
            <Icon name="FileText" size="lg" className="text-(--color-fg-subtle)" />
          </div>
          <p className="text-sm font-medium text-(--color-fg-muted)">No project connected</p>
          <p className="text-xs text-(--color-fg-subtle) mt-1">Connect a project to see its OpenSpec changes</p>
        </div>
      </div>
    )
  }

  if (isLoading && allSummaries.length === 0) {
    return (
      <div className="h-full flex items-center justify-center">
        <span className="w-6 h-6 rounded-full border-2 border-(--color-accent) border-t-transparent motion-safe:animate-spin block" />
      </div>
    )
  }

  const loadError = error ? String(error) : null

  if (loadError && allSummaries.length === 0) {
    return (
      <div className="p-6 space-y-3">
        <p role="alert" className="text-sm text-(--color-fg-muted) break-words">{loadError}</p>
        <Button size="xs" variant="secondary" onClick={() => void refetch()}>Retry</Button>
      </div>
    )
  }

  if (allSummaries.length === 0) {
    return (
      <div className="h-full flex items-center justify-center px-6">
        <div className="text-center">
          <div className="w-10 h-10 rounded-full bg-(--color-surface-hi) flex items-center justify-center mx-auto mb-3">
            <Icon name="FileText" size="lg" className="text-(--color-fg-subtle)" />
          </div>
          <p className="text-sm font-medium text-(--color-fg-muted)">No OpenSpec changes found</p>
          <p className="text-xs text-(--color-fg-subtle) mt-1">
            Run <code className="font-mono bg-(--color-surface-hi) px-1 rounded">openspec new change</code> to create one
          </p>
          {(isSshProject(project) || isWslProject(project)) && (
            <Button size="xs" variant="secondary" className="mt-3" onClick={() => void refetch()}>
              Refresh changes
            </Button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-(--color-border) flex-shrink-0">
        <div>
          <h2 className="text-base font-semibold text-(--color-fg)">OpenSpec Changes</h2>
          <p className="text-xs text-(--color-fg-subtle) mt-0.5">
            {activeAll.length} active {activeAll.length === 1 ? 'change' : 'changes'}
            {archivedAll.length > 0 && ` · ${archivedAll.length} archived`}
          </p>
          {changedCount > 0 && (
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-(--color-fg-muted)">
              <span role="status">{changedCount} changed since you last looked</span>
              <Button variant="link" size="xs" className="h-auto p-0" onClick={() => void markAllSeen()}>Mark all as seen</Button>
            </p>
          )}
        </div>
        <RefreshState project={project} refetch={() => void refetch()} />
      </div>

      {loadError && (
        <p role="alert" className="px-5 py-2 text-xs text-(--color-danger-fg) break-words border-b border-(--color-border)">
          {loadError}
        </p>
      )}

      {beadsError && (
        <div role="alert" className="flex items-center justify-between gap-2 px-5 py-2 text-xs bg-(--color-warning-subtle) text-(--color-warning-fg) border-b border-(--color-warning)/40">
          <span className="truncate">Beads status unavailable: {beadsError}</span>
          <Button size="xs" variant="ghost" onClick={() => void refetch()}>Retry</Button>
        </div>
      )}

      <div className="flex shrink-0 px-5 pt-2.5">
        <div role="tablist" aria-label="Change state" className="flex items-center rounded-lg bg-(--color-surface-hi)/40 p-0.5 border border-(--color-border)">
          <Button
            role="tab"
            aria-selected={tab === 'active'}
            variant="ghost"
            size="xs"
            onClick={() => setTab('active')}
            className={[
              'h-auto px-2.5 py-1 border-0 rounded-md',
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
              'h-auto px-2.5 py-1 border-0 rounded-md',
              tab === 'archived'
                ? 'bg-(--color-surface) text-(--color-fg)'
                : 'text-(--color-fg-subtle) hover:text-(--color-fg-muted)',
            ].join(' ')}
          >
            Archived ({archived.rows.length})
          </Button>
        </div>
      </div>
      <ViewFilterBar view={view} />

      {/* Virtualized scrollable content */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-4">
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

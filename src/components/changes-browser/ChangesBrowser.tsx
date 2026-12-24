import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query'
import { useVirtualizer } from '@tanstack/react-virtual'
import { listen } from '@tauri-apps/api/event'
import { listChangeSummaries } from '../../ipc'
import { useActiveProject } from '../../hooks/useProject'
import { useMarkAllSeen, useUnseenPlans } from '../../hooks/useUnseen'
import { fuzzyMatch } from '../../lib/fuzzyMatch'
import type { ChangeInfo, ChangeSummary } from '../../bindings'
import { isSshProject, isWslProject } from '../../lib/projectPath'
import { ChangeCard, deriveChangeStatus, type ChangeStatus } from './ChangeCard'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { Popover } from '../ui/Popover'

interface ChangesListChangedPayload {
  project: string
}

type ChangesTab = 'active' | 'archived'

const ACTIVE_STATUS_OPTIONS: Array<{ value: ChangeStatus; label: string }> = [
  { value: 'draft',       label: 'Draft' },
  { value: 'not_started', label: 'Not started' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'complete',    label: 'Complete' },
]

/** Pure filter helper: filters ALL change summaries before virtualization. */
export function filterChangeSummaries(
  summaries: ChangeSummary[],
  query: string,
  statusFilter: ChangeStatus[],
): ChangeSummary[] {
  const trimmed = query.trim()
  return summaries.filter(summary => {
    if (statusFilter.length > 0 && !statusFilter.includes(deriveChangeStatus(summary))) {
      return false
    }
    if (trimmed) {
      const { name, specs } = summary.info
      if (!fuzzyMatch(name, trimmed) && !(specs ?? []).some(s => fuzzyMatch(s, trimmed))) {
        return false
      }
    }
    return true
  })
}

// ── Status filter pill ────────────────────────────────────────────────────────

function StatusFilterPill({
  active,
  onToggle,
  counts,
}: {
  active: ChangeStatus[]
  onToggle: (v: ChangeStatus) => void
  counts: Record<ChangeStatus, number>
}) {
  const [open, setOpen] = useState(false)

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={[
            'h-auto gap-1.5 px-2.5 py-1.5',
            active.length > 0
              ? 'border-(--color-accent-border) text-(--color-accent-text) bg-(--color-accent-subtle)'
              : 'border-(--color-border-strong)/50 text-(--color-fg-muted) hover:border-(--color-fg-subtle) hover:text-(--color-fg) bg-(--color-surface-hi)/20',
          ].join(' ')}
        >
          <span>Status</span>
          {active.length > 0 && (
            <span className="bg-(--color-accent) text-(--color-accent-fg) rounded-full px-1.5 text-2xs font-semibold leading-4">
              {active.length}
            </span>
          )}
          <Icon name="ChevronDown" size="sm" className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        </Button>
      </Popover.Trigger>

      <Popover.Content align="start" className="flex min-w-40 flex-col py-1.5 bg-(--color-bg)">
        {ACTIVE_STATUS_OPTIONS.map(opt => {
          const isActive = active.includes(opt.value)
          const count = counts[opt.value] ?? 0
          return (
            <Button
              key={opt.value}
              variant="ghost"
              size="sm"
              onClick={() => onToggle(opt.value)}
              className={[
                'h-auto w-full justify-between gap-2 rounded-none border-0 px-3 py-1.5',
                isActive ? 'text-(--color-accent-text) hover:bg-(--color-accent-subtle)' : 'text-(--color-fg-muted) hover:bg-(--color-surface-hi)/40',
              ].join(' ')}
            >
              <div className="flex items-center gap-2">
                <span className={`w-3 h-3 rounded border flex items-center justify-center flex-shrink-0 ${isActive ? 'bg-(--color-accent) border-(--color-accent)' : 'border-(--color-border-strong)'}`}>
                  {isActive && (
                    <Icon name="Check" size="sm" className="text-(--color-accent-fg)" />
                  )}
                </span>
                <span>{opt.label}</span>
              </div>
              <span className="text-(--color-fg-subtle) font-mono">{count}</span>
            </Button>
          )
        })}
      </Popover.Content>
    </Popover.Root>
  )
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
  const [searchQuery, setSearchQuery] = useState('')
  const deferredSearch = useDeferredValue(searchQuery)
  const [statusFilter, setStatusFilter] = useState<ChangeStatus[]>([])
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

  const allSummaries = useMemo(() => data?.changes ?? [], [data?.changes])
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

  const statusCounts = useMemo(() => {
    const counts: Record<ChangeStatus, number> = {
      draft: 0,
      not_started: 0,
      in_progress: 0,
      complete: 0,
      archived: archivedAll.length,
    }
    for (const s of activeAll) {
      counts[deriveChangeStatus(s)] += 1
    }
    return counts
  }, [activeAll, archivedAll.length])

  const changedCount = useMemo(() => allSummaries.filter(({ info }) => unseen.has(info.slug)).length, [allSummaries, unseen])

  // Filter BEFORE virtualizing
  const filteredActive = useMemo(
    () => filterChangeSummaries(activeAll, deferredSearch, statusFilter),
    [activeAll, deferredSearch, statusFilter],
  )
  const filteredArchived = useMemo(
    () => filterChangeSummaries(archivedAll, deferredSearch, []),
    [archivedAll, deferredSearch],
  )

  const visibleItems = tab === 'active' ? filteredActive : filteredArchived
  const tabTotal = tab === 'active' ? activeAll.length : archivedAll.length

  const virtualizer = useVirtualizer({
    count: visibleItems.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 136,
    overscan: 6,
    initialRect: { width: 800, height: 600 },
  })

  const toggleStatus = (v: ChangeStatus) => {
    setStatusFilter(prev => prev.includes(v) ? prev.filter(s => s !== v) : [...prev, v])
  }

  const clearFilters = () => {
    setSearchQuery('')
    setStatusFilter([])
  }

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

  const hasActiveFilter = Boolean(searchQuery.trim()) || (tab === 'active' && statusFilter.length > 0)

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

      {/* Tabs + Filter row */}
      <div className="flex flex-wrap items-center gap-2 px-5 py-2.5 border-b border-(--color-border) flex-shrink-0">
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
            Active ({filteredActive.length})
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
            Archived ({filteredArchived.length})
          </Button>
        </div>

        <div className="flex flex-1 min-w-44 items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-(--color-surface-hi)/40 border border-(--color-border-control) focus-within:border-(--color-accent-text) transition-colors">
          <Icon name="Search" size="sm" className="text-(--color-fg-subtle) flex-shrink-0" />
          <input
            aria-label="Search changes"
            placeholder="Search changes…"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="bg-transparent text-xs text-(--color-fg) placeholder:text-(--color-fg-subtle) outline-none flex-1 min-w-0"
          />
          {searchQuery && (
            <IconButton label="Clear search" onClick={() => setSearchQuery('')} className="text-(--color-fg-subtle) hover:text-(--color-fg-muted) transition-colors">
              <Icon name="X" size="sm" />
            </IconButton>
          )}
        </div>

        {tab === 'active' && (
          <StatusFilterPill active={statusFilter} onToggle={toggleStatus} counts={statusCounts} />
        )}

        {hasActiveFilter && (
          <>
            <span className="text-xs text-(--color-fg-subtle) tabular-nums">
              {visibleItems.length} of {tabTotal}
            </span>
            <Button
              variant="ghost"
              size="xs"
              onClick={clearFilters}
              className="h-auto border-0 text-(--color-fg-subtle) hover:text-(--color-fg-muted)"
            >
              <Icon name="X" size="sm" />
              Clear
            </Button>
          </>
        )}
      </div>

      {/* Virtualized scrollable content */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-4">
        {visibleItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 gap-2">
            <p className="text-sm text-(--color-fg-subtle)">
              {hasActiveFilter
                ? 'No changes match your filters'
                : tab === 'archived'
                  ? 'No archived changes'
                  : 'No active changes'}
            </p>
            {hasActiveFilter && (
              <Button size="xs" variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
          </div>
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

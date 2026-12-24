import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSetAppState } from '../../contexts/HashStateContext'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useProgress } from '../../hooks/useProgress'
import { useFeatureFlag } from '../../contexts/SettingsContext'
import { useActiveProject, useHasBeads } from '../../hooks/useProject'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'
import { ActiveWorkSpotlight } from './ActiveWorkSpotlight'
import { Attention } from './Attention'
import { PieceList } from './PieceList'
import { ProgressDetails } from './ProgressDetails'
import { ProgressFilters } from './ProgressFilters'
import { ReportButton } from './ReportButton'
import { TrackerWidget } from '../trackers/TrackerWidget'
import { SinceVisitLine } from './SinceVisitLine'
import { TrendChart } from './TrendChart'
import { Waterline } from './Waterline'
import {
  collectAreas,
  DEFAULT_PROGRESS_FILTERS,
  filterPieces,
  hasActiveFilters,
  sortPieces,
  type ProgressFilterState,
  type ProgressStateFilter,
} from '../../lib/progress/filterPieces'
import { formatReportDate } from '../../lib/progress/report'
import { computeForecast } from '../../lib/progress/forecast'
import {
  computeOverviewSummary,
  computePieceFigures,
  type PieceFigures,
} from '../../lib/progress/measures'
import { closedHeading, PERIODS, progressWindow, readPeriod } from '../../lib/progress/time'
import { plural } from '../../lib/progress/words'

function filterStorageKey(projectPath: string): string {
  return `beadspec:progress-filters:${projectPath}`
}

const VALID_STATE_FILTERS: ReadonlySet<string> = new Set<ProgressStateFilter>([
  'stuck',
  'active',
  'notstarted',
  'closing',
  'writing',
])

function isValidStateFilter(value: unknown): value is ProgressStateFilter {
  return typeof value === 'string' && VALID_STATE_FILTERS.has(value)
}

function readSavedFilters(projectPath: string | null): ProgressFilterState {
  if (!projectPath || typeof window === 'undefined') return DEFAULT_PROGRESS_FILTERS
  try {
    const raw = window.localStorage.getItem(filterStorageKey(projectPath))
    if (!raw) return DEFAULT_PROGRESS_FILTERS
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return DEFAULT_PROGRESS_FILTERS
    const rec = parsed as Partial<ProgressFilterState>
    const sort =
      rec.sort === 'size' ||
      rec.sort === 'active_first' ||
      rec.sort === 'least_complete' ||
      rec.sort === 'most_stuck' ||
      rec.sort === 'name'
        ? rec.sort
        : 'size'
    return {
      period: readPeriod(rec.period),
      search: typeof rec.search === 'string' ? rec.search : '',
      states: Array.isArray(rec.states) ? rec.states.filter(isValidStateFilter) : [],
      areas: Array.isArray(rec.areas)
        ? rec.areas.filter((a): a is string => typeof a === 'string' && a.length > 0)
        : [],
      sort,
    }
  } catch {
    return DEFAULT_PROGRESS_FILTERS
  }
}

function formatTimeHHMM(date: Date): string {
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}

function formatClosedDate(iso: string | null): string {
  if (!iso) return ''
  const parsed = Date.parse(`${iso}T12:00:00Z`)
  if (Number.isNaN(parsed)) return iso
  return new Date(parsed).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

export function ProgressView() {
  const projectPath = useActiveProject()
  const setState = useSetAppState()
  const { openTask, openEpic, openDoc } = useOpenTask()
  const hasBeads = useHasBeads()
  const openspecEnabled = useFeatureFlag('openspec')
  const { data: overview, isLoading, isFetching, error, lastGoodAt, now, refetch } =
    useProgress(projectPath)

  const [filters, setFilters] = useState<ProgressFilterState>(() => readSavedFilters(projectPath))
  const listHeadingRef = useRef<HTMLHeadingElement | null>(null)

  useEffect(() => {
    setFilters(readSavedFilters(projectPath))
  }, [projectPath])

  const updateFilters = useCallback(
    (next: ProgressFilterState) => {
      setFilters(next)
      if (!projectPath || typeof window === 'undefined') return
      try {
        window.localStorage.setItem(filterStorageKey(projectPath), JSON.stringify(next))
      } catch {
        // Ignore storage quota errors.
      }
    },
    [projectPath],
  )

  const clearAllFilters = useCallback(() => {
    updateFilters({ ...DEFAULT_PROGRESS_FILTERS, period: filters.period, sort: filters.sort })
  }, [filters.period, filters.sort, updateFilters])

  const projectName = useMemo(() => {
    if (!projectPath) return 'Project'
    const parts = projectPath.split(/[\\/]/).filter(Boolean)
    return parts[parts.length - 1] ?? projectPath
  }, [projectPath])

  const slotStarts = overview?.slotStarts
  const time = useMemo(
    () => progressWindow(slotStarts ?? [], filters.period, now),
    [slotStarts, filters.period, now],
  )

  const allFigures = useMemo(() => {
    if (!overview) return []
    return overview.pieces.map((piece, idx) =>
      computePieceFigures(piece, idx, time),
    )
  }, [overview, time])

  const availableAreas = useMemo(() => collectAreas(allFigures), [allFigures])
  const isFiltered = hasActiveFilters(filters)

  const matchedFigures = useMemo(
    () => sortPieces(filterPieces(allFigures, filters), filters.sort),
    [allFigures, filters],
  )

  const selectedIndices = useMemo(
    () => matchedFigures.map((f) => f.pieceIndex),
    [matchedFigures],
  )

  const summary = useMemo(() => {
    if (!overview) return null
    return computeOverviewSummary(overview, selectedIndices, time)
  }, [overview, selectedIndices, time])

  const forecast = useMemo(() => {
    if (!overview || !summary) return null
    return computeForecast(overview, summary, time, { isFiltered })
  }, [overview, summary, time, isFiltered])

  const handleOpenPiece = useCallback(
    (fig: PieceFigures) => {
      const { piece } = fig
      if (piece.kind === 'plan' && piece.slug) {
        if (piece.epic_id) {
          openEpic(piece.slug, piece.epic_id)
        } else {
          openDoc(piece.slug, piece.has_tasks ? 'tasks.md' : 'proposal.md')
        }
      } else if (piece.epic_id) {
        openTask(piece.epic_id)
      }
    },
    [openDoc, openEpic, openTask],
  )

  const handleOpenOpenSpecChange = useCallback(
    (slug: string) => {
      setState({ view: 'changes', openspec: { change: slug } })
    },
    [setState],
  )

  const handleOpenActivePlan = useCallback(
    (fig: PieceFigures) => {
      if (fig.piece.kind === 'plan' && fig.piece.slug) {
        handleOpenOpenSpecChange(fig.piece.slug)
      } else {
        handleOpenPiece(fig)
      }
    },
    [handleOpenOpenSpecChange, handleOpenPiece],
  )

  const handleFocusFullList = useCallback(() => {
    listHeadingRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    listHeadingRef.current?.focus()
  }, [])

  // State 1: No project open
  if (!projectPath) {
    return (
      <div className="h-full overflow-y-auto p-6" data-tour="progress-main">
        <EmptyState
          icon={<Icon name="BarChart3" size="md" />}
          title="No project open"
          description="Open a project to see how far it is."
        />
      </div>
    )
  }

  // State 2: Initial loading skeleton
  if (isLoading && !overview) {
    return (
      <div className="@container h-full overflow-y-auto p-6" data-tour="progress-main">
        <div className="mx-auto max-w-6xl space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h1 className="text-lg font-semibold text-(--color-fg)">Progress</h1>
              <p className="text-xs text-(--color-fg-muted)">
                Reading items. Large projects take a few seconds.
              </p>
            </div>
          </div>
          <div className="grid gap-6 rounded-lg border border-transparent bg-(--color-surface) shadow-(--shadow-panel) p-6 @wide:grid-cols-[14rem_minmax(0,1fr)]">
            <div className="space-y-3">
              <Skeleton className="h-16 w-28" />
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-3 w-36" />
            </div>
            <div className="flex h-48 items-end gap-2">
              <Skeleton className="h-full flex-1" />
              <Skeleton className="h-4/5 flex-1" />
              <Skeleton className="h-3/5 flex-1" />
              <Skeleton className="h-2/5 flex-1" />
            </div>
          </div>
        </div>
      </div>
    )
  }

  // State 3: Hard failure with no data (or both sources failed)
  if (
    (!overview && error) ||
    (overview && overview.items_error && overview.plans_error)
  ) {
    const details = error?.message ?? `${overview?.items_error ?? ''}\n${overview?.plans_error ?? ''}`.trim()
    return (
      <div className="h-full overflow-y-auto p-6" data-tour="progress-main">
        <ErrorState
          title="Could not load progress"
          description="Neither plans nor tracked items could be read for this project."
          details={details}
          retry={() => { void refetch() }}
        />
      </div>
    )
  }

  if (!overview || !summary || !forecast) return null

  const hasAnyOutside =
    summary.outsideOpen > 0 ||
    overview.outside.counts.done > 0 ||
    summary.outsideFinished > 0 ||
    summary.outsideAdded > 0

  // State 4: Empty project (nothing to track yet)
  if (overview.pieces.length === 0 && overview.closed_plans.length === 0 && !hasAnyOutside) {
    return (
      <div className="h-full overflow-y-auto p-6" data-tour="progress-main">
        <EmptyState
          icon={<Icon name="BarChart3" size="md" />}
          title="Nothing to track yet"
          description={!hasBeads ? 'Write a first plan.' : openspecEnabled ? 'Add a first item, or write a plan.' : 'Add a first item.'}
          action={
            <div className="flex items-center gap-2">
              {hasBeads && (
                <Button variant="primary" size="sm" onClick={() => setState({ view: 'all' })}>
                  All items
                </Button>
              )}
              {openspecEnabled && (
                <Button variant="secondary" size="sm" onClick={() => setState({ view: 'changes' })}>
                  Plans
                </Button>
              )}
            </div>
          }
        />
      </div>
    )
  }

  const noOpenSpec =
    !overview.plans_error &&
    overview.pieces.every((p) => p.kind === 'group') &&
    overview.closed_plans.length === 0
  const noBeads =
    Boolean(overview.items_error) ||
    (overview.pieces.every((p) => p.counts.done + p.counts.active + p.counts.ready + p.counts.waiting + p.counts.stuck + p.counts.postponed === 0) &&
      !hasAnyOutside)
  const hasOnlyOutsideItems = overview.pieces.length === 0 && hasAnyOutside
  const noun = noOpenSpec ? 'groups' : 'plans and groups'

  const reportDate = new Date(time.now)
  const { label: periodLabel } = PERIODS[filters.period]

  return (
    <div
      className="@container progress-print-root h-full overflow-y-auto bg-(--color-bg)"
      data-tour="progress-main"
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-5 @regular:px-6">
        {/* Print-only header */}
        <div className="hidden border-b border-(--color-border) pb-2 progress-print-only">
          <h1 className="text-lg font-semibold text-(--color-fg)">
            {projectName} — Progress
          </h1>
          <p className="text-xs text-(--color-fg-muted)">
            {formatReportDate(reportDate)}. Period: last {PERIODS[filters.period].span}.
          </p>
        </div>

        {/* Page header */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-semibold tracking-tight text-(--color-fg)">Progress</h1>
            {isFetching && (
              <span
                role="status"
                className="rounded-sm bg-(--color-surface-hi) px-2 py-0.5 text-xs text-(--color-fg-muted) progress-print-hide"
              >
                Updating
              </span>
            )}
          </div>

          <ReportButton
            input={{
              projectName,
              date: reportDate,
              overview,
              summary,
              forecast,
              filters,
              window: time,
              isFiltered,
              totalPieceCount: overview.pieces.length,
            }}
          />
        </header>

        {hasBeads && <SinceVisitLine now={now} />}

        {/* Refresh-failed banner keeping previous figures */}
        {error && overview && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-(--color-warning) bg-(--color-warning-subtle) px-3.5 py-2.5 text-xs text-(--color-fg)"
          >
            <span>
              Could not update.
              {lastGoodAt ? ` Figures from ${formatTimeHHMM(lastGoodAt)}.` : ''}
            </span>
            <Button variant="secondary" size="xs" onClick={() => { void refetch() }}>
              Try again
            </Button>
          </div>
        )}

        {/* Partial source error banner */}
        {overview.items_error && !overview.plans_error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-(--color-warning) bg-(--color-warning-subtle) px-3.5 py-2.5 text-xs text-(--color-fg)"
          >
            <span>
              The tracked items could not be loaded. Plans show their checklists only.
            </span>
            <Button variant="secondary" size="xs" onClick={() => { void refetch() }}>
              Try again
            </Button>
          </div>
        )}
        {overview.plans_error && !overview.items_error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-(--color-warning) bg-(--color-warning-subtle) px-3.5 py-2.5 text-xs text-(--color-fg)"
          >
            <span>
              Plans could not be loaded. Items are grouped by label, and checklists are not loaded.
            </span>
            <Button variant="secondary" size="xs" onClick={() => { void refetch() }}>
              Try again
            </Button>
          </div>
        )}

        {/* Filters */}
        {overview.pieces.length > 0 && (
          <ProgressFilters
            filters={filters}
            onChange={updateFilters}
            onClearAll={clearAllFilters}
            availableAreas={availableAreas}
            shownCount={matchedFigures.length}
            totalCount={overview.pieces.length}
            noun={noun}
          />
        )}

        {/* Live Active-Work spotlight strip */}
        {!noBeads && !summary.allDone && (
          <ActiveWorkSpotlight
            activePlans={summary.activePlans}
            activeItems={summary.activeItems}
            totalActiveCount={summary.activeTotalCount}
            window={time}
            isFetching={isFetching}
            onOpenTask={(id) => openTask(id)}
            onOpenPlan={handleOpenActivePlan}
          />
        )}

        {/* Filter returned no match */}
        {overview.pieces.length > 0 && matchedFigures.length === 0 ? (
          <div className="rounded-lg border border-transparent bg-(--color-surface) shadow-(--shadow-panel) p-6">
            <EmptyState
              title="No plan matches these filters"
              description="Try a different search or clear one of the active filters."
              action={
                <Button variant="secondary" size="sm" onClick={clearAllFilters}>
                  Clear all
                </Button>
              }
            />
          </div>
        ) : hasOnlyOutsideItems ? (
          /* No plans and no groups — only ungrouped items */
          <section
            data-tour="progress-overall"
            className="rounded-lg border border-transparent bg-(--color-surface) shadow-(--shadow-panel) p-5"
          >
            <p className="text-base font-medium text-(--color-fg)">
              {plural(summary.outsideOpen, 'open item')}, {summary.outsideFinished} finished and{' '}
              {summary.outsideAdded} added in {periodLabel}.
            </p>
            <p className="mt-1.5 text-xs text-(--color-fg-muted)">
              Put items into a group or a plan to see how complete it is.
            </p>
          </section>
        ) : (
          <>
            {/* Hero + Waterline columns */}
            <Waterline
              overview={overview}
              summary={summary}
              period={filters.period}
              isFiltered={isFiltered}
              noBeads={noBeads}
              onOpenPlan={handleOpenPiece}
              onFocusFullList={handleFocusFullList}
            />

            {/* Two-column body: Plan list + Attention agenda */}
            <div className="mt-2 grid gap-8 @wide:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] @wide:gap-10">
              <PieceList
                pieces={matchedFigures}
                window={time}
                isJustPlanned={summary.isJustPlanned}
                noBeads={noBeads}
                beadsFailed={Boolean(overview.items_error)}
                noOpenSpec={noOpenSpec}
                headingRef={listHeadingRef}
                onOpenPiece={handleOpenPiece}
                onOpenOpenSpecChange={handleOpenOpenSpecChange}
              />

              <Attention
                summary={summary}
                now={time.now}
                noBeads={noBeads}
                beadsFailed={Boolean(overview.items_error)}
                onOpenTask={(id) => openTask(id)}
              />
            </div>
          </>
        )}

        {hasBeads && <TrackerWidget />}

        {/* Trend & Forecast */}
        {!summary.isJustPlanned && !noBeads && summary.datedTotal > 0 && (
          <TrendChart
            overview={overview}
            selectedIndices={selectedIndices}
            summary={summary}
            forecast={forecast}
            window={time}
          />
        )}

        {/* Footer: Closed plans + Work outside plans */}
        {!summary.isJustPlanned && !noBeads && (
          <div className="mt-4 grid gap-8 @regular:grid-cols-2 @regular:gap-10">
            <section data-tour="progress-closed" aria-labelledby="progress-closed-heading">
              <h2
                id="progress-closed-heading"
                className="mb-2 text-sm font-semibold text-(--color-fg)"
              >
                {closedHeading(time)}
              </h2>
              {summary.closedInPeriod.length === 0 ? (
                <p className="border-t border-(--color-border) pt-2 text-xs text-(--color-fg-muted)">
                  No plans closed in this period.
                </p>
              ) : (
                <ul className="divide-y divide-(--color-border) border-t border-(--color-border)">
                  {summary.closedInPeriod.map((plan) => (
                    <li
                      key={plan.folder}
                      className="flex items-baseline justify-between gap-3 py-2 text-sm"
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openDoc(plan.folder, 'proposal.md')}
                        className="h-auto whitespace-normal border-0 p-0 text-left font-normal text-(--color-fg) hover:bg-transparent hover:underline active:bg-transparent"
                      >
                        <span>{plan.name}</span>
                        {plan.left_open > 0 && (
                          <span className="ml-2 text-xs font-medium text-(--color-warning-fg)">
                            {plural(plan.left_open, 'item')} left open
                          </span>
                        )}
                      </Button>
                      <span className="shrink-0 text-xs text-(--color-fg-subtle) tabular-nums">
                        {formatClosedDate(plan.closed_on)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section data-tour="progress-other" aria-labelledby="progress-other-heading">
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <h2
                  id="progress-other-heading"
                  className="text-sm font-semibold text-(--color-fg)"
                >
                  Work outside plans
                </h2>
                {hasBeads && (
                  <Button
                    variant="link"
                    size="xs"
                    onClick={() => setState({ view: 'all' })}
                    className="text-xs progress-print-hide"
                  >
                    Open all work
                  </Button>
                )}
              </div>
              <ul className="divide-y divide-(--color-border) border-t border-(--color-border) text-sm">
                <li className="flex items-center justify-between py-2">
                  <span className="text-(--color-fg-muted)">Open</span>
                  <span className="font-semibold text-(--color-fg) tabular-nums">
                    {summary.outsideOpen.toLocaleString('en-GB')}
                  </span>
                </li>
                <li className="flex items-center justify-between py-2">
                  <span className="text-(--color-fg-muted)">Finished in {periodLabel}</span>
                  <span className="font-semibold text-(--color-fg) tabular-nums">
                    {summary.outsideFinished.toLocaleString('en-GB')}
                  </span>
                </li>
                <li className="flex items-center justify-between py-2">
                  <span className="text-(--color-fg-muted)">Added in {periodLabel}</span>
                  <span className="font-semibold text-(--color-fg) tabular-nums">
                    {summary.outsideAdded.toLocaleString('en-GB')}
                  </span>
                </li>
              </ul>
            </section>
          </div>
        )}

        {/* Technical details */}
        <ProgressDetails overview={overview} summary={summary} forecast={forecast} />
      </div>
    </div>
  )
}

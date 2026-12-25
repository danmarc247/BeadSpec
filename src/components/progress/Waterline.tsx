import { memo, useCallback, useMemo, useRef, useState } from 'react'
import type { ProgressOverview } from '../../bindings'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { CountingHelp } from './CountingHelp'
import {
  floorPct,
  formatPct,
  type OverviewSummary,
  type PieceFigures,
} from '../../lib/progress/measures'
import { PERIODS, type ProgressPeriod } from '../../lib/progress/time'
import { JUST_PLANNED, plural } from '../../lib/progress/words'

interface WaterlineProps {
  overview: ProgressOverview
  summary: OverviewSummary
  period: ProgressPeriod
  isFiltered: boolean
  noBeads: boolean
  onOpenPlan: (fig: PieceFigures) => void
  onFocusFullList: () => void
}

interface WaterlineColumn {
  id: string
  name: string
  done: number
  active: number
  stuck: number
  total: number
  pct: number
  underOnePct: boolean
  isMore: boolean
  hasActiveWork: boolean
  figure: PieceFigures | null
  /** Everything in one line, for the pointer. */
  summary: string
  /** What the drawing shows and the text next to it does not. */
  rest: string
}

const MAX_COLUMNS = 11

const describeRest = ({ done, total }: { done: number; total: number }, stuck: number) =>
  `${done} of ${total} done${stuck > 0 ? `, ${stuck} stuck` : ''}`

function describePiece(fig: PieceFigures): string {
  const parts = [`${fig.piece.title}: ${formatPct(fig.unit.done, fig.unit.total)} (${fig.unit.done} of ${fig.unit.total})`]
  if (fig.counts.active > 0) parts.push(`${fig.counts.active} in progress`)
  if (fig.counts.stuck > 0) parts.push(`${fig.counts.stuck} stuck`)
  return parts.join(', ')
}

export const Waterline = memo(function Waterline({
  overview,
  summary,
  period,
  isFiltered,
  noBeads,
  onOpenPlan,
  onFocusFullList,
}: WaterlineProps) {
  const [focusedIndex, setFocusedIndex] = useState(0)
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([])
  const hasPartialError = Boolean(overview.items_error || overview.plans_error)

  const columns: WaterlineColumn[] = useMemo(() => {
    const sorted = [...summary.measured].sort(
      (a, b) => b.unit.total - a.unit.total || a.piece.title.localeCompare(b.piece.title),
    )

    if (sorted.length <= MAX_COLUMNS) {
      return sorted.map((fig) => ({
        id: fig.piece.key,
        name: fig.piece.title,
        done: fig.unit.done,
        active: fig.counts.active,
        stuck: fig.counts.stuck,
        total: fig.unit.total,
        pct: fig.pct,
        underOnePct: fig.underOnePct,
        isMore: false,
        hasActiveWork: fig.hasActiveWork,
        figure: fig,
        summary: describePiece(fig),
        rest: describeRest(fig.unit, fig.counts.stuck),
      }))
    }

    const head = sorted.slice(0, MAX_COLUMNS - 1)
    const rest = sorted.slice(MAX_COLUMNS - 1)
    const restDone = rest.reduce((s, f) => s + f.unit.done, 0)
    const restTotal = rest.reduce((s, f) => s + f.unit.total, 0)
    const restActive = rest.reduce((s, f) => s + f.counts.active, 0)
    const restStuck = rest.reduce((s, f) => s + f.counts.stuck, 0)

    return [
      ...head.map((fig) => ({
        id: fig.piece.key,
        name: fig.piece.title,
        done: fig.unit.done,
        active: fig.counts.active,
        stuck: fig.counts.stuck,
        total: fig.unit.total,
        pct: fig.pct,
        underOnePct: fig.underOnePct,
        isMore: false,
        hasActiveWork: fig.hasActiveWork,
        figure: fig,
        summary: describePiece(fig),
        rest: describeRest(fig.unit, fig.counts.stuck),
      })),
      {
        id: 'more',
        name: `${rest.length} more, width not to scale`,
        done: restDone,
        active: restActive,
        stuck: restStuck,
        total: restTotal,
        pct: floorPct(restDone, restTotal),
        underOnePct: restDone > 0 && floorPct(restDone, restTotal) === 0,
        isMore: true,
        hasActiveWork: restActive > 0,
        figure: null,
        summary: `${rest.length} more plans and groups: ${formatPct(restDone, restTotal)} (${restDone} of ${restTotal})`,
        rest: describeRest({ done: restDone, total: restTotal }, restStuck),
      },
    ]
  }, [summary.measured])

  const largestTotal = useMemo(
    () => Math.max(1, ...columns.filter((c) => !c.isMore).map((c) => c.total)),
    [columns],
  )

  const handleKeyDown = useCallback(
    (index: number, e: React.KeyboardEvent) => {
      if (columns.length === 0) return
      let next: number | null = null
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        next = (index + 1) % columns.length
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        next = (index - 1 + columns.length) % columns.length
      } else if (e.key === 'Home') {
        next = 0
      } else if (e.key === 'End') {
        next = columns.length - 1
      }
      if (next !== null) {
        e.preventDefault()
        setFocusedIndex(next)
        buttonRefs.current[next]?.focus()
      }
    },
    [columns.length],
  )

  const distinctCauses = summary.causes.length

  return (
    <section
      data-tour="progress-overall"
      aria-label="Overall completion"
      className="grid gap-6 rounded-lg border border-transparent bg-(--color-surface) shadow-(--shadow-panel) p-5 @wide:grid-cols-[14rem_minmax(0,1fr)] @wide:gap-8 @wide:p-6 progress-print-avoid-break"
    >
      {/* Left hero summary */}
      <div className="flex flex-col justify-between">
        <div>
          {hasPartialError ? (
            <p className="text-xl font-semibold leading-tight text-(--color-fg)">
              No overall figure right now
            </p>
          ) : summary.total === 0 ? (
            <p className="text-xl font-semibold leading-tight text-(--color-fg)">
              No counted items yet
            </p>
          ) : (
            <>
              <div className="progress-hero-num text-(--color-fg) tabular-nums">
                {summary.underOnePct ? (
                  <span className="text-3xl font-semibold">under 1%</span>
                ) : (
                  <>
                    {summary.pct}
                    <span className="progress-hero-pct ml-1 text-(--color-fg-muted)">%</span>
                  </>
                )}
              </div>
              <p className="mt-3 text-base font-medium text-(--color-fg)">
                {summary.allDone
                  ? `All ${summary.total.toLocaleString('en-GB')} items done`
                  : `${summary.done.toLocaleString('en-GB')} of ${summary.total.toLocaleString('en-GB')} items done`}
                {isFiltered && (
                  <span className="ml-1 text-sm font-normal text-(--color-fg-muted)">
                    of the {summary.measured.length} shown
                  </span>
                )}
              </p>
            </>
          )}

          {/* Supporting facts */}
          <div className="mt-3 grid gap-1.5 text-xs text-(--color-fg-muted)">
            {summary.isJustPlanned ? (
              <span>{JUST_PLANNED}</span>
            ) : overview.items_error ? (
              <span>
                Checklists alone can look better than the real state. The columns show each checklist.
              </span>
            ) : overview.plans_error ? (
              <span>Plans failed to load. Items are grouped by their plan labels only.</span>
            ) : noBeads ? (
              <span>Counted from checklists. They carry no dates, so there is no trend.</span>
            ) : (
              <span>
                <strong className="font-semibold text-(--color-fg)">
                  {summary.finishedInPeriod.toLocaleString('en-GB')}
                </strong>{' '}
                finished and{' '}
                <strong className="font-semibold text-(--color-fg)">
                  {summary.addedTotalInPeriod.toLocaleString('en-GB')}
                </strong>{' '}
                added in {PERIODS[period].label}
              </span>
            )}

            {summary.counts.active > 0 && (
              <span className="inline-flex items-center gap-1 text-(--color-accent-text)">
                <Icon name="Activity" size="sm" />
                <strong className="font-semibold">
                  {summary.counts.active.toLocaleString('en-GB')}
                </strong>{' '}
                in progress right now
              </span>
            )}

            {summary.counts.stuck > 0 && (
              <span className="text-(--color-warning-fg)">
                <strong className="font-semibold">
                  {summary.counts.stuck.toLocaleString('en-GB')}
                </strong>{' '}
                stuck
                {distinctCauses > 0 ? `, behind ${plural(distinctCauses, 'cause')}` : ''}
              </span>
            )}

            {summary.writing.length > 0 && (
              <span>
                Not counted: {plural(summary.writing.length, 'plan')} still being written
              </span>
            )}
          </div>
        </div>

        <div className="mt-4">
          <CountingHelp />
        </div>
      </div>

      {/* Right Waterline columns (vertical on @regular+, horizontal bars on narrow containers) */}
      <div className="flex min-w-0 flex-col justify-between">
        {columns.length === 0 ? (
          <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-(--color-border) text-sm text-(--color-fg-muted)">
            No plans or groups with steps to chart yet.
          </div>
        ) : (
          <>
            {/* Wide/regular container: vertical proportional columns */}
            <div
              role="group"
              aria-label="Completion by plan"
              className="hidden items-start gap-1.5 @regular:flex"
            >
              {columns.map((col, idx) => {
                const donePct = col.total > 0 ? (col.done / col.total) * 100 : 0
                const activePct = col.total > 0 ? (col.active / col.total) * 100 : 0
                const stuckPct = col.total > 0 ? (col.stuck / col.total) * 100 : 0
                const isFull = col.total > 0 && col.done === col.total
                const flexWeight = col.isMore ? Math.min(col.total, largestTotal * 2.2) : col.total

                return (
                  <Button
                    key={col.id}
                    ref={(el) => { buttonRefs.current[idx] = el }}
                    variant="ghost"
                    size="sm"
                    tabIndex={idx === focusedIndex ? 0 : -1}
                    onKeyDown={(e) => handleKeyDown(idx, e)}
                    onClick={() => {
                      if (col.isMore || !col.figure) onFocusFullList()
                      else onOpenPlan(col.figure)
                    }}
                    style={{ flex: `${Math.max(1, flexWeight)} 1 0%` }}
                    className={[
                      'group block h-auto min-w-11 whitespace-normal border-0 p-0 text-left hover:bg-transparent active:bg-transparent',
                      col.isMore ? 'ml-3' : '',
                    ].join(' ')}
                  >
                    <div
                      aria-hidden
                      title={col.summary}
                      className={[
                        'flex h-52 flex-col overflow-hidden rounded-lg bg-(--color-chart-rest) transition-all duration-(--dur-1) group-hover:brightness-95',
                        col.hasActiveWork
                          ? 'ring-2 ring-(--color-accent) ring-offset-1 ring-offset-(--color-surface)'
                          : '',
                      ].join(' ')}
                    >
                      {col.stuck > 0 && (
                        <span
                          className="progress-hatch progress-waterline-col block shrink-0"
                          style={{ height: `${stuckPct}%` }}
                        />
                      )}
                      {!isFull && <span className="block flex-1" />}
                      {col.active > 0 && (
                        <span
                          className="progress-active-fill progress-waterline-col block shrink-0 border-t-4"
                          style={{ height: `${activePct}%` }}
                        />
                      )}
                      {col.done > 0 && (
                        <span
                          className="progress-done-fill progress-waterline-col block shrink-0 border-t-4"
                          style={{ height: `${donePct}%` }}
                        />
                      )}
                    </div>

                    <div className="mt-2 leading-tight">
                      <div className="flex items-center gap-1">
                        <span className="text-sm font-semibold text-(--color-fg) tabular-nums">
                          {col.underOnePct ? '<1%' : `${col.pct}%`}
                        </span>
                        {col.hasActiveWork && (
                          <span className="inline-flex items-center gap-0.5 rounded-sm bg-(--color-accent) px-1 py-0.5 text-2xs font-semibold text-(--color-accent-fg) tabular-nums">
                            <Icon name="Play" size="sm" />
                            <span>{col.active}<span className="sr-only"> in progress</span></span>
                          </span>
                        )}
                      </div>
                      <span className="mt-0.5 line-clamp-2 block text-xs text-(--color-fg-muted) group-hover:text-(--color-fg)">
                        {col.name}
                      </span>
                      <span className="sr-only"> ({col.rest})</span>
                    </div>
                  </Button>
                )
              })}
            </div>

            {/* Compact container (< 42rem / 520px): horizontal proportional bars so zero sideways scroll */}
            <div
              role="group"
              aria-label="Completion by plan"
              className="flex flex-col gap-3 @regular:hidden"
            >
              {columns.map((col) => {
                const donePct = col.total > 0 ? (col.done / col.total) * 100 : 0
                const activePct = col.total > 0 ? (col.active / col.total) * 100 : 0
                const stuckPct = col.total > 0 ? (col.stuck / col.total) * 100 : 0
                const barWidthPct = col.isMore
                  ? 100
                  : Math.max(18, Math.min(100, (col.total / largestTotal) * 100))

                return (
                  <Button
                    key={col.id}
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      if (col.isMore || !col.figure) onFocusFullList()
                      else onOpenPlan(col.figure)
                    }}
                    className="group flex h-auto w-full flex-col items-stretch gap-1 whitespace-normal border-0 p-0 text-left hover:bg-transparent active:bg-transparent"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-(--color-fg) group-hover:underline">
                          {col.name}
                        </span>
                        {col.hasActiveWork && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-sm bg-(--color-accent) px-1.5 py-0.5 text-2xs font-semibold text-(--color-accent-fg) tabular-nums">
                            <Icon name="Play" size="sm" />
                            <span>{col.active}<span className="sr-only"> in progress</span></span>
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-sm font-semibold text-(--color-fg) tabular-nums">
                        {col.underOnePct ? 'under 1%' : `${col.pct}%`}
                        <span className="sr-only"> ({col.rest})</span>
                      </span>
                    </div>
                    <div
                      className={[
                        'flex h-4 overflow-hidden rounded-sm bg-(--color-chart-rest)',
                        col.hasActiveWork ? 'ring-1 ring-(--color-accent)' : '',
                      ].join(' ')}
                      style={{ width: `${barWidthPct}%` }}
                    >
                      {col.done > 0 && (
                        <span
                          className="progress-done-fill progress-waterline-col block h-full shrink-0 border-r-4"
                          style={{ width: `${donePct}%` }}
                        />
                      )}
                      {col.active > 0 && (
                        <span
                          className="progress-active-fill progress-waterline-col block h-full shrink-0 border-r-4"
                          style={{ width: `${activePct}%` }}
                        />
                      )}
                      <span className="block flex-1" />
                      {col.stuck > 0 && (
                        <span
                          className="progress-hatch progress-waterline-col block h-full shrink-0"
                          style={{ width: `${stuckPct}%` }}
                        />
                      )}
                    </div>
                  </Button>
                )
              })}
            </div>

            {/* Legend */}
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-(--color-fg-muted)">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="progress-done-fill inline-block h-3 w-3 rounded-sm border-t-2" />
                <span>Done</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-(--color-accent-text)">
                <span aria-hidden="true" className="progress-active-fill inline-block h-3 w-3 rounded-sm border-t-2" />
                <span>In progress</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="inline-block h-3 w-3 rounded-sm bg-(--color-chart-rest)" />
                <span>Not started</span>
              </span>
              {summary.counts.stuck > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="progress-hatch inline-block h-3 w-3 rounded-sm" />
                  <span>Stuck</span>
                </span>
              )}
              <span className="hidden text-(--color-fg-subtle) @regular:inline">
                A wider column has more items
              </span>
              <span className="text-(--color-fg-subtle) @regular:hidden">
                A longer bar has more items
              </span>
            </div>
          </>
        )}
      </div>
    </section>
  )
})

import { memo, useState, type RefObject } from 'react'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { TrendLine } from './TrendLine'
import { formatPct, type PieceFigures } from '../../lib/progress/measures'
import { PERIODS, quietFor, type ProgressWindow } from '../../lib/progress/time'
import { formatWorkCostBadge, formatWorkCostDetail, type WorkCost } from '../../lib/workCosts'

interface PieceListProps {
  pieces: readonly PieceFigures[]
  window: ProgressWindow
  isJustPlanned: boolean
  noBeads: boolean
  beadsFailed: boolean
  noOpenSpec: boolean
  costsByChange?: ReadonlyMap<string, WorkCost>
  costsByIssue?: ReadonlyMap<string, WorkCost>
  headingRef: RefObject<HTMLHeadingElement | null>
  onOpenPiece: (fig: PieceFigures) => void
  onOpenOpenSpecChange: (slug: string) => void
}

const INITIAL_LIMIT = 14

function buildRowStatusParts(
  fig: PieceFigures,
  period: ProgressWindow,
  beadsFailed: boolean,
): { warn?: string; good?: string; rest: string; quiet?: string } {
  if (fig.piece.checklist_error && !fig.tracked) {
    return { warn: 'Checklist could not be read.', rest: '' }
  }
  if (fig.basis === null) {
    return { rest: 'Still being written. No steps yet.' }
  }
  if (fig.stage === 'closing') {
    return {
      good: 'All items done.',
      rest: fig.piece.kind === 'plan' ? 'The plan can be closed.' : 'The group can be closed.',
    }
  }

  const warn = fig.counts.stuck > 0 ? `${fig.counts.stuck} stuck.` : undefined
  const quietItem = fig.piece.quiet[0]
  const quietTime = quietItem ? quietFor(quietItem.quiet_minutes, period) : null
  const quiet = quietTime ? `No recorded change for ${quietTime}.` : undefined

  if (fig.differs && fig.checklist && fig.tracked) {
    return {
      warn,
      quiet,
      rest: `Its checklist says ${fig.checklist.done} of ${fig.checklist.total}, its items say ${fig.tracked.done} of ${fig.tracked.total}. The lower one counts.`,
    }
  }

  if (!fig.tracked && fig.checklist) {
    return {
      warn,
      rest: `${fig.checklist.done} of ${fig.checklist.total} checklist steps. ${
        beadsFailed ? 'Tracked items not loaded.' : 'No tracked items yet.'
      }`,
    }
  }

  const clauses: string[] = []
  if (fig.stage === 'notstarted' && fig.counts.active === 0) {
    clauses.push('not started')
  } else if (fig.finishedInPeriod > 0) {
    clauses.push(`${fig.finishedInPeriod} finished in ${PERIODS[period.period].label}`)
  } else if (fig.counts.done > 0) {
    clauses.push(`nothing finished in ${PERIODS[period.period].label}`)
  }

  if (fig.counts.active > 0) {
    clauses.push(`${fig.counts.active} in progress`)
  } else if (fig.counts.ready > 0) {
    clauses.push(`${fig.counts.ready} can start`)
  }
  if (fig.counts.waiting > 0) {
    clauses.push(`${fig.counts.waiting} waiting for ${fig.counts.waiting === 1 ? 'its' : 'their'} turn`)
  }
  if (fig.piece.checklist_error) {
    clauses.push('checklist could not be read')
  }

  const sentence = clauses.length > 0
    ? `${clauses.join(', ').replace(/^[a-z]/, (c) => c.toUpperCase())}.`
    : ''

  return { warn, quiet, rest: sentence }
}

export const PieceList = memo(function PieceList({
  pieces,
  window: period,
  isJustPlanned,
  noBeads,
  beadsFailed,
  noOpenSpec,
  costsByChange,
  costsByIssue,
  headingRef,
  onOpenPiece,
  onOpenOpenSpecChange,
}: PieceListProps) {
  const [showAll, setShowAll] = useState(false)
  const visible = showAll ? pieces : pieces.slice(0, INITIAL_LIMIT)

  return (
    <section data-tour="progress-plans" aria-labelledby="progress-plans-heading">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2
          id="progress-plans-heading"
          ref={headingRef}
          tabIndex={-1}
          className="text-sm font-semibold text-(--color-fg) focus:outline-none"
        >
          {noOpenSpec ? 'Groups of work' : 'Plans and groups of work'}
        </h2>
        {!isJustPlanned && !noBeads && (
          <span className="hidden text-xs text-(--color-fg-subtle) @regular:inline">
            Last {PERIODS[period.period].both}
          </span>
        )}
      </div>

      <ul className="divide-y divide-(--color-border) border-t border-(--color-border)">
        {visible.map((fig) => {
          const note = buildRowStatusParts(fig, period, beadsFailed)
          const pctLabel = fig.basis !== null ? formatPct(fig.unit.done, fig.unit.total) : ''
          const pieceCost = (fig.piece.slug ? costsByChange?.get(fig.piece.slug) : undefined)
            ?? (fig.piece.epic_id ? costsByIssue?.get(fig.piece.epic_id) : undefined)

          return (
            <li
              key={fig.piece.key}
              className={[
                'flex items-center gap-2 py-2.5 transition-colors duration-(--dur-1) progress-print-avoid-break',
                fig.hasActiveWork
                  ? 'border-l-2 border-l-(--color-accent) pl-2.5'
                  : '',
              ].join(' ')}
            >
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onOpenPiece(fig)}
                className="group grid h-auto min-w-0 flex-1 grid-cols-[minmax(0,1fr)_5.5rem_3.25rem] items-center gap-x-3 gap-y-0.5 whitespace-normal border-0 p-0 text-left font-normal hover:bg-transparent active:bg-transparent @regular:grid-cols-[minmax(0,1fr)_8rem_3.5rem] @regular:gap-x-4"
              >
                <span className="col-start-1 flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="truncate text-sm font-medium text-(--color-fg) group-hover:underline">
                    {fig.piece.title}
                  </span>
                  {fig.hasActiveWork && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-(--color-accent) px-1.5 py-0.5 text-2xs font-semibold text-(--color-accent-fg)">
                      <Icon name="Play" size="sm" />
                      <span>{fig.counts.active} active</span>
                    </span>
                  )}
                  {pieceCost && (
                    <span
                      title={formatWorkCostDetail(pieceCost)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-(--color-border) bg-(--color-surface-hi) px-1.5 py-0.5 font-mono text-2xs text-(--color-fg-muted) tabular-nums"
                    >
                      {formatWorkCostBadge(pieceCost)}
                    </span>
                  )}
                </span>

                <span className="col-start-1 text-xs leading-snug text-(--color-fg-muted)">
                  {note.warn && (
                    <span className="mr-1 font-medium text-(--color-warning-fg)">{note.warn}</span>
                  )}
                  {note.good && (
                    <span className="mr-1 font-medium text-(--color-success-fg)">{note.good}</span>
                  )}
                  <span>{note.rest}</span>
                  {note.quiet && (
                    <span className="ml-1 text-(--color-fg-subtle)">{note.quiet}</span>
                  )}
                </span>

                <span className="col-start-2 row-span-2 row-start-1">
                  <TrendLine
                    series={fig.piece.series}
                    window={period}
                    hasTrackedItems={fig.totalItems > 0}
                    hasChecklist={fig.checklist !== null}
                    isJustPlanned={isJustPlanned}
                  />
                </span>

                <span className="col-start-3 row-span-2 row-start-1 text-right text-base font-semibold text-(--color-fg) tabular-nums">
                  {pctLabel}
                </span>
              </Button>

              {fig.piece.kind === 'plan' && fig.piece.slug ? (
                <Button
                  variant="ghost"
                  size="xs"
                  aria-label={`Open plan ${fig.piece.title} in OpenSpec`}
                  onClick={() => onOpenOpenSpecChange(fig.piece.slug!)}
                  className="shrink-0 text-(--color-accent-text) progress-print-hide"
                >
                  <Icon name="FileText" size="sm" />
                </Button>
              ) : (
                // Keeps the percentages of plans and groups in one column.
                !noOpenSpec && <span aria-hidden className="w-8 shrink-0 progress-print-hide" />
              )}
            </li>
          )
        })}
      </ul>

      {!showAll && pieces.length > INITIAL_LIMIT && (
        <div className="mt-3 progress-print-hide">
          <Button variant="secondary" size="sm" onClick={() => setShowAll(true)}>
            Show all {pieces.length.toLocaleString('en-GB')}
          </Button>
        </div>
      )}
    </section>
  )
})

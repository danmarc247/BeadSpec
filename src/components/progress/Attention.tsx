import { memo, useState } from 'react'
import type { DueItem, StuckCause } from '../../bindings'
import { isOverdue } from '../../lib/dueDate'
import { Button } from '../ui/Button'
import type { OverviewSummary } from '../../lib/progress/measures'
import { DUE_HEADING, dueSentence, plural, untilLabel } from '../../lib/progress/words'
import { statusLabel } from '../../lib/status'
import { HelpLink } from '../help/HelpLink'

interface AttentionProps {
  summary: OverviewSummary
  now: number
  noBeads: boolean
  beadsFailed: boolean
  onOpenTask: (id: string) => void
}

function formatCauseReason(cause: StuckCause): string {
  if (cause.reason) return cause.reason
  if (cause.kind === 'circle') return 'These items wait for each other.'
  if (cause.kind === 'postponed') {
    return cause.until ? `Postponed until ${untilLabel(cause.until)}.` : 'Postponed.'
  }
  return 'Marked as blocked. No reason recorded.'
}

function CauseRow({
  cause,
  onOpenTask,
}: {
  cause: StuckCause
  onOpenTask: (id: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const squareCount = cause.holds <= 10 ? cause.holds : 0

  return (
    <li className="border-t border-(--color-border) py-2.5 progress-print-avoid-break">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => onOpenTask(cause.id)}
        className="group block h-auto w-full whitespace-normal border-0 p-0 text-left font-normal hover:bg-transparent active:bg-transparent"
      >
        <span className="block text-sm font-medium text-(--color-fg) group-hover:underline">
          {cause.title}
        </span>
        <span className="mt-0.5 block text-xs leading-relaxed text-(--color-fg-muted)">
          {formatCauseReason(cause)}
        </span>
      </Button>

      {cause.holds > 0 && (
        <div className="mt-1.5">
          <Button
            variant="ghost"
            size="xs"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="h-auto gap-1.5 border-0 p-0 text-xs font-normal text-(--color-fg) hover:bg-transparent hover:underline active:bg-transparent"
          >
            {squareCount > 0 && (
              <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                {Array.from({ length: squareCount }, (_, i) => (
                  <span key={i} className="progress-hatch inline-block h-2.5 w-2.5 rounded-sm" />
                ))}
              </span>
            )}
            <span>Holds up {plural(cause.holds, 'item')}</span>
          </Button>

          {expanded && cause.held.length > 0 && (
            <ul className="mt-1.5 space-y-1 border-l border-(--color-border) pl-3">
              {cause.held.map((item) => (
                <li key={item.id}>
                  <Button
                    variant="link"
                    size="xs"
                    onClick={() => onOpenTask(item.id)}
                    className="h-auto whitespace-normal text-left text-xs font-normal"
                  >
                    {item.title}
                  </Button>
                </li>
              ))}
              {cause.holds > cause.held.length && (
                <li className="text-2xs text-(--color-fg-subtle)">
                  And {cause.holds - cause.held.length} more
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </li>
  )
}

const MAX_DUE = 5

/** Only there when something is due, because many teams do not use due dates. */
function DueWork({ due, now, onOpenTask }: { due: readonly DueItem[]; now: Date; onOpenTask: (id: string) => void }) {
  const [showAll, setShowAll] = useState(false)
  return (
    <section data-tour="progress-due">
      <h2 className="text-sm font-semibold text-(--color-fg)">{DUE_HEADING}</h2>
      <ul className="mt-2">
        {(showAll ? due : due.slice(0, MAX_DUE)).map(item => (
          <li key={item.id} className="border-t border-(--color-border) py-2.5 progress-print-avoid-break">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onOpenTask(item.id)}
              className="group block h-auto w-full whitespace-normal border-0 p-0 text-left font-normal hover:bg-transparent active:bg-transparent"
            >
              <span className="block text-sm font-medium text-(--color-fg) group-hover:underline">{item.title}</span>
              <span className="mt-0.5 block text-xs text-(--color-fg-muted)">
                <span className={isOverdue(item, now) ? 'font-medium text-(--color-warning-fg)' : undefined}>{dueSentence(item.due_at, now)}</span>
                {' '}{statusLabel(item.status)}.
              </span>
            </Button>
          </li>
        ))}
      </ul>
      {due.length > MAX_DUE && (
        <div className="mt-1 progress-print-hide">
          <Button variant="link" size="xs" aria-expanded={showAll} onClick={() => setShowAll(shown => !shown)} className="text-xs">
            {showAll ? 'Show fewer' : `Show all ${due.length}`}
          </Button>
        </div>
      )}
    </section>
  )
}

export const Attention = memo(function Attention({ summary, now, noBeads, beadsFailed, onOpenTask }: AttentionProps) {
  const [showMoreNext, setShowMoreNext] = useState(false)

  const decisions = summary.causes.filter((c) => c.kind === 'decision')
  const otherCauses = summary.causes.filter((c) => c.kind !== 'decision')

  const nextItems = summary.measured
    .flatMap((fig) =>
      fig.piece.next.map((item) => ({
        ...item,
        pieceTitle: fig.piece.title,
      })),
    )
    .sort((a, b) => a.priority - b.priority || b.unblocks - a.unblocks || a.id.localeCompare(b.id))

  const visibleNext = showMoreNext ? nextItems.slice(0, 10) : nextItems.slice(0, 3)

  return (
    <aside className="flex flex-col gap-6" aria-label="Attention">
      {/* Needs a decision (always present for tutorial anchors) */}
      <section data-tour="progress-decisions">
        <div className="flex items-center gap-1">
          <h2 className="text-sm font-semibold text-(--color-fg)">Needs a decision</h2>
          <HelpLink topic="beads.decision" />
        </div>
        {decisions.length === 0 ? (
          <p className="mt-2 border-t border-(--color-border) pt-2 text-xs text-(--color-fg-muted)">
            {noBeads
              ? beadsFailed
                ? 'Unknown until the tracked items load.'
                : 'No open questions recorded.'
              : 'No open questions.'}
          </p>
        ) : (
          <ul className="mt-2">
            {decisions.map((cause) => (
              <CauseRow key={cause.id} cause={cause} onOpenTask={onOpenTask} />
            ))}
          </ul>
        )}
      </section>

      {summary.due.length > 0 && <DueWork due={summary.due} now={new Date(now)} onOpenTask={onOpenTask} />}

      {/* Stuck for another reason (always present for tutorial anchors) */}
      <section data-tour="progress-stuck">
        <h2 className="text-sm font-semibold text-(--color-fg)">
          {otherCauses.length > 0 ? 'Stuck for another reason' : noBeads ? 'Stuck' : 'Nothing is stuck'}
        </h2>
        {otherCauses.length === 0 ? (
          <p className="mt-2 border-t border-(--color-border) pt-2 text-xs text-(--color-fg-muted)">
            {noBeads
              ? beadsFailed
                ? 'Unknown until the tracked items load.'
                : 'Checklists do not record what is stuck. Import a plan into Beads to see it here.'
              : 'Nothing marked as blocked or waiting on a circle.'}
          </p>
        ) : (
          <ul className="mt-2">
            {otherCauses.map((cause) => (
              <CauseRow key={cause.id} cause={cause} onOpenTask={onOpenTask} />
            ))}
          </ul>
        )}
      </section>

      {/* Can start next */}
      {!summary.allDone && !noBeads && (
        <section data-tour="progress-next">
          <div className="flex items-center gap-1">
            <h2 className="text-sm font-semibold text-(--color-fg)">Can start next</h2>
            <HelpLink topic="beads.ready" />
          </div>
          {visibleNext.length === 0 ? (
            <p className="mt-2 border-t border-(--color-border) pt-2 text-xs text-(--color-fg-muted)">
              Nothing waiting to be picked up right now.
            </p>
          ) : (
            <>
              <ul className="mt-2">
                {visibleNext.map((item) => (
                  <li key={item.id} className="border-t border-(--color-border) py-2.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onOpenTask(item.id)}
                      className="group block h-auto w-full whitespace-normal border-0 p-0 text-left font-normal hover:bg-transparent active:bg-transparent"
                    >
                      <span className="block text-sm font-medium text-(--color-fg) group-hover:underline">
                        {item.title}
                      </span>
                      <span className="mt-0.5 block text-xs text-(--color-fg-muted)">
                        {item.pieceTitle}
                        {item.unblocks > 0
                          ? `. ${plural(item.unblocks, 'item waits', 'items wait')} for it.`
                          : ''}
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
              {nextItems.length > 3 && (
                <div className="mt-1 progress-print-hide">
                  <Button
                    variant="link"
                    size="xs"
                    onClick={() => setShowMoreNext((v) => !v)}
                    className="text-xs"
                  >
                    {showMoreNext ? 'Show fewer' : 'Show more'}
                  </Button>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </aside>
  )
})

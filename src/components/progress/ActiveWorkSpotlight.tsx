import { useEffect, useState } from 'react'
import type { ActiveItem } from '../../bindings'
import { formatSyncAge, useLiveModeStore } from '../../stores/liveModeStore'
import { Icon } from '../ui/Icon'
import { Button } from '../ui/Button'
import { formatPct, type PieceFigures } from '../../lib/progress/measures'
import { plural } from '../../lib/progress/words'

interface ActiveWorkSpotlightProps {
  activePlans: readonly PieceFigures[]
  activeItems: readonly ActiveItem[]
  totalActiveCount?: number
  isFetching: boolean
  onOpenTask: (id: string) => void
  onOpenPlan: (fig: PieceFigures) => void
}

export function ActiveWorkSpotlight({
  activePlans,
  activeItems,
  totalActiveCount,
  isFetching,
  onOpenTask,
  onOpenPlan,
}: ActiveWorkSpotlightProps) {
  const liveEnabled = useLiveModeStore((s) => s.enabled)
  const intervalMs = useLiveModeStore((s) => s.intervalMs)
  const lastSyncedAt = useLiveModeStore((s) => s.lastSyncedAt)
  const setLiveEnabled = useLiveModeStore((s) => s.setEnabled)
  const [tick, setTick] = useState(0)

  // Refresh the relative sync-age label every 5s while Live Mode is active.
  useEffect(() => {
    if (!liveEnabled) return
    const id = window.setInterval(() => setTick((t) => t + 1), 5_000)
    return () => window.clearInterval(id)
  }, [liveEnabled])

  const syncLabel = tick >= 0 ? formatSyncAge(lastSyncedAt) : ''
  const totalActive = totalActiveCount ?? activeItems.length
  const totalActivePlans = activePlans.length
  const visibleItems = activeItems.slice(0, 8)
  const extraItems = Math.max(0, totalActive - visibleItems.length)

  return (
    <section
      data-tour="progress-active"
      aria-label="Working on now"
      className="progress-now rounded-xl border border-(--color-accent-border) bg-(--color-accent-subtle) p-4 progress-print-avoid-break"
    >
      {/* Header row with vivid active-blue badge + Live Mode sync indicator */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-(--color-accent) px-2 py-0.5 text-xs font-semibold text-(--color-accent-fg)">
            <Icon name="Activity" size="sm" />
            <span>Working on now</span>
          </span>
          <span className="text-sm font-medium text-(--color-fg)">
            {totalActive === 0
              ? 'Nothing is in progress right now'
              : `${plural(totalActive, 'active item')}${
                  totalActivePlans > 0
                    ? ` across ${plural(totalActivePlans, 'open plan or group', 'open plans and groups')}`
                    : ''
                }`}
          </span>
        </div>

        {/* Live Mode status indicator */}
        <div className="flex items-center gap-2 progress-print-hide">
          {liveEnabled ? (
            <span
              role="status"
              aria-live="polite"
              className="inline-flex items-center gap-1.5 rounded-full border border-(--color-accent-border) bg-(--color-surface-raised) px-2.5 py-0.5 text-xs font-medium text-(--color-accent-text)"
            >
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full bg-(--color-accent) progress-live-dot"
              />
              <span>
                Live · every {Math.round(intervalMs / 1000)}s
                {isFetching ? ' · Updating…' : lastSyncedAt ? ` · ${syncLabel}` : ''}
              </span>
            </span>
          ) : (
            <Button
              variant="secondary"
              size="xs"
              onClick={() => setLiveEnabled(true)}
              leadingIcon={<Icon name="Radio" size="sm" className="text-(--color-accent-text)" />}
              className="border-(--color-accent-border) bg-(--color-surface-raised) text-(--color-accent-text)"
            >
              Turn on live updates
            </Button>
          )}
        </div>
      </div>

      {totalActive > 0 && (
        <div className="mt-3 grid gap-3 @wide:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
          {/* Active OpenSpec Plans & Groups */}
          {totalActivePlans > 0 && (
            <div className="min-w-0">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-(--color-accent-text)">
                Active plans right now
              </h3>
              <ul className="mt-1.5 flex flex-wrap gap-2">
                {activePlans.map((fig) => (
                  <li key={fig.piece.key}>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onOpenPlan(fig)}
                      className="h-auto gap-2 rounded-lg border-(--color-accent-border) bg-(--color-surface-raised) px-3 py-1.5 text-left text-xs hover:border-(--color-accent) hover:bg-(--color-surface-hi)"
                    >
                      <span className="inline-flex items-center gap-1 rounded-sm bg-(--color-accent) px-1.5 py-0.5 text-2xs font-semibold text-(--color-accent-fg) tabular-nums">
                        <Icon name="Play" size="sm" />
                        <span>{fig.counts.active}</span>
                      </span>
                      <span className="font-medium text-(--color-fg)">{fig.piece.title}</span>
                      <span className="text-(--color-fg-muted) tabular-nums">
                        {formatPct(fig.unit.done, fig.unit.total)}
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Active Beads right now */}
          <div className={totalActivePlans === 0 ? '@wide:col-span-2 min-w-0' : 'min-w-0'}>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-(--color-accent-text)">
              Active items right now
            </h3>
            <ul className="mt-1.5 grid gap-1.5 @regular:grid-cols-2">
              {visibleItems.map((item) => (
                <li key={item.id} className="min-w-0">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onOpenTask(item.id)}
                    className="group h-auto w-full items-start justify-start gap-2 whitespace-normal rounded-lg border-(--color-accent-border) bg-(--color-surface-raised) px-2.5 py-2 text-left hover:border-(--color-accent) hover:bg-(--color-surface-hi)"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-(--color-accent) text-(--color-accent-fg)"
                    >
                      <Icon name="Play" size="sm" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium text-(--color-fg) group-hover:underline">
                        {item.title}
                      </span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-(--color-fg-muted)">
                        <span className="font-medium text-(--color-accent-text)">
                          {item.status === 'hooked' ? 'Hooked' : 'In progress'}
                        </span>
                        {item.piece_title ? (
                          <span className="truncate">{item.piece_title}</span>
                        ) : (
                          <span>Outside plans</span>
                        )}
                        {item.quiet_days >= 7 && (
                          <span className="font-medium text-(--color-warning-fg)">
                            No recorded change for {item.quiet_days} days
                          </span>
                        )}
                      </span>
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
            {extraItems > 0 && (
              <p className="mt-1.5 text-xs text-(--color-fg-muted)">
                And {plural(extraItems, 'more active item')} across the plans below.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

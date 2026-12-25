import { memo, useEffect, useState } from 'react'
import { useIsFetching } from '@tanstack/react-query'
import type { ActiveItem } from '../../bindings'
import { formatSyncAge, useLiveModeStore } from '../../stores/liveModeStore'
import { Icon } from '../ui/Icon'
import { Button } from '../ui/Button'
import { formatPct, type PieceFigures } from '../../lib/progress/measures'
import { quietFor, type ProgressWindow } from '../../lib/progress/time'
import { plural } from '../../lib/progress/words'

interface ActiveWorkSpotlightProps {
  projectPath?: string | null
  activePlans: readonly PieceFigures[]
  activeItems: readonly ActiveItem[]
  totalActiveCount?: number
  window: ProgressWindow
  onOpenTask: (id: string) => void
  onOpenPlan: (fig: PieceFigures) => void
}

function LiveSyncStatus({ projectPath, intervalMs, lastSyncedAt, syncLabel }: {
  projectPath?: string | null
  intervalMs: number
  lastSyncedAt: number | null
  syncLabel: string
}) {
  const isFetching = useIsFetching({ queryKey: projectPath ? ['progress', projectPath] : ['progress'] }) > 0
  return (
    <span
      role="status"
      aria-live="polite"
      className="inline-flex items-center gap-1.5 rounded-full bg-(--color-surface-hi) px-2.5 py-0.5 text-xs text-(--color-fg)"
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
  )
}

export const ActiveWorkSpotlight = memo(function ActiveWorkSpotlight({
  projectPath,
  activePlans,
  activeItems,
  totalActiveCount,
  window: period,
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
      className="rounded-xl border border-(--color-accent) bg-(--color-surface) p-5 progress-print-avoid-break"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden="true" className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-(--color-accent) text-(--color-accent-fg)">
            <Icon name="Activity" />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-(--color-fg)">Working on now</h2>
            <p className="text-sm text-(--color-fg-muted)">
              {totalActive === 0
                ? 'Nothing is in progress right now'
                : `${plural(totalActive, 'active item')}${
                    totalActivePlans > 0
                      ? ` across ${plural(totalActivePlans, 'open plan or group', 'open plans and groups')}`
                      : ''
                  }`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 progress-print-hide">
          {liveEnabled ? (
            <LiveSyncStatus
              projectPath={projectPath}
              intervalMs={intervalMs}
              lastSyncedAt={lastSyncedAt}
              syncLabel={syncLabel}
            />
          ) : (
            <Button
              variant="secondary"
              size="xs"
              onClick={() => setLiveEnabled(true)}
              leadingIcon={<Icon name="Radio" size="sm" />}
            >
              Turn on live updates
            </Button>
          )}
        </div>
      </div>

      {totalActive > 0 && (
        <div className="mt-5 grid gap-x-8 gap-y-5 @wide:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          {totalActivePlans > 0 && (
            <div className="min-w-0">
              <h3 className="text-xs text-(--color-fg-muted)">Plans</h3>
              <ul className="mt-1">
                {activePlans.map((fig) => (
                  <li key={fig.piece.key}>
                    <Button
                      variant="ghost"
                      onClick={() => onOpenPlan(fig)}
                      className={rowClass}
                    >
                      <Sign />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-(--color-fg)">{fig.piece.title}</span>
                        <span className="block text-xs text-(--color-fg-muted) tabular-nums">
                          {plural(fig.counts.active, 'active item')}, {formatPct(fig.unit.done, fig.unit.total)} done
                        </span>
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className={totalActivePlans === 0 ? '@wide:col-span-2 min-w-0' : 'min-w-0'}>
            <h3 className="text-xs text-(--color-fg-muted)">Items</h3>
            <ul className="mt-1 grid gap-x-4 @regular:grid-cols-2">
              {visibleItems.map((item) => {
                const quiet = quietFor(item.quiet_minutes, period)
                return (
                <li key={item.id} className="min-w-0">
                  <Button
                    variant="ghost"
                    onClick={() => onOpenTask(item.id)}
                    className={rowClass}
                  >
                    <Sign />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-(--color-fg)">{item.title}</span>
                      <span className="block truncate text-xs text-(--color-fg-muted)">
                        {item.status === 'hooked' && 'Hooked, '}{item.piece_title ?? 'Outside plans'}
                      </span>
                      {quiet && (
                        <span className="block text-xs text-(--color-warning-fg)">
                          No recorded change for {quiet}
                        </span>
                      )}
                    </span>
                  </Button>
                </li>
                )
              })}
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
})

const rowClass = '-mx-2 h-auto w-[calc(100%+1rem)] items-start justify-start gap-2.5 border-0 px-2 py-1.5 text-left font-normal whitespace-normal'

/** Says "in progress" without relying on colour. */
function Sign() {
  return <Icon name="CirclePlay" role="img" aria-label="In progress" className="mt-0.5 shrink-0 text-(--color-accent)" />
}

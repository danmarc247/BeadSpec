import { cn } from '../../../lib/cn'

const MAX_WAGONS = 24

/** One wagon per bead, filled when it is done. Long convoys become a plain bar. */
export function ConvoyTrack({ closed, total, label }: { closed: number | null; total: number; label: string }) {
  if (total === 0) return null
  const text = closed === null ? `${label}: ${total} beads, progress not known` : `${label}: ${closed} of ${total} done`
  if (total > MAX_WAGONS) {
    return (
      <div role="img" aria-label={text} className="h-2.5 overflow-hidden rounded-full border border-(--color-border-strong) bg-(--color-bg)">
        <div className="h-full bg-(--color-success)" style={{ width: `${((closed ?? 0) / total) * 100}%` }} />
      </div>
    )
  }
  return (
    <div role="img" aria-label={text} className="flex gap-1">
      {Array.from({ length: total }, (_, at) => (
        <span
          key={at}
          className={cn(
            'h-2.5 max-w-10 flex-1 rounded-xs border',
            at < (closed ?? 0) ? 'border-(--color-success) bg-(--color-success)' : 'border-(--color-border-strong) bg-(--color-bg)',
            closed === null && 'border-dashed',
          )}
        />
      ))}
    </div>
  )
}

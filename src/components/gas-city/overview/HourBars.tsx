import { cn } from '../../../lib/cn'
import { lastHours } from './finished'

/** Finished beads per hour, the present hour at the right. */
export function HourBars({ counts, max, className }: { counts: number[]; max: number; className?: string }) {
  const total = counts.reduce((sum, count) => sum + count, 0)
  return (
    <span role="img" aria-label={`${total} finished ${lastHours(counts.length)}, by hour: ${counts.join(', ')}`} className={cn('flex h-6 items-end gap-0.5', className)}>
      {counts.map((count, i) => (
        <span key={i} title={hourText(counts.length - 1 - i, count)} className="flex h-full w-1.5 items-end border-b border-(--color-border-strong)">
          {count > 0 && <span className="w-full rounded-t-[2px] bg-(--color-chart-done)" style={{ height: `${100 * count / max}%` }} />}
        </span>
      ))}
    </span>
  )
}

const hourText = (ago: number, count: number) => `${ago === 0 ? 'In the last hour' : `${ago} to ${ago + 1} hours ago`}: ${count} finished`

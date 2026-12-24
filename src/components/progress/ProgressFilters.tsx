import type { ViewFiltersHandle } from '../../hooks/useViewFilters'
import type { PieceFigures } from '../../lib/progress/measures'
import { PERIOD_IDS, PERIODS, type ProgressPeriod } from '../../lib/progress/time'
import { cn } from '../../lib/cn'
import { ViewFilterBar } from '../filters/ViewFilterBar'
import { Button } from '../ui/Button'

interface ProgressFiltersProps {
  view: ViewFiltersHandle<PieceFigures>
  period: ProgressPeriod
  onPeriod: (period: ProgressPeriod) => void
}

/** The period of the figures, and the shared filters for the plans. */
export function ProgressFilters({ view, period, onPeriod }: ProgressFiltersProps) {
  return (
    <div className="flex flex-col gap-2 progress-print-hide" data-tour="progress-filters" role="search" aria-label="Filter progress">
      <div role="group" aria-label="Movement period" className="inline-flex self-start rounded-md border border-(--color-border-control) bg-(--color-bg) p-0.5">
        {PERIOD_IDS.map(id => (
          <Button
            key={id}
            variant="ghost"
            size="xs"
            aria-pressed={period === id}
            onClick={() => onPeriod(id)}
            className={cn(
              'h-auto rounded-sm border-0 px-2.5 py-1 text-xs font-medium',
              period === id ? 'bg-(--color-surface-hi) text-(--color-fg)' : 'text-(--color-fg-muted) hover:text-(--color-fg)',
            )}
          >
            {PERIODS[id].label}
          </Button>
        ))}
      </div>
      <ViewFilterBar view={view} className="border-0 p-0" />
    </div>
  )
}

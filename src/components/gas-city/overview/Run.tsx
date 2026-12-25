import { useState } from 'react'
import type { RunRow } from '../../../bindings'
import { cn } from '../../../lib/cn'
import { formatRelative } from '../../../lib/format/date'
import { Icon } from '../../ui/Icon'
import { useCityControls } from '../control/controls'
import { BeadButton } from '../shared/BeadButton'
import { PlainButton } from '../shared/PlainButton'
import { Pill } from '../shared/StatePill'
import { useRunCosts } from '../useGasCity'
import { RunSteps } from './RunSteps'
import { runStatus } from './runText'
import { runCostText } from './usageText'

/** One run of a formula with its state, its cost and its steps. */
export function Run({ run }: { run: RunRow }) {
  const { canChange } = useCityControls()
  const [isOpen, setOpen] = useState(false)
  const costs = useRunCosts()
  const { label, tone } = runStatus(run.status)
  return (
    <li className="px-(--space-panel) py-2 text-sm">
      <div className="flex items-center justify-between gap-3">
        <BeadButton bead={run.bead} />
        <Pill tone={tone}>{label}</Pill>
      </div>
      <p className="mt-0.5 text-xs text-(--color-fg-muted)">
        {run.formula && `Formula ${run.formula}`}{run.target && ` for ${run.target}`}{run.started_at && `, started ${formatRelative(run.started_at)}`}
      </p>
      {!costs.isPending && (
        <p className="mt-0.5 text-xs text-(--color-fg-muted)" title="Estimated by Gas City from list prices">{runCostText(costs.data?.runs.find(other => other.run_id === run.bead.id)?.usage)}</p>
      )}
      {canChange && (
        <PlainButton aria-expanded={isOpen} aria-label={`Steps of ${run.bead.title ?? run.bead.id}`} onClick={() => setOpen(!isOpen)} className="mt-1 gap-2 text-xs text-(--color-fg-muted) hover:text-(--color-fg)">
          <Icon name="ChevronRight" size="sm" className={cn('transition-transform motion-reduce:transition-none', isOpen && 'rotate-90')} />
          Steps
        </PlainButton>
      )}
      {canChange && isOpen && <RunSteps run={run} />}
      {run.error && <p className="mt-1 break-words text-xs text-(--color-danger)">{run.error}</p>}
    </li>
  )
}

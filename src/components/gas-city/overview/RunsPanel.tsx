import { useState } from 'react'
import type { RunRow } from '../../../bindings'
import { cn } from '../../../lib/cn'
import { formatRelative } from '../../../lib/format/date'
import { Icon } from '../../ui/Icon'
import { BeadButton } from '../shared/BeadButton'
import { Nothing, Panel } from '../shared/Panel'
import { PlainButton } from '../shared/PlainButton'
import { Pill } from '../shared/StatePill'
import { Term } from '../shared/Term'
import { useCityControls } from '../control/controls'
import { useRuns } from '../useGasCity'
import { RunSteps } from './RunSteps'
import { runStatus } from './runText'

const SHOWN = 6

export function RunsPanel() {
  const { data, isError, isPending } = useRuns()
  const runs = data?.runs ?? []
  return (
    <Panel title={<>Formula <Term id="run">runs</Term></>} icon="Workflow" aside={runs.length > SHOWN ? `${SHOWN} of ${data?.total}` : undefined}>
      {isPending ? <Nothing icon="Loader">Loading runs</Nothing>
        : isError || !data.available ? <Nothing icon="CircleHelp">Gas City did not list its runs.</Nothing>
        : runs.length === 0 ? <Nothing icon="Workflow">{data.info.partial ? 'Gas City is still collecting its runs.' : 'No formula has run lately.'}</Nothing>
        : (
          <ul className="divide-y divide-(--color-border)">
            {runs.slice(0, SHOWN).map(run => <Run key={run.bead.id} run={run} />)}
          </ul>
        )}
    </Panel>
  )
}

function Run({ run }: { run: RunRow }) {
  const { canChange } = useCityControls()
  const [isOpen, setOpen] = useState(false)
  const { label, tone } = runStatus(run.status)
  return (
    <li className="px-4 py-2.5 text-sm">
      <div className="flex items-center justify-between gap-3">
        <BeadButton bead={run.bead} />
        <Pill tone={tone}>{label}</Pill>
      </div>
      <p className="mt-0.5 text-xs text-(--color-fg-muted)">
        {run.formula && `Formula ${run.formula}`}{run.target && ` for ${run.target}`}{run.started_at && `, started ${formatRelative(run.started_at)}`}
      </p>
      {canChange && (
        <PlainButton aria-expanded={isOpen} aria-label={`Steps of ${run.bead.title ?? run.bead.id}`} onClick={() => setOpen(!isOpen)} className="mt-1 gap-1.5 text-xs text-(--color-fg-muted) hover:text-(--color-fg)">
          <Icon name="ChevronRight" size="sm" className={cn('transition-transform motion-reduce:transition-none', isOpen && 'rotate-90')} />
          Steps
        </PlainButton>
      )}
      {canChange && isOpen && <RunSteps run={run} />}
      {run.error && <p className="mt-1 break-words text-xs text-(--color-danger)">{run.error}</p>}
    </li>
  )
}

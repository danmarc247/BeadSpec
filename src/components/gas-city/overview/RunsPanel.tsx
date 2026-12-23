import type { RunRow } from '../../../bindings'
import { formatRelative } from '../../../lib/format/date'
import { BeadButton } from '../shared/BeadButton'
import { Nothing, Panel } from '../shared/Panel'
import { Pill } from '../shared/StatePill'
import { Term } from '../shared/Term'
import type { Tone } from '../shared/tone'
import { useRuns } from '../useGasCity'

const TONES: Record<string, Tone> = { active: 'info', waiting: 'warning', completed: 'success', failed: 'danger' }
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
  return (
    <li className="px-4 py-2.5 text-sm">
      <div className="flex items-center justify-between gap-3">
        <BeadButton bead={run.bead} />
        <Pill tone={TONES[run.status] ?? 'neutral'}>{run.status}</Pill>
      </div>
      <p className="mt-0.5 text-xs text-(--color-fg-muted)">
        {run.formula && `Formula ${run.formula}`}{run.target && ` for ${run.target}`}{run.started_at && `, started ${formatRelative(run.started_at)}`}
      </p>
      {run.error && <p className="mt-1 break-words text-xs text-(--color-danger)">{run.error}</p>}
    </li>
  )
}

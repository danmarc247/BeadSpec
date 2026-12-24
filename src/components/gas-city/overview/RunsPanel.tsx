import { Nothing, Panel } from '../shared/Panel'
import { Term } from '../shared/Term'
import { useRuns } from '../useGasCity'
import { Run } from './Run'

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

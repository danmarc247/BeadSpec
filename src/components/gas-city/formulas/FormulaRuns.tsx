import { useQuery } from '@tanstack/react-query'
import { commands, unwrap } from '../../../ipc'
import { Run } from '../overview/Run'
import { CitySection, Truncated } from '../shared/CitySection'
import { useCity } from '../shared/cityContext'
import { GAS_CITY_KEY } from '../useGasCity'

/** The latest runs of one formula. */
export function FormulaRuns({ name, rig }: { name: string; rig: string | null }) {
  const { city } = useCity()
  const query = useQuery({
    queryKey: [GAS_CITY_KEY, 'formula-runs', city.path, rig, name],
    queryFn: () => unwrap(commands.listCityFormulaRuns(city.path, rig, name)),
    retry: false,
  })
  return (
    <CitySection query={query} what="the runs">
      {({ runs, total }) => (
        <section aria-label={`Runs of ${name}`} className="space-y-2">
          {runs.length === 0
            ? <p className="text-(--color-fg-muted)">This formula has not run {rig ? `in ${rig}` : 'in the city itself'} yet.</p>
            : <ul className="divide-y divide-(--color-border) rounded-md border border-(--color-border)">{runs.map(run => <Run key={run.bead.id} run={run} />)}</ul>}
          <Truncated shown={runs.length} total={total} what="runs" />
        </section>
      )}
    </CitySection>
  )
}

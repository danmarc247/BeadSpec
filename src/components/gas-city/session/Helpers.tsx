import { useId, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { SessionTurn } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { ErrorState } from '../../ui/ErrorState'
import { Skeleton } from '../../ui/Skeleton'
import { selectClass } from '../formulas/useCityFormulas'
import { useCity } from '../shared/cityContext'
import { GAS_CITY_KEY } from '../useGasCity'

/** The helpers that the agent of a session has started itself. */
export function useHelpers(session: string) {
  const { city } = useCity()
  return useQuery({
    queryKey: [GAS_CITY_KEY, 'helpers', city.path, session],
    queryFn: () => unwrap(commands.listSessionHelpers(city.path, session)),
    refetchInterval: 60_000, retry: false,
  }).data ?? []
}

export function Helpers({ session, helpers, children }: { session: string; helpers: readonly string[]; children: (turns: SessionTurn[], name: string) => ReactNode }) {
  const { city } = useCity()
  const id = useId()
  const [chosen, choose] = useState(helpers[helpers.length - 1])
  const query = useQuery({
    queryKey: [GAS_CITY_KEY, 'helper', city.path, session, chosen],
    queryFn: () => unwrap(commands.readSessionHelper(city.path, session, chosen)),
    refetchInterval: 15_000, retry: false,
  })
  return (
    <>
      <div className="shrink-0 space-y-1 px-5 pt-3 text-sm">
        <p className="text-(--color-fg-muted)">The agent started these helpers for parts of its work. You can read along, but not write to them.</p>
        <label htmlFor={id} className="flex flex-wrap items-center gap-2">Helper
          <select id={id} className={selectClass} value={chosen} onChange={event => choose(event.target.value)}>
            {helpers.map(helper => <option key={helper}>{helper}</option>)}
          </select>
        </label>
      </div>
      {query.data ? children(query.data, chosen)
        : query.error ? <ErrorState title="The helper could not be read" description={errorMessage(query.error)} retry={() => void query.refetch()} />
        : <div role="status" aria-label="Reading the helper" className="p-5"><Skeleton className="h-16 w-full" /></div>}
    </>
  )
}

import { useEffect, type ReactNode } from 'react'
import { useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import type { SectionInfo } from '../../../bindings'
import { Button } from '../../ui/Button'
import { ErrorState } from '../../ui/ErrorState'
import { Icon } from '../../ui/Icon'
import { Skeleton } from '../../ui/Skeleton'
import { GAS_CITY_KEY } from '../useGasCity'
import { covers, needsMissingGc, useCity, type Consent } from './cityContext'
import { Problems } from './Problems'

/** Loading, error, incomplete and "would start something" states around one answer. */
export function CitySection<T extends { info: SectionInfo }>({ query, needs = 'none', what, skeleton, children }: {
  query: UseQueryResult<T>
  needs?: Consent
  /** What this part shows, as in "Load agents". */
  what: string
  /** Keeps the places of what comes, so that nothing jumps. */
  skeleton?: ReactNode
  children: (data: T) => ReactNode
}) {
  const { city } = useCity()
  const queryClient = useQueryClient()
  // Each part asks for the city's state too, so it can know it before the page does.
  const state = query.data?.info.state
  useEffect(() => {
    if (state && state !== city.state) void queryClient.invalidateQueries({ queryKey: [GAS_CITY_KEY, 'list'] })
  }, [state, city.state, queryClient])

  if (query.isPending) return <SectionSkeleton what={what}>{skeleton}</SectionSkeleton>
  if (query.isError) {
    return <ErrorState title={`Could not read ${what}`} description={errorText(query.error)} retry={() => void query.refetch()} />
  }
  const { info } = query.data
  return (
    <div className="space-y-4">
      {info.needs_details && <LoadDetails needs={needs} what={what} loading={query.isFetching} />}
      {info.partial
        ? <Problems folded title="Gas City could not read everything. Missing values are unknown and do not mean zero." problems={info.problems} />
        : info.problems.length > 0 && <Problems title="There is a problem with this city." problems={info.problems} />}
      {children(query.data)}
    </div>
  )
}

const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)

function SectionSkeleton({ what, children }: { what: string; children?: ReactNode }) {
  return (
    <div role="status" aria-label={`Loading ${what}`} className="space-y-3">
      {children ?? <>
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-4/5" />
      </>}
    </div>
  )
}

/** Nothing is started before the user has read what it would be. */
function LoadDetails({ needs, what, loading }: { needs: Consent; what: string; loading: boolean }) {
  const { city, gc, consent, allow } = useCity()
  if (covers(consent, needs) || city.state === 'starting' || needsMissingGc(city, gc)) return null
  const several = needs === 'all' && city.rigs.length > 0
  const rigs = city.rigs.length === 1 ? 'rig' : `${city.rigs.length} rigs`
  const effect = several
    ? `the databases of the city and its ${rigs}, about 200 MB of memory each. They keep running until you stop the city.`
    : 'the city’s database, about 200 MB of memory. It keeps running until you stop the city.'
  const remote = city.state === 'remote'
  const question = remote ? `Load ${what} from the other computer?`
    : city.state === 'api_unreachable' ? `Load ${what} without waiting for an answer?`
    : `Load ${what} while the city is off?`
  const start = remote ? 'gc runs there. If the city is off, this starts'
    : city.state === 'api_unreachable' ? 'If the city is off, this starts'
    : 'This starts'
  return (
    <section aria-label={`Load ${what}`} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-(--color-info)/40 bg-(--color-info)/10 p-4">
      <div className="flex min-w-0 max-w-2xl gap-3">
        <Icon name="Database" className="mt-0.5 shrink-0 text-(--color-info)" />
        <div className="text-sm">
          <p className="font-medium text-(--color-fg)">{question}</p>
          <p className="mt-1 text-(--color-fg-muted)">
            {start} {effect} No agents start.
          </p>
        </div>
      </div>
      <Button variant="primary" size="sm" loading={loading} onClick={() => allow(needs)}>Load {what}</Button>
    </section>
  )
}

export function Truncated({ shown, total, what }: { shown: number; total: number; what: string }) {
  if (shown >= total) return null
  return <p className="text-xs text-(--color-fg-muted)">Showing the first {shown} of {total} {what}. Use the Gas City dashboard to see all.</p>
}

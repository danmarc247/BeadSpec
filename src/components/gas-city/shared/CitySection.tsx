import { useState, type ReactNode } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import type { SectionInfo } from '../../../bindings'
import { Button } from '../../ui/Button'
import { ErrorState } from '../../ui/ErrorState'
import { Icon } from '../../ui/Icon'
import { Skeleton } from '../../ui/Skeleton'
import { covers, useCity, type Consent } from './cityContext'

/** Loading, error, incomplete and "would start something" states around one answer. */
export function CitySection<T extends { info: SectionInfo }>({ query, needs = 'none', what, children }: {
  query: UseQueryResult<T>
  needs?: Consent
  /** What this part shows, as in "Load agents". */
  what: string
  children: (data: T) => ReactNode
}) {
  if (query.isPending) return <SectionSkeleton what={what} />
  if (query.isError) {
    return <ErrorState title={`Could not read ${what}`} description={errorText(query.error)} retry={() => void query.refetch()} />
  }
  const { info } = query.data
  return (
    <div className="space-y-4">
      {info.needs_details && <LoadDetails needs={needs} what={what} loading={query.isFetching} />}
      {info.partial && <Problems problems={info.problems} />}
      {children(query.data)}
    </div>
  )
}

const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)

function SectionSkeleton({ what }: { what: string }) {
  return (
    <div role="status" aria-label={`Loading ${what}`} className="space-y-3">
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-4/5" />
    </div>
  )
}

/** Nothing is started before the user has read what it would be. */
function LoadDetails({ needs, what, loading }: { needs: Consent; what: string; loading: boolean }) {
  const { city, consent, allow } = useCity()
  if (covers(consent, needs)) return null
  const several = needs === 'all' && city.rigs.length > 0
  const rigs = city.rigs.length === 1 ? 'rig' : `${city.rigs.length} rigs`
  const effect = several
    ? `the databases of the city and its ${rigs}, about 200 MB of memory each. They keep running until you stop the city.`
    : 'the city’s database, about 200 MB of memory. It keeps running until you stop the city.'
  const remote = city.state === 'remote'
  return (
    <section aria-label={`Load ${what}`} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-(--color-info)/40 bg-(--color-info)/10 p-4">
      <div className="flex min-w-0 max-w-2xl gap-3">
        <Icon name="Database" className="mt-0.5 shrink-0 text-(--color-info)" />
        <div className="text-sm">
          <p className="font-medium text-(--color-fg)">
            {remote ? `Load ${what} from the other computer?` : `Load ${what} while the city is off?`}
          </p>
          <p className="mt-1 text-(--color-fg-muted)">
            {remote ? 'gc runs there. If the city is off, this starts' : 'This starts'} {effect} No agents start.
          </p>
        </div>
      </div>
      <Button variant="primary" size="sm" loading={loading} onClick={() => allow(needs)}>Load {what}</Button>
    </section>
  )
}

function Problems({ problems }: { problems: string[] }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded-lg border border-(--color-warning)/40 bg-(--color-warning)/10 px-3 py-2 text-sm text-(--color-fg)">
      <div className="flex flex-wrap items-center gap-2">
        <Icon name="TriangleAlert" size="sm" className="text-(--color-warning)" />
        <span>Gas City could not read everything. What is missing here is unknown, not zero.</span>
        {problems.length > 0 && (
          <Button variant="link" size="xs" className="h-auto" aria-expanded={open} onClick={() => setOpen(value => !value)}>
            {open ? 'Hide details' : 'Details'}
          </Button>
        )}
      </div>
      {open && (
        <ul className="mt-2 list-disc space-y-1 break-words pl-8 text-xs text-(--color-fg-muted)">
          {problems.map(problem => <li key={problem}>{problem}</li>)}
        </ul>
      )}
    </div>
  )
}

export function Truncated({ shown, total, what }: { shown: number; total: number; what: string }) {
  if (shown >= total) return null
  return <p className="text-xs text-(--color-fg-muted)">Showing the first {shown} of {total} {what}. Use the Gas City dashboard to see all.</p>
}

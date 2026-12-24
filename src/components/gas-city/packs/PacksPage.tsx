import { useMemo, useState } from 'react'
import type { CityPack, CitySummary, GcInstall, PackCatalogue } from '../../../bindings'
import { useAppStateValue } from '../../../contexts/HashStateContext'
import { errorMessage } from '../../../lib/errorMessage'
import { formatRelative } from '../../../lib/format/date'
import { Button } from '../../ui/Button'
import { ErrorState } from '../../ui/ErrorState'
import { Icon } from '../../ui/Icon'
import { Skeleton } from '../../ui/Skeleton'
import { Fold } from '../shared/Panel'
import { AccessList } from './AccessList'
import { InThisCity } from './InThisCity'
import { canChange } from './packChange'
import { PackChangeDialog, type PackRequest } from './PackChangeDialog'
import { PackDetails } from './PackDetails'
import { packRows } from './packModel'
import { PublishPack } from './PublishPack'
import { RegistryList } from './RegistryList'
import { RegistrySettings } from './RegistrySettings'
import { useCatalogue, useCityPacks, useNewestContents, useOpenPack } from './usePacks'

const NO_PACKS: CityPack[] = []

/** The packs of a city and the registry, or one pack. It also works without a city. */
export function PacksPage({ city, gc }: { city: CitySummary | null; gc: GcInstall }) {
  const [change, setChange] = useState<PackRequest | null>(null)
  const open = useAppStateValue(state => state.gasCityPack)
  const openPack = useOpenPack()
  const { query, refresh } = useCatalogue()
  const cityPacks = useCityPacks(city)
  const contents = useNewestContents(query.data)
  const used = cityPacks.data?.packs ?? NO_PACKS
  const rows = useMemo(() => packRows(query.data?.packs ?? [], contents.lookups, used), [query.data, contents.lookups, used])
  // The list puts the focus back on the pack that was open.
  const [last, setLast] = useState<string | null>(null)
  if (open !== undefined && open !== last) setLast(open)

  const local = city && canChange(city, gc) ? city : null
  const dialog = change && local && <PackChangeDialog request={change} city={local} rows={rows} onClose={() => setChange(null)} />

  if (open !== undefined) {
    if (query.isPending) return <PageSkeleton label="Loading the pack" />
    const row = rows.find(({ pack }) => pack.id === open)
    if (row) return <><PackDetails key={open} row={row} rows={rows} city={city} gc={gc} loading={contents.loading} onBack={() => openPack(null)} onChange={setChange} />{dialog}</>
    return (
      <ErrorState
        title={`${open} is not in the list`}
        description={query.data?.packs.length ? 'The registry has no pack with this name. It may have been renamed or withdrawn.' : reasonOf(query.data, query.error)}
        action={<Button size="sm" onClick={() => openPack(null)}>All packs</Button>}
      />
    )
  }

  return (
    <div className="space-y-5" data-tour="packs">
      <Introduction />
      {city && <InThisCity city={city} gc={gc} query={cityPacks} rows={rows} onOpen={openPack} onChange={setChange} />}
      {local && <AccessList city={local} />}
      {gc.found && city?.state !== 'remote' && (
        <>
          {query.data && <RegistrySettings catalogue={query.data} />}
          <Fold summary="Publish a pack"><div className="p-4 text-sm"><PublishPack /></div></Fold>
        </>
      )}
      {dialog}
      {query.isPending ? <PageSkeleton label="Loading the registry" />
        : rows.length === 0 ? <NoRegistry reason={reasonOf(query.data, query.error)} busy={refresh.isPending} onRetry={() => refresh.mutate()} />
        : (
          <RegistryList
            rows={rows} loading={contents.loading} hasCity={city !== null} focus={last} onOpen={openPack}
            aside={<Freshness catalogue={query.data!} busy={refresh.isPending} onRefresh={() => refresh.mutate()} />}
          />
        )}
    </div>
  )
}

const reasonOf = (catalogue: PackCatalogue | undefined, error: unknown) => `${catalogue?.problem ?? errorMessage(error)}.`

function Introduction() {
  return (
    <div className="space-y-3">
      <p className="max-w-4xl text-pretty text-sm text-(--color-fg-muted)">
        A <strong className="font-medium text-(--color-fg)">pack</strong> is a ready-made addition to a city: agents, formulas, orders and commands that others wrote for a certain job.
      </p>
      <Fold summary="How packs work">
        <dl className="grid gap-x-8 gap-y-4 px-4 py-4 text-sm @2xl:grid-cols-3">
          {FACTS.map(({ title, text }) => (
            <div key={title}>
              <dt className="font-medium">{title}</dt>
              <dd className="mt-1 text-(--color-fg-muted)">{text}</dd>
            </div>
          ))}
        </dl>
      </Fold>
    </div>
  )
}

const FACTS = [
  { title: 'Adding a pack', text: 'Gas City downloads its files and writes one entry into the settings of the city. The pack then applies to the whole city or to one rig. A running city uses it after some seconds.' },
  { title: 'What it may do', text: 'A pack contains programs that run on the computer of the city with your rights. The page of each pack lists them and says when they run. Add only packs whose makers you trust.' },
  { title: 'Going back', text: 'A pack can be removed at any time. Its agents, formulas, orders and commands are then gone from the city. The work that was done with them stays.' },
]

function Freshness({ catalogue, busy, onRefresh }: { catalogue: PackCatalogue; busy: boolean; onRefresh: () => void }) {
  return (
    <span className="flex flex-wrap items-center justify-end gap-x-2">
      <span role={catalogue.problem ? 'status' : undefined}>
        {catalogue.problem && `${catalogue.problem}. Saved list `}
        {!catalogue.problem && 'Read '}
        {catalogue.read_at && (catalogue.problem ? `from ${formatRelative(catalogue.read_at)}` : formatRelative(catalogue.read_at))}
      </span>
      <Button size="xs" variant="ghost" loading={busy} leadingIcon={<Icon name="RefreshCw" size="sm" />} onClick={onRefresh}>Read again</Button>
    </span>
  )
}

function NoRegistry({ reason, busy, onRetry }: { reason: string; busy: boolean; onRetry: () => void }) {
  return (
    <section aria-label="Registry" className="flex flex-col items-start gap-3 rounded-lg bg-(--color-surface) p-6 shadow-(--shadow-panel)">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-(--color-surface-hi) text-(--color-fg-subtle)"><Icon name="ServerOff" /></span>
        <div role="status">
          <h3 className="font-semibold">The list of packs is not available</h3>
          <p className="text-sm text-(--color-fg-muted)">{reason}</p>
        </div>
      </div>
      <p className="max-w-2xl text-sm text-(--color-fg-muted)">BeadSpec+ reads the list from registry.gascity.com and keeps a copy, so after the first time it is also shown without a connection. The packs that a city already has continue to work.</p>
      <Button size="sm" loading={busy} onClick={onRetry}>Try again</Button>
    </section>
  )
}

function PageSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  )
}


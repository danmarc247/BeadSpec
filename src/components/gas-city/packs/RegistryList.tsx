import { useEffect, useRef, type ReactNode } from 'react'
import { useViewFilters } from '../../../hooks/useViewFilters'
import { NoMatches } from '../../filters/NoMatches'
import { ViewFilterBar } from '../../filters/ViewFilterBar'
import { Pill } from '../shared/StatePill'
import { Panel } from '../shared/Panel'
import { packFilters } from './packFilters'
import { type PackRow } from './packModel'
import { PackPicture, PartCounts } from './parts'

/** Every pack of the registry, to search and to open. */
export function RegistryList({ rows, loading, hasCity, focus, onOpen, aside }: {
  rows: PackRow[]
  /** The contents are still being read. */
  loading: boolean
  hasCity: boolean
  /** The pack whose page was open before. */
  focus: string | null
  onOpen: (name: string) => void
  aside: ReactNode
}) {
  const view = useViewFilters('packs', packFilters, rows)
  const list = useRef<HTMLUListElement>(null)
  const wanted = useRef(focus)
  useEffect(() => {
    if (wanted.current === null) return
    list.current?.querySelector<HTMLElement>(`[data-pack="${CSS.escape(wanted.current)}"]`)?.focus()
    wanted.current = null
  }, [])

  return (
    <Panel title="All packs in the registry" icon="Package" aside={aside} tour="pack-registry" className="overflow-hidden">
      <ViewFilterBar view={view} />
      {view.rows.length === 0 ? <NoMatches view={view} /> : (
        <ul ref={list} aria-label="Packs" className="grid gap-px bg-(--color-border) @3xl:grid-cols-2">
          {view.rows.map(row => <PackCell key={row.pack.name} row={row} loading={loading} hasCity={hasCity} onOpen={onOpen} />)}
          {view.rows.length % 2 === 1 && <li aria-hidden className="hidden bg-(--color-surface) @3xl:block" />}
        </ul>
      )}
    </Panel>
  )
}

function PackCell({ row: { pack, lookup, used }, loading, hasCity, onOpen }: { row: PackRow; loading: boolean; hasCity: boolean; onOpen: (name: string) => void }) {
  const id = `pack-${pack.name.replace(/\W/g, '-')}`
  return (
    <li className="min-w-0 bg-(--color-surface)">
      <button
        type="button"
        data-pack={pack.name}
        aria-labelledby={`${id}-name`}
        aria-describedby={`${id}-text`}
        onClick={() => onOpen(pack.name)}
        className="flex h-full w-full items-start gap-3 px-4 py-3.5 text-left -outline-offset-2 transition-colors duration-(--dur-1) hover:bg-(--color-surface-hi)"
      >
        <PackPicture contents={lookup?.contents} />
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="flex min-w-0 items-center gap-2">
            <span id={`${id}-name`} className="truncate text-sm font-semibold text-(--color-fg)">{pack.name}</span>
            <span className="shrink-0 text-xs text-(--color-fg-subtle)">{pack.releases[0].version}</span>
            {hasCity && used.length > 0 && <Pill tone="success" className="ml-auto">In this city</Pill>}
            {lookup?.problem === 'gone' && <Pill tone="neutral" className="ml-auto">Not available</Pill>}
          </span>
          <span id={`${id}-text`} className="flex flex-col gap-1.5">
            <span className="line-clamp-2 text-sm text-(--color-fg-muted)">{pack.description}</span>
            <PartCounts contents={lookup?.contents} loading={loading} />
            {!pack.maintained && <span className="text-xs text-(--color-fg-subtle)">From the community{pack.publisher && `, by ${pack.publisher}`}</span>}
          </span>
        </span>
      </button>
    </li>
  )
}

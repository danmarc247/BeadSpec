import { Inspect, Operations } from '../operations/Operations'
import { useId, useState } from 'react'
import type { CityConvoys, ConvoyRow } from '../../../bindings'
import { formatRelative } from '../../../lib/format/date'
import { Card } from '../../ui/Card'
import { Icon } from '../../ui/Icon'
import { cn } from '../../../lib/cn'
import { BeadButton } from '../shared/BeadButton'
import { CitySection, Truncated } from '../shared/CitySection'
import { CopyCommand } from '../shared/CopyCommand'
import { gcCommand } from '../shared/commands'
import { matches } from '../shared/matches'
import { Nothing } from '../shared/Panel'
import { SearchField } from '../shared/SearchField'
import { Pill } from '../shared/StatePill'
import { Term } from '../shared/Term'
import type { Tone } from '../shared/tone'
import { useCity } from '../shared/cityContext'
import { useConvoy, useConvoys } from '../useGasCity'
import { ConvoyTrack } from './ConvoyTrack'
import { PlainButton } from '../shared/PlainButton'

export function ConvoysTab() {
  const [search, setSearch] = useState('')
  const query = useConvoys()
  return (
    <CitySection query={query} needs="all" what="convoys">
      {data => <ConvoyList data={data} search={search} onSearch={setSearch} />}
    </CitySection>
  )
}

function ConvoyList({ data, search, onSearch }: { data: CityConvoys; search: string; onSearch: (value: string) => void }) {
  const found = data.convoys.filter(convoy => matches(search, convoy.bead.title, convoy.bead.id, convoy.bead.rig))
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-(--color-fg-muted)">
          A <Term id="convoy">convoy</Term> follows a group of beads until all are done. Gas City also makes one each time you <Term id="sling">sling</Term> a bead.
        </p>
        {data.convoys.length > 0 && <SearchField label="Search convoys" value={search} onChange={onSearch} />}
      </div>
      <Inspect report="stranded" />
      <Truncated shown={data.convoys.length} total={data.total} what="convoys" />
      {found.length > 0 && <ul className="space-y-2">{found.map(convoy => <Convoy key={convoy.bead.id} convoy={convoy} />)}</ul>}
      {found.length === 0 && !data.info.needs_details && (
        <Card><Nothing icon="Truck">{search ? 'No convoy matches your search.' : 'No open convoys.'}</Nothing></Card>
      )}
    </>
  )
}

function Convoy({ convoy }: { convoy: ConvoyRow }) {
  const [open, setOpen] = useState(false)
  const panel = useId()
  const { bead, closed, total } = convoy
  // Slinging names a convoy after its bead, as in "sling-al-ss7".
  const slung = /^sling-(.+)$/.exec(bead.title ?? '')?.[1]
  const title = slung ? `Work on ${slung}` : bead.title ?? bead.id
  return (
    <li data-tour="gas-city-convoy" data-tour-item={bead.id} className="rounded-lg border border-(--color-border) bg-(--color-surface)">
      <PlainButton
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen(value => !value)}
        className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-lg px-4 py-3 text-left hover:bg-(--color-surface-hi)"
      >
        <Icon name="ChevronRight" size="sm" className={cn('text-(--color-fg-subtle) transition-transform motion-reduce:transition-none', open && 'rotate-90')} />
        <span className="flex min-w-0 items-baseline gap-2 text-sm">
          <span className="truncate font-medium">{title}</span>
          <span className="shrink-0 font-mono text-2xs text-(--color-fg-muted)">{bead.id}</span>
          {bead.rig && <span className="shrink-0 text-xs text-(--color-fg-muted)">{bead.rig}</span>}
        </span>
        <span className="text-sm tabular-nums text-(--color-fg-muted)">
          {closed === null ? `${total} ${total === 1 ? 'bead' : 'beads'}` : `${closed} of ${total} done`}
        </span>
        <span className="col-start-2 col-end-4"><ConvoyTrack closed={closed} total={total} label={title} /></span>
      </PlainButton>
      {open && <div id={panel} data-tour="gas-city-convoy-beads" data-tour-item={bead.id} className="border-t border-(--color-border)"><ConvoyBeads id={bead.id} started={convoy.created_at} /></div>}
    </li>
  )
}

const STATUS: Record<string, { tone: Tone; label: string }> = {
  open: { tone: 'neutral', label: 'Waiting' },
  in_progress: { tone: 'info', label: 'In progress' },
  blocked: { tone: 'danger', label: 'Blocked' },
  closed: { tone: 'success', label: 'Done' },
}

function ConvoyBeads({ id, started }: { id: string; started: string | null }) {
  const { city } = useCity()
  const query = useConvoy(id)
  return (
    <div className="p-4">
      <CitySection query={query} needs="all" what="this convoy">
        {data => (
          <>
            {data.members.length === 0
              ? <p className="text-sm text-(--color-fg-muted)">Its beads could not be listed.</p>
              : (
                <ul className="divide-y divide-(--color-border) text-sm">
                  {data.members.map(({ bead, assignee }) => {
                    const status = STATUS[bead.status ?? ''] ?? { tone: 'neutral' as const, label: bead.status ?? 'Unknown' }
                    return (
                      <li key={bead.id} className="flex items-center justify-between gap-4 py-2 first:pt-0">
                        <BeadButton bead={bead} />
                        <span className="flex shrink-0 items-center gap-3">
                          {assignee && <span className="max-w-48 truncate text-xs text-(--color-fg-muted)" title={assignee}>{assignee}</span>}
                          <Pill tone={status.tone}>{status.label}</Pill>
                        </span>
                      </li>
                    )
                  })}
                </ul>
              )}
            {data.truncated && <p className="text-xs text-(--color-fg-muted)">Only the first {data.members.length} beads are shown.</p>}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <Operations id={id} options={['add_item', 'remove_item', 'land', 'close_convoy']} />
              <CopyCommand label="The same in a terminal" command={gcCommand(city.path, 'convoy', 'status', id)} />
              {started && <p className="text-xs text-(--color-fg-muted)">Started {formatRelative(started)}</p>}
            </div>
          </>
        )}
      </CitySection>
    </div>
  )
}

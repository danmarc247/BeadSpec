import { useId, useState } from 'react'
import type { CityConvoys, ConvoyRow } from '../../../bindings'
import { openConvoyRequest } from '../../../stores/cityDispatch'
import { CommandAction } from '../../cli/CommandAction'
import { Button } from '../../ui/Button'
import { useCityControls } from '../control/controls'
import { Operations } from '../operations/Operations'
import { formatRelative } from '../../../lib/format/date'
import { Card } from '../../ui/Card'
import { Icon } from '../../ui/Icon'
import { cn } from '../../../lib/cn'
import { BeadButton } from '../shared/BeadButton'
import { CitySection, Truncated } from '../shared/CitySection'
import { CopyCommand } from '../shared/CopyCommand'
import { gcCommand } from '../shared/commands'
import { matches } from '../shared/matches'
import { Fold, Nothing } from '../shared/Panel'
import { SearchField } from '../shared/SearchField'
import { Pill } from '../shared/StatePill'
import { Term } from '../shared/Term'
import type { Tone } from '../shared/tone'
import { useCity, useCityPlace } from '../shared/cityContext'
import { useConvoy, useConvoys } from '../useGasCity'
import { ConvoyCommands, ConvoyFacts } from './ConvoySettings'
import { ConvoyTrack } from './ConvoyTrack'
import { convoyTitle } from './convoyDraft'
import { Unassigned } from './Unassigned'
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
  const { city, project } = useCity()
  const { canChange } = useCityControls()
  const place = useCityPlace()
  const isPart = project?.matches.some(({ city_path }) => city_path === city.path) ?? false
  const found = data.convoys.filter(convoy => matches(search, convoy.bead.title, convoy.bead.id, convoy.bead.rig))
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-(--color-fg-muted)">
          A <Term id="convoy">convoy</Term> follows a group of beads until all are done. Gas City also makes one each time you <Term id="sling">sling</Term> a bead.
        </p>
        {data.convoys.length > 0 && <SearchField label="Search convoys" value={search} onChange={onSearch} />}
      </div>
      {canChange && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="primary" leadingIcon={<Icon name="Plus" size="sm" />} onClick={() => openConvoyRequest({ project: isPart ? place.projectPath : null, city: city.path, issues: [] })}>Create convoy…</Button>
          <CommandAction program="gc" command="convoy check" place={place} intro={<p>Gas City looks at all convoys and closes those whose issues are all done. Convoys that are kept open by hand stay open.</p>}>
            Close finished convoys…
          </CommandAction>
        </div>
      )}
      {canChange && <Unassigned convoys={data.convoys} />}
      <Truncated shown={data.convoys.length} total={data.total} what="convoys" />
      {found.length > 0 && <ul className="space-y-2">{found.map(convoy => <Convoy key={convoy.bead.id} convoy={convoy} />)}</ul>}
      {found.length === 0 && !data.info.needs_details && (
        <Card><Nothing icon="Truck">{search ? 'No convoy matches your search.' : 'No open convoys.'}</Nothing></Card>
      )}
      {canChange && <CleanUp />}
    </>
  )
}

/** Leftovers of an issue that was sent to agents. The first step only shows them. */
function CleanUp() {
  const place = useCityPlace()
  return (
    <Fold summary="Clean up after an issue">
      <div className="space-y-3 p-4 text-sm">
        <p className="text-(--color-fg-muted)">When an issue was sent more than once, old runs can keep it from being sent again. They can be closed here, and the issue can be opened again afterwards.</p>
        <div className="flex flex-wrap gap-2">
          <CommandAction
            program="gc" command="convoy delete-source" place={place} fields={['source-bead-id']} intro={<p>This shows which runs belong to an issue. Nothing is changed in this step.</p>}
            next={[
              { label: 'Close runs…', preset: { flags: { apply: 'true' } }, intro: <p>All runs that were found are closed, also unfinished ones.</p> },
              { label: 'Delete runs…', preset: { flags: { apply: 'true', delete: 'true' } }, intro: <p>All runs that were found are closed and their steps are deleted from the database.</p> },
            ]}
          >
            Find runs of an issue…
          </CommandAction>
          <CommandAction program="gc" command="convoy reopen-source" place={place} fields={['source-bead-id']} intro={<p>The issue becomes open work again after its runs were closed. An agent that looks for work can take it, which can cost money.</p>}>
            Open an issue again…
          </CommandAction>
        </div>
      </div>
    </Fold>
  )
}

function Convoy({ convoy }: { convoy: ConvoyRow }) {
  const [open, setOpen] = useState(false)
  const panel = useId()
  const { bead, closed, total } = convoy
  const title = convoyTitle(bead)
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
  const { canChange } = useCityControls()
  const query = useConvoy(id)
  return (
    <div className="p-4">
      <CitySection query={query} needs="all" what="this convoy">
        {data => (
          <>
            <ConvoyFacts convoy={data} />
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
              <Operations id={id} options={['add_item', 'remove_item', 'close_convoy']} />
              {canChange && <ConvoyCommands convoy={data} />}
              <CopyCommand label="The same in a terminal" command={gcCommand(city.path, 'convoy', 'status', id)} />
              {started && <p className="text-xs text-(--color-fg-muted)">Started {formatRelative(started)}</p>}
            </div>
          </>
        )}
      </CitySection>
    </div>
  )
}

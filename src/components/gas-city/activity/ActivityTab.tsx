import { useState } from 'react'
import type { CityActivity, CityEventRow } from '../../../bindings'
import { cn } from '../../../lib/cn'
import { formatAbsolute } from '../../../lib/format/date'
import { Card } from '../../ui/Card'
import { Icon } from '../../ui/Icon'
import { BeadButton } from '../shared/BeadButton'
import { CitySection } from '../shared/CitySection'
import { matches } from '../shared/matches'
import { Nothing } from '../shared/Panel'
import { SearchField } from '../shared/SearchField'
import { useCityStream } from '../useCityStream'
import { useActivity } from '../useGasCity'
import { eventIcon, eventText } from './eventText'

export function ActivityTab() {
  const [routine, setRoutine] = useState(false)
  const [search, setSearch] = useState('')
  const query = useActivity(routine)
  const live = useCityStream(null, query.data?.info.state === 'running', query.refetch)
  return (
    <CitySection query={query} what="activity">
      {data => (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm text-(--color-fg-muted)">
              <input type="checkbox" checked={routine} onChange={event => setRoutine(event.target.checked)} className="h-4 w-4 accent-(--color-accent)" />
              Show housekeeping{!routine && data.hidden > 0 && ` (${data.hidden} hidden)`}
            </label>
            {live && <span className="text-xs text-(--color-fg-muted)">Live updates</span>}
            <SearchField label="Search activity" value={search} onChange={setSearch} />
          </div>
          <Timeline data={data} search={search} />
        </>
      )}
    </CitySection>
  )
}

function Timeline({ data, search }: { data: CityActivity; search: string }) {
  const found = data.events.filter(event => matches(search, eventText(event), event.kind, event.detail, event.actor, event.bead?.id, event.bead?.title))
  const days = new Map<string, CityEventRow[]>()
  for (const event of found) {
    const day = event.at ? formatAbsolute(event.at) : 'No date'
    days.set(day, [...(days.get(day) ?? []), event])
  }
  if (found.length === 0) {
    return <Card><Nothing icon="Activity">{search ? 'No activity matches your search.' : data.hidden > 0 ? 'Only housekeeping lately.' : data.info.partial ? 'The activity could not be read.' : 'Nothing has happened in this city yet.'}</Nothing></Card>
  }
  return (
    <>
      {[...days].map(([day, events]) => (
        <section key={day} aria-label={day}>
          <h3 className="mb-2 text-xs font-medium text-(--color-fg-muted)">{day}</h3>
          <Card>
            <ol className="divide-y divide-(--color-border)">{events.map(event => <Event key={event.key} event={event} />)}</ol>
          </Card>
        </section>
      ))}
      <p className="text-xs text-(--color-fg-muted)">
        {data.truncated ? 'Older events are in the Gas City dashboard.' : 'These are the latest events Gas City kept.'}
      </p>
    </>
  )
}

const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })

function Event({ event }: { event: CityEventRow }) {
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 px-4 py-2.5 text-sm">
      <Icon name={eventIcon(event)} size="sm" className={cn('mt-0.5', event.failure ? 'text-(--color-danger)' : 'text-(--color-fg-subtle)')} />
      <div className="min-w-0">
        <p className="break-words" title={event.kind}>{eventText(event)}</p>
        {event.detail && event.detail !== event.bead?.title && <p className="mt-0.5 break-words text-xs text-(--color-fg-muted)">{event.detail}</p>}
        {event.bead && <BeadButton bead={event.bead} className="mt-0.5" />}
      </div>
      {event.at && <time dateTime={event.at} className="text-xs tabular-nums text-(--color-fg-muted)">{time.format(new Date(event.at))}</time>}
    </li>
  )
}

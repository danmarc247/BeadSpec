import { useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { CityActivity, CityEventRow } from '../../../bindings'
import { cn } from '../../../lib/cn'
import { formatAbsolute } from '../../../lib/format/date'
import { Card } from '../../ui/Card'
import { Icon } from '../../ui/Icon'
import { CommandAction } from '../../cli/CommandAction'
import { useCityControls } from '../control/controls'
import { useCityPlace } from '../shared/cityContext'
import { BeadButton } from '../shared/BeadButton'
import { CitySection } from '../shared/CitySection'
import { matches } from '../shared/matches'
import { Nothing } from '../shared/Panel'
import { SearchField } from '../shared/SearchField'
import { useCityStream } from '../useCityStream'
import { useActivity } from '../useGasCity'
import { eventIcon, eventText } from './eventText'

const VIRTUALIZE_THRESHOLD = 60

export function ActivityTab() {
  const [routine, setRoutine] = useState(false)
  const [search, setSearch] = useState('')
  const [allCities, setAllCities] = useState(false)
  const { canChange } = useCityControls()
  const place = useCityPlace()
  const query = useActivity(routine, allCities && canChange)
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
            {canChange && (
              <label className="flex items-center gap-2 text-sm text-(--color-fg-muted)">
                <input type="checkbox" checked={allCities} onChange={event => setAllCities(event.target.checked)} className="h-4 w-4 accent-(--color-accent)" />
                Show all cities on this computer
              </label>
            )}
            {live && <span className="text-xs text-(--color-fg-muted)">Live updates</span>}
            <SearchField label="Search activity" value={search} onChange={setSearch} />
          </div>
          <Timeline data={data} search={search} showCity={allCities} />
          {canChange && (
            <CommandAction
              program="gc" command="events rotate" place={place}
              intro={<p>Gas City moves the events of this city into a compressed archive in its folder and starts an empty list. Do this when the log has become large. The archived events are no longer shown here.</p>}
              onDone={() => void query.refetch()}
            >
              Archive the events…
            </CommandAction>
          )}
        </>
      )}
    </CitySection>
  )
}

type TimelineRow =
  | { kind: 'day'; day: string }
  | { kind: 'event'; event: CityEventRow; isFirst: boolean; isLast: boolean }

function VirtualTimeline({ rows, showCity }: { rows: TimelineRow[]; showCity: boolean }) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: index => (rows[index].kind === 'day' ? 32 : 56),
    measureElement: el => el.getBoundingClientRect().height,
    initialRect: { width: 600, height: 480 },
    overscan: 8,
  })

  return (
    <div ref={scrollRef} className="max-h-[70vh] overflow-y-auto pr-1">
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map(item => {
          const row = rows[item.index]
          return (
            <div
              key={item.key}
              data-index={item.index}
              ref={virtualizer.measureElement}
              style={{ position: 'absolute', top: item.start, left: 0, right: 0 }}
            >
              {row.kind === 'day' ? (
                <h3 className="pb-2 pt-3 text-xs font-medium text-(--color-fg-muted)">{row.day}</h3>
              ) : (
                <div
                  className={cn(
                    'border-x border-(--color-border) bg-(--color-surface)',
                    row.isFirst && 'rounded-t-lg border-t',
                    row.isLast ? 'rounded-b-lg border-b' : 'border-b border-(--color-border)',
                  )}
                >
                  <Event event={row.event} showCity={showCity} asDiv />
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Timeline({ data, search, showCity }: { data: CityActivity; search: string; showCity: boolean }) {
  const { dayEntries, flatRows, totalFound } = useMemo(() => {
    const found = data.events.filter(event =>
      matches(search, eventText(event), event.kind, event.detail, event.actor, showCity ? event.city : null, event.bead?.id, event.bead?.title),
    )
    const days = new Map<string, CityEventRow[]>()
    for (const event of found) {
      const day = event.at ? formatAbsolute(event.at) : 'No date'
      let bucket = days.get(day)
      if (!bucket) {
        bucket = []
        days.set(day, bucket)
      }
      bucket.push(event)
    }
    const entries = [...days.entries()]
    const rows: TimelineRow[] = []
    if (found.length > VIRTUALIZE_THRESHOLD) {
      for (const [day, events] of entries) {
        rows.push({ kind: 'day', day })
        for (let i = 0; i < events.length; i++) {
          rows.push({ kind: 'event', event: events[i], isFirst: i === 0, isLast: i === events.length - 1 })
        }
      }
    }
    return { dayEntries: entries, flatRows: rows, totalFound: found.length }
  }, [data.events, search, showCity])

  if (totalFound === 0) {
    return <Card><Nothing icon="Activity">{search ? 'No activity matches your search.' : data.hidden > 0 ? 'Only housekeeping lately.' : data.info.partial ? 'The activity could not be read.' : 'Nothing has happened in this city yet.'}</Nothing></Card>
  }
  return (
    <>
      {totalFound > VIRTUALIZE_THRESHOLD ? (
        <VirtualTimeline rows={flatRows} showCity={showCity} />
      ) : (
        dayEntries.map(([day, events]) => (
          <section key={day} aria-label={day}>
            <h3 className="mb-2 text-xs font-medium text-(--color-fg-muted)">{day}</h3>
            <Card>
              <ol className="divide-y divide-(--color-border)">{events.map(event => <Event key={event.key} event={event} showCity={showCity} />)}</ol>
            </Card>
          </section>
        ))
      )}
      <p className="text-xs text-(--color-fg-muted)">
        {data.truncated ? 'Older events are in the Gas City dashboard.' : 'These are the latest events Gas City kept.'}
      </p>
    </>
  )
}

const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })

function Event({ event, showCity, asDiv = false }: { event: CityEventRow; showCity: boolean; asDiv?: boolean }) {
  const Tag = asDiv ? 'div' : 'li'
  return (
    <Tag className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 px-4 py-2.5 text-sm">
      <Icon name={eventIcon(event)} size="sm" className={cn('mt-0.5', event.failure ? 'text-(--color-danger)' : 'text-(--color-fg-subtle)')} />
      <div className="min-w-0">
        <p className="break-words" title={event.kind}>{showCity && event.city && <span className="font-medium">{event.city}: </span>}{eventText(event)}</p>
        {event.detail && event.detail !== event.bead?.title && <p className="mt-0.5 break-words text-xs text-(--color-fg-muted)">{event.detail}</p>}
        {event.bead && <BeadButton bead={event.bead} className="mt-0.5" />}
      </div>
      {event.at && <time dateTime={event.at} className="text-xs tabular-nums text-(--color-fg-muted)">{time.format(new Date(event.at))}</time>}
    </Tag>
  )
}

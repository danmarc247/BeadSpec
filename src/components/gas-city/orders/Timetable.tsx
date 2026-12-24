import { useEffect, useState } from 'react'
import type { OrderRow } from '../../../bindings'
import { Panel } from '../shared/Panel'
import { didFail } from './orderText'
import { runsUntil } from './schedule'

const HOUR = 3_600_000
const SPAN = 24 * HOUR
/** Above this, single marks would run together. */
const MAX_MARKS = 48
const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** The full hours that get a label: every six hours, on the clock of the user. */
function hourMarks(now: number): number[] {
  const first = new Date(now)
  first.setMinutes(0, 0, 0)
  const marks: number[] = []
  for (let at = first.getTime() + HOUR; at < now + SPAN; at += HOUR) if (new Date(at).getHours() % 6 === 0) marks.push(at)
  return marks
}

/** The time, moved on once a minute. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

/** When the orders on a clock run in the next 24 hours. */
export function Timetable({ orders }: { orders: OrderRow[] }) {
  const now = useNow()
  const rows = orders
    .map(order => ({ order, runs: runsUntil(order, now, now + SPAN, MAX_MARKS + 1) }))
    .filter(({ runs }) => runs.length > 0)
    .sort((a, b) => a.runs[0] - b.runs[0])
  if (rows.length === 0) return null
  const left = (at: number) => `${((at - now) / SPAN) * 100}%`
  const marks = hourMarks(now)
  return (
    <Panel title="The next 24 hours" icon="Clock" tour="gas-city-timetable">
      <div className="px-4 py-3 text-xs">
        <ul className="space-y-2.5">
          {rows.map(({ order, runs }) => {
            const isDense = runs.length > MAX_MARKS
            const label = `${order.name}: next at ${clock(runs[0])}${isDense ? ', then many times' : runs.length > 1 ? `, ${runs.length} times in 24 hours` : ''}`
            return (
              <li key={order.name} className="grid items-center gap-x-4 gap-y-1 @md:grid-cols-[12rem_minmax(0,1fr)]">
                <span className="flex min-w-0 items-baseline justify-between gap-2">
                  <span className="truncate font-medium" title={order.name}>{order.name}</span>
                  <span className="shrink-0 tabular-nums text-(--color-fg-muted)">{clock(runs[0])}</span>
                </span>
                <span role="img" aria-label={label} className="relative h-4 rounded-sm border border-(--color-border) bg-(--color-bg)">
                  {marks.map(at => <span key={at} className="absolute inset-y-0 w-px bg-(--color-border)" style={{ left: left(at) }} />)}
                  {isDense
                    ? <span className="absolute inset-y-1 right-0 rounded-xs bg-(--color-info)/50" style={{ left: left(runs[0]) }} />
                    : runs.map(at => (
                      <span key={at} title={clock(at)} style={{ left: left(at) }} className={`absolute inset-y-0.5 w-1 -translate-x-1/2 rounded-xs ${didFail(order) ? 'bg-(--color-danger)' : 'bg-(--color-info)'}`} />
                    ))}
                </span>
              </li>
            )
          })}
        </ul>
        <div aria-hidden className="relative mt-1 h-4 tabular-nums text-(--color-fg-muted) @md:ml-52">
          {marks.map(at => <span key={at} className="absolute -translate-x-1/2" style={{ left: left(at) }}>{clock(at)}</span>)}
        </div>
      </div>
    </Panel>
  )
}

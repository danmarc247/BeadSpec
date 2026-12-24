import { useId, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { TraceCount, TracedAgent } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { formatAbsolute } from '../../../lib/format/date'
import { CommandAction } from '../../cli/CommandAction'
import { Button } from '../../ui/Button'
import { SELECT } from '../computer/CityDialog'
import { CitySection } from '../shared/CitySection'
import { useCity, useCityPlace } from '../shared/cityContext'
import { Nothing, Panel } from '../shared/Panel'
import { GAS_CITY_KEY, useAgents } from '../useGasCity'

const SINCE = { '5m': '5 minutes', '15m': '15 minutes', '1h': 'hour', '24h': '24 hours' }
const LENGTHS = { '15m': '15 minutes', '1h': '1 hour', '4h': '4 hours', '12h': '12 hours' }
/** `no_demand` as “no demand”. */
const words = (name: string) => name.replace(/[_-]+/g, ' ')

/** What the controller of the city decided and why, and for which agents it records the details. */
export function Tracing() {
  const { city } = useCity()
  const [since, setSince] = useState('15m')
  const [agent, setAgent] = useState('')
  // Most records are single operations, which hide the decisions.
  const [kind, setKind] = useState('decision')
  const [reason, setReason] = useState('')
  const listed = useAgents().data?.agents ?? []
  const query = useQuery({
    queryKey: [GAS_CITY_KEY, 'trace', city.path, since, agent, kind, reason],
    queryFn: () => unwrap(commands.readCityTrace(city.path, { since, agent: agent || null, kind: kind || null, reason: reason || null })),
    placeholderData: keepPreviousData, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
  const helpers = new Set(listed.filter(row => row.housekeeping).map(row => row.pool ?? row.name))
  const agents = [...new Set([...listed.map(row => row.pool ?? row.name), ...query.data?.traced.map(row => row.agent) ?? []])]
    .sort((a, b) => Number(helpers.has(a)) - Number(helpers.has(b)) || a.localeCompare(b))
  return (
    <CitySection query={query} what="the trace">
      {data => (
        <>
          <Recording traced={data.traced} agents={agents} />
          <Panel title="What the city decided" icon="History" aside={<Button variant="ghost" size="sm" loading={query.isFetching} onClick={() => void query.refetch()}>Refresh</Button>}>
            <div className="grid gap-3 p-4 @md:grid-cols-2 @3xl:grid-cols-4">
              <Choice label="Time" value={since} onChange={setSince} options={Object.entries(SINCE).map(([value, label]) => [value, `Last ${label}`])} />
              <Choice label="Agent" value={agent} onChange={setAgent} all="All agents" options={agents.map(name => [name, name])} />
              <Choice label="Kind" value={kind} onChange={setKind} all="All kinds" options={counted(data.kinds, kind)} />
              <Choice label="Reason" value={reason} onChange={setReason} all="All reasons" options={counted(data.reasons, reason)} />
            </div>
            {data.records.length === 0 ? <Nothing icon="History">Nothing was recorded for this choice.</Nothing> : (
              <ul aria-label="Trace" className="divide-y divide-(--color-border) border-t border-(--color-border)">
                {data.records.map((record, at) => (
                  <li key={at} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2 text-sm [overflow-wrap:anywhere]">
                    {record.at && <time dateTime={record.at} className="text-xs tabular-nums text-(--color-fg-muted)">{new Date(record.at).toLocaleTimeString()}</time>}
                    <strong className="font-medium">{words(record.kind)}</strong>
                    {record.agent && <span>{record.agent}</span>}
                    {(record.reason ?? record.outcome) && <span className="text-(--color-fg-muted)">{[record.reason, record.outcome].filter(value => value !== null).map(words).join(', ')}</span>}
                    {record.session && <span className="text-xs text-(--color-fg-muted)">{record.session}</span>}
                  </li>
                ))}
              </ul>
            )}
            {data.total > data.records.length && <p className="p-4 text-xs text-(--color-fg-muted)">The newest {data.records.length} of {data.total} are shown. Choose a shorter time, an agent or a reason to see others.</p>}
          </Panel>
        </>
      )}
    </CitySection>
  )
}

/** The chosen value stays in the list when nothing matches it any more. */
function counted(counts: TraceCount[], chosen: string): [string, string][] {
  const options = counts.map(({ name, count }): [string, string] => [name, `${words(name)} (${count})`])
  return chosen && !counts.some(({ name }) => name === chosen) ? [...options, [chosen, words(chosen)]] : options
}

function Choice({ label, value, onChange, options, all }: { label: string; value: string; onChange: (value: string) => void; options: string[][]; all?: string }) {
  const id = useId()
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-xs text-(--color-fg-muted)">{label}</label>
      <select id={id} className={SELECT} value={value} onChange={event => onChange(event.target.value)}>
        {all && <option value="">{all}</option>}
        {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
      </select>
    </div>
  )
}

/** Detailed records for one agent. They always end, so that they cannot fill the disk unnoticed. */
function Recording({ traced, agents }: { traced: TracedAgent[]; agents: string[] }) {
  const place = useCityPlace()
  const [chosen, setAgent] = useState('')
  const [length, setLength] = useState('15m')
  const agent = chosen || agents[0]
  return (
    <Panel title="Detailed tracing" icon="Route">
      <p className="px-4 pt-4 text-sm text-(--color-fg-muted)">Records each decision about one agent, for example why it was started or left waiting. Gas City also does this for some minutes when an agent starts.</p>
      {traced.length > 0 && (
        <ul aria-label="Traced agents" className="mt-2 divide-y divide-(--color-border)">
          {traced.map(row => (
            <li key={`${row.agent}|${row.is_automatic}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
              <span className="min-w-0 [overflow-wrap:anywhere]"><strong className="font-medium">{row.agent}</strong>{row.ends_at && ` until ${formatAbsolute(row.ends_at, { includeTime: true })}`}{row.is_automatic && ', started automatically'}</span>
              <CommandAction program="gc" command="trace stop" place={place} preset={{ flags: { template: row.agent, all: row.is_automatic ? 'true' : '' } }} aria-label={`Stop tracing… (${row.agent})`} intro={<p>Records that exist are kept.</p>}>Stop tracing…</CommandAction>
            </li>
          ))}
        </ul>
      )}
      {agent === undefined ? <Nothing icon="Route">This city has no agent to trace.</Nothing> : (
        <div className="flex flex-wrap items-end gap-3 p-4 text-sm">
          <Choice label="Trace" value={agent} onChange={setAgent} options={agents.map(name => [name, name])} />
          <Choice label="For" value={length} onChange={setLength} options={Object.entries(LENGTHS)} />
          <CommandAction program="gc" command="trace start" place={place} preset={{ flags: { template: agent, for: length } }} intro={<p>Gas City records each decision about <strong>{agent}</strong> for {LENGTHS[length as keyof typeof LENGTHS]}, then stops automatically. If it is traced already, the time is extended.</p>}>Start tracing…</CommandAction>
        </div>
      )}
    </Panel>
  )
}

import { ProviderEditor } from './ProviderEditor'
import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { CityOperation, CityReport, CityReportRow } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { Button } from '../../ui/Button'
import { Field, TextInput } from '../../ui/Field'
import { CitySection } from '../shared/CitySection'
import { useCity } from '../shared/cityContext'
import { matches } from '../shared/matches'
import { Nothing, Panel } from '../shared/Panel'
import { SearchField } from '../shared/SearchField'
import { Pill } from '../shared/StatePill'
import { GAS_CITY_KEY } from '../useGasCity'

const reports = {
  github: 'GitHub PR monitors', metrics: 'Usage metrics',
  harnesses: 'Provider settings', stranded: 'Unassigned convoy issues',
  health: 'City health', readiness: 'Readiness', providers: 'Provider readiness', services: 'Services',
  maintenance: 'Database maintenance', waits: 'Session waits', loops: 'Convergence loops',
  history: 'Order history', thread: 'Mail thread', skills: 'Skills', mcp: 'MCP servers',
  trace: 'Trace · last hour', reliability: 'Session reliability', doctor: 'Doctor checks',
} satisfies Record<CityReport, string>

const actions = {
  repair_monitor: 'Create repair beads for monitor',
  restart_service: 'Restart service', maintain: 'Run Dolt garbage collection', archive_mail: 'Archive message',
  derive_provider: 'Create provider based on this one', rename_provider: 'Edit display name', remove_provider: 'Remove provider',
  create_agent: 'Create agent', change_provider: 'Change provider', delete_agent: 'Delete agent',
  add_rig: 'Register open project', remove_rig: 'Remove rig', change_branch: 'Change default branch',
  delete_mail: 'Delete message permanently', approve_loop: 'Approve loop', iterate_loop: 'Run next iteration', stop_loop: 'Stop loop',
  add_item: 'Add issue', remove_item: 'Remove issue', close_convoy: 'Close convoy', land: 'Land completed convoy',
  rename_session: 'Rename session', permission_mode: 'Change permission mode',
  pin: 'Keep session awake', unpin: 'Remove pin',
} satisfies Record<CityOperation, string>
const fields: Partial<Record<CityOperation, string>> = {
  derive_provider: 'New provider name', rename_provider: 'New display name',
  add_rig: 'Rig name', change_branch: 'Branch name', create_agent: 'Provider name', change_provider: 'Provider name',
  add_item: 'Issue ID', remove_item: 'Issue ID', rename_session: 'New title', permission_mode: 'Provider permission mode',
}

export function Operations({ id = '', options, rig = '' }: { id?: string; rig?: string; options: CityOperation[] }) {
  const { city } = useCity()
  if (city.state !== 'running') return null
  return <ConfirmOperation key={JSON.stringify([city.path, id, rig])} rig={rig} path={city.path} name={city.name} id={id} options={options} />
}

function ConfirmOperation({ path, name, id, options, rig }: { rig: string; path: string; name: string; id: string; options: CityOperation[] }) {
  const [action, choose] = useState<CityOperation | null>(null)
  const agentId = useId()
  const fieldId = useId()
  const [agent, setAgent] = useState('')
  const [value, setValue] = useState('')
  const client = useQueryClient()
  const operation = useMutation({
    networkMode: 'always',
    mutationFn: (selected: CityOperation) => unwrap(commands.runCityOperation(path, selected, selected === 'create_agent' ? agent.trim() : id, rig || value.trim())),
    retry: false,
    onSuccess: () => {
      choose(null)
      void client.invalidateQueries({ queryKey: [GAS_CITY_KEY] })
    },
  })
  if (!action) return <div className="flex flex-wrap items-center gap-2">
    {options.map(option => <Button key={option} size="sm" onClick={() => { operation.reset(); setAgent(''); setValue(''); choose(option) }}>{actions[option]}…</Button>)}
    {operation.isSuccess && <span role="status" className="text-xs">Request accepted.</span>}
  </div>
  const field = fields[action]
  return (
    <div className="space-y-2 rounded-md border border-(--color-border) p-3 text-sm">
      <p className="break-words font-medium">{actions[action]}{id && <> · {id}</>} in {name}{rig && ' / ' + rig}?</p>
      {action === 'create_agent' && <Field id={agentId} label="Agent name"><TextInput id={agentId} value={agent} disabled={operation.isPending} onChange={event => setAgent(event.target.value)} /></Field>}
      {action === 'repair_monitor' && <p>Gas City will query this monitor again and create deduplicated repair beads for all actionable pull requests, including those outside the current search.</p>}
      {action === 'add_rig' && <p>This registers the folder with the city. Its agents can work on the project.</p>}
      {action === 'delete_agent' && <p>This removes the agent configuration from the city.</p>}
      {action === 'remove_rig' && <p>This removes the project from the city and changes routing for its agents.</p>}
      {action === 'pin' && <p>Gas City no longer puts this session to sleep when it has nothing to do. It keeps its place among the running sessions until you remove the pin.</p>}
      {action === 'unpin' && <p>Gas City can put this session to sleep again when it has nothing to do. Its conversation is kept.</p>}
      {action === 'maintain' && <p>This starts a database maintenance run and may slow the city.</p>}
      {action === 'permission_mode' && <p>This changes what the agent can do without asking you.</p>}
      {field && <Field id={fieldId} label={field}>
        <TextInput id={fieldId} value={value}
          onChange={event => setValue(event.target.value)} disabled={operation.isPending} maxLength={256} />
      </Field>}
      {operation.isError && <p role="alert">{String(operation.error)}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" loading={operation.isPending} disabled={(!!field && !value.trim()) || (action === 'create_agent' && !agent.trim())} onClick={() => operation.mutate(action)}>Confirm {actions[action].toLowerCase()}</Button>
        <Button size="sm" disabled={operation.isPending} onClick={() => choose(null)}>Cancel</Button>
      </div>
    </div>
  )
}

function Row({ row, report }: { row: CityReportRow; report: CityReport }) {
  const [[label, first], ...facts] = row.cells
  const title = ['stranded', 'enabled', 'sessions', 'state', 'status'].includes(label) ? label.replace(/_/g, ' ') + ' · ' + first : first
  const id = row.cells.find(([key]) => key === 'id')?.[1]
  const state = row.cells.find(([key]) => key === 'state' || key === 'status')?.[1]
  return <li className="space-y-2 p-4 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <strong className="min-w-0 break-words font-medium">{title}</strong>
      {state && !['state', 'status'].includes(label) && <Pill tone={/^(ok|ready|running|passed)$/i.test(state) ? 'success' : /^(failed|error|unhealthy)$/i.test(state) ? 'danger' : 'neutral'}>{state}</Pill>}
    </div>
    <dl className="flex flex-wrap gap-x-6 gap-y-2">
      {facts.filter(([key]) => key !== 'state' && key !== 'status').map(([key, value]) => (
        <div key={key} className="min-w-0"><dt className="text-xs capitalize text-(--color-fg-muted)">{key.replace(/_/g, ' ')}</dt>
          <dd className="whitespace-pre-wrap break-words">{value}</dd></div>
      ))}
    </dl>
    {report === 'loops' && id && <Operations id={id} rig={row.cells.find(([key]) => key === 'rig')?.[1]} options={state === 'waiting_manual' ? ['approve_loop', 'iterate_loop', 'stop_loop'] : ['stop_loop']} />}
    {report === 'harnesses' && label === 'name' && !facts.some(([k, v]) => k === 'builtin' && v === 'Yes') && <ProviderEditor key={first} provider={first} />}
    {report === 'harnesses' && label === 'name' && <Operations id={first} options={facts.some(([k, v]) => k === 'builtin' && v === 'Yes')
      ? ['derive_provider'] : ['derive_provider', 'rename_provider', 'remove_provider']} />}
    {report === 'services' && row.cells[0][0] === 'service_name' && <Operations id={title} options={['restart_service']} />}
  </li>
}

function Report({ report, subject }: { report: CityReport; subject: string }) {
  const { city } = useCity()
  const [search, setSearch] = useState('')
  const query = useQuery({
    queryKey: [GAS_CITY_KEY, 'report', city.path, report, subject],
    queryFn: () => unwrap(commands.readCityReport(city.path, report, subject)),
    retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
    refetchInterval: ['health', 'services', 'readiness', 'waits'].includes(report) ? 60_000 : false,
  })
  return <CitySection query={query} what={reports[report]}>
    {data => {
      const shown = data.rows.filter(row => matches(search, ...row.cells.map(([, value]) => value)))
      return <Panel title={reports[report]} aside={<Button variant="ghost" size="sm" loading={query.isFetching} onClick={() => void query.refetch()}>Refresh</Button>}>
        {(data.rows.length > 5 || search) && <div className="px-4 pt-3"><SearchField label={`Search ${reports[report]}`} value={search} onChange={setSearch} /></div>}
        {shown.length === 0 ? <Nothing>{search ? 'No matching results.' : data.info.partial ? 'No results in the available data.' : 'No entries.'}</Nothing>
          : <ul className="divide-y divide-(--color-border)">{shown.map((row, i) => <Row key={i} row={row} report={report} />)}</ul>}
        {data.truncated && <p className="p-3 text-xs">Only part of this report is shown.</p>}
        {report === 'github' && <div className="space-y-2 p-4">
          {[...new Set(data.rows.flatMap(row => row.cells.some(([k, v]) => k === 'actionable' && v === 'Yes')
            ? row.cells.filter(([k]) => k === 'monitor').map(([, v]) => v) : []))].map(monitor =>
            <div className="flex flex-wrap items-center gap-2" key={monitor}><strong>{monitor}</strong>
              <Operations id={monitor} options={['repair_monitor']} /></div>)}
        </div>}
        {report === 'maintenance' && <div className="p-4"><Operations options={['maintain']} /></div>}
      </Panel>
    }}
  </CitySection>
}

export function Inspect({ report, subject = '' }: { report: CityReport; subject?: string }) {
  const { city } = useCity()
  const [open, toggle] = useState(false)
  if (city.state !== 'running') return null
  return <div className="space-y-2">
    <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => toggle(!open)}>{open ? 'Hide' : 'Show'} {reports[report].toLowerCase()}</Button>
    {open && <Report key={subject} report={report} subject={subject} />}
  </div>
}

function ReportPicker({ choices }: { choices: CityReport[] }) {
  const { city } = useCity()
  const [selected, select] = useState(choices[0])
  if (city.state !== 'running') return <Nothing icon="CircleHelp">Connect to a running local city to inspect {reports[selected].toLowerCase()}.</Nothing>
  return <>
    <div className="flex flex-wrap gap-1">
      {choices.map(report => <Button size="sm" key={report} aria-pressed={selected === report} variant={selected === report ? 'secondary' : 'ghost'} onClick={() => select(report)}>{reports[report]}</Button>)}
    </div>
    {selected === 'harnesses' && <ProviderEditor key={city.path} />}
    {selected === 'waits' && <p className="text-sm text-(--color-fg-muted)">Sessions resume when their dependencies are satisfied or a reminder is due.</p>}
    {selected === 'loops' && <p className="text-sm text-(--color-fg-muted)">A loop repeats a formula until its gate passes or it reaches its iteration limit.</p>}
    <Report key={selected} report={selected} subject="" />
  </>
}

export function HealthTab() {
  return <ReportPicker choices={['health', 'readiness', 'providers', 'harnesses', 'services', 'maintenance', 'skills', 'reliability', 'trace', 'doctor', 'github', 'metrics']} />
}
export function WaitsTab() {
  return <ReportPicker choices={['waits', 'loops']} />
}

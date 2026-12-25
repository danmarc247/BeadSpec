import { Providers } from '../providers/Providers'
import { useId, useMemo, useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { CityOperation, CityReport, CityReportRow } from '../../../bindings'
import { useViewFilters } from '../../../hooks/useViewFilters'
import { commands, unwrap } from '../../../ipc'
import type { ViewFilters } from '../../../lib/view-filters'
import { CommandAction } from '../../cli/CommandAction'
import { NoMatches } from '../../filters/NoMatches'
import { ViewFilterBar } from '../../filters/ViewFilterBar'
import { Button } from '../../ui/Button'
import { Field, TextInput } from '../../ui/Field'
import { Icon } from '../../ui/Icon'
import { Doctor } from '../health/Doctor'
import { Tracing } from '../health/Tracing'
import { CitySection } from '../shared/CitySection'
import { useCity, useCityPlace } from '../shared/cityContext'
import { Nothing, Panel } from '../shared/Panel'
import { Pill } from '../shared/StatePill'
import { GAS_CITY_KEY } from '../useGasCity'

const reports = {
  github: 'GitHub PR monitors',
  health: 'City health', readiness: 'Readiness', services: 'Services',
  maintenance: 'Database maintenance',
  history: 'Order history', thread: 'Mail thread', skills: 'Skills', mcp: 'MCP servers',
  reliability: 'Session reliability',
} satisfies Record<CityReport, string>

const actions = {
  repair_monitor: 'Create repair beads for monitor',
  restart_service: 'Restart service', maintain: 'Run Dolt garbage collection', archive_mail: 'Archive message',
  derive_provider: 'Create provider based on this one', rename_provider: 'Edit display name', remove_provider: 'Remove provider',
  change_provider: 'Change provider', delete_agent: 'Delete agent',
  remove_rig: 'Remove rig', change_branch: 'Change main branch', change_prefix: 'Change prefix', move_rig: 'Change folder',
  delete_mail: 'Delete message permanently',
  add_item: 'Add issue', remove_item: 'Remove issue', close_convoy: 'Close convoy',
  rename_session: 'Rename session', permission_mode: 'Change permission mode',
  pin: 'Keep session awake', unpin: 'Remove pin',
} satisfies Record<CityOperation, string>
const fields: Partial<Record<CityOperation, string>> = {
  derive_provider: 'New provider name', rename_provider: 'New display name',
  change_branch: 'Branch name', change_prefix: 'New start of the issue IDs', move_rig: 'New folder', change_provider: 'Provider name',
  add_item: 'Issue ID', remove_item: 'Issue ID', rename_session: 'New title', permission_mode: 'Provider permission mode',
}

export function Operations({ id = '', options }: { id?: string; options: CityOperation[] }) {
  const { city } = useCity()
  if (city.state !== 'running') return null
  return <ConfirmOperation key={JSON.stringify([city.path, id])} path={city.path} name={city.name} id={id} options={options} />
}

function ConfirmOperation({ path, name, id, options }: { path: string; name: string; id: string; options: CityOperation[] }) {
  const [action, choose] = useState<CityOperation | null>(null)
  const fieldId = useId()
  const [value, setValue] = useState('')
  const client = useQueryClient()
  const operation = useMutation({
    networkMode: 'always',
    mutationFn: (selected: CityOperation) => unwrap(commands.runCityOperation(path, selected, id, value.trim())),
    retry: false,
    onSuccess: () => {
      choose(null)
      void client.invalidateQueries({ queryKey: [GAS_CITY_KEY] })
    },
  })
  if (!action) return <div className="flex flex-wrap items-center gap-2">
    {options.map(option => <Button key={option} size="sm" onClick={() => { operation.reset(); setValue(''); choose(option) }}>{actions[option]}…</Button>)}
    {operation.isSuccess && <span role="status" className="text-xs">Request accepted.</span>}
  </div>
  const field = fields[action]
  return (
    <div className="space-y-2 rounded-md border border-(--color-border) p-3 text-sm">
      <p className="break-words font-medium">{actions[action]}{id && <> · {id}</>} in {name}?</p>
      {action === 'repair_monitor' && <p>Gas City will query this monitor again and create deduplicated repair beads for all actionable pull requests, including those outside the current search.</p>}
      {action === 'change_prefix' && <p>Gas City uses the prefix to find the project of an issue. Change it only after the prefix of the project itself has changed, for example with bd rename-prefix. Otherwise agents no longer find its issues.</p>}
      {action === 'move_rig' && <p>Use this after you have moved the project. Nothing is copied or moved here.</p>}
      {action === 'delete_agent' && <p>This removes the agent configuration from the city.</p>}
      {action === 'remove_rig' && <p>This removes the project from the city and changes routing for its agents.</p>}
      {action === 'pin' && <p>Gas City no longer puts this session to sleep when it has nothing to do. It keeps its place among the running sessions until you remove the pin.</p>}
      {action === 'unpin' && <p>Gas City can put this session to sleep again when it has nothing to do. Its conversation is kept.</p>}
      {action === 'maintain' && <p>This starts a database maintenance run and may slow the city.</p>}
      {action === 'permission_mode' && <p>This changes what the agent can do without asking you.</p>}
      {field && <Field id={fieldId} label={field}>
        <TextInput id={fieldId} value={value}
          onChange={event => setValue(event.target.value)} disabled={operation.isPending} maxLength={action === 'move_rig' ? undefined : 256} />
      </Field>}
      {operation.isError && <p role="alert">{String(operation.error)}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" loading={operation.isPending} disabled={!!field && !value.trim()} onClick={() => operation.mutate(action)}>Confirm {actions[action].toLowerCase()}</Button>
        <Button size="sm" disabled={operation.isPending} onClick={() => choose(null)}>Cancel</Button>
      </div>
    </div>
  )
}

function Row({ row, report }: { row: CityReportRow; report: CityReport }) {
  const [[label, first], ...facts] = row.cells
  const hidden = ['state', 'status', ...(label === 'display_name' ? ['name'] : [])]
  const title = ['enabled', 'sessions', 'state', 'status'].includes(label) ? label.replace(/_/g, ' ') + ' · ' + first : first
  const state = row.cells.find(([key]) => key === 'state' || key === 'status')?.[1]
  return <li className="space-y-2 p-4 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <strong className="min-w-0 break-words font-medium">{title}</strong>
      {state && !['state', 'status'].includes(label) && <Pill tone={/^(ok|ready|running|passed|configured)$/i.test(state) ? 'success' : /^(failed|error|unhealthy)$/i.test(state) ? 'danger' : 'neutral'}>{state}</Pill>}
    </div>
    <dl className="flex flex-wrap gap-x-6 gap-y-2">
      {facts.filter(([key]) => !hidden.includes(key)).map(([key, value]) => (
        <div key={key} className="min-w-0"><dt className="text-xs capitalize text-(--color-fg-muted)">{key.replace(/_/g, ' ')}</dt>
          <dd className="whitespace-pre-wrap break-words">{value}</dd></div>
      ))}
    </dl>
    {report === 'services' && label === 'service_name' && <Service name={first} address={row.cells.find(([key]) => key === 'address')?.[1]} />}
  </li>
}

/** A background process of the city, with its address on this computer or on the internet. */
function Service({ name, address }: { name: string; address: string | undefined }) {
  const place = useCityPlace()
  return (
    <div className="flex flex-wrap items-start gap-2">
      {address && <Button size="sm" aria-label={`Open the address (${name})`} trailingIcon={<Icon name="ExternalLink" size="sm" />} onClick={() => void openUrl(address)}>Open the address</Button>}
      <CommandAction program="gc" command="service doctor" place={place} preset={{ args: { name } }} aria-label={`Check service (${name})`}>Check service</CommandAction>
      <Operations id={name} options={['restart_service']} />
    </div>
  )
}

function Report({ report, subject }: { report: CityReport; subject: string }) {
  const { city } = useCity()
  const query = useQuery({
    queryKey: [GAS_CITY_KEY, 'report', city.path, report, subject],
    queryFn: () => unwrap(commands.readCityReport(city.path, report, subject)),
    retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
    refetchInterval: ['health', 'services', 'readiness'].includes(report) ? 60_000 : false,
  })
  return (
    <CitySection query={query} what={reports[report]}>
      {data => <ReportRows report={report} rows={data.rows} partial={data.info.partial} truncated={data.truncated} isFetching={query.isFetching} onRefresh={() => void query.refetch()} />}
    </CitySection>
  )
}

function ReportRows({ report, rows, partial, truncated, isFetching, onRefresh }: {
  report: CityReport
  rows: CityReportRow[]
  partial: boolean
  truncated: boolean
  isFetching: boolean
  onRefresh: () => void
}) {
  const place = useCityPlace()
  const definition = useMemo<ViewFilters<CityReportRow>>(() => ({
    noun: ['entry', 'entries'],
    text: row => row.cells.map(([, value]) => value),
    filters: [
      {
        id: 'status',
        label: 'Status',
        kind: 'choice',
        value: row => row.cells.find(([key]) => key === 'state' || key === 'status')?.[1] ?? null,
      },
    ],
  }), [])
  const view = useViewFilters(`gas-city-report-${report}`, definition, rows)
  const shown = view.rows
  return (
    <Panel title={reports[report]} aside={<Button variant="ghost" size="sm" loading={isFetching} onClick={onRefresh}>Refresh</Button>}>
      {(rows.length > 5 || view.isFiltered) && <ViewFilterBar view={view} className="px-4 py-2" />}
      {shown.length === 0
        ? view.isFiltered
          ? <NoMatches view={view} />
          : <Nothing>{partial ? 'No results in the available data.' : 'No entries.'}</Nothing>
        : <ul className="divide-y divide-(--color-border)">{shown.map((row, i) => <Row key={i} row={row} report={report} />)}</ul>}
      {truncated && <p className="p-3 text-xs">Only part of this report is shown.</p>}
      {report === 'github' && <div className="space-y-2 p-4">
        {[...new Set(rows.flatMap(row => row.cells.some(([k, v]) => k === 'actionable' && v === 'Yes')
          ? row.cells.filter(([k]) => k === 'monitor').map(([, v]) => v) : []))].map(monitor =>
          <div className="flex flex-wrap items-center gap-2" key={monitor}><strong>{monitor}</strong>
            <Operations id={monitor} options={['repair_monitor']} /></div>)}
      </div>}
      {report === 'maintenance' && (
        <div className="flex flex-wrap items-start gap-2 p-4">
          <Operations options={['maintain']} />
          <CommandAction
            program="gc" command="dolt-cleanup" place={place}
            next={[{ label: 'Delete leftovers…', preset: { flags: { force: 'true' } }, intro: <p>The databases and processes that were found are removed for good. Gas City looks at all Dolt servers on this computer, also those of other cities.</p> }]}
          >
            Find leftover databases…
          </CommandAction>
        </div>
      )}
    </Panel>
  )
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

/** Not reports: each has buttons of its own. */
const views = {
  providers: { label: 'Providers', View: Providers, whenOff: false },
  doctor: { label: 'Doctor', View: Doctor, whenOff: true },
  trace: { label: 'Trace', View: Tracing, whenOff: true },
}
type Choice = CityReport | keyof typeof views
const viewOf = (choice: Choice) => (choice in views ? views[choice as keyof typeof views] : null)
const nameOf = (choice: Choice) => viewOf(choice)?.label ?? reports[choice as CityReport]

function ReportPicker({ choices }: { choices: Choice[] }) {
  const { city } = useCity()
  const isLive = city.state === 'running'
  const [chosen, choose] = useState<Choice | null>(null)
  const selected = chosen ?? (isLive ? undefined : choices.find(choice => viewOf(choice)?.whenOff)) ?? choices[0]
  const view = viewOf(selected)
  return <>
    <div className="flex flex-wrap gap-1">
      {choices.map(choice => <Button size="sm" key={choice} aria-pressed={selected === choice} variant={selected === choice ? 'secondary' : 'ghost'} onClick={() => choose(choice)}>{nameOf(choice)}</Button>)}
    </div>
    {!isLive && !view?.whenOff ? <Nothing icon="CircleHelp">Connect to a running local city to inspect {nameOf(selected).toLowerCase()}.</Nothing>
      : view ? <view.View /> : <Report key={selected} report={selected as CityReport} subject="" />}
  </>
}

export function HealthTab() {
  return <ReportPicker choices={['health', 'readiness', 'providers', 'services', 'maintenance', 'skills', 'reliability', 'github', 'doctor', 'trace']} />
}

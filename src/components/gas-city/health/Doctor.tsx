import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { CityDoctor, DoctorCheck, DoctorStatus } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { CommandAction } from '../../cli/CommandAction'
import { Notice } from '../../openspec/parts'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { useCity, useCityPlace } from '../shared/cityContext'
import { Fold, Nothing, Panel } from '../shared/Panel'
import { Pill } from '../shared/StatePill'
import type { Tone } from '../shared/tone'
import { GAS_CITY_KEY } from '../useGasCity'

const STATUS: Record<DoctorStatus, { label: string; tone: Tone }> = {
  error: { label: 'Problem', tone: 'danger' },
  warning: { label: 'Look at this', tone: 'warning' },
  unknown: { label: 'Not known', tone: 'neutral' },
  ok: { label: 'Fine', tone: 'success' },
}

/** The checks of `gc doctor`. They run only when asked for, because packs can bring scripts for them. */
export function Doctor() {
  const { city } = useCity()
  const client = useQueryClient()
  const queryKey = [GAS_CITY_KEY, 'doctor', city.path]
  // Holds the last answer while other parts of the app are open. It never asks again on its own.
  const last = useQuery<CityDoctor>({ queryKey, queryFn: () => unwrap(commands.checkCity(city.path, [])), enabled: false, staleTime: Infinity })
  const run = useMutation({
    networkMode: 'always',
    mutationFn: (checks: string[]) => unwrap(commands.checkCity(city.path, checks)),
    onSuccess: (answer, checks) => client.setQueryData<CityDoctor>(queryKey, old => (
      !old || checks.length === 0 ? answer
        : { ...old, checks: old.checks.map(check => answer.checks.find(other => other.name === check.name) ?? check) }
    )),
  })
  const again = (check: string) => run.mutate([check])
  const isRunning = (check: string) => run.isPending && run.variables.includes(check)
  const checks = last.data?.checks ?? []
  const problems = checks.filter(check => check.status !== 'ok')
  const fine = checks.filter(check => check.status === 'ok')
  const row = (check: DoctorCheck) => <Check key={check.name} check={check} loading={isRunning(check.name)} disabled={run.isPending} onAgain={() => again(check.name)} />
  return (
    <>
      <Panel title="Doctor" icon="Stethoscope">
        <div className="space-y-3 p-4 text-sm">
          <p className="text-(--color-fg-muted)">
            Gas City checks the settings, programs, databases and agents of this city. This also works while the city is off. Installed packs can add checks of their own: those are scripts that run on {city.state === 'remote' ? 'its' : 'this'} computer with your rights.
          </p>
          {city.state !== 'running' && <p className="text-(--color-fg-muted)">If the city is off, the checks can start its databases, which then keep running. No agent starts.</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" loading={run.isPending && run.variables.length === 0} disabled={run.isPending} onClick={() => run.mutate([])}>{last.data ? 'Run all checks again' : 'Run all checks'}</Button>
            {problems.length > 1 && <Repair onDone={() => run.mutate([])} />}
          </div>
          {run.isPending && <p role="status" className="text-xs text-(--color-fg-muted)">Checking. A large city can take some minutes.</p>}
          {run.isError && <Notice tone="danger" role="alert">{errorMessage(run.error)}</Notice>}
        </div>
        {last.data && (problems.length === 0 ? <Nothing>No check found a problem.</Nothing> : (
          <ul aria-label="Problems" className="divide-y divide-(--color-border) border-t border-(--color-border)">{problems.map(row)}</ul>
        ))}
      </Panel>
      {fine.length > 0 && <Fold summary={`Checks without a problem (${fine.length})`}><ul className="divide-y divide-(--color-border)">{fine.map(row)}</ul></Fold>}
      <Storage />
    </>
  )
}

function Check({ check, loading, disabled, onAgain }: { check: DoctorCheck; loading: boolean; disabled: boolean; onAgain: () => void }) {
  const { label, tone } = STATUS[check.status]
  return (
    <li className="space-y-2 p-4 text-sm [overflow-wrap:anywhere]">
      <p className="flex flex-wrap items-center gap-2"><strong className="min-w-0 font-medium">{check.name}</strong><Pill tone={tone}>{label}</Pill></p>
      {check.message && <p className="whitespace-pre-wrap">{check.message}</p>}
      {check.hint && <p className="whitespace-pre-wrap text-(--color-fg-muted)">Advice of Gas City: {check.hint}</p>}
      {check.details.length > 0 && (
        <details>
          <summary className="cursor-pointer text-(--color-fg-muted)">Details ({check.details.length})</summary>
          <ul className="mt-1 list-disc space-y-1 pl-5">{check.details.map((detail, at) => <li key={at}>{detail}</li>)}</ul>
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" aria-label={`Check again (${check.name})`} loading={loading} disabled={disabled} onClick={onAgain}>Check again</Button>
        {(check.status === 'error' || check.status === 'warning') && <Repair check={check.name} onDone={onAgain} />}
      </div>
    </li>
  )
}

/** `gc doctor --fix`, for one check or for all. It can delete, so it always asks. */
function Repair({ check, onDone }: { check?: string; onDone: () => void }) {
  const place = useCityPlace()
  return (
    <CommandAction
      program="gc" command="doctor" place={place} leadingIcon={<Icon name="Wrench" size="sm" />}
      preset={{ flags: { fix: 'true', ...(check && { check }) } }} aria-label={check && `Repair… (${check})`} onDone={onDone}
      intro={(
        <div className="space-y-2">
          <p>{check ? <>Gas City repairs what the check <strong>{check}</strong> found, if the check has a repair.</> : 'Gas City repairs everything that its checks can repair.'} That can overwrite settings and delete files or leftover sessions.</p>
          <p>For a check that has no repair, follow its advice.</p>
        </div>
      )}
    >{check ? 'Repair…' : 'Repair all…'}</CommandAction>
  )
}

function Storage() {
  const place = useCityPlace()
  return (
    <Panel title="Storage" icon="Database">
      <div className="space-y-3 p-4 text-sm">
        <p className="text-(--color-fg-muted)">Shows which database holds the issues, sessions and mail of the city, and whether its internal data could move to a store of its own. Both only read.</p>
        <div className="flex flex-wrap gap-2">
          <CommandAction program="gc" command="storage status" place={place} intro={<p>Lists each kind of data with the database that holds it.</p>}>Show where data is kept</CommandAction>
          <CommandAction program="gc" command="storage preflight" place={place} intro={<p>Runs the checks of a move without moving anything. If the city keeps everything in one database, the answer is that there is nothing to move.</p>}>Check a move</CommandAction>
        </div>
      </div>
    </Panel>
  )
}

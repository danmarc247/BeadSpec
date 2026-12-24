import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { CitySummary, GasCityList, GasCityMachine, HostedAccount, UsageReports } from '../../../bindings'
import { useSetAppState } from '../../../contexts/HashStateContext'
import { useActiveProject } from '../../../hooks/useProject'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { formatAbsolute } from '../../../lib/format/date'
import { CommandAction } from '../../cli/CommandAction'
import type { CliPlace } from '../../cli/form'
import { Button } from '../../ui/Button'
import { ErrorState } from '../../ui/ErrorState'
import { Icon } from '../../ui/Icon'
import { Skeleton } from '../../ui/Skeleton'
import { folderOf, hostOf } from '../shared/commands'
import { Nothing, Panel } from '../shared/Panel'
import { PlainButton } from '../shared/PlainButton'
import { Problems } from '../shared/Problems'
import { CityStatePill, Pill } from '../shared/StatePill'
import { GAS_CITY_KEY, useCityList } from '../useGasCity'
import { ForgetCity } from './ForgetCity'
import { AddCity, CreateCity, StartsService } from './NewCity'

const HOSTED = 'https://gascity.com'
const EVERY_CITY = 'It is shared by every city on this computer.'

/** What all cities of a computer share. Also shown without a city. */
export function ComputerTab() {
  const project = useActiveProject()
  const list = useCityList(project)
  const machine = useQuery({
    queryKey: [GAS_CITY_KEY, 'computer', project],
    queryFn: () => unwrap(commands.inspectGasCityMachine(project)),
    retry: false,
  })
  if (machine.isError) return <ErrorState title="Could not read the state of Gas City" description={errorMessage(machine.error)} retry={() => void machine.refetch()} />
  if (!machine.data || !list.data) {
    return <div role="status" aria-label="Loading the state of Gas City" className="space-y-3"><Skeleton className="h-32 w-full" /><Skeleton className="h-32 w-full" /></div>
  }
  const { found, note } = list.data.gc
  if (!found) return <Nothing icon="CircleHelp">Gas City was not found on {hostOf(project ?? '') ?? 'this computer'}, so its shared parts cannot be shown.{note && ` ${note}`}</Nothing>
  const place = { projectPath: project }
  const host = project && hostOf(project)
  return (
    <div className="space-y-4 text-sm">
      <p className="text-(--color-fg-muted)">Gas City keeps these {host ? <>on <strong>{host}</strong></> : 'on this computer'}, for all its cities together.</p>
      {machine.data.problems.length > 0 && <Problems title="Something could not be read." problems={machine.data.problems} />}
      <Service machine={machine.data} place={place} />
      <Cities list={list.data} project={project} />
      <Accounts accounts={machine.data.accounts} place={place} />
      <Usage metrics={machine.data.metrics} place={place} />
    </div>
  )
}

const Buttons = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap gap-2">{children}</div>

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs text-(--color-fg-muted)">{label}</dt><dd className="[overflow-wrap:anywhere]">{children}</dd></div>
}

/** The supervisor. Everything here affects every city, and says so before it runs. */
function Service({ machine: { running, installed, version, address }, place }: { machine: GasCityMachine; place: CliPlace }) {
  const act = { program: 'gc', place } as const
  return (
    <Panel title="Background service" icon="Server" aside={<Pill tone={running ? 'success' : 'neutral'}>{running === null ? 'Not known' : running ? 'Running' : 'Off'}</Pill>}>
      <div className="space-y-3 p-4">
        <p className="text-(--color-fg-muted)">It runs the agents of all cities, also while BeadSpec+ is closed. Gas City calls it the supervisor.</p>
        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          <Fact label="Starts with the computer">{installed === null ? 'Not known' : installed ? 'Yes' : 'No'}</Fact>
          {version && <Fact label="Version">{version}</Fact>}
          {address && <Fact label="Address">{address}</Fact>}
        </dl>
        <Buttons>
          {running !== true && (
            <CommandAction {...act} command="supervisor start" intro={<p>The service starts, and with it every city on the list. Their agents take waiting work and can cost money.{installed ? '' : ' It ends when the computer is turned off.'}</p>}>Start…</CommandAction>
          )}
          {running !== false && (
            <>
              <CommandAction {...act} command="supervisor reload" intro={<p>The service reads its list of cities again. It starts cities and agents that should run and do not, which can cost money.</p>}>Check all cities now…</CommandAction>
              <CommandAction {...act} command="supervisor stop" preset={{ flags: { wait: 'true', 'wait-timeout': '3m' } }} intro={(
                <div className="space-y-2">
                  <p><strong>All cities stop.</strong> {EVERY_CITY} Their agents stop at once, also in the middle of a step. Issues and conversations are kept.</p>
                  <p>To stop one city, use Stop city in its menu.</p>
                </div>
              )}>Stop…</CommandAction>
            </>
          )}
          {installed !== true && (
            <CommandAction {...act} command="supervisor install" intro={(
              <div className="space-y-2">
                <p>The service starts now and each time the computer starts. Every city on the list starts with it, and their agents can cost money.</p>
                <p>Sign-in keys of coding tools that are set in the environment, such as an API key, are written to the file of the service. Only your user can read it.</p>
              </div>
            )}>Install…</CommandAction>
          )}
          {installed !== false && (
            <CommandAction {...act} command="supervisor uninstall" intro={(
              <div className="space-y-2">
                <p><strong>All cities stop</strong>, and no agent works until the service is started again. {EVERY_CITY} The folders of the cities and their issues are kept.</p>
                {running === false && <p>If this is refused because the service does not answer, start it first and try again.</p>}
              </div>
            )}>Uninstall…</CommandAction>
          )}
          <CommandAction {...act} variant="ghost" command="supervisor logs" preset={{ flags: { lines: '200' } }} intro={<p>The last 200 lines that the service wrote.</p>}>Show the log</CommandAction>
          <CommandAction {...act} variant="ghost" command="supervisor logs" preset={{ flags: { follow: 'true' } }} intro={<p>The terminal shows new lines as the service writes them, until you close it.</p>}>Follow the log…</CommandAction>
        </Buttons>
      </div>
    </Panel>
  )
}

function Cities({ list, project }: { list: GasCityList; project: string | null }) {
  const setState = useSetAppState()
  const [open, setOpen] = useState<'create' | 'add' | null>(null)
  const show = (path: string) => setState({ gasCity: path, gasCityTab: undefined })
  const dialog = { project, onClose: () => setOpen(null), onDone: (path: string) => { setOpen(null); show(path) } }
  return (
    <Panel title="Cities" icon="Building2">
      {list.cities.length === 0 ? <Nothing icon="Building2">No city is on the list.</Nothing> : (
        <ul className="divide-y divide-(--color-border)">
          {list.cities.map(city => <CityEntry key={city.path} city={city} place={{ projectPath: project }} onShow={() => show(city.path)} />)}
        </ul>
      )}
      <div className="border-t border-(--color-border) p-4">
        <Buttons>
          <Button size="sm" leadingIcon={<Icon name="Plus" size="sm" />} onClick={() => setOpen('create')}>Create a city…</Button>
          <Button size="sm" leadingIcon={<Icon name="FolderPlus" size="sm" />} onClick={() => setOpen('add')}>Add an existing city…</Button>
        </Buttons>
      </div>
      {open === 'create' && <CreateCity {...dialog} />}
      {open === 'add' && <AddCity {...dialog} />}
    </Panel>
  )
}

function CityEntry({ city, place, onShow }: { city: CitySummary; place: CliPlace; onShow: () => void }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4">
      <div className="min-w-0 flex-1 basis-60">
        <p className="flex flex-wrap items-center gap-2">
          <PlainButton onClick={onShow} className="rounded-sm font-medium text-(--color-accent) underline-offset-2 hover:underline">{city.name}</PlainButton>
          <CityStatePill state={city.state} />
        </p>
        <p className="mt-0.5 font-mono text-xs text-(--color-fg-muted) [overflow-wrap:anywhere]">{city.path}</p>
      </div>
      {city.registered ? <ForgetCity city={city} /> : (
        <CommandAction
          program="gc" command="register" place={place} preset={{ args: { path: folderOf(city.path) } }} aria-label={`Add to the list… (${city.name})`}
          intro={<div className="space-y-2"><p>Gas City puts the city on its list and starts it. Its agents take waiting work without asking again and can cost money.</p><StartsService /></div>}
        >Add to the list…</CommandAction>
      )}
    </li>
  )
}

/** Sign-ins for services on the internet. Asking a service who is signed in contacts it, so it needs a click. */
function Accounts({ accounts, place }: { accounts: HostedAccount[]; place: CliPlace }) {
  const act = { program: 'gc', place } as const
  return (
    <Panel title="Accounts of hosted services" icon="UserRound">
      <p className="px-4 pt-4 text-(--color-fg-muted)">Only for services on the internet, such as {HOSTED.replace('https://', '')}. A city on this computer works without an account.</p>
      {accounts.length === 0 ? <Nothing icon="UserRound">You are not signed in to any service.</Nothing> : (
        <ul className="divide-y divide-(--color-border)">
          {accounts.map(({ service, signed_in_at: since, is_default: isDefault }) => (
            <li key={service} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4">
              <div className="min-w-0 flex-1 basis-60">
                <p className="font-medium [overflow-wrap:anywhere]">{service}</p>
                <p className="mt-0.5 text-xs text-(--color-fg-muted)">Signed in{since && ` since ${formatAbsolute(since, { includeTime: true })}`}{isDefault && '. Used when no service is named.'}</p>
              </div>
              <Buttons>
                <CommandAction {...act} command="whoami" preset={{ flags: { at: service } }} aria-label={`Show the account… (${service})`} intro={<p>Gas City asks {service} which account is signed in.</p>}>Show the account…</CommandAction>
                <CommandAction {...act} command="logout" preset={{ flags: { at: service } }} aria-label={`Sign out… (${service})`} intro={<p>The sign-in is ended at {service} and deleted here. Agents and commands that use this service stop working until you sign in again.</p>}>Sign out…</CommandAction>
              </Buttons>
            </li>
          ))}
        </ul>
      )}
      <div className="border-t border-(--color-border) p-4">
        <CommandAction {...act} command="login" fields={['at', 'device']} intro={<p>The sign-in opens in your terminal and then in the browser. BeadSpec+ does not see your password or the key that is saved. Leave the address empty for {HOSTED}.</p>}>Sign in…</CommandAction>
      </div>
    </Panel>
  )
}

/** The states of gc. All others mean that nothing is sent. */
const USAGE: Partial<Record<string, string>> = {
  enabled: 'Gas City reports which commands are used.',
  disabled: 'Nothing is reported.',
  'disabled-cleanup-pending': 'Nothing is reported.',
  'pending-notice': 'Nothing is reported, because the notice was not accepted yet.',
  'environment-disabled': 'Nothing is reported, because a variable of the environment such as DO_NOT_TRACK forbids it.',
}

function Usage({ metrics, place }: { metrics: UsageReports | null; place: CliPlace }) {
  const act = { program: 'gc', place } as const
  const isOn = metrics?.state === 'enabled'
  const reason = metrics?.reason && !(metrics.state in USAGE) ? ` Reason given by Gas City: ${metrics.reason}.` : ''
  return (
    <Panel title="Usage reports" icon="ChartNoAxesColumn" aside={<Pill tone={isOn ? 'info' : 'neutral'}>{!metrics ? 'Not known' : isOn ? 'On' : 'Off'}</Pill>}>
      <div className="space-y-3 p-4">
        <p className="text-(--color-fg-muted)">
          {!metrics ? 'Gas City did not say whether it reports how it is used.' : `${USAGE[metrics.state] ?? 'Nothing is reported.'}${reason}`}
          {isOn && metrics.receiver && ` The reports go to ${metrics.receiver}.`} Commands that BeadSpec+ runs are never part of these reports.
        </p>
        <Buttons>
          {!metrics?.state.startsWith('disabled') && <CommandAction {...act} command="metrics off" intro={<p>Gas City stops the reports for this user and deletes those that were not sent yet.</p>}>Turn off…</CommandAction>}
          {!isOn && <CommandAction {...act} command="metrics on" intro={<p>The terminal shows what is reported and asks whether you agree.</p>}>Turn on…</CommandAction>}
          <CommandAction {...act} variant="ghost" command="metrics example" intro={<p>An example of what one report contains.</p>}>Show an example</CommandAction>
        </Buttons>
      </div>
    </Panel>
  )
}

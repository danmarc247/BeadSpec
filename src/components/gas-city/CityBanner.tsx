import type { ReactNode } from 'react'
import type { CitySummary } from '../../bindings'
import { useActiveProject } from '../../hooks/useProject'
import { useToolsReport } from '../../hooks/useTools'
import { cn } from '../../lib/cn'
import { CommandAction } from '../cli/CommandAction'
import { Icon, type IconName } from '../ui/Icon'
import { ActionButton } from './control/ActionButtons'
import { powerAction } from './control/cityActions'
import { useCityPower } from './control/power'
import { CopyCommand } from './shared/CopyCommand'
import { folderOf, hostOf } from './shared/commands'
import { Term } from './shared/Term'
import { TONE_BOX, TONE_TEXT, type Tone } from './shared/tone'
import { needsMissingGc, useCity } from './shared/cityContext'

/** The same command, or the same reason for none, as in Tools & Updates. */
function InstallGc({ place }: { place: string }) {
  const plan = useToolsReport(place).data?.tools.find(tool => tool.id === 'gc')?.plans.install
  if (!plan) return null
  return plan.supported
    ? <CopyCommand label={`Install it with ${plan.method_label}`} command={plan.command_preview} />
    : <p className="text-xs">{plan.notes.join(' ')}</p>
}

/** Takes a city off the list of this computer. Its folder stays as it is. */
export function ForgetCity({ city, about }: { city: Pick<CitySummary, 'name' | 'path'>; about?: boolean }) {
  const projectPath = useActiveProject()
  return (
    <CommandAction
      program="gc" command="unregister" place={{ projectPath, cityPath: city.path }} preset={{ args: { 'path or name': folderOf(city.path) } }}
      aria-label={about ? `Forget… ${city.name}` : undefined}
      intro={(
        <div className="space-y-2">
          <p>Gas City takes <strong>{city.name}</strong> off its list. If it runs, its agents stop, also in the middle of a step.</p>
          <p>The folder, its issues and its settings stay. You can add the city again later.</p>
        </div>
      )}
    >Forget…</CommandAction>
  )
}

/** A start or stop that is under way, or that failed. */
function PowerBanner({ city, on, error }: { city: CitySummary; on: boolean; error: string | null }) {
  if (error) {
    return (
      <Banner tone="danger" icon="AlertTriangle" title={`${city.name} could not be ${on ? 'started' : 'stopped'}`} command={<ActionButton action={powerAction(city)} />}>
        <span className="break-words">{error}</span>
      </Banner>
    )
  }
  return (
    <Banner tone="info" icon="Loader" title={`${on ? 'Starting' : 'Stopping'} ${city.name}`}>
      This can take a few minutes. You can go on working in BeadSpec+.
    </Banner>
  )
}

/** Says why a city shows less than it could, and what to do about it. */
export function CityBanner() {
  const { city, gc } = useCity()
  const power = useCityPower(city.path)
  const host = hostOf(city.path)
  if (needsMissingGc(city, gc)) {
    return (
      <Banner tone="warning" icon="Unplug" title={`BeadSpec+ cannot find gc${host ? ` on ${host}` : ''}`} command={<InstallGc place={city.path} />}>
        Only the information in the city’s files is shown. For more, gc must be installed and on the PATH{host ? ' of that computer' : ''}. {gc.note}
      </Banner>
    )
  }
  // A start that ran out of time can still have worked.
  const isReached = power?.on === (city.state === 'running')
  if (power && !(power.error && isReached)) return <PowerBanner city={city} {...power} />
  const folder = folderOf(city.path)
  const start = <ActionButton action={powerAction(city)} variant="primary" />
  switch (city.state) {
    case 'running':
      return null
    case 'starting':
      return <Banner tone="info" icon="Loader" title="The city is starting">This can take a minute. The page updates automatically.</Banner>
    case 'stopped':
      return (
        <Banner tone="neutral" icon="Moon" title="This city is off" command={start}>
          {city.registered ? 'Its agents are not running.' : 'Its agents are not running, and it will not start with the others.'} You still see its setup and last activity.
        </Banner>
      )
    case 'supervisor_off':
      return (
        <Banner tone="neutral" icon="Moon" title="Gas City is not running" command={start}>
          The <Term id="supervisor">supervisor</Term> is off, so no agents work. Starting this city also starts Gas City.
        </Banner>
      )
    case 'api_unreachable':
      return (
        <Banner tone="warning" icon="Unplug" title="Gas City runs, but does not answer" command={<CopyCommand command="gc supervisor status" />}>
          It may still be starting. If this stays, check it in a terminal.
        </Banner>
      )
    case 'remote':
      return (
        <Banner tone="info" icon="Globe" title={`This city is on ${host ?? 'another computer'}`}>
          BeadSpec+ reads its files and can ask gc there. Live updates, questions from agents, runs, usage and the dashboard only work on the computer itself.
        </Banner>
      )
    case 'missing':
      return (
        <Banner tone="danger" icon="FolderX" title="The city’s folder is missing" command={<ForgetCity city={city} />}>
          <span className="break-all font-mono text-xs">{folder}</span> has no city.toml. It was moved or deleted, or its drive is not connected.
        </Banner>
      )
  }
}

function Banner({ tone, icon, title, command, children }: { tone: Tone; icon: IconName; title: string; command?: ReactNode; children: ReactNode }) {
  return (
    <section className={cn('flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-lg border p-4', TONE_BOX[tone])}>
      <div className="flex min-w-0 flex-1 basis-80 gap-3">
        <Icon name={icon} className={cn('mt-0.5 shrink-0', TONE_TEXT[tone])} />
        <div className="text-sm">
          <h3 className="font-medium text-(--color-fg)">{title}</h3>
          <p className="mt-0.5 text-(--color-fg-muted)">{children}</p>
        </div>
      </div>
      {command && <div className="min-w-0 max-w-full">{command}</div>}
    </section>
  )
}

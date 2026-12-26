import { isWebCompanionBrowser } from '../../lib/ipcTransport'
import { BrowserCity } from './BrowserCity'
import { RemoteCities } from './contexts/RemoteCities'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { openUrl } from '@tauri-apps/plugin-opener'
import type { CitySummary, GasCityContext, GasCityList } from '../../bindings'
import { useAppState } from '../../contexts/HashStateContext'
import { useActiveProject } from '../../hooks/useProject'
import { useIsViewOnly } from '../../hooks/useProjectPermission'
import { useChatSettings } from '../../stores/chatSettings'
import { CommandDialog } from '../cli/CommandAction'
import { viewOnlyExplanation } from '../../lib/projectGovernance'
import { Notice } from '../openspec/parts'
import { LearnButton } from '../learn/LearnButton'
import { cn } from '../../lib/cn'
import { Button } from '../ui/Button'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { MenuItem } from '../ui/Menu'
import { Popover } from '../ui/Popover'
import { Skeleton } from '../ui/Skeleton'
import { Tabs } from '../ui/Tabs'
import { AboutTab } from './about/AboutTab'
import { CityCommands } from './commands/CommandsTab'
import { PacksPage } from './packs/PacksPage'
import { CityBanner } from './CityBanner'
import { ActionMenu } from './control/ActionButtons'
import { cityAction, powerAction } from './control/cityActions'
import { ComputerTab } from './computer/ComputerTab'
import { CityControls } from './control/CityControls'
import { useCityPower } from './control/power'
import { CityContext, useCityPlace, type Consent } from './shared/cityContext'
import { Problems } from './shared/Problems'
import { CopyCommand } from './shared/CopyCommand'
import { folderOf, gcCommand, shellCommand } from './shared/commands'
import { CityStatePill, Pill } from './shared/StatePill'
import { SetupGuide } from './setup/SetupGuide'
import { CITY_TABS } from './tabs'
import { GAS_CITY_KEY, useCityList, useCityPaused, useProjectCity } from './useGasCity'
import { PlainButton } from './shared/PlainButton'

/** Tabs that are not about the chosen city. */
const FOR_ALL_CITIES = ['about', 'contexts', 'computer']

/** What the project's Gas City is doing, or how to get one. */
export function GasCityView() {
  return isWebCompanionBrowser() ? <BrowserCity /> : <DesktopCity />
}

function DesktopCity() {
  const project = useActiveProject()
  const list = useCityList(project)
  const context = useProjectCity(project)
  const { state, setState } = useAppState()

  if (list.isPending || (project !== null && context.isPending)) {
    return (
      <div role="status" aria-label="Looking for Gas City" className="space-y-4 p-5">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }
  if (list.isError) {
    return <ErrorState title="Could not look for Gas City" description={String(list.error)} retry={() => void list.refetch()} />
  }
  const city = chooseCity(list.data.cities, state.gasCity, context.data)
  if (!city && state.gasCityTab === 'packs') {
    return (
      <div className="@container h-full overflow-y-auto">
        <div className="mx-auto max-w-6xl space-y-5 p-5">
          {state.gasCityPack === undefined && (
            <header className="space-y-2">
              <Button variant="link" size="sm" leadingIcon={<Icon name="ArrowLeft" size="sm" />} onClick={() => setState({ gasCityTab: undefined })}>Set up Gas City</Button>
              <h2 className="text-lg font-semibold">Packs for Gas City</h2>
              <p className="text-sm text-(--color-fg-muted)">There is no city yet to add a pack to. You can already look at what there is.</p>
            </header>
          )}
          <PacksPage city={null} gc={list.data.gc} />
        </div>
      </div>
    )
  }
  if (!city && (state.gasCityTab === 'commands' || state.gasCityTab === 'computer')) {
    const isComputer = state.gasCityTab === 'computer'
    return (
      <div className="@container h-full overflow-y-auto">
        <div className="mx-auto max-w-6xl space-y-5 p-5">
          <header className="space-y-2">
            <Button variant="link" size="sm" leadingIcon={<Icon name="ArrowLeft" size="sm" />} onClick={() => setState({ gasCityTab: undefined })}>Set up Gas City</Button>
            <h2 className="text-lg font-semibold">{isComputer ? 'Gas City on the computer' : 'All commands of Gas City'}</h2>
          </header>
          {isComputer ? <ComputerTab /> : <CityCommands project={project} city={null} />}
        </div>
      </div>
    )
  }
  if (!city) {
    return (
      <div data-tour="gas-city" className="@container flex h-full flex-col">
        {list.data.problems.length > 0 && <div className="p-5 pb-0"><Problems title="BeadSpec+ could not read the list of cities." problems={list.data.problems} /></div>}
        <div className="min-h-0 flex-1"><SetupGuide gc={list.data.gc} unsure={list.data.problems.length > 0} more={<><RemoteCities /><PacksLink onOpen={() => setState({ gasCityTab: 'packs', gasCityPack: undefined })} /><p className="mb-8 text-sm">{list.data.gc.found && <><Button variant="link" onClick={() => setState({ gasCityTab: 'computer' })}>Background service, accounts and usage reports</Button><br /></>}<Button variant="link" onClick={() => setState({ gasCityTab: 'commands' })}>All commands of Gas City</Button></p><AboutTab /></>} /></div>
      </div>
    )
  }
  // The key forgets the consent to start databases when another city is chosen.
  return <City key={city.path} city={city} list={list.data} project={context.data ?? null} updatedAt={list.dataUpdatedAt} />
}

function PacksLink({ onOpen }: { onOpen: () => void }) {
  return (
    <section aria-label="Packs" className="mb-8 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-(--color-surface) p-4 shadow-(--shadow-panel)">
      <p className="max-w-2xl text-sm text-(--color-fg-muted)"><strong className="font-medium text-(--color-fg)">Packs</strong> are ready-made teams, recipes and connections for a city, for example to Slack or GitHub.</p>
      <Button size="sm" leadingIcon={<Icon name="Package" size="sm" />} onClick={onOpen}>Look at the packs</Button>
    </section>
  )
}

/** The chosen city, else the project's, else one that runs. */
function chooseCity(cities: CitySummary[], chosen: string | undefined, project: GasCityContext | undefined): CitySummary | undefined {
  const own = project?.matches.map(match => match.city_path) ?? []
  return cities.find(city => city.path === chosen)
    ?? cities.find(city => own.includes(city.path) && city.state === 'running')
    ?? cities.find(city => own.includes(city.path))
    ?? cities.find(city => city.state === 'running')
    ?? cities[0]
}

function City({ city, list, project, updatedAt }: { city: CitySummary; list: GasCityList; project: GasCityContext | null; updatedAt: number }) {
  const { state, setState } = useAppState()
  const queryClient = useQueryClient()
  const isViewOnly = useIsViewOnly(city.path)
  const [consent, allow] = useState<Consent>('none')
  // It covered a city that was off. When it stops again, the databases would too.
  if (city.state === 'running' && consent !== 'none') allow('none')
  const dashboardUrl = list.supervisor.dashboard_url
  const openTab = (tab: string) => setState({ gasCityTab: tab, gasCityPack: undefined })
  const chat = useChatSettings(settings => settings.enabled)
  const tabs = CITY_TABS.filter(tab => !tab.chat || chat)
  const active = tabs.find(tab => tab.id === state.gasCityTab) ?? tabs[0]

  return (
    <CityContext.Provider value={{ city, gc: list.gc, dashboardUrl, project, consent, allow, openTab }}>
      <CityControls>
        <Tabs.Root value={active.id} onValueChange={openTab} data-tour="gas-city" className="@container flex h-full flex-col overflow-hidden">
          <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-(--space-page-x) pt-(--space-page-y)">
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-2.5">
                <CityName city={city} cities={list.cities} more={list.truncated} onChoose={path => setState({ gasCity: path })} />
                <CityStatePill state={city.state} />
                {/* A city that is off has its start button in the banner. */}
                {city.state === 'running' && <CityMenu city={city} />}
              </div>
              <ProjectRole city={city} project={project} onChoose={path => setState({ gasCity: path })} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs tabular-nums text-(--color-fg-muted)" title={city.state === 'running' ? 'Refreshes every minute while this view is open' : undefined}>
                Updated {new Date(updatedAt).toLocaleTimeString()}
              </span>
              <Button size="sm" variant="ghost" leadingIcon={<Icon name="RefreshCw" size="sm" />} onClick={() => void queryClient.invalidateQueries({ queryKey: [GAS_CITY_KEY] })}>Refresh</Button>
              <LearnButton id="gas-city" />
              <Commands city={city} />
              {dashboardUrl && (
                <Button size="sm" data-tour="gas-city-dashboard" trailingIcon={<Icon name="ExternalLink" size="sm" />} onClick={() => void openUrl(dashboardUrl)}>Open dashboard</Button>
              )}
            </div>
          </header>
          <Tabs.List aria-label="Gas City" className="mt-2 shrink-0 gap-1 px-[calc(var(--space-page-x)-0.625rem)]">
            {tabs.map(tab => (
              <Tabs.Trigger key={tab.id} value={tab.id} data-tour="gas-city-tab" data-tour-item={tab.id} className="flex items-center gap-1.5 whitespace-nowrap px-2.5 py-2 -outline-offset-2">
                <Icon name={tab.icon} size="sm" />
                {tab.label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          {tabs.map(({ id, Component }) => (
            <Tabs.Content key={id} value={id} data-tour={`gas-city-${id}`} className="min-h-0 flex-1 overflow-y-auto">
              <div className={cn('space-y-4 px-(--space-page-x) py-(--space-page-y)', id === 'overview' ? 'max-w-(--container-ultra)' : 'max-w-6xl')}>
                {isViewOnly && !FOR_ALL_CITIES.includes(id) && <Notice>{viewOnlyExplanation()}</Notice>}
                {!FOR_ALL_CITIES.includes(id) && <CityBanner />}
                {(city.state !== 'missing' || FOR_ALL_CITIES.includes(id)) && <Component />}
              </div>
            </Tabs.Content>
          ))}
        </Tabs.Root>
      </CityControls>
    </CityContext.Provider>
  )
}

const RELOADS = {
  soft: (
    <>
      <p>Gas City reads its settings again and applies them to agents that start from now on.</p>
      <p>Open sessions go on with their old settings. The new ones apply when a session is restarted.</p>
    </>
  ),
  restart: (
    <>
      <p>Gas City reads its settings again. It also restarts every session whose settings changed, also in the middle of a step.</p>
      <p>An agent continues its conversation if its provider supports that.</p>
    </>
  ),
}

/** Pauses and stops the city, and makes it read its settings again. */
function CityMenu({ city }: { city: CitySummary }) {
  const isPaused = useCityPaused()
  const power = useCityPower(city.path)
  const place = useCityPlace()
  const [reload, setReload] = useState<keyof typeof RELOADS | null>(null)
  return (
    <>
      {isPaused && <Pill tone="neutral">Paused</Pill>}
      {(!power || power.error) && (
        <ActionMenu label={`Pause, stop or reload ${city.name}`} actions={[cityAction(city, isPaused), powerAction(city)]}>
          <MenuItem icon="RefreshCw" onSelect={() => setReload('soft')}>Reload settings…</MenuItem>
          <MenuItem icon="RotateCcw" onSelect={() => setReload('restart')}>Reload settings and restart sessions…</MenuItem>
        </ActionMenu>
      )}
      {reload && <CommandDialog program="gc" command="reload" place={place} preset={{ flags: reload === 'soft' ? { soft: 'true' } : {} }} intro={<div className="space-y-2">{RELOADS[reload]}</div>} onClose={() => setReload(null)} />}
    </>
  )
}

function CityName({ city, cities, more, onChoose }: { city: CitySummary; cities: CitySummary[]; more: boolean; onChoose: (path: string) => void }) {
  if (cities.length < 2) return <h2 className="truncate text-lg font-semibold" title={city.path}>{city.name}</h2>
  return (
    <h2 className="min-w-0">
      <select
        aria-label="City"
        value={city.path}
        title={city.path}
        onChange={event => onChoose(event.target.value)}
        className="max-w-full rounded-md border border-(--color-border-control) bg-(--color-bg) py-1 pl-2 pr-1 text-base font-semibold text-(--color-fg)"
      >
        {cities.map(option => (
          <option key={option.path} value={option.path}>
            {cities.filter(other => other.name === option.name).length > 1 ? `${option.name} (${option.path})` : option.name}
          </option>
        ))}
        {more && <option disabled>Only the first {cities.length} cities are listed</option>}
      </select>
    </h2>
  )
}

/** How the open project relates to the city on screen. */
function ProjectRole({ city, project, onChoose }: { city: CitySummary; project: GasCityContext | null; onChoose: (path: string) => void }) {
  if (!project) return null
  const here = project.matches.find(match => match.city_path === city.path)
  const others = project.matches.filter(match => match.city_path !== city.path)
  const role = here
    ? here.rig_name ? <>The open project is its rig <strong className="font-medium text-(--color-fg)">{here.rig_name}</strong>.</> : 'The open project is inside this city.'
    : 'The open project is not part of this city.'
  return (
    <p className="mt-1 text-xs text-(--color-fg-muted)">
      {role}
      {others.map(match => (
        <span key={match.city_path}>
          {' '}{here ? 'It also belongs to' : 'It belongs to'}{' '}
          <PlainButton onClick={() => onChoose(match.city_path)} className="rounded-sm text-(--color-accent) underline-offset-2 hover:underline">{match.city_name}</PlainButton>.
        </span>
      ))}
    </p>
  )
}

/** Things BeadSpec+ does not do itself, ready to paste into a terminal. */
function Commands({ city }: { city: CitySummary }) {
  const folder = folderOf(city.path)
  const running = city.state === 'running' || city.state === 'starting'
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button size="sm" variant="ghost" data-tour="gas-city-commands" leadingIcon={<Icon name="Terminal" size="sm" />}>Commands</Button>
      </Popover.Trigger>
      <Popover.Content align="end" data-tour="gas-city-command-list" className="w-[min(30rem,90vw)] space-y-3 p-4">
        <p className="text-sm text-(--color-fg-muted)">These commands work in a terminal. To hand out issues from here, use Send to Gas City in the menu of an issue or in an OpenSpec change.</p>
        <CopyCommand label="Hand a bead to an agent" command={gcCommand(city.path, 'sling', 'agent-name', 'bead-id')} />
        <CopyCommand label="Write to an agent" command={gcCommand(city.path, 'mail', 'send', 'agent-name', 'Your message')} />
        {running
          ? <CopyCommand label="Stop the city, its agents and its databases (gc start brings it back)" command={shellCommand('gc', 'stop', folder)} />
          : <CopyCommand label="Start the city and its agents" command={shellCommand('gc', 'start', folder)} />}
        <CopyCommand label="Look for problems (takes about 20 seconds)" command={gcCommand(city.path, 'doctor')} />
      </Popover.Content>
    </Popover.Root>
  )
}

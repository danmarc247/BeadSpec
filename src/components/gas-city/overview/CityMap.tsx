import type { ReactNode } from 'react'
import type { AgentRow, BeadLink } from '../../../bindings'
import { cn } from '../../../lib/cn'
import { Card } from '../../ui/Card'
import { Skeleton } from '../../ui/Skeleton'
import { useCityControls } from '../control/controls'
import { useCity } from '../shared/cityContext'
import { PanelTitle } from '../shared/Panel'
import { PlainButton } from '../shared/PlainButton'
import { AGENT_STATE, shownState, type ShownAgentState } from '../shared/tone'
import { useCityNavigation } from '../shared/useCityNavigation'
import { shortName, type District } from './cityMapModel'
import { perHour, type Finished } from './finished'
import { HourBars } from './HourBars'
import { House } from './House'

interface CityMapProps {
  places: District[]
  stuck: ReadonlySet<string>
  loading: boolean
  known: boolean
  finished: Finished | null
  now: number
}

/** The city as a map: a street per rig, a house per agent, and at the end of the street what was finished. */
export function CityMap({ places, stuck, loading, known, finished, now }: CityMapProps) {
  const title = known ? 'Who is working on what' : 'The agents of this city'
  const done = new Map(places.map(({ rig }) => [rig, (finished?.beads ?? []).filter(({ bead }) => bead.rig === rig)]))
  const max = Math.max(1, ...[...done.values()].flatMap(beads => perHour(beads, now, finished?.hours ?? 1)))
  return (
    <Card data-tour="gas-city-map" className="min-w-0">
      <section aria-label={title}>
        <PanelTitle title={title} icon="Building2" aside={<span className="@max-2xl:hidden">{known ? 'A street per rig, a house per agent. Lit windows: at work.' : 'A street per rig, a house per agent.'}</span>} />
        {loading ? <div role="status" aria-label="Loading the agents" className="p-(--space-panel)"><Skeleton className="h-32 w-full" /></div> : (
          <ul className="flex flex-col gap-(--space-section) px-(--space-panel) pt-2 pb-(--space-panel)">
            {places.map(place => (
              <Street key={place.rig ?? ''} place={place} stuck={stuck} known={known}>
                {finished && place.rig !== null && <Done beads={done.get(place.rig)!} hours={finished.hours} max={max} now={now} />}
              </Street>
            ))}
          </ul>
        )}
      </section>
    </Card>
  )
}

function Street({ place, stuck, known, children }: { place: District; stuck: ReadonlySet<string>; known: boolean; children: ReactNode }) {
  const { city } = useCity()
  const { isOpen, openProject } = useCityNavigation()
  const path = place.rig === null ? city.path : place.path
  const open = path !== null && isOpen(path, place.rig)
  const name = place.rig ?? 'HQ'
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2 @4xl:grid-cols-[8rem_minmax(0,1fr)_7rem]">
      <div className="flex min-w-0 flex-col items-start text-xs text-(--color-fg-muted) @4xl:pt-2">
        <h4 title={name} className="max-w-full truncate text-sm font-semibold text-(--color-fg)">{name}</h4>
        {open ? <p>Open now</p>
          : path && place.exists ? <PlainButton aria-label={`Open project ${name}`} onClick={() => void openProject(path)} className="text-(--color-accent-text) underline-offset-2 hover:underline">Open project</PlainButton>
          : null}
      </div>
      <div className="min-w-0 @max-4xl:col-span-2 @max-4xl:row-start-2">
        {place.agents.length === 0 || !place.exists
          ? <p className="text-sm text-(--color-fg-muted) @4xl:pt-2">{place.exists ? 'No agents of its own.' : 'The folder is missing.'}</p>
          : null}
        {place.agents.length > 0 && (
          <ul aria-label={`Agents of ${name}`} className="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-y-(--space-stack) overflow-x-clip">
            {place.agents.map((agent, i) => <Plot key={agent.name} agent={agent} roof={i} state={known || agent.state === 'suspended' ? shownState(agent, stuck) : 'unknown'} />)}
          </ul>
        )}
      </div>
      <div className="@max-4xl:col-start-2 @max-4xl:row-start-1 @4xl:pt-1">{children}</div>
    </li>
  )
}

const STATE_TEXT: Partial<Record<ShownAgentState, string>> = { stuck: 'text-(--color-warning-fg)', quarantined: 'text-(--color-danger-fg)' }

function Plot({ agent, roof, state }: { agent: AgentRow; roof: number; state: ShownAgentState }) {
  const { canChange, openSession } = useCityControls()
  const { session } = agent
  const bead = session?.active_bead
  const name = shortName(agent)
  return (
    <li className="group relative flex min-w-0 items-end gap-2 border-b-2 border-(--color-border-strong) text-xs">
      {/* The street goes on behind the last house. */}
      <span aria-hidden="true" className="absolute top-full left-full hidden h-0.5 w-screen bg-(--color-border-strong) group-last:block" />
      <House state={state} roof={roof} hall={agent.rig === null} />
      <div className="min-w-0 flex-1 self-center pr-3">
        <p className="flex min-h-(--target-min) min-w-0 items-center gap-2">
          {session && canChange
            ? <PlainButton onClick={() => openSession(session)} title={`Look at the session of ${agent.name}`} className="min-h-(--target-min) min-w-0 shrink font-medium text-(--color-fg) underline-offset-2 hover:text-(--color-accent-text) hover:underline"><span className="truncate">{name}</span></PlainButton>
            : <span className="min-w-0 truncate font-medium" title={agent.name}>{name}</span>}
          {state !== 'unknown' && <span className={cn('shrink-0', STATE_TEXT[state] ?? 'text-(--color-fg-muted)', bead && state === 'working' && 'sr-only')}>{AGENT_STATE[state].label}</span>}
        </p>
        {bead && <Work bead={bead} />}
        {session?.waiting_for && <p className="text-(--color-warning-fg)">Waiting for your answer</p>}
      </div>
    </li>
  )
}

function Work({ bead }: { bead: BeadLink }) {
  const { isOpen, openBead } = useCityNavigation()
  const text = bead.title ?? bead.id
  if (!bead.project_path) return <p className="line-clamp-2 text-(--color-fg-muted)">{text}</p>
  const where = isOpen(bead.project_path, bead.rig) ? '' : ` in project ${bead.rig ?? bead.project_path}`
  return (
    <PlainButton onClick={() => void openBead(bead)} title={`${text}. Open ${bead.id}${where}`} aria-label={`Open ${text}${text === bead.id ? '' : `, ${bead.id}`}${where}`} className="min-h-(--target-min) min-w-0 max-w-full shrink items-start whitespace-normal text-(--color-fg-muted) underline-offset-2 hover:text-(--color-accent-text) hover:underline">
      <span className="line-clamp-2">{text}</span>
    </PlainButton>
  )
}

function Done({ beads, hours, max, now }: { beads: Finished['beads']; hours: number; max: number; now: number }) {
  return (
    <div className="flex items-end gap-2 @4xl:flex-col @4xl:items-start @4xl:gap-1">
      <HourBars counts={perHour(beads, now, hours)} max={max} />
      <p className="text-xs text-(--color-fg-muted)"><span className="font-semibold text-(--color-fg) tabular-nums">{beads.length}</span> finished</p>
    </div>
  )
}

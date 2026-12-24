import type { AgentRow } from '../../../bindings'
import { cn } from '../../../lib/cn'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Skeleton } from '../../ui/Skeleton'
import { BeadButton } from '../shared/BeadButton'
import { useCityControls } from '../control/controls'
import { useCity } from '../shared/cityContext'
import { PlainButton } from '../shared/PlainButton'
import { useCityNavigation } from '../shared/useCityNavigation'
import { AGENT_STATE, TONE_BOX, TONE_TEXT, shownState, type ShownAgentState } from '../shared/tone'
import { shortName, type District } from './cityMapModel'

/** Who works on what: one block per rig, with its agents inside. */
interface CityMapProps {
  places: District[]
  stuck: ReadonlySet<string>
  loading: boolean
  known: boolean
}

export function CityMap({ places, stuck, loading, known }: CityMapProps) {
  const title = known ? 'Who is working on what' : 'The agents of this city'
  return (
    <section data-tour="gas-city-map" aria-label={title}>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      {loading
        ? <Skeleton className="h-32 w-full" />
        : (
          <div className="grid gap-3 @md:grid-cols-2 @xl:grid-cols-3">
            {places.map(place => <DistrictCard key={place.rig ?? ''} place={place} stuck={stuck} known={known} />)}
          </div>
        )}
    </section>
  )
}

function DistrictCard({ place, stuck, known }: { place: District; stuck: ReadonlySet<string>; known: boolean }) {
  const { city } = useCity()
  const { isOpen, openProject } = useCityNavigation()
  const path = place.rig === null ? city.path : place.path
  const open = path !== null && isOpen(path, place.rig)
  return (
    <article className={cn('flex flex-col rounded-lg border bg-(--color-surface)', place.exists ? 'border-(--color-border)' : 'border-dashed border-(--color-border-strong)')}>
      <header className="flex min-h-12 items-center justify-between gap-2 px-4 pb-2 pt-3">
        <h4 className="flex min-w-0 items-center gap-2 text-sm font-medium">
          <Icon name={place.rig === null ? 'Landmark' : 'Building'} size="sm" className="shrink-0 text-(--color-fg-subtle)" />
          <span className="truncate">{place.rig ?? 'HQ'}</span>
          {open && <span className="shrink-0 text-xs font-normal text-(--color-fg-muted)">open now</span>}
        </h4>
        {path && place.exists && !open && (
          <Button variant="ghost" size="xs" aria-label={`Open project ${place.rig ?? 'HQ'}`} onClick={() => void openProject(path)}>Open</Button>
        )}
      </header>
      <div className="flex-1 space-y-1.5 px-3 pb-3">
        {!place.exists && <p className="px-1 text-sm text-(--color-fg-muted)">The folder is missing.</p>}
        {place.exists && place.agents.length === 0 && <p className="px-1 text-sm text-(--color-fg-muted)">No agents of its own.</p>}
        {place.agents.map(agent => <AgentTile key={agent.name} agent={agent} state={shownState(agent, stuck)} known={known} />)}
        {place.helpers > 0 && <p className="px-1 pt-0.5 text-xs text-(--color-fg-muted)">and {place.helpers} built-in {place.helpers === 1 ? 'helper' : 'helpers'}</p>}
      </div>
    </article>
  )
}

function AgentTile({ agent, state: shown, known }: { agent: AgentRow; state: ShownAgentState; known: boolean }) {
  const state = AGENT_STATE[shown]
  const { canChange, openSession } = useCityControls()
  const { session } = agent
  const bead = session?.active_bead
  return (
    <div className={cn('flex items-start gap-2 rounded-md border px-2.5 py-2', shown === 'stuck' ? TONE_BOX.warning : bead ? TONE_BOX.info : 'border-(--color-border) bg-(--color-bg)')}>
      <Icon name={state.icon} size="sm" className={cn('mt-0.5 shrink-0', TONE_TEXT[state.tone])} />
      <div className="min-w-0 flex-1 text-sm">
        <div className="flex items-baseline justify-between gap-2">
          {session && canChange
            ? <PlainButton onClick={() => openSession(session)} title={`Look at the session of ${agent.name}`} className="min-w-0 truncate rounded-sm font-medium underline-offset-2 hover:text-(--color-accent) hover:underline">{shortName(agent)}</PlainButton>
            : <span className="min-w-0 truncate font-medium" title={agent.name}>{shortName(agent)}</span>}
          {(known || agent.state === 'suspended') && <span className="shrink-0 text-xs text-(--color-fg-muted)">{state.label}</span>}
        </div>
        {bead && <BeadButton bead={bead} className="mt-0.5" />}
        {session?.waiting_for && <p className="mt-0.5 text-xs">Waiting for your answer</p>}
      </div>
    </div>
  )
}

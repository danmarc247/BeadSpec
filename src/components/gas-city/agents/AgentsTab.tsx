import { useMemo } from 'react'
import { StartLoop } from '../operations/StartLoop'
import { Inspect, Operations } from '../operations/Operations'
import type { AgentRow, CityAgents, SessionRow } from '../../../bindings'
import { useViewFilters } from '../../../hooks/useViewFilters'
import type { ViewFilters } from '../../../lib/view-filters'
import { formatRelative } from '../../../lib/format/date'
import { NoMatches } from '../../filters/NoMatches'
import { ViewFilterBar } from '../../filters/ViewFilterBar'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { ActionMenu } from '../control/ActionButtons'
import { agentAction } from '../control/cityActions'
import { useCityControls } from '../control/controls'
import { shortName } from '../overview/cityMapModel'
import { BeadButton } from '../shared/BeadButton'
import { CitySection, Truncated } from '../shared/CitySection'
import { CopyCommand } from '../shared/CopyCommand'
import { gcCommand } from '../shared/commands'
import { Fold, Nothing, Panel } from '../shared/Panel'
import { CommandAction } from '../../cli/CommandAction'
import { SessionTerminal } from '../session/SessionTerminal'
import { AgentStatePill, Pill } from '../shared/StatePill'
import { Term } from '../shared/Term'
import { useCity, useCityPlace } from '../shared/cityContext'
import { shownState, stuckBeads } from '../shared/tone'
import { useAgents, useOverview, useReminders } from '../useGasCity'
import { setUpAs, sizeText } from './agentText'
import { NewAgent } from './NewAgent'
import { NewSession } from './NewSession'
import { Reminders } from './Reminders'
import { remindersByAgent } from './reminderText'

export function AgentsTab() {
  const query = useAgents()
  const overview = useOverview()
  const stuck = stuckBeads(overview.data?.stuck ?? [])
  return (
    <CitySection query={query} needs="city" what="agents">
      {data => <AgentList data={data} stuck={stuck} />}
    </CitySection>
  )
}

interface AgentListProps {
  data: CityAgents
  stuck: ReadonlySet<string>
}

function AgentList({ data, stuck }: AgentListProps) {
  const definition = useMemo<ViewFilters<AgentRow>>(() => ({
    noun: ['agent', 'agents'],
    text: agent => [
      agent.name,
      agent.provider ?? '',
      agent.description ?? '',
      agent.rig ?? 'HQ',
      agent.session?.active_bead?.title ?? '',
      agent.session?.active_bead?.id ?? '',
    ],
    filters: [
      {
        id: 'state',
        label: 'State',
        kind: 'choice',
        value: agent => shownState(agent, stuck),
        optionLabel: value => value.replace(/[-_]/g, ' ').replace(/^\w/, c => c.toUpperCase()),
      },
      {
        id: 'rig',
        label: 'Place',
        kind: 'choice',
        value: agent => agent.rig ?? 'HQ',
      },
      {
        id: 'provider',
        label: 'Provider',
        kind: 'choice',
        value: agent => agent.provider ?? null,
      },
    ],
  }), [stuck])

  const view = useViewFilters('gas-city-agents', definition, data.agents)
  const found = view.rows
  const own = found.filter(agent => !agent.housekeeping)
  const helpers = found.filter(agent => agent.housekeeping)
  const places = [...new Set(own.map(agent => agent.rig))].sort((a, b) => (a ?? '').localeCompare(b ?? ''))
  const known = !data.info.needs_details
  const reminders = remindersByAgent(useReminders().data?.reminders ?? [], data.agents)
  return (
    <>
      <p className="text-sm text-(--color-fg-muted)">
        An <Term id="agent">agent</Term> is a worker you set up. While it works, it has a <Term id="session">session</Term>.
      </p>
      <div className="flex flex-wrap items-start gap-2">
        <NewSession />
        <NewAgent />
      </div>
      <ViewFilterBar view={view} className="rounded-md border border-(--color-border) bg-(--color-surface) px-3 py-2" />
      <Truncated shown={data.agents.length} total={data.total} what="agents" />
      {own.length === 0 && (
        <Panel title="Agents">
          {view.isFiltered && helpers.length === 0
            ? <NoMatches view={view} />
            : <Nothing icon="Bot">{view.isFiltered ? 'No agent matches these filters.' : 'This city has no agents of its own yet. Add one in its agents folder, or with a pack.'}</Nothing>}
        </Panel>
      )}
      {places.map(rig => (
        <Panel key={rig ?? ''} icon={rig ? 'Building' : 'Landmark'} title={rig ? <>Rig {rig}</> : <><Term id="hq">HQ</Term>, for the whole city</>}>
          <AgentRows agents={own.filter(agent => agent.rig === rig)} stuck={stuck} known={known} reminders={reminders} />
        </Panel>
      ))}
      {data.other_sessions.length > 0 && (
        <Panel title="Other sessions" icon="SquareTerminal">
          <ul className="divide-y divide-(--color-border)">
            {data.other_sessions.map(session => (
              <li key={session.id} className="px-4 py-3 text-sm">
                <p className="font-medium">{session.title ?? session.id}</p>
                <SessionFacts session={session} />
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {reminders.has(null) && (
        <Panel title="Other reminders" icon="Bell">
          <div className="px-4 pb-3 text-sm"><Reminders reminders={reminders.get(null)!} /></div>
        </Panel>
      )}
      {helpers.length > 0 && (
        <Fold open={view.isFiltered} summary={`${helpers.length} built-in helpers that keep the city healthy`}>
          <AgentRows agents={helpers} stuck={stuck} known={known} reminders={reminders} />
        </Fold>
      )}
    </>
  )
}

function AgentRows({ agents, stuck, known, reminders }: { agents: AgentRow[]; stuck: ReadonlySet<string>; known: boolean; reminders: ReturnType<typeof remindersByAgent> }) {
  const place = useCityPlace()
  const { city } = useCity()
  const { canChange } = useCityControls()
  return (
    <ul className="divide-y divide-(--color-border)">
      {agents.map(agent => (
        <li key={agent.name} data-tour="gas-city-agent" data-tour-item={agent.name} className="px-4 py-3 text-sm">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="truncate font-medium" title={agent.name}>{shortName(agent)}</p>
              <p className="mt-0.5 text-(--color-fg-muted)">
                {[agent.description, setUpAs(agent), agent.provider && `Uses ${agent.provider}`, sizeText(agent.scale)].filter(Boolean).join('. ') || 'No description'}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {known ? <AgentStatePill state={shownState(agent, stuck)} /> : <Pill tone="neutral">State not known</Pill>}
              {canChange && !agent.housekeeping && <ActionMenu label={`Actions for ${shortName(agent)}`} actions={[agentAction(city.path, agent)]} />}
            </div>
          </div>
          {canChange && !agent.housekeeping && <details className="mt-2">
            <summary className="cursor-pointer text-xs text-(--color-fg-muted)">Session and tools</summary>
            <div className="mt-2 space-y-2">
              <div className="flex flex-wrap gap-2">
                <NewSession of={agent} />
                <CommandAction
                  program="gc" command="prime" place={place} preset={{ args: { 'agent-name': agent.pool ?? agent.name }, flags: { strict: 'true' } }}
                  intro={<p>These are the finished instructions that the agent gets when it starts.</p>}
                >
                  Show its instructions
                </CommandAction>
              </div>
              <Operations id={agent.name} options={['change_provider', 'delete_agent']} />
              <StartLoop key={JSON.stringify([city.path, agent.name, agent.rig])} path={city.path} agent={agent.name} rig={agent.rig} />
              <Inspect report="skills" subject={agent.name} />
              <Inspect report="mcp" subject={agent.name} />
            </div>
          </details>}
          <Reminders reminders={reminders.get(agent.name) ?? []} />
          {agent.session && <SessionFacts session={agent.session} />}
        </li>
      ))}
    </ul>
  )
}

function SessionFacts({ session }: { session: SessionRow }) {
  const { city } = useCity()
  const { canChange, openSession } = useCityControls()
  return (
    <>
      {session.waiting_for && (
        <p className="mt-2 flex items-center gap-2 font-medium">
          <Icon name="MessageCircleQuestion" size="sm" className="text-(--color-warning)" />
          Waiting for your answer: {session.waiting_for.replace(/[-_]/g, ' ')}
        </p>
      )}
      {session.active_bead && (
        <p className="mt-2 flex min-w-0 items-center gap-2">
          <Icon name="CircleDot" size="sm" className="shrink-0 text-(--color-info)" />
          <BeadButton bead={session.active_bead} />
        </p>
      )}
      {canChange && (
        <Button size="sm" className="mt-2" leadingIcon={<Icon name="Eye" size="sm" />} aria-label={`Look at the session of ${session.title ?? session.id}`} onClick={() => openSession(session)}>Look at the session</Button>
      )}
      <details className="group mt-2">
        <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-sm text-xs text-(--color-fg-muted) hover:text-(--color-fg)">
          <Icon name="ChevronRight" size="sm" className="transition-transform group-open:rotate-90 motion-reduce:transition-none" />
          Session {session.id}, {session.live ? 'running' : session.state}
          {session.last_active && `, last active ${formatRelative(session.last_active)}`}
          {session.attached && ', open in a terminal'}
        </summary>
        <div data-tour="gas-city-session" data-tour-item={session.id} className="mt-2 space-y-3">
          <Operations id={session.id} options={['rename_session', 'pin', 'unpin', 'permission_mode']} />
          <CopyCommand label="Read the last lines of its terminal" command={gcCommand(city.path, 'session', 'peek', session.id)} />
          <SessionTerminal session={session} />
        </div>
      </details>
    </>
  )
}

import { Inspect } from '../operations/Operations'
import type { AttentionItem, AttentionKind, CityOverview, CityState, OrderRow, WorkingItem } from '../../../bindings'
import { cn } from '../../../lib/cn'
import { formatRelative } from '../../../lib/format/date'
import { Card } from '../../ui/Card'
import { Icon, type IconName } from '../../ui/Icon'
import { BeadButton } from '../shared/BeadButton'
import { CitySection } from '../shared/CitySection'
import { CitySkyline } from '../shared/CitySkyline'
import { CopyCommand } from '../shared/CopyCommand'
import { gcCommand } from '../shared/commands'
import { Nothing, Panel } from '../shared/Panel'
import { Term } from '../shared/Term'
import { TONE_TEXT, shownState, stuckBeads, type Tone } from '../shared/tone'
import { useCity } from '../shared/cityContext'
import { didFail } from '../orders/orderText'
import { useAgents, useOrderResults, useOverview } from '../useGasCity'
import { CityMap } from './CityMap'
import { districts, skyline, uptimeText, type District } from './cityMapModel'
import { RunsPanel } from './RunsPanel'
import { UsagePanel } from './UsagePanel'
import { PlainButton } from '../shared/PlainButton'
import { WorkerCauses } from '../shared/WorkerCauses'

export function OverviewTab() {
  const { city } = useCity()
  const overview = useOverview()
  const agents = useAgents()
  const orders = useOrderResults()
  const failedOrders = (orders.data?.orders ?? []).filter(didFail).map(orderProblem)
  const places = districts(agents.data?.agents ?? [], city.rigs)
  const live = city.state === 'running'

  return (
    <CitySection query={overview} needs="city" what="the overview">
      {data => {
        const known = !data.info.needs_details
        const stuck = stuckBeads(data.stuck)
        return <>
          <Summary data={data} places={places} stuck={stuck} listed={agents.data?.total ?? 0} />
          <div className={cn('grid gap-4', known && '@lg:grid-cols-2')}>
            {known && (
              <Attention tour="gas-city-needs-you" title="Needs you" icon="Hand" items={data.needs_you} total={data.needs_you_total} nothing={live ? data.info.partial ? NOT_ALL_READ : 'Nothing is waiting for you.' : data.unread_mail === 0 ? 'No unread mail for you.' : 'Not known.'} />
            )}
            {(known || data.stuck_total > 0) && (
              <Attention tour="gas-city-stuck" title="Stuck or failing" icon="TriangleAlert" items={[...data.stuck, ...failedOrders]} total={data.stuck_total + failedOrders.length} nothing={nothingStuck(city.state, data.info.partial, orders.isLoading)} />
            )}
          </div>
          {live && <Inspect report="waits" />}
          <CityMap places={places} stuck={stuck} loading={agents.isPending} known={live || !agents.data?.info.needs_details} />
          <Others items={data.working} />
          {live && (
            <div className="grid gap-4 @lg:grid-cols-2">
              <RunsPanel />
              <UsagePanel />
            </div>
          )}
        </>
      }}
    </CitySection>
  )
}

function Summary({ data, places, stuck, listed }: { data: CityOverview; places: District[]; stuck: ReadonlySet<string>; listed: number }) {
  const { openTab } = useCity()
  const { agents, work } = data
  const unknown = 'Unknown'
  // The city's own count leaves out agents that start on demand.
  const total = Math.max(agents?.total ?? 0, listed)
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 px-5 pt-4">
        <div className="min-w-0 pb-4">
          <p className="text-lg font-semibold text-(--color-fg)">{headline(data, places, stuck)}</p>
          <p className="mt-1 text-sm text-(--color-fg-muted)">
            {data.uptime_seconds !== null && `Up for ${uptimeText(data.uptime_seconds)}. `}
            {data.suspended && 'The city is paused: agents take no new work. '}
            {agents && agents.running > 0 && 'A blue window is an agent at work, one with a mark is paused or in trouble.'}
          </p>
        </div>
        <CitySkyline buildings={skyline(places, stuck)} label={skylineLabel(places, stuck)} />
      </div>
      {!data.info.needs_details && <div className="grid grid-cols-2 border-t border-(--color-border) @md:grid-cols-4">
        <Stat icon="Bot" label="Agents running" value={agents ? `${agents.running}` : unknown} detail={agents ? `of ${total}, with built-in helpers` : undefined} onClick={() => openTab('agents')} />
        <Stat icon="CircleDot" label="Beads in progress" value={work ? `${work.in_progress}` : unknown} detail={work ? `${work.ready} ready to start` : undefined} />
        <Stat icon="Mail" label="Unread mail for you" value={data.unread_mail === null ? unknown : `${data.unread_mail}`} onClick={() => openTab('mail')} />
        <Stat icon="FolderGit2" label="Rigs" value={`${data.rig_count}`} detail="projects in this city" onClick={() => openTab('rigs')} />
      </div>}
    </Card>
  )
}

const NOT_ALL_READ = 'Nothing found, but not everything could be read.'

/** Claims, runs and orders are only read from a city that runs on this computer. */
function nothingStuck(state: CityState, partial: boolean, checkingOrders: boolean): string {
  if (state === 'remote') return 'No rig is missing. The rest cannot be checked from this computer.'
  if (state !== 'running') return 'No rig is missing. The rest is only checked while the city runs.'
  if (partial) return NOT_ALL_READ
  return checkingOrders ? 'Nothing so far. Still checking the orders.' : 'Nothing looks stuck.'
}

function headline({ info, agents, needs_you_total, working, stuck: problems }: CityOverview, places: District[], stuck: ReadonlySet<string>): string {
  if (info.state !== 'running') {
    const own = places.reduce((sum, place) => sum + place.agents.length, 0)
    if (own === 0) return 'No agents set up yet'
    const setUp = `${own} ${own === 1 ? 'agent' : 'agents'} set up`
    if (agents && agents.running > 0) return `${setUp}, ${agents.running} running with the built-in helpers`
    return agents || info.state === 'stopped' || info.state === 'supervisor_off' ? `${setUp}, none running` : setUp
  }
  if (agents?.running === 0) return `${info.city_name} is running, but no agent is`
  const running = working.filter(item => item.live)
  const heldBeads = running.filter(item => stuck.has(item.bead.id)).length
  const busy = running.length - heldBeads
  // These have not claimed their bead, so they are not among those that work.
  const held = heldBeads + problems.filter(({ worker }) => worker && worker.problem !== 'unfinished').length
  const work = busy > 0 ? `${busy} ${busy === 1 ? 'agent is' : 'agents are'} working on a bead${held > 0 ? `, ${held} ${held === 1 ? 'is' : 'are'} stuck` : ''}`
    : held > 0 ? `${held} ${held === 1 ? 'agent is' : 'agents are'} stuck`
    : info.partial ? `${info.city_name} is running`
    : 'no agent has a bead right now'
  if (needs_you_total > 0) return `${needs_you_total === 1 ? 'One thing needs' : `${needs_you_total} things need`} you, ${work}`
  return info.partial || held > 0 ? work : `All quiet: ${work}`
}

function skylineLabel(places: District[], stuck: ReadonlySet<string>): string {
  const rigs = places.map(place => {
    const count = (state: string) => place.agents.filter(agent => shownState(agent, stuck) === state).length
    const [busy, held] = [count('working'), count('stuck')]
    return `${place.rig ?? 'HQ'}: ${place.agents.length} agents, ${busy} working${held > 0 ? `, ${held} stuck` : ''}`
  })
  return `Drawing of the city. ${rigs.join('. ')}`
}

function Stat({ icon, label, value, detail, onClick }: { icon: IconName; label: string; value: string; detail?: string; onClick?: () => void }) {
  const content = (
    <>
      <span className="flex items-center gap-1.5 text-xs text-(--color-fg-muted)"><Icon name={icon} size="sm" />{label}</span>
      <span className={cn('mt-1 tabular-nums', value === 'Unknown' ? 'text-sm leading-8 text-(--color-fg-muted)' : 'text-2xl font-semibold text-(--color-fg)')}>{value}</span>
      {detail && <span className="text-xs text-(--color-fg-muted)">{detail}</span>}
    </>
  )
  const shape = 'flex h-full w-full flex-col items-start px-5 py-3'
  return (
    <div className="border-(--color-border) @max-md:[&:nth-child(n+3)]:border-t @md:[&+&]:border-l @max-md:even:border-l">
      {onClick
        ? <PlainButton onClick={onClick} className={cn(shape, 'rounded-none -outline-offset-2 hover:bg-(--color-surface-hi)')}>{content}</PlainButton>
        : <div className={shape}>{content}</div>}
    </div>
  )
}

function orderProblem(order: OrderRow): AttentionItem {
  return {
    kind: 'order',
    title: `Order ${order.name} did not succeed`,
    detail: `Last result: ${order.last_outcome?.replace(/[-_]/g, ' ')}`,
    bead: null,
    at: order.last_run,
    target: order.name,
    worker: null,
  }
}

const KINDS: Record<AttentionKind, { icon: IconName; tone: Tone }> = {
  mail: { icon: 'Mail', tone: 'info' },
  question: { icon: 'MessageCircleQuestion', tone: 'warning' },
  claim: { icon: 'Unplug', tone: 'warning' },
  order: { icon: 'CalendarX', tone: 'danger' },
  run: { icon: 'CircleX', tone: 'danger' },
  agent: { icon: 'Bot', tone: 'danger' },
  rig: { icon: 'FolderX', tone: 'warning' },
  health: { icon: 'HeartPulse', tone: 'warning' },
  worker: { icon: 'Unplug', tone: 'warning' },
}

function Attention({ tour, title, icon, items, total, nothing }: {
  tour: string
  title: string
  icon: IconName
  items: AttentionItem[]
  total: number
  nothing: string
}) {
  return (
    <Panel tour={tour} title={title} icon={icon} aside={total > 0 ? total : undefined}>
      {items.length === 0
        ? <Nothing>{nothing}</Nothing>
        : (
          <ul className="max-h-80 divide-y divide-(--color-border) overflow-y-auto">
            {items.map((item, index) => <AttentionRow key={`${item.kind}-${(item.kind === 'worker' ? item.bead?.id : item.target ?? item.bead?.id) ?? index}`} item={item} />)}
          </ul>
        )}
      {total > items.length && <p className="border-t border-(--color-border) px-4 py-2 text-xs text-(--color-fg-muted)">And {total - items.length} more.</p>}
    </Panel>
  )
}

function AttentionRow({ item }: { item: AttentionItem }) {
  const { city, openTab } = useCity()
  const { icon, tone } = KINDS[item.kind]
  const tab = ({ mail: 'mail', order: 'orders', rig: 'rigs', agent: 'agents' } as Partial<Record<AttentionKind, string>>)[item.kind]
  return (
    <li className="flex gap-3 px-4 py-3">
      <Icon name={icon} className={cn('mt-0.5 shrink-0', TONE_TEXT[tone])} />
      <div className="min-w-0 flex-1 text-sm">
        <div className="flex items-baseline justify-between gap-3">
          {tab
            ? <PlainButton onClick={() => openTab(tab)} className="min-w-0 truncate rounded-sm text-left font-medium hover:text-(--color-accent) hover:underline">{item.title}</PlainButton>
            : <p className="min-w-0 truncate font-medium" title={item.title}>{item.title}</p>}
          {item.at && <time dateTime={item.at} className="shrink-0 text-xs text-(--color-fg-muted)">{formatRelative(item.at)}</time>}
        </div>
        {item.detail && <p className="mt-0.5 break-words text-(--color-fg-muted)">{item.detail}</p>}
        {item.bead && item.kind !== 'mail' && <BeadButton bead={item.bead} className="mt-1" />}
        {item.kind === 'question' && item.target && (
          <CopyCommand className="mt-2" label="Answer in its terminal" command={gcCommand(city.path, 'session', 'attach', item.target)} />
        )}
        {item.worker && (
          <details className="mt-1.5">
            <summary className="cursor-pointer text-xs text-(--color-fg-muted) hover:text-(--color-fg)">Likely causes and what to do</summary>
            <div className="mt-2"><WorkerCauses worker={item.worker} cityPath={city.path} session={item.target} /></div>
          </details>
        )}
      </div>
    </li>
  )
}

/** Work held by people, or by names the city does not know. */
function Others({ items }: { items: WorkingItem[] }) {
  const others = items.filter(item => !item.agent_name)
  if (others.length === 0) return null
  return (
    <Panel title="In progress by others" icon="UserRound" aside={<Term id="claim">Claimed</Term>}>
      <ul className="divide-y divide-(--color-border)">
        {others.map(item => (
          <li key={item.bead.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
            <BeadButton bead={item.bead} />
            <span className="text-(--color-fg-muted)">{item.assignee}, not an agent of this city</span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

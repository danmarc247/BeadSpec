import type { ReactNode } from 'react'
import type { AttentionItem, CityOverview, CityState, OrderRow, WorkingItem } from '../../../bindings'
import { cn } from '../../../lib/cn'
import { Skeleton } from '../../ui/Skeleton'
import { Stack } from '../../ui/Stack'
import { didFail } from '../orders/orderText'
import { BeadButton } from '../shared/BeadButton'
import { CitySection } from '../shared/CitySection'
import { useCity } from '../shared/cityContext'
import { Panel } from '../shared/Panel'
import { PlainButton } from '../shared/PlainButton'
import { Term } from '../shared/Term'
import { stuckBeads } from '../shared/tone'
import { useActivity, useAgents, useOrderResults, useOverview } from '../useGasCity'
import { Attention } from './Attention'
import { CityMap } from './CityMap'
import { districts, uptimeText, type District } from './cityMapModel'
import { finishedLately, lastHours, perHour, type Finished } from './finished'
import { FinishedPanel } from './FinishedPanel'
import { HourBars } from './HourBars'
import { RunsPanel } from './RunsPanel'
import { UsagePanel } from './UsagePanel'

/** Three answers, always in this order: what needs you, what runs now, and what was finished in the last hours. */
export function OverviewTab() {
  const { city } = useCity()
  const live = city.state === 'running'
  const overview = useOverview()
  const agents = useAgents()
  const orders = useOrderResults()
  const activity = useActivity(false, false, live)
  const failedOrders = (orders.data?.orders ?? []).filter(didFail).map(orderProblem)
  const places = districts(agents.data?.agents ?? [], city.rigs)
  const now = activity.dataUpdatedAt
  const isRead = live && activity.data && !(activity.data.info.partial && activity.data.events.length === 0)
  const finished = isRead ? finishedLately(activity.data.events, now) : null

  return (
    <CitySection query={overview} needs="city" what="the overview" skeleton={<OverviewSkeleton />}>
      {data => {
        const known = !data.info.needs_details
        const stuck = stuckBeads(data.stuck)
        return (
          <Stack gap="section">
            <Lead data={data} places={places} stuck={stuck} listed={agents.data?.total ?? 0} finished={finished} readsFinished={activity.isLoading} now={now} />
            <Attention
              needsYou={known ? {
                items: data.needs_you, total: data.needs_you_total,
                nothing: live ? data.info.partial ? NOT_ALL_READ : 'Nothing is waiting for you.' : data.unread_mail === 0 ? 'No unread mail for you.' : 'Not known.',
              } : null}
              stuck={known || data.stuck_total > 0 ? {
                items: [...data.stuck, ...failedOrders], total: data.stuck_total + failedOrders.length,
                nothing: nothingStuck(city.state, data.info.partial, orders.isLoading),
              } : null}
            />
            <CityMap places={places} stuck={stuck} loading={agents.isPending} known={live || !agents.data?.info.needs_details} finished={finished} now={now} />
            <Others items={data.working} />
            {live && (
              <div className="grid gap-(--space-section) @2xl:grid-cols-2 @5xl:grid-cols-[minmax(0,4fr)_minmax(0,3fr)_minmax(0,3fr)]">
                <FinishedPanel finished={finished} loading={activity.isLoading} />
                <RunsPanel />
                <UsagePanel />
              </div>
            )}
          </Stack>
        )
      }}
    </CitySection>
  )
}

function OverviewSkeleton() {
  return (
    <Stack gap="section">
      <Stack><Skeleton className="h-8 w-96 max-w-full" /><Skeleton className="h-20 w-full" /></Stack>
      <Skeleton className="h-6 w-96 max-w-full" />
      <Skeleton className="h-80 w-full" />
    </Stack>
  )
}

function Lead({ data, places, stuck, listed, finished, readsFinished, now }: {
  data: CityOverview; places: District[]; stuck: ReadonlySet<string>; listed: number; finished: Finished | null; readsFinished: boolean; now: number
}) {
  const { openTab } = useCity()
  const { agents, work } = data
  // The city's own count leaves out agents that start on demand.
  const total = Math.max(agents?.total ?? 0, listed)
  const counts = finished && perHour(finished.beads, now, finished.hours)
  return (
    <Stack>
      <Stack gap="tight">
        <p className="text-xl font-semibold text-(--color-fg)">{headline(data, places, stuck)}</p>
        <p className="text-sm text-(--color-fg-muted)">
          {data.uptime_seconds !== null && `Up for ${uptimeText(data.uptime_seconds)}. `}
          {data.suspended && 'The city is paused: agents take no new work.'}
        </p>
      </Stack>
      {!data.info.needs_details && (
        <div className="grid grid-cols-2 gap-(--space-panel) @xl:grid-cols-4">
          <Fact label="Agents running" value={agents?.running} detail={agents ? `of ${total}, with built-in helpers` : undefined} onClick={() => openTab('agents')} />
          <Fact label="Beads in progress" value={work?.in_progress} detail={work ? `${work.ready} ready to start` : undefined} />
          {data.info.state === 'running' && (readsFinished
            ? <div role="status" aria-label="Loading what was finished"><Skeleton className="h-16 w-32" /></div>
            : <Fact label="Beads finished" value={finished?.beads.length} detail={finished ? lastHours(finished.hours) : undefined} onClick={() => openTab('activity')}>
                {counts && <HourBars counts={counts} max={Math.max(1, ...counts)} className="h-8" />}
              </Fact>)}
          <Fact label="Unread mail for you" value={data.unread_mail} onClick={() => openTab('mail')} />
        </div>
      )}
    </Stack>
  )
}

function Fact({ label, value, detail, onClick, children }: { label: string; value: number | null | undefined; detail?: string; onClick?: () => void; children?: ReactNode }) {
  const content = (
    <>
      <span className="text-xs text-(--color-fg-muted)">{label}</span>
      <span className="flex items-end gap-(--space-stack)">
        {value == null
          ? <span className="text-sm leading-9 text-(--color-fg-muted)">Unknown</span>
          : <span className="text-2xl font-semibold tabular-nums">{value}</span>}
        {children}
      </span>
      {detail && <span className="text-xs text-(--color-fg-muted)">{detail}</span>}
    </>
  )
  const shape = 'flex w-full min-w-0 flex-col items-start justify-start whitespace-normal text-left'
  return onClick
    ? <PlainButton onClick={onClick} className={cn(shape, 'hover:text-(--color-accent-text)')}>{content}</PlainButton>
    : <div className={shape}>{content}</div>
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

/** Work held by people, or by names the city does not know. */
function Others({ items }: { items: WorkingItem[] }) {
  const others = items.filter(item => !item.agent_name)
  if (others.length === 0) return null
  return (
    <Panel title="In progress by others" icon="UserRound" aside={<Term id="claim">Claimed</Term>}>
      <ul className="pb-2">
        {others.map(item => (
          <li key={item.bead.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-(--space-panel) py-2 text-sm">
            <BeadButton bead={item.bead} />
            <span className="text-(--color-fg-muted)">{item.assignee}, not an agent of this city</span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

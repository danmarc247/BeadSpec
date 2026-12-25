import { Inspect } from '../operations/Operations'
import { useState } from 'react'
import type { CityOrders, OrderRow } from '../../../bindings'
import { useViewFilters } from '../../../hooks/useViewFilters'
import type { ViewFilters } from '../../../lib/view-filters'
import { formatAbsolute, formatRelative } from '../../../lib/format/date'
import { CommandAction } from '../../cli/CommandAction'
import { NoMatches } from '../../filters/NoMatches'
import { ViewFilterBar } from '../../filters/ViewFilterBar'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { ActionMenu } from '../control/ActionButtons'
import { orderSwitch } from '../control/cityActions'
import { useCityControls } from '../control/controls'
import { CitySection, Truncated } from '../shared/CitySection'
import { CopyCommand } from '../shared/CopyCommand'
import { gcCommand } from '../shared/commands'
import { Fold, Nothing, Panel } from '../shared/Panel'
import { Pill } from '../shared/StatePill'
import { Term } from '../shared/Term'
import { useCity, useCityPlace } from '../shared/cityContext'
import { useOrders } from '../useGasCity'
import { didFail, whenText } from './orderText'
import { RunOrder } from './RunOrder'
import { nextRun } from './schedule'
import { Timetable, useNow } from './Timetable'

const OUTCOME_LABELS: Record<string, string> = {
  worked: 'Worked',
  failed: 'Failed',
  never: 'Never ran',
  off: 'Off',
}

const orderFilters: ViewFilters<OrderRow> = {
  noun: ['order', 'orders'],
  text: order => [order.name, order.description ?? '', order.formula ?? '', order.rig ?? 'City', whenText(order)],
  filters: [
    {
      id: 'enabled',
      label: 'State',
      kind: 'yes-no',
      yes: 'On',
      no: 'Off',
      value: order => order.enabled,
    },
    {
      id: 'outcome',
      label: 'Last run',
      kind: 'choice',
      value: order => (!order.enabled ? 'off' : didFail(order) ? 'failed' : order.last_run ? 'worked' : 'never'),
      optionLabel: value => OUTCOME_LABELS[value] ?? value,
    },
    {
      id: 'rig',
      label: 'Place',
      kind: 'choice',
      value: order => order.rig ?? 'City',
    },
  ],
}

export function OrdersTab() {
  const { query, loadingResults } = useOrders()
  return (
    <CitySection query={query} what="orders">
      {data => <OrderList data={data} loadingResults={loadingResults} />}
    </CitySection>
  )
}

function OrderList({ data, loadingResults }: { data: CityOrders; loadingResults: boolean }) {
  const view = useViewFilters('gas-city-orders', orderFilters, data.orders)
  const found = view.rows
  const own = found.filter(order => !order.from_pack)
  const builtIn = found.filter(order => order.from_pack)
  const failing = builtIn.filter(didFail).length
  const { canChange } = useCityControls()
  return (
    <>
      <p className="text-sm text-(--color-fg-muted)">
        An <Term id="order">order</Term> starts work automatically: a script, or a <Term id="formula">formula</Term> for an agent.
        {' '}The condition of an order can be a script too, also in an installed pack. While the city runs, this view and Overview run those scripts with your rights to see what is due. For a city that is off, none of them run.
      </p>
      <ViewFilterBar view={view} className="rounded-md border border-(--color-border) bg-(--color-surface) px-3 py-2" />
      {loadingResults && <p role="status" className="text-xs text-(--color-fg-muted)">Asking Gas City for the last results. This can take some seconds.</p>}
      <Truncated shown={data.orders.length} total={data.total} what="orders" />
      <Timetable orders={own} />
      <Panel title="Your orders" icon="CalendarClock">
        {own.length === 0
          ? view.isFiltered && builtIn.length === 0
            ? <NoMatches view={view} />
            : <Nothing icon="CalendarClock">{view.isFiltered ? 'None of your orders matches these filters.' : 'You have no orders yet. Put them in the orders folder of the city.'}</Nothing>
          : <OrderRows orders={own} />}
      </Panel>
      {builtIn.length > 0 && (
        <Fold open={view.isFiltered} summary={(
          <span>
            {builtIn.length} orders from packs, mostly housekeeping
            {failing > 0 && <span className="text-(--color-danger-fg)">, {failing} did not succeed last time</span>}
          </span>
        )}>
          <OrderRows orders={builtIn} />
        </Fold>
      )}
      {canChange && <CleanUp />}
    </>
  )
}

/** Each step first shows what it would remove. */
function CleanUp() {
  const place = useCityPlace()
  const preview = { flags: { 'dry-run': 'true' } }
  return (
    <Fold summary="Clean up old records">
      <div className="flex flex-wrap gap-2 p-4">
        <CommandAction
          program="gc" command="order sweep-tracking" place={place} preset={preview}
          next={[{ label: 'Close records…', preset: { flags: { 'dry-run': '', confirm: 'true' } }, intro: <p>The records of order runs that did not end properly are closed.</p> }]}
        >
          Old order records…
        </CommandAction>
        <CommandAction
          program="gc" command="order sweep-nudge-mail" place={place} preset={preview}
          next={[{ label: 'Close reminders and mail…', preset: { flags: { 'dry-run': '' } }, intro: <p>Delivered reminders and mail that was read are closed when they are older than the city keeps them.</p> }]}
        >
          Old reminders and mail…
        </CommandAction>
      </div>
    </Fold>
  )
}

function OrderRows({ orders }: { orders: OrderRow[] }) {
  const now = useNow()
  return <ul className="divide-y divide-(--color-border)">{orders.map(order => <Order key={order.name} order={order} next={nextRun(order, now)} />)}</ul>
}

function Order({ order, next }: { order: OrderRow; next: number | null }) {
  const { city } = useCity()
  const { canChange } = useCityControls()
  const [isRunning, setRunning] = useState(false)
  const does = order.formula ? `Starts formula ${order.formula}` : 'Runs a script'
  return (
    <li className="px-4 py-3 text-sm">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate font-medium">{order.name}{order.rig && <span className="font-normal text-(--color-fg-muted)"> in {order.rig}</span>}</p>
          <p className="mt-0.5 text-(--color-fg-muted)">{order.description ?? does}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <LastRun order={order} />
          {canChange && <ActionMenu label={`Actions for ${order.name}`} actions={[orderSwitch(order)]} />}
        </div>
      </div>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-(--color-fg-muted)">
        <span className="flex items-center gap-1.5"><Icon name="Clock" size="sm" className="h-3 w-3" />{whenText(order)}</span>
        {order.description && <span>{does}</span>}
        {order.due ? <span className="text-(--color-info)">Due now</span> : next !== null && <span>Next run {formatAbsolute(new Date(next).toISOString(), { includeTime: true })}</span>}
      </p>
      {canChange && order.enabled && (
        <Button size="sm" className="mt-2" leadingIcon={<Icon name="Play" size="sm" />} aria-label={`Run now… ${order.name}`} onClick={() => setRunning(true)}>Run now…</Button>
      )}
      <Inspect report="history" subject={order.name} />
      {isRunning && <RunOrder order={order} onClose={() => setRunning(false)} />}
      {didFail(order) && <CopyCommand className="mt-2 max-w-xl" label="See its last runs" command={gcCommand(city.path, 'order', 'history', order.name)} />}
    </li>
  )
}

function LastRun({ order }: { order: OrderRow }) {
  const at = order.last_run ? ` ${formatRelative(order.last_run)}` : ''
  if (!order.enabled) return <Pill tone="neutral">Off</Pill>
  if (didFail(order)) return <Pill tone="danger">{order.last_outcome === 'failed' ? 'Failed' : order.last_outcome?.replace(/[-_]/g, ' ')}{at}</Pill>
  // The API reports success for an order that never ran, so the date decides.
  if (order.last_run) return <Pill tone="success">Worked{at}</Pill>
  return <Pill tone="neutral">{order.due === null ? 'Last run not known' : 'Has not run yet'}</Pill>
}

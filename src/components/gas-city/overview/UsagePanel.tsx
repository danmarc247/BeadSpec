import { useState } from 'react'
import type { UsageWindow } from '../../../bindings'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { useCityControls } from '../control/controls'
import { Nothing, Panel } from '../shared/Panel'
import { PlainButton } from '../shared/PlainButton'
import { useAgents, useUsage } from '../useGasCity'
import { BudgetGuardrail } from './BudgetGuardrail'
import { uptimeText } from './cityMapModel'
import { estimateSessionUsage, sessionUsageText } from './sessionUsage'
import { compact, costText } from './usageText'

const SHOWN_SESSIONS = 4

export function UsagePanel() {
  const { data, isError, isPending } = useUsage()
  const agents = useAgents()
  const { canChange, openSession } = useCityControls()
  const [showsAll, setShowsAll] = useState(false)
  const sessions = data?.available && data.today
    ? estimateSessionUsage(data.today, agents.data?.agents ?? [], agents.data?.other_sessions ?? [])
    : []
  const shown = showsAll ? sessions : sessions.slice(0, SHOWN_SESSIONS)

  return (
    <Panel tour="gas-city-usage" title="Usage" icon="Gauge" aside="Estimated by Gas City">
      {isPending ? <Nothing icon="Loader">Loading usage</Nothing>
        : isError || !data.available || !data.today ? <Nothing icon="CircleHelp">Gas City has no usage numbers yet.</Nothing>
        : (
          <>
            <table className="mb-(--space-stack) w-full text-sm">
              <thead className="text-xs text-(--color-fg-muted)">
                <tr>
                  <th scope="col"><span className="sr-only">Measure</span></th>
                  <th scope="col" className="pl-2 pr-(--space-panel) text-right whitespace-nowrap font-normal">Today</th>
                  {data.last_24h && <th scope="col" className="pl-2 pr-(--space-panel) text-right whitespace-nowrap font-normal">Last 24 hours</th>}
                </tr>
              </thead>
              <tbody>
                {ROWS.map(([label, value]) => (
                  <tr key={label}>
                    <th scope="row" className="py-1 pl-(--space-panel) text-left font-normal text-(--color-fg-muted)">{label}</th>
                    <td className="py-1 pl-2 pr-(--space-panel) text-right tabular-nums">{value(data.today!)}</td>
                    {data.last_24h && <td className="py-1 pl-2 pr-(--space-panel) text-right tabular-nums">{value(data.last_24h)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
            <BudgetGuardrail todayCostUsd={data.today.cost_usd} />
            {sessions.length > 0 && (
              <section aria-label="Usage by session (estimated)" className="border-t border-(--color-border) px-(--space-panel) pt-(--space-stack) pb-(--space-panel)">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                  <h4 className="text-xs font-semibold text-(--color-fg)">By session (estimated)</h4>
                  <span className="text-xs text-(--color-fg-muted) tabular-nums">{sessions.length} live</span>
                </div>
                <p className="mt-1 text-xs text-(--color-fg-muted)">
                  Estimated from today’s city total across live sessions. Gas City does not report per-session totals.
                </p>
                <ul className="mt-2 flex flex-col gap-2">
                  {shown.map(row => {
                    const { primary, secondary } = sessionUsageText(row, data.today!)
                    return (
                      <li key={row.session.id} className="min-w-0 text-xs">
                        <div className="flex items-baseline justify-between gap-2">
                          <div className="flex min-w-0 items-baseline gap-2">
                            {canChange
                              ? (
                                <PlainButton
                                  onClick={() => openSession(row.session)}
                                  title={`Open session ${row.name}`}
                                  className="min-h-(--target-min) min-w-0 shrink font-medium text-(--color-fg) underline-offset-2 hover:text-(--color-accent-text) hover:underline"
                                >
                                  <span className="truncate">{row.name}</span>
                                </PlainButton>
                              )
                              : <span className="min-w-0 truncate font-medium text-(--color-fg)" title={row.name}>{row.name}</span>}
                            <span className="shrink-0 text-(--color-fg-muted)">{row.working ? 'Working' : 'Idle'}</span>
                          </div>
                          <span className="shrink-0 font-medium text-(--color-fg) tabular-nums">{primary}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <div aria-hidden="true" className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-(--color-chart-rest)">
                            <div className="h-full rounded-full bg-(--color-chart-active)" style={{ width: `${Math.max(4, row.percent)}%` }} />
                          </div>
                          <span className="shrink-0 text-(--color-fg-muted) tabular-nums">{secondary}</span>
                        </div>
                      </li>
                    )
                  })}
                </ul>
                {shown.length < sessions.length && (
                  <div className="mt-2">
                    <Button variant="ghost" size="xs" leadingIcon={<Icon name="ChevronDown" size="sm" />} onClick={() => setShowsAll(true)}>
                      Show {sessions.length - shown.length} more
                    </Button>
                  </div>
                )}
              </section>
            )}
          </>
        )}
    </Panel>
  )
}

const ROWS: [string, (usage: UsageWindow) => string][] = [
  ['Cost', costText],
  ['Tokens in and out', usage => `${compact(usage.input_tokens)}\u00a0/\u00a0${compact(usage.output_tokens)}`],
  ['Calls to a model', usage => compact(usage.model_calls)],
  ['Agent time', usage => usage.compute_seconds === null ? '?' : uptimeText(usage.compute_seconds)],
]

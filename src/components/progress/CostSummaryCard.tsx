import { memo, useMemo } from 'react'
import type { ProgressPiece } from '../../bindings'
import { compact, money } from '../gas-city/overview/usageText'
import {
  formatCostShort,
  formatTokensShort,
  formatWorkCostDetail,
  hasWorkCostData,
  totalTokens,
  type AggregatedWorkCosts,
  type WorkCost,
} from '../../lib/workCosts'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

interface CostSummaryCardProps {
  costs: AggregatedWorkCosts
  pieces: readonly ProgressPiece[]
  taskTitles: ReadonlyMap<string, string>
  gasCityEnabled: boolean
  onOpenTask: (id: string) => void
  onOpenChange: (slug: string) => void
  onOpenGasCity: () => void
}

interface TopCostRow {
  key: string
  label: string
  sublabel: string
  cost: WorkCost
  onClick: () => void
}

export const CostSummaryCard = memo(function CostSummaryCard({
  costs,
  pieces,
  taskTitles,
  gasCityEnabled,
  onOpenTask,
  onOpenChange,
  onOpenGasCity,
}: CostSummaryCardProps) {
  const topRows = useMemo<TopCostRow[]>(() => {
    const rows: TopCostRow[] = []
    const pieceBySlug = new Map<string, ProgressPiece>()
    for (const piece of pieces) {
      if (piece.slug) pieceBySlug.set(piece.slug, piece)
    }
    for (const [slug, cost] of costs.byChange) {
      if (!hasWorkCostData(cost)) continue
      const piece = pieceBySlug.get(slug)
      rows.push({
        key: `change:${slug}`,
        label: piece?.title ?? slug,
        sublabel: 'Plan',
        cost,
        onClick: () => onOpenChange(slug),
      })
    }
    for (const [issueId, cost] of costs.byIssue) {
      if (!hasWorkCostData(cost)) continue
      rows.push({
        key: `issue:${issueId}`,
        label: taskTitles.get(issueId) ?? issueId,
        sublabel: issueId,
        cost,
        onClick: () => onOpenTask(issueId),
      })
    }
    rows.sort((a, b) => (b.cost.costUsd - a.cost.costUsd) || (totalTokens(b.cost) - totalTokens(a.cost)))
    return rows.slice(0, 4)
  }, [costs.byChange, costs.byIssue, onOpenChange, onOpenTask, pieces, taskTitles])

  if (!costs.hasAny) return null

  const recordedTokens = totalTokens(costs.total)
  const todayTokens = costs.today ? (costs.today.input_tokens ?? 0) + (costs.today.output_tokens ?? 0) : 0
  const maxRowValue = Math.max(
    ...topRows.map(row => row.cost.costUsd > 0 ? row.cost.costUsd : totalTokens(row.cost)),
    1,
  )

  return (
    <section
      data-tour="progress-costs"
      aria-labelledby="progress-costs-heading"
      className="rounded-lg border border-transparent bg-(--color-surface) p-5 shadow-(--shadow-panel) progress-print-avoid-break"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Icon name="Gauge" size="sm" className="text-(--color-fg-muted)" />
          <h2 id="progress-costs-heading" className="text-sm font-semibold text-(--color-fg)">
            Cost and tokens
          </h2>
        </div>
        {gasCityEnabled && (
          <Button variant="link" size="xs" onClick={onOpenGasCity} className="text-xs progress-print-hide">
            Open Gas City
          </Button>
        )}
      </div>

      <div className="mt-3 grid gap-3 @compact:grid-cols-2 @regular:grid-cols-3">
        <div className="rounded-md bg-(--color-surface-hi)/60 px-3.5 py-2.5">
          <p className="text-2xs font-medium text-(--color-fg-subtle)">Attributed work</p>
          <p className="mt-0.5 text-lg font-semibold text-(--color-fg) tabular-nums">
            {hasWorkCostData(costs.total) ? formatCostShort(costs.total.costUsd) : '—'}
          </p>
          <p className="text-xs text-(--color-fg-muted) tabular-nums">
            {recordedTokens > 0
              ? `${compact(costs.total.inputTokens)} in / ${compact(costs.total.outputTokens)} out`
              : 'No per-item tokens yet'}
          </p>
        </div>

        <div className="rounded-md bg-(--color-surface-hi)/60 px-3.5 py-2.5">
          <p className="text-2xs font-medium text-(--color-fg-subtle)">Tokens &amp; calls</p>
          <p className="mt-0.5 text-lg font-semibold text-(--color-fg) tabular-nums">
            {recordedTokens > 0 ? formatTokensShort(recordedTokens) : '—'}
          </p>
          <p className="text-xs text-(--color-fg-muted) tabular-nums">
            {[
              costs.total.cacheTokens > 0 ? `${compact(costs.total.cacheTokens)} cache` : null,
              costs.total.modelCalls > 0 ? `${compact(costs.total.modelCalls)} ${costs.total.modelCalls === 1 ? 'call' : 'calls'}` : null,
            ].filter(Boolean).join(' · ') || 'Tracked runs & agent sessions'}
          </p>
        </div>

        {costs.today && (
          <div className="rounded-md bg-(--color-surface-hi)/60 px-3.5 py-2.5">
            <p className="text-2xs font-medium text-(--color-fg-subtle)">Today, whole city</p>
            <p className="mt-0.5 text-lg font-semibold text-(--color-fg) tabular-nums">
              {money(costs.today.cost_usd)}
            </p>
            <p className="text-xs text-(--color-fg-muted) tabular-nums">
              {todayTokens > 0
                ? `${formatTokensShort(todayTokens)} · ${compact(costs.today.model_calls)} calls`
                : `${compact(costs.today.model_calls)} calls`}
            </p>
          </div>
        )}
      </div>

      {topRows.length > 0 && (
        <div className="mt-4 border-t border-(--color-border) pt-3">
          <p className="mb-2 text-xs font-medium text-(--color-fg-muted)">By work item &amp; plan</p>
          <ul className="divide-y divide-(--color-border)">
            {topRows.map(row => {
              const value = row.cost.costUsd > 0 ? row.cost.costUsd : totalTokens(row.cost)
              const pct = Math.max(6, Math.round((value / maxRowValue) * 100))
              return (
                <li key={row.key} className="py-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={row.onClick}
                    title={formatWorkCostDetail(row.cost)}
                    className="group flex h-auto w-full items-center justify-between gap-3 border-0 px-0 py-0.5 text-left font-normal hover:bg-transparent active:bg-transparent"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className="truncate text-xs font-medium text-(--color-fg) group-hover:underline">
                          {row.label}
                        </span>
                        <span className="shrink-0 font-mono text-2xs text-(--color-fg-subtle)">
                          {row.sublabel}
                        </span>
                      </span>
                      <span aria-hidden className="mt-1 block h-1 w-full overflow-hidden rounded-full bg-(--color-surface-hi)">
                        <span className="block h-full rounded-full bg-(--color-accent)/70" style={{ width: `${pct}%` }} />
                      </span>
                    </span>
                    <span className="shrink-0 text-right font-mono text-xs text-(--color-fg-muted) tabular-nums">
                      <span className="font-medium text-(--color-fg)">{formatCostShort(row.cost.costUsd)}</span>
                      {totalTokens(row.cost) > 0 && (
                        <span className="ml-1.5 text-(--color-fg-subtle)">{formatTokensShort(totalTokens(row.cost))}</span>
                      )}
                    </span>
                  </Button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
})

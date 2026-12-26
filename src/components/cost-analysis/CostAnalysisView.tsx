import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSetAppState } from '../../contexts/HashStateContext'
import { useSettings } from '../../contexts/SettingsContext'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useActiveProject } from '../../hooks/useProject'
import { useProjectIntegrations } from '../../hooks/useProjectIntegrations'
import { useTasksValue } from '../../hooks/useTasks'
import { useWorkCosts } from '../../hooks/useWorkCosts'
import { listChangeSummaries } from '../../ipc'
import type { ChangeSummary } from '../../bindings'
import { isWebCompanionBrowser } from '../../lib/ipcTransport'
import { cn } from '../../lib/cn'
import { analyzeWorkCosts, type CostBreakdownRow, type IssueCostFinding, type SpecCostFinding } from '../../lib/costAnalysis'
import { formatCostShort, formatTokensShort, formatWorkCostDetail, totalTokens } from '../../lib/workCosts'
import { compact, money } from '../gas-city/overview/usageText'
import { PanelHeader } from '../shared/PanelHeader'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { Icon } from '../ui/Icon'

type Lens = 'overview' | 'abandoned' | 'quick-wins' | 'stuck'

const LENSES: ReadonlyArray<{ id: Lens; label: string; question: string }> = [
  { id: 'overview', label: 'Overview', question: 'All spend, token efficiency, and key findings' },
  { id: 'abandoned', label: 'Pricey & stalled specs', question: 'Which specs were pricey and abandoned, paused, or stalled?' },
  { id: 'quick-wins', label: 'Token-efficient quick wins', question: 'Which finished items delivered value with the fewest tokens?' },
  { id: 'stuck', label: 'Stuck & open burn', question: 'Where is budget tied up on open or blocked work?' },
]

/** Rows of a list before the user asks for the others. */
const FIRST_ROWS = 50

const NO_CHANGES: ChangeSummary[] = []

const SPEC_BADGE: Record<SpecCostFinding['status'], { label: string; variant: 'danger' | 'warning' | 'success' | 'info' | 'muted' }> = {
  abandoned: { label: 'Abandoned', variant: 'danger' },
  paused: { label: 'Paused / blocked', variant: 'warning' },
  stalled: { label: 'Stalled', variant: 'warning' },
  active: { label: 'In progress', variant: 'info' },
  complete: { label: 'Complete', variant: 'success' },
}

export function CostAnalysisView() {
  const project = useActiveProject()
  const setState = useSetAppState()
  const { settings, updateSettings } = useSettings()
  const { openTask } = useOpenTask()
  const { gascity: gasCityEnabled, openspec: openSpecEnabled } = useProjectIntegrations(project)
  const browser = isWebCompanionBrowser()
  const [lens, setLens] = useState<Lens>('overview')

  const allTasks = useTasksValue(tasks => tasks)
  const costs = useWorkCosts(project, allTasks)

  const changesQuery = useQuery({
    queryKey: ['openspec-change-summaries', project],
    queryFn: () => listChangeSummaries(project!),
    enabled: !!project && openSpecEnabled,
    staleTime: 30_000,
    retry: false,
  })
  const changes = changesQuery.data?.changes ?? NO_CHANGES

  const report = useMemo(
    () => analyzeWorkCosts(costs, allTasks, changes),
    [costs, allTasks, changes],
  )

  const openChange = (folder: string) => setState({ view: 'changes', openspec: { change: folder } })

  if (!project) {
    return (
      <div className="flex h-full flex-col overflow-hidden">
        <PanelHeader title="Cost analysis" description="Spend, token efficiency, abandoned specs, and quick wins" help="beadspec.costs" />
        <EmptyState
          icon={<Icon name="FolderOpen" size="lg" />}
          title="No project open"
          description="Open a project to analyze cost and token usage."
        />
      </div>
    )
  }

  const totalTok = totalTokens(costs.total)
  const activeLens = LENSES.find(entry => entry.id === lens) ?? LENSES[0]

  return (
    <div className="@container flex h-full flex-col overflow-hidden bg-(--color-bg)" data-tour="cost-analysis-main">
      <PanelHeader
        title="Cost analysis"
        description={browser ? 'Saved BeadSpec+ agent runs for this project' : 'Analyze spend and token efficiency across specs and issues'}
        help="beadspec.costs"
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            {!browser && <Button
              variant={settings.localAgentCosts ? 'primary' : 'secondary'}
              size="xs"
              aria-pressed={settings.localAgentCosts}
              title="Opt-in: read token and model counters locally from ~/.claude, ~/.codex, and OpenCode. Never reads or stores prompt text."
              onClick={() => updateSettings({ localAgentCosts: !settings.localAgentCosts })}
            >
              {settings.localAgentCosts ? 'Local logs: On' : 'Local logs: Off'}
            </Button>}
            <Button variant="secondary" size="xs" onClick={() => setState({ view: 'progress' })}>Progress</Button>
            {!browser && gasCityEnabled && (
              <Button variant="secondary" size="xs" onClick={() => setState({ view: 'gascity' })}>Gas City</Button>
            )}
          </div>
        )}
      />

      {!costs.hasAny ? (
        <div className="flex-1 overflow-y-auto p-6">
          <EmptyState
            icon={<Icon name="BarChart3" size="lg" />}
            title="No cost or token usage recorded yet"
            description={browser ? 'Saved BeadSpec+ runs on the host supply token counts and estimated costs. Browser views do not scan personal agent logs.' : 'Cost analysis combines Gas City run costs (gc costs) and optional local coding-agent token logs (~/.claude, ~/.codex, OpenCode).'}
            action={(
              <div className="flex flex-wrap items-center justify-center gap-2">
                {!browser && !settings.localAgentCosts && (
                  <Button size="sm" onClick={() => updateSettings({ localAgentCosts: true })}>
                    Enable local agent logs
                  </Button>
                )}
                {!browser && gasCityEnabled && (
                  <Button size="sm" variant={settings.localAgentCosts ? 'primary' : 'secondary'} onClick={() => setState({ view: 'gascity' })}>
                    Open Gas City
                  </Button>
                )}
              </div>
            )}
          />
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-5 py-5">
          <div className="mx-auto flex max-w-5xl flex-col gap-5">
            {/* Top KPI strip */}
            <div className="grid gap-3 @compact:grid-cols-2 @regular:grid-cols-4">
              <KpiTile
                label="Attributed spend"
                value={formatCostShort(costs.total.costUsd)}
                sub={costs.today ? `Today, whole city: ${money(costs.today.cost_usd)}` : `${costs.byIssue.size} issues · ${costs.byChange.size} plans`}
              />
              <KpiTile
                label="Total tokens"
                value={totalTok > 0 ? formatTokensShort(totalTok) : '—'}
                sub={totalTok > 0 ? `${compact(costs.total.inputTokens)} in / ${compact(costs.total.outputTokens)} out` : 'No token counts yet'}
              />
              <KpiTile
                label="Prompt cache reuse"
                value={report.cacheHitRatio !== null ? `${Math.round(report.cacheHitRatio * 100)}%` : '—'}
                sub={costs.total.cacheTokens > 0 ? `${compact(costs.total.cacheTokens)} cached tokens` : 'No cache hits recorded'}
              />
              <KpiTile
                label="Avg per closed issue"
                value={report.avgCostPerClosedIssue !== null ? formatCostShort(report.avgCostPerClosedIssue) : '—'}
                sub={report.avgTokensPerClosedIssue !== null
                  ? `${formatTokensShort(report.avgTokensPerClosedIssue)} · ${report.closedWithCostCount} closed`
                  : `${report.openWithCostCount} open with spend`}
              />
            </div>

            {/* Analytical question lenses */}
            <div className="flex flex-col gap-2">
              <div role="group" aria-label="Analysis questions" className="flex flex-wrap gap-2">
                {LENSES.map(item => (
                  <Button
                    key={item.id}
                    size="sm"
                    variant={lens === item.id ? 'primary' : 'secondary'}
                    aria-pressed={lens === item.id}
                    onClick={() => setLens(item.id)}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
              <p className="text-xs text-(--color-fg-muted)">{activeLens.question}</p>
            </div>

            {/* Pricey & abandoned / stalled specs */}
            {(lens === 'overview' || lens === 'abandoned') && (
              <SpecSection
                key={`specs ${lens}`}
                title="Pricey & abandoned or stalled specs"
                subtitle="Plans with significant spend that are archived incomplete, blocked/paused, or below 35% completion."
                specs={lens === 'abandoned' ? report.abandonedOrStalledSpecs : report.abandonedOrStalledSpecs.slice(0, 5)}
                emptyText="No abandoned, paused, or stalled specs with recorded spend."
                onOpenChange={openChange}
              />
            )}

            {/* Token-efficient quick wins */}
            {(lens === 'overview' || lens === 'quick-wins') && (
              <IssueSection
                key={`wins ${lens}`}
                title="Token-efficient quick wins"
                subtitle="Closed issues ranked by lowest spend and token usage — examples of tight scope and strong cache reuse."
                items={lens === 'quick-wins' ? report.quickWins : report.quickWins.slice(0, 5)}
                tone="success"
                emptyText="No closed issues with recorded cost or token usage yet."
                onOpenTask={openTask}
              />
            )}

            {/* Stuck & open burn */}
            {(lens === 'overview' || lens === 'stuck') && (
              <IssueSection
                key={`stuck ${lens}`}
                title="Stuck & open burn"
                subtitle="Open, blocked, or paused issues that have already accumulated spend without closing."
                items={lens === 'stuck' ? report.stuckSpend : report.stuckSpend.slice(0, 5)}
                tone="warning"
                emptyText="No open or blocked issues with recorded spend."
                onOpenTask={openTask}
              />
            )}

            {/* Breakdowns on overview */}
            {lens === 'overview' && (report.spendByStatus.length > 0 || report.spendByType.length > 0) && (
              <div className="grid gap-4 @regular:grid-cols-2">
                <BreakdownCard title="Spend by status" rows={report.spendByStatus} />
                <BreakdownCard title="Spend by work type" rows={report.spendByType} />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function KpiTile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-lg border border-(--color-border) bg-(--color-surface) px-4 py-3 shadow-(--shadow-panel)">
      <p className="text-2xs font-medium text-(--color-fg-subtle)">{label}</p>
      <p className="mt-1 text-xl font-semibold text-(--color-fg) tabular-nums">{value}</p>
      <p className="mt-0.5 truncate text-xs text-(--color-fg-muted) tabular-nums">{sub}</p>
    </div>
  )
}

function SpecSection({
  title,
  subtitle,
  specs,
  emptyText,
  onOpenChange,
}: {
  title: string
  subtitle: string
  specs: readonly SpecCostFinding[]
  emptyText: string
  onOpenChange: (folder: string) => void
}) {
  const [showsAll, setShowsAll] = useState(false)
  const shown = showsAll ? specs : specs.slice(0, FIRST_ROWS)
  const maxUsd = Math.max(...shown.map(s => s.cost.costUsd), 0.01)
  return (
    <section aria-label={title} className="rounded-lg border border-(--color-border) bg-(--color-surface) p-4 shadow-(--shadow-panel)">
      <div className="mb-3">
        <h2 className="text-sm font-semibold text-(--color-fg)">{title}</h2>
        <p className="mt-0.5 text-xs text-(--color-fg-muted)">{subtitle}</p>
      </div>
      {specs.length === 0 ? (
        <p className="border-t border-(--color-border) pt-3 text-xs text-(--color-fg-subtle)">{emptyText}</p>
      ) : (
        <ul className="divide-y divide-(--color-border) border-t border-(--color-border)">
          {shown.map(spec => {
            const badge = SPEC_BADGE[spec.status]
            const pct = Math.max(8, Math.round((spec.cost.costUsd / maxUsd) * 100))
            return (
              <li key={spec.slug} className="py-2.5">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onOpenChange(spec.folder)}
                  title={formatWorkCostDetail(spec.cost)}
                  className="group flex h-auto w-full items-start justify-between gap-4 border-0 px-0 py-0 text-left font-normal hover:bg-transparent active:bg-transparent"
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium text-(--color-fg) group-hover:underline">{spec.title}</span>
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                      <span className="font-mono text-2xs text-(--color-fg-subtle)">{spec.slug}</span>
                    </span>
                    <span className="mt-0.5 block text-xs text-(--color-fg-muted)">
                      {spec.reason}
                      {spec.costPerDoneTask !== null && ` · ${formatCostShort(spec.costPerDoneTask)} / done task`}
                    </span>
                    <span aria-hidden className="mt-1.5 block h-1 w-full overflow-hidden rounded-full bg-(--color-surface-hi)">
                      <span className="block h-full rounded-full bg-(--color-warning)/80" style={{ width: `${pct}%` }} />
                    </span>
                  </span>
                  <span className="shrink-0 text-right font-mono text-xs tabular-nums">
                    <span className="block font-semibold text-(--color-fg)">{formatCostShort(spec.cost.costUsd)}</span>
                    <span className="block text-2xs text-(--color-fg-subtle)">{formatTokensShort(totalTokens(spec.cost))}</span>
                  </span>
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      {shown.length < specs.length && <ShowAll count={specs.length} onClick={() => setShowsAll(true)} />}
    </section>
  )
}

function IssueSection({
  title,
  subtitle,
  items,
  tone,
  emptyText,
  onOpenTask,
}: {
  title: string
  subtitle: string
  items: readonly IssueCostFinding[]
  tone: 'success' | 'warning'
  emptyText: string
  onOpenTask: (id: string) => void
}) {
  const [showsAll, setShowsAll] = useState(false)
  const shown = showsAll ? items : items.slice(0, FIRST_ROWS)
  const maxVal = Math.max(...shown.map(item => item.cost.costUsd || item.tokens), 0.01)
  return (
    <section aria-label={title} className="rounded-lg border border-(--color-border) bg-(--color-surface) p-4 shadow-(--shadow-panel)">
      <div className="mb-3">
        <h2 className="text-sm font-semibold text-(--color-fg)">{title}</h2>
        <p className="mt-0.5 text-xs text-(--color-fg-muted)">{subtitle}</p>
      </div>
      {items.length === 0 ? (
        <p className="border-t border-(--color-border) pt-3 text-xs text-(--color-fg-subtle)">{emptyText}</p>
      ) : (
        <ul className="divide-y divide-(--color-border) border-t border-(--color-border)">
          {shown.map(item => {
            const val = item.cost.costUsd || item.tokens
            const pct = Math.max(8, Math.round((val / maxVal) * 100))
            return (
              <li key={item.id} className="py-2.5">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onOpenTask(item.id)}
                  title={formatWorkCostDetail(item.cost)}
                  className="group flex h-auto w-full items-start justify-between gap-4 border-0 px-0 py-0 text-left font-normal hover:bg-transparent active:bg-transparent"
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium text-(--color-fg) group-hover:underline">{item.title}</span>
                      <span className="font-mono text-2xs text-(--color-fg-subtle)">{item.id}</span>
                      <Badge variant={tone === 'success' ? 'success' : item.status === 'blocked' ? 'danger' : 'muted'}>
                        {item.status.replace(/_/g, ' ')}
                      </Badge>
                    </span>
                    <span className="mt-0.5 block text-xs text-(--color-fg-muted)">{item.reason}</span>
                    <span aria-hidden className="mt-1.5 block h-1 w-full overflow-hidden rounded-full bg-(--color-surface-hi)">
                      <span className={cn('block h-full rounded-full', tone === 'success' ? 'bg-(--color-success)/80' : 'bg-(--color-accent)/80')} style={{ width: `${pct}%` }} />
                    </span>
                  </span>
                  <span className="shrink-0 text-right font-mono text-xs tabular-nums">
                    <span className="block font-semibold text-(--color-fg)">{formatCostShort(item.cost.costUsd)}</span>
                    <span className="block text-2xs text-(--color-fg-subtle)">{formatTokensShort(item.tokens)}</span>
                  </span>
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      {shown.length < items.length && <ShowAll count={items.length} onClick={() => setShowsAll(true)} />}
    </section>
  )
}

const ShowAll = ({ count, onClick }: { count: number; onClick: () => void }) => (
  <Button variant="ghost" size="xs" className="mt-2" onClick={onClick}>Show all {count.toLocaleString()}</Button>
)

function BreakdownCard({ title, rows }: { title: string; rows: readonly CostBreakdownRow[] }) {
  const maxUsd = Math.max(...rows.map(r => r.costUsd), 0.01)
  return (
    <section aria-label={title} className="rounded-lg border border-(--color-border) bg-(--color-surface) p-4 shadow-(--shadow-panel)">
      <h2 className="mb-3 text-sm font-semibold text-(--color-fg)">{title}</h2>
      <ul className="space-y-2.5">
        {rows.map(row => {
          const pct = Math.max(6, Math.round((row.costUsd / maxUsd) * 100))
          return (
            <li key={row.key}>
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="font-medium capitalize text-(--color-fg)">
                  {row.label} <span className="font-normal text-(--color-fg-subtle)">({row.count})</span>
                </span>
                <span className="font-mono text-(--color-fg-muted) tabular-nums">
                  <span className="font-medium text-(--color-fg)">{formatCostShort(row.costUsd)}</span>
                  <span className="ml-1.5 text-2xs text-(--color-fg-subtle)">{formatTokensShort(row.tokens)}</span>
                </span>
              </div>
              <div aria-hidden className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-(--color-surface-hi)">
                <div className="h-full rounded-full bg-(--color-accent)/75" style={{ width: `${pct}%` }} />
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

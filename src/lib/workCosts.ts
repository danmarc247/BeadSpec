import type { AgentRunSummary, CityUsage, LocalAgentCost, RunCost, Task, UsageWindow } from '../bindings'

const compactFormat = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })
const moneyFormat = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' })
const compact = (value: number | null) => value === null ? '?' : compactFormat.format(value)
const money = (value: number | null) => value === null ? '?' : moneyFormat.format(value)

export type CostSource = 'gas-city' | 'agent-runs' | 'local-agents'

export interface WorkCost {
  costUsd: number
  inputTokens: number
  outputTokens: number
  cacheTokens: number
  modelCalls: number
  unpriced: number
  sources: CostSource[]
}

export interface AggregatedWorkCosts {
  byIssue: Map<string, WorkCost>
  byChange: Map<string, WorkCost>
  total: WorkCost
  today: UsageWindow | null
  last24h: UsageWindow | null
  hasAny: boolean
}

export function emptyWorkCost(): WorkCost {
  return {
    costUsd: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheTokens: 0,
    modelCalls: 0,
    unpriced: 0,
    sources: [],
  }
}

function finite(n: number | null | undefined): number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0
}

export function hasWorkCostData(cost: WorkCost | undefined | null): cost is WorkCost {
  if (!cost) return false
  return cost.costUsd > 0 || cost.inputTokens > 0 || cost.outputTokens > 0 || cost.modelCalls > 0
}

export function totalTokens(cost: Pick<WorkCost, 'inputTokens' | 'outputTokens'>): number {
  return cost.inputTokens + cost.outputTokens
}

export function mergeWorkCost(target: WorkCost, add: Omit<WorkCost, 'sources'>, source: CostSource): WorkCost {
  const sources = target.sources.includes(source) ? target.sources : [...target.sources, source]
  return {
    costUsd: target.costUsd + finite(add.costUsd),
    inputTokens: target.inputTokens + finite(add.inputTokens),
    outputTokens: target.outputTokens + finite(add.outputTokens),
    cacheTokens: target.cacheTokens + finite(add.cacheTokens),
    modelCalls: target.modelCalls + finite(add.modelCalls),
    unpriced: target.unpriced + finite(add.unpriced),
    sources,
  }
}

export function fromUsageWindow(usage: UsageWindow, source: CostSource = 'gas-city'): WorkCost {
  return mergeWorkCost(
    emptyWorkCost(),
    {
      costUsd: finite(usage.cost_usd),
      inputTokens: finite(usage.input_tokens),
      outputTokens: finite(usage.output_tokens),
      cacheTokens: finite(usage.cache_tokens),
      modelCalls: finite(usage.model_calls),
      unpriced: finite(usage.unpriced),
    },
    source,
  )
}

export function fromAgentRun(run: Pick<AgentRunSummary, 'cost_usd_estimate' | 'input_tokens' | 'output_tokens' | 'turns'>): WorkCost {
  return mergeWorkCost(
    emptyWorkCost(),
    {
      costUsd: finite(run.cost_usd_estimate),
      inputTokens: finite(run.input_tokens),
      outputTokens: finite(run.output_tokens),
      cacheTokens: 0,
      modelCalls: finite(run.turns),
      unpriced: 0,
    },
    'agent-runs',
  )
}

export function fromLocalAgentCost(
  entry: Pick<LocalAgentCost, 'cost_usd_estimate' | 'input_tokens' | 'output_tokens' | 'cache_tokens' | 'model_calls' | 'unpriced'>,
): WorkCost {
  return mergeWorkCost(
    emptyWorkCost(),
    {
      costUsd: finite(entry.cost_usd_estimate),
      inputTokens: finite(entry.input_tokens),
      outputTokens: finite(entry.output_tokens),
      cacheTokens: finite(entry.cache_tokens),
      modelCalls: finite(entry.model_calls),
      unpriced: finite(entry.unpriced),
    },
    'local-agents',
  )
}

function addToMap(map: Map<string, WorkCost>, key: string, add: WorkCost) {
  if (!hasWorkCostData(add)) return
  const existing = map.get(key) ?? emptyWorkCost()
  let next = existing
  for (const source of add.sources) {
    next = mergeWorkCost(next, add, source)
  }
  map.set(key, next)
}

function extractChangeSlugs(labels: readonly string[]): string[] {
  const slugs: string[] = []
  for (const label of labels) {
    if (label.startsWith('openspec:')) {
      const slug = label.slice('openspec:'.length).trim()
      if (slug && slug !== 'paused') slugs.push(slug)
    }
  }
  return slugs
}

/**
 * Combines Gas City per-run costs, BeadSpec+ agent run usage, and opt-in local
 * coding-agent token logs into per-issue, per-OpenSpec-change, and project-wide totals.
 */
export function aggregateWorkCosts(
  runCosts: readonly RunCost[],
  agentRuns: readonly AgentRunSummary[],
  tasks: readonly Pick<Task, 'id' | 'labels'>[],
  cityUsage?: CityUsage | null,
  localCosts: readonly LocalAgentCost[] = [],
): AggregatedWorkCosts {
  const byIssue = new Map<string, WorkCost>()
  const byChange = new Map<string, WorkCost>()
  let total = emptyWorkCost()

  const changesByTask = new Map<string, string[]>()
  for (const task of tasks) {
    const slugs = extractChangeSlugs(task.labels)
    if (slugs.length > 0) changesByTask.set(task.id, slugs)
  }

  for (const run of runCosts) {
    const cost = fromUsageWindow(run.usage, 'gas-city')
    if (!hasWorkCostData(cost)) continue
    addToMap(byIssue, run.run_id, cost)
    total = mergeWorkCost(total, cost, 'gas-city')
    const slugs = changesByTask.get(run.run_id)
    if (slugs) {
      for (const slug of slugs) {
        addToMap(byChange, slug, cost)
      }
    }
  }

  for (const run of agentRuns) {
    const cost = fromAgentRun(run)
    if (!hasWorkCostData(cost)) continue
    total = mergeWorkCost(total, cost, 'agent-runs')
    const slug = run.change_name.replace(/^\d{4}-\d\d-\d\d-/, '')
    if (slug) {
      addToMap(byChange, slug, cost)
    }
  }

  for (const entry of localCosts) {
    const cost = fromLocalAgentCost(entry)
    if (!hasWorkCostData(cost)) continue
    total = mergeWorkCost(total, cost, 'local-agents')
    if (entry.issue_id) {
      addToMap(byIssue, entry.issue_id, cost)
      const slugs = changesByTask.get(entry.issue_id)
      if (slugs) {
        for (const slug of slugs) {
          addToMap(byChange, slug, cost)
        }
      }
    }
  }

  const today = cityUsage?.today ?? null
  const last24h = cityUsage?.last_24h ?? null
  const hasWindow = (w: UsageWindow | null) =>
    w !== null && (finite(w.cost_usd) > 0 || finite(w.input_tokens) > 0 || finite(w.output_tokens) > 0 || finite(w.model_calls) > 0)
  const hasToday = hasWindow(today)
  const has24h = hasWindow(last24h)

  return {
    byIssue,
    byChange,
    total,
    today: hasToday ? today : null,
    last24h: has24h ? last24h : null,
    hasAny: hasWorkCostData(total) || hasToday || has24h,
  }
}

export function formatCostShort(costUsd: number): string {
  if (costUsd > 0 && costUsd < 0.01) return '<$0.01'
  return money(costUsd)
}

export function formatTokensShort(tokens: number): string {
  return `${compact(tokens)} tok`
}

export function formatWorkCostBadge(cost: WorkCost): string {
  const tokens = totalTokens(cost)
  const parts: string[] = []
  if (cost.costUsd > 0) parts.push(formatCostShort(cost.costUsd))
  if (tokens > 0) parts.push(formatTokensShort(tokens))
  if (parts.length === 0 && cost.modelCalls > 0) {
    parts.push(`${compact(cost.modelCalls)} ${cost.modelCalls === 1 ? 'call' : 'calls'}`)
  }
  return parts.join(' · ')
}

export function formatWorkCostDetail(cost: WorkCost): string {
  const parts: string[] = []
  if (cost.costUsd > 0) {
    parts.push(
      cost.unpriced > 0
        ? `${formatCostShort(cost.costUsd)} (+${cost.unpriced} unpriced)`
        : formatCostShort(cost.costUsd),
    )
  }
  if (cost.inputTokens > 0 || cost.outputTokens > 0) {
    parts.push(`${compact(cost.inputTokens)} in / ${compact(cost.outputTokens)} out`)
  }
  if (cost.cacheTokens > 0) {
    parts.push(`${compact(cost.cacheTokens)} cache`)
  }
  if (cost.modelCalls > 0) {
    parts.push(`${compact(cost.modelCalls)} ${cost.modelCalls === 1 ? 'call' : 'calls'}`)
  }
  return parts.join(' · ')
}

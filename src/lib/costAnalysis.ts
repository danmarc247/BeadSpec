import type { ChangeSummary, Task } from '../bindings'
import { changeSlugs, hasWorkCostData, totalTokens, type AggregatedWorkCosts, type WorkCost } from './workCosts'

export interface SpecCostFinding {
  slug: string
  /** The name that opens the change. An archived one has a date in front of the slug. */
  folder: string
  title: string
  status: 'abandoned' | 'stalled' | 'paused' | 'active' | 'complete'
  cost: WorkCost
  doneTasks: number
  totalTasks: number
  completionPct: number
  costPerDoneTask: number | null
  reason: string
}

export interface IssueCostFinding {
  id: string
  title: string
  status: string
  taskType: string
  cost: WorkCost
  tokens: number
  reason: string
}

export interface CostBreakdownRow {
  key: string
  label: string
  costUsd: number
  tokens: number
  count: number
}

export interface CostAnalysisReport {
  abandonedOrStalledSpecs: SpecCostFinding[]
  allSpecFindings: SpecCostFinding[]
  quickWins: IssueCostFinding[]
  stuckSpend: IssueCostFinding[]
  spendByStatus: CostBreakdownRow[]
  spendByType: CostBreakdownRow[]
  cacheHitRatio: number | null
  avgCostPerClosedIssue: number | null
  avgTokensPerClosedIssue: number | null
  closedWithCostCount: number
  openWithCostCount: number
}

const isClosed = (status: string) => status === 'closed' || status === 'done'
const isBlockedOrPaused = (task: Pick<Task, 'status' | 'labels'>) =>
  task.status === 'blocked' || task.labels.includes('openspec:paused')

function humanizeSlug(slug: string): string {
  return slug
    .replace(/^\d{4}-\d\d-\d\d-/, '')
    .split('-')
    .filter(Boolean)
    .map((word, index) => (index === 0 ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ')
}

/** A name can be used again after its change was archived. The open one counts, then the latest archived one. */
const isNewer = (a: ChangeSummary['info'], b: ChangeSummary['info']) =>
  (a.is_archived === b.is_archived ? a.name > b.name : !a.is_archived)

export function analyzeWorkCosts(
  costs: AggregatedWorkCosts,
  tasks: readonly Pick<Task, 'id' | 'title' | 'status' | 'task_type' | 'labels'>[],
  changes: readonly ChangeSummary[],
): CostAnalysisReport {
  const taskById = new Map(tasks.map(task => [task.id, task]))
  const changeBySlug = new Map<string, ChangeSummary>()
  for (const change of changes) {
    const other = changeBySlug.get(change.info.slug)
    if (!other || isNewer(change.info, other.info)) changeBySlug.set(change.info.slug, change)
  }
  const tasksBySlug = new Map<string, typeof tasks[number][]>()
  for (const task of tasks) {
    for (const slug of changeSlugs(task.labels)) {
      const linked = tasksBySlug.get(slug)
      if (linked) linked.push(task)
      else tasksBySlug.set(slug, [task])
    }
  }

  // 1. Analyze OpenSpec changes with recorded spend/tokens
  const allSpecFindings: SpecCostFinding[] = []
  for (const [slug, cost] of costs.byChange) {
    if (!hasWorkCostData(cost)) continue
    const summary = changeBySlug.get(slug)
    const linkedTasks = tasksBySlug.get(slug) ?? []
    const hasPausedOrBlocked = linkedTasks.some(isBlockedOrPaused)

    const specDone = summary?.tasks.state === 'counted' ? summary.tasks.done : 0
    const specTotal = summary?.tasks.state === 'counted' ? summary.tasks.total : 0
    const beadsDone = summary?.beads.state === 'imported' ? summary.beads.done : linkedTasks.filter(t => isClosed(t.status)).length
    const beadsTotal = summary?.beads.state === 'imported' ? summary.beads.total : linkedTasks.length

    const totalTasks = Math.max(specTotal, beadsTotal)
    const doneTasks = Math.max(specDone, beadsDone)
    const completionPct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0
    const isArchived = summary?.info.is_archived ?? false

    let status: SpecCostFinding['status'] = 'active'
    let reason = `${doneTasks} of ${totalTasks} tasks complete`

    if (isArchived && totalTasks > 0 && doneTasks < totalTasks) {
      status = 'abandoned'
      reason = `Archived incomplete (${doneTasks}/${totalTasks} done)`
    } else if (totalTasks > 0 && doneTasks >= totalTasks) {
      status = 'complete'
      reason = `Completed all ${totalTasks} tasks`
    } else if (hasPausedOrBlocked) {
      status = 'paused'
      reason = `Blocked or paused with ${completionPct}% complete`
    } else if (totalTasks === 0 || completionPct < 35) {
      status = 'stalled'
      reason = totalTasks === 0 ? 'Spend recorded with no tracked tasks' : `Only ${completionPct}% complete (${doneTasks}/${totalTasks})`
    }

    allSpecFindings.push({
      slug,
      folder: summary?.info.name ?? slug,
      title: humanizeSlug(summary?.info.slug ?? slug),
      status,
      cost,
      doneTasks,
      totalTasks,
      completionPct,
      costPerDoneTask: doneTasks > 0 ? cost.costUsd / doneTasks : null,
      reason,
    })
  }
  allSpecFindings.sort((a, b) => (b.cost.costUsd - a.cost.costUsd) || (totalTokens(b.cost) - totalTokens(a.cost)))

  const abandonedOrStalledSpecs = allSpecFindings.filter(
    spec => spec.status === 'abandoned' || spec.status === 'stalled' || spec.status === 'paused',
  )

  // 2. Analyze issues: quick wins (closed, lowest spend/tokens) vs stuck/open burn
  const closedFindings: IssueCostFinding[] = []
  const stuckFindings: IssueCostFinding[] = []
  const byStatus = new Map<string, CostBreakdownRow>()
  const byType = new Map<string, CostBreakdownRow>()

  for (const [id, cost] of costs.byIssue) {
    if (!hasWorkCostData(cost)) continue
    const task = taskById.get(id)
    const tokens = totalTokens(cost)
    const status = task?.status ?? 'unknown'
    const taskType = task?.task_type ?? 'task'
    const title = task?.title ?? id

    const statusKey = task && isBlockedOrPaused(task) ? 'blocked' : isClosed(status) ? 'closed' : status
    const existingStatus = byStatus.get(statusKey) ?? {
      key: statusKey,
      label: statusKey.replace(/_/g, ' '),
      costUsd: 0,
      tokens: 0,
      count: 0,
    }
    existingStatus.costUsd += cost.costUsd
    existingStatus.tokens += tokens
    existingStatus.count += 1
    byStatus.set(statusKey, existingStatus)

    const existingType = byType.get(taskType) ?? {
      key: taskType,
      label: taskType,
      costUsd: 0,
      tokens: 0,
      count: 0,
    }
    existingType.costUsd += cost.costUsd
    existingType.tokens += tokens
    existingType.count += 1
    byType.set(taskType, existingType)

    if (isClosed(status)) {
      closedFindings.push({
        id,
        title,
        status,
        taskType,
        cost,
        tokens,
        reason: cost.cacheTokens > 0 ? 'Closed with prompt cache reuse' : 'Closed cleanly at low token spend',
      })
    } else {
      const blocked = task ? isBlockedOrPaused(task) : false
      stuckFindings.push({
        id,
        title,
        status: blocked ? 'blocked' : status,
        taskType,
        cost,
        tokens,
        reason: blocked ? 'Blocked or paused with spend already invested' : `Still ${status.replace(/_/g, ' ')} — not closed yet`,
      })
    }
  }

  // Quick wins: closed items sorted by lowest cost (then lowest tokens)
  const quickWins = [...closedFindings].sort(
    (a, b) => (a.cost.costUsd - b.cost.costUsd) || (a.tokens - b.tokens),
  )

  // Stuck spend: blocked/paused first, then highest spend
  const stuckSpend = [...stuckFindings].sort((a, b) => {
    const aBlocked = a.status === 'blocked' ? 1 : 0
    const bBlocked = b.status === 'blocked' ? 1 : 0
    if (aBlocked !== bBlocked) return bBlocked - aBlocked
    return (b.cost.costUsd - a.cost.costUsd) || (b.tokens - a.tokens)
  })

  const spendByStatus = [...byStatus.values()].sort((a, b) => (b.costUsd - a.costUsd) || (b.tokens - a.tokens))
  const spendByType = [...byType.values()].sort((a, b) => (b.costUsd - a.costUsd) || (b.tokens - a.tokens))

  const cacheDenom = costs.total.inputTokens + costs.total.cacheTokens
  const cacheHitRatio = cacheDenom > 0 && costs.total.cacheTokens > 0
    ? costs.total.cacheTokens / cacheDenom
    : null

  const closedSpend = closedFindings.reduce((sum, item) => sum + item.cost.costUsd, 0)
  const closedTokens = closedFindings.reduce((sum, item) => sum + item.tokens, 0)

  return {
    abandonedOrStalledSpecs,
    allSpecFindings,
    quickWins,
    stuckSpend,
    spendByStatus,
    spendByType,
    cacheHitRatio,
    avgCostPerClosedIssue: closedFindings.length > 0 ? closedSpend / closedFindings.length : null,
    avgTokensPerClosedIssue: closedFindings.length > 0 ? closedTokens / closedFindings.length : null,
    closedWithCostCount: closedFindings.length,
    openWithCostCount: stuckFindings.length,
  }
}

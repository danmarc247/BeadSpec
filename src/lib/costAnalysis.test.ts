import { describe, expect, it } from 'vitest'
import type { ChangeSummary, RunCost, Task } from '../bindings'
import { aggregateWorkCosts } from './workCosts'
import { analyzeWorkCosts } from './costAnalysis'

const run = (run_id: string, cost_usd: number, input_tokens: number, output_tokens: number, cache_tokens = 0): RunCost => ({
  run_id,
  usage: { model_calls: 2, input_tokens, output_tokens, cache_tokens, compute_seconds: 10, cost_usd, unpriced: 0 },
})

const change = (slug: string, done: number, total: number, is_archived = false): ChangeSummary => ({
  info: {
    name: slug,
    slug,
    is_archived,
    has_proposal: true,
    has_design: false,
    has_tasks: true,
    task_files: ['tasks.md'],
    specs: [],
    last_modified: null,
  },
  tasks: { state: 'counted', done, total },
  beads: { state: 'imported', done, total, epic_id: null, upstream: [], downstream: [] },
})

describe('costAnalysis', () => {
  it('flags pricey abandoned/stalled specs, ranks token-efficient quick wins, and surfaces stuck spend', () => {
    const tasks: Pick<Task, 'id' | 'title' | 'status' | 'task_type' | 'labels'>[] = [
      { id: 't-win-1', title: 'Small pagination fix', status: 'closed', task_type: 'bug', labels: [] },
      { id: 't-win-2', title: 'Add sort column', status: 'closed', task_type: 'feature', labels: [] },
      { id: 't-stuck', title: 'Upgrade Postgres 18', status: 'blocked', task_type: 'chore', labels: ['openspec:upgrade-postgres', 'openspec:paused'] },
      { id: 't-abandoned', title: 'Old sync spike', status: 'open', task_type: 'task', labels: ['openspec:old-spike'] },
    ]
    const costs = aggregateWorkCosts(
      [
        run('t-win-1', 0.08, 4_000, 1_000, 12_000),
        run('t-win-2', 0.22, 10_000, 2_500, 5_000),
        run('t-stuck', 2.45, 90_000, 18_000, 40_000),
        run('t-abandoned', 1.80, 60_000, 12_000, 0),
      ],
      [],
      tasks,
    )
    const report = analyzeWorkCosts(costs, tasks, [
      change('upgrade-postgres', 1, 5, false),
      change('old-spike', 1, 4, true),
    ])

    // Abandoned & paused specs sorted by highest cost first
    expect(report.abandonedOrStalledSpecs.map(s => [s.slug, s.status])).toEqual([
      ['upgrade-postgres', 'paused'],
      ['old-spike', 'abandoned'],
    ])

    // Quick wins: lowest cost closed issue first
    expect(report.quickWins.map(w => w.id)).toEqual(['t-win-1', 't-win-2'])
    expect(report.avgCostPerClosedIssue).toBeCloseTo(0.15)

    // Stuck spend: blocked item prioritized first
    expect(report.stuckSpend[0].id).toBe('t-stuck')
    expect(report.stuckSpend[0].status).toBe('blocked')

    // Cache hit ratio > 0
    expect(report.cacheHitRatio).toBeGreaterThan(0.2)
  })
})

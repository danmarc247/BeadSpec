import { describe, expect, it } from 'vitest'
import type { AgentRunSummary, CityUsage, LocalAgentCost, RunCost, Task } from '../bindings'
import { aggregateWorkCosts, issueCosts, formatWorkCostBadge, formatWorkCostDetail, formatWorkCostShort, totalTokens } from './workCosts'

const runCost = (run_id: string, cost_usd: number, input_tokens: number, output_tokens: number, cache_tokens = 0): RunCost => ({
  run_id,
  usage: {
    model_calls: 2,
    input_tokens,
    output_tokens,
    cache_tokens,
    compute_seconds: 15,
    cost_usd,
    unpriced: 0,
  },
})

const agentRun = (change_name: string, cost_usd_estimate: number, input_tokens: number, output_tokens: number): AgentRunSummary => ({
  run_id: `run-${change_name}`,
  project_path: '/repo/harbor',
  change_name,
  mode: 'build',
  driver: 'claude',
  permission_mode: 'workspace_write',
  limits: { max_duration_secs: 900, max_cost_usd_estimate: 5, max_turns: 16 },
  status: 'completed',
  worktree_path: null,
  started_at_ms: 1_000,
  ended_at_ms: 2_000,
  turns: 3,
  input_tokens,
  output_tokens,
  cost_usd_estimate,
  pending_requests: 0,
  last_message: null,
  stop_reason: null,
})

describe('workCosts', () => {
  it('aggregates Gas City run costs and agent runs by issue, change, and project total', () => {
    const tasks: Pick<Task, 'id' | 'labels'>[] = [
      { id: 'harbor-9k2.2', labels: ['openspec:add-berth-reservations'] },
      { id: 'harbor-4fd', labels: [] },
    ]
    const result = aggregateWorkCosts(
      [runCost('harbor-9k2.2', 0.42, 12_000, 3_000, 5_000), runCost('harbor-4fd', 0.18, 4_000, 1_000)],
      [agentRun('add-berth-reservations', 0.25, 8_000, 2_000)],
      tasks,
    )

    expect(result.hasAny).toBe(true)
    expect(result.byIssue.get('harbor-9k2.2')?.costUsd).toBeCloseTo(0.42)
    expect(result.byIssue.get('harbor-4fd')?.costUsd).toBeCloseTo(0.18)

    const changeCost = result.byChange.get('add-berth-reservations')
    expect(changeCost?.costUsd).toBeCloseTo(0.67)
    expect(totalTokens(changeCost!)).toBe(25_000)
    expect(changeCost?.sources).toEqual(['gas-city', 'agent-runs'])

    expect(result.total.costUsd).toBeCloseTo(0.85)
    expect(totalTokens(result.total)).toBe(30_000)
  })

  it('leaves out runs of other projects in the same city', () => {
    const runs = [runCost('harbor-1', 0.4, 1_000, 500), runCost('tides-1', 7, 90_000, 9_000), runCost('gc-order-3', 2, 5_000, 100)]
    const result = aggregateWorkCosts(runs, [], [{ id: 'harbor-1', labels: ['openspec:berths'] }])
    expect(result.total.costUsd).toBeCloseTo(0.4)
    expect([...result.byIssue.keys()]).toEqual(['harbor-1'])
    expect(result.byChange.get('berths')?.costUsd).toBeCloseTo(0.4)
    expect(aggregateWorkCosts(runs.slice(1), [], [{ id: 'harbor-1', labels: [] }]).hasAny).toBe(false)
  })

  it('leaves out the invented usage of the test driver', () => {
    const result = aggregateWorkCosts([], [{ ...agentRun('berths', 0.25, 8_000, 2_000), driver: 'fake' }], [])
    expect(result.hasAny).toBe(false)
    expect(result.byChange.size).toBe(0)
  })

  it('gives the cost of single issues without the issues of the project', () => {
    const costs = issueCosts([runCost('harbor-1', 0.4, 1_000, 500), runCost('harbor-1', 0.1, 0, 0)], [])
    expect(costs.get('harbor-1')?.costUsd).toBeCloseTo(0.5)
    expect(costs.get('harbor-2')).toBeUndefined()
  })

  it('ignores zero-usage runs and still reports city usage when present', () => {
    const cityUsage: CityUsage = {
      info: { city_name: 'harbor', city_path: '/city', state: 'running', source: 'cli', partial: false, problems: [], needs_details: false },
      available: true,
      today: { model_calls: 4, input_tokens: 10_000, output_tokens: 2_500, cache_tokens: 0, compute_seconds: 30, cost_usd: 0.35, unpriced: 0 },
      last_24h: null,
    }
    const result = aggregateWorkCosts(
      [{ run_id: 'empty', usage: { model_calls: 0, input_tokens: 0, output_tokens: 0, cache_tokens: 0, compute_seconds: 10, cost_usd: 0, unpriced: 0 } }],
      [],
      [],
      cityUsage,
    )
    expect(result.byIssue.size).toBe(0)
    expect(result.hasAny).toBe(true)
    expect(result.today?.cost_usd).toBe(0.35)
  })

  it('formats badges and detail strings cleanly', () => {
    const cost = {
      costUsd: 0.42,
      inputTokens: 12_000,
      outputTokens: 3_000,
      cacheTokens: 5_000,
      modelCalls: 2,
      unpriced: 1,
      sources: ['gas-city' as const],
    }
    expect(formatWorkCostBadge(cost)).toContain('$0.42')
    expect(formatWorkCostBadge(cost)).toContain('15K tok')
    expect(formatWorkCostShort(cost)).toBe('$0.42')
    expect(formatWorkCostShort({ ...cost, costUsd: 0 })).toBe('15K tok')
    expect(formatWorkCostDetail(cost)).toContain('+1 unpriced')
    expect(formatWorkCostDetail(cost)).toContain('5K cache')
  })

  it('aggregates opt-in local coding-agent token logs by issue, change, and project total', () => {
    const tasks: Pick<Task, 'id' | 'labels'>[] = [
      { id: 'harbor-9k2.2', labels: ['openspec:add-berth-reservations'] },
      { id: 'harbor-4fd', labels: [] },
    ]
    const localCosts: LocalAgentCost[] = [
      {
        session_id: 'sess-claude',
        agent: 'claude-code',
        model: 'claude-sonnet-4-5',
        project_cwd: '/repo/harbor',
        issue_id: 'harbor-9k2.2',
        input_tokens: 50_000,
        output_tokens: 10_000,
        cache_tokens: 25_000,
        model_calls: 3,
        cost_usd_estimate: 0.31,
        unpriced: 0,
        updated_at_ms: 1_700_000_000_000,
      },
      {
        session_id: 'sess-codex-unpriced',
        agent: 'codex',
        model: 'mystery-local-model',
        project_cwd: '/repo/harbor',
        issue_id: null,
        input_tokens: 10_000,
        output_tokens: 2_000,
        cache_tokens: 0,
        model_calls: 1,
        cost_usd_estimate: 0,
        unpriced: 1,
        updated_at_ms: 1_700_000_001_000,
      },
    ]

    const result = aggregateWorkCosts(
      [runCost('harbor-9k2.2', 0.42, 12_000, 3_000, 5_000)],
      [],
      tasks,
      null,
      localCosts,
    )

    expect(result.hasAny).toBe(true)
    const issueCost = result.byIssue.get('harbor-9k2.2')
    expect(issueCost?.costUsd).toBeCloseTo(0.73)
    expect(issueCost?.cacheTokens).toBe(30_000)
    expect(issueCost?.sources).toEqual(['gas-city', 'local-agents'])

    const changeCost = result.byChange.get('add-berth-reservations')
    expect(changeCost?.costUsd).toBeCloseTo(0.73)
    expect(changeCost?.sources).toEqual(['gas-city', 'local-agents'])

    expect(result.total.costUsd).toBeCloseTo(0.73)
    expect(totalTokens(result.total)).toBe(87_000)
    expect(result.total.unpriced).toBe(1)
    expect(result.total.sources).toEqual(['gas-city', 'local-agents'])
  })
})

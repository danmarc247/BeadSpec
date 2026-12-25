import { describe, expect, it } from 'vitest'
import type { AgentRow, SessionRow, UsageWindow } from '../../../bindings'
import { estimateSessionUsage, sessionUsageText } from './sessionUsage'

const bead = (id: string) => ({ id, title: id, status: 'in_progress', issue_type: 'task', rig: 'harbor', project_path: '/work/harbor' })

const session = (id: string, fields: Partial<SessionRow> = {}): SessionRow => ({
  id,
  session_name: id,
  title: id,
  alias: null,
  agent: id,
  rig: 'harbor',
  provider: 'Claude Code',
  state: 'active',
  live: true,
  attached: false,
  last_active: '2026-12-24T12:00:00Z',
  active_bead: null,
  waiting_for: null,
  bead: { id, title: null, status: null, issue_type: null, rig: null, project_path: null },
  ...fields,
})

const agent = (name: string, state: AgentRow['state'], fields: Partial<AgentRow> = {}): AgentRow => ({
  name,
  rig: name.includes('/') ? name.split('/')[0] : null,
  pool: null,
  scale: null,
  provider: 'Claude Code',
  description: null,
  state,
  housekeeping: false,
  session: state === 'working' || state === 'idle'
    ? session(`s-${name}`, { title: name, active_bead: state === 'working' ? bead('h-1') : null })
    : null,
  ...fields,
})

const USAGE: UsageWindow = {
  model_calls: 100,
  input_tokens: 800_000,
  output_tokens: 200_000,
  cache_tokens: 0,
  compute_seconds: 3600,
  cost_usd: 10,
  unpriced: 0,
}

describe('estimateSessionUsage', () => {
  it('weights working live sessions above idle ones and excludes housekeeping and offline agents', () => {
    const rows = estimateSessionUsage(USAGE, [
      agent('harbor/coder-1', 'working'),
      agent('harbor/reviewer', 'idle'),
      agent('harbor/tester', 'stopped'),
      agent('harbor/control-dispatcher', 'idle', { housekeeping: true }),
      agent('harbor/asleep', 'idle', { session: session('s-asleep', { live: false }) }),
    ])

    expect(rows.map(row => [row.name, row.working, row.percent])).toEqual([
      ['harbor/coder-1', true, 67],
      ['harbor/reviewer', false, 33],
    ])
    expect(rows[0].cost_usd + rows[1].cost_usd).toBeCloseTo(10, 6)
    expect(sessionUsageText(rows[0], USAGE)).toEqual({ primary: '~$6.67', secondary: '67% · ~666.7K tok' })
  })

  it('includes standalone live sessions from other_sessions without duplicating agent sessions', () => {
    const shared = session('s-harbor/coder-1', { title: 'harbor/coder-1', active_bead: bead('h-1') })
    const extra = session('s-manual', { title: 'Manual session', provider: 'Codex', live: true })
    const rows = estimateSessionUsage(USAGE, [agent('harbor/coder-1', 'working', { session: shared })], [shared, extra])

    expect(rows.map(row => row.name)).toEqual(['harbor/coder-1', 'Manual session'])
    expect(rows[1].provider).toBe('Codex')
    expect(rows[1].working).toBe(false)
  })

  it('falls back to compute time or tokens when cost is zero', () => {
    const computeOnly: UsageWindow = { model_calls: 0, input_tokens: 0, output_tokens: 0, cache_tokens: 0, compute_seconds: 3600, cost_usd: 0, unpriced: 0 }
    const [row] = estimateSessionUsage(computeOnly, [agent('harbor/coder-1', 'working')])
    expect(sessionUsageText(row, computeOnly)).toEqual({ primary: '~1 h 0 min', secondary: '100%' })

    const unpricedTokens: UsageWindow = { model_calls: 4, input_tokens: 15_000, output_tokens: 5_000, cache_tokens: 0, compute_seconds: 120, cost_usd: 0, unpriced: 4 }
    const [tokRow] = estimateSessionUsage(unpricedTokens, [agent('harbor/coder-1', 'working')])
    expect(sessionUsageText(tokRow, unpricedTokens)).toEqual({ primary: '~20K tok', secondary: '100% · ~4 calls' })
  })

  it('returns nothing when no usage or no live sessions exist', () => {
    const zero: UsageWindow = { model_calls: 0, input_tokens: 0, output_tokens: 0, cache_tokens: 0, compute_seconds: 0, cost_usd: 0, unpriced: 0 }
    const empty: UsageWindow = { model_calls: 0, input_tokens: null, output_tokens: null, cache_tokens: null, compute_seconds: null, cost_usd: null, unpriced: 0 }
    expect(estimateSessionUsage(zero, [agent('harbor/coder-1', 'working')])).toEqual([])
    expect(estimateSessionUsage(empty, [agent('harbor/coder-1', 'working')])).toEqual([])
    expect(estimateSessionUsage(USAGE, [agent('harbor/tester', 'stopped')])).toEqual([])
  })
})

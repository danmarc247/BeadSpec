// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentRow, CitySummary, SessionRow } from '../../../bindings'
import { button, cleanupApps, click, mockCommands, renderApp, settle } from '../../../test/renderApp'
import { ControlsContext } from '../control/controls'
import running from '../fixtures/running.json'
import { CityContext } from '../shared/cityContext'
import { UsagePanel } from './UsagePanel'

const CITY = running.list_gas_cities.cities[0] as CitySummary
const GC = running.list_gas_cities.gc

const makeAgent = (name: string, state: AgentRow['state']): AgentRow => ({
  name,
  rig: name.includes('/') ? name.split('/')[0] : null,
  pool: null,
  scale: null,
  provider: 'Claude Code',
  description: null,
  state,
  housekeeping: false,
  session: {
    id: `s-${name}`,
    session_name: `s-${name}`,
    title: name,
    alias: null,
    agent: name,
    rig: name.includes('/') ? name.split('/')[0] : null,
    provider: 'Claude Code',
    state: 'active',
    live: true,
    attached: false,
    last_active: '2026-12-24T12:00:00Z',
    active_bead: state === 'working'
      ? { id: `b-${name}`, title: `Task ${name}`, status: 'in_progress', issue_type: 'task', rig: 'alpha', project_path: '/work/alpha' }
      : null,
    waiting_for: null,
    bead: { id: `s-${name}`, title: null, status: null, issue_type: null, rig: null, project_path: null },
  },
})

async function mountUsage(handlers: Record<string, () => unknown>, openSession = vi.fn()) {
  mockCommands(handlers)
  await renderApp(
    <CityContext.Provider value={{ city: CITY, gc: GC, dashboardUrl: null, project: null, consent: 'none', allow: () => {}, openTab: () => {} }}>
      <ControlsContext.Provider value={{ canChange: true, act: vi.fn(), openSession }}>
        <UsagePanel />
      </ControlsContext.Provider>
    </CityContext.Provider>,
  )
  await settle()
  return { openSession }
}

afterEach(cleanupApps)

describe('UsagePanel', () => {
  it('shows totals and a clearly marked per-session estimate that expands and opens sessions', async () => {
    const agents = [
      makeAgent('alpha/coder-1', 'working'),
      makeAgent('alpha/coder-2', 'working'),
      makeAgent('alpha/reviewer', 'idle'),
      makeAgent('alpha/tester', 'idle'),
      makeAgent('mayor', 'idle'),
    ]
    const usage = {
      ...running.get_city_usage,
      today: { model_calls: 200, input_tokens: 1_200_000, output_tokens: 200_000, cache_tokens: 0, compute_seconds: 7200, cost_usd: 14, unpriced: 0 },
      last_24h: { model_calls: 300, input_tokens: 1_800_000, output_tokens: 300_000, cache_tokens: 0, compute_seconds: 10800, cost_usd: 21, unpriced: 0 },
    }
    const openSession = vi.fn<(session: SessionRow) => void>()
    await mountUsage({
      get_city_usage: () => usage,
      list_city_agents: () => ({ ...running.list_city_agents, agents, other_sessions: [] }),
    }, openSession)

    const text = () => document.body.textContent ?? ''
    expect(text()).toContain('By session (estimated)')
    expect(text()).toContain('Gas City does not report per-session totals.')
    expect(text()).toContain('5 live')
    expect(text()).toContain('alpha/coder-1')
    expect(text()).toContain('~$4.00')
    expect(text()).not.toContain('mayor')

    await click(button('Show 1 more'))
    expect(text()).toContain('mayor')

    await click(button('alpha/coder-1'))
    expect(openSession).toHaveBeenCalledWith(agents[0].session)
  })

  it('omits the per-session list when no live sessions exist', async () => {
    await mountUsage({
      get_city_usage: () => running.get_city_usage,
      list_city_agents: () => ({ ...running.list_city_agents, agents: [], other_sessions: [] }),
    })
    expect(document.body.textContent).toContain('Agent time')
    expect(document.body.textContent).not.toContain('By session (estimated)')
  })
})

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HashStateProvider } from '../../contexts/HashStateContext'
import { SettingsProvider } from '../../contexts/SettingsContext'
import { useProjectStore } from '../../hooks/useProject'
import { cleanupApps, click, mockCommands, renderApp, settle } from '../../test/renderApp'
import { CostAnalysisView } from './CostAnalysisView'

beforeEach(() => {
  useProjectStore.setState({ activeProject: '/repo/demo' })
})

afterEach(async () => {
  useProjectStore.setState({ activeProject: null })
  await cleanupApps()
})

describe('CostAnalysisView', () => {
  it('toggles opt-in local coding-agent token logs and renders cost lenses cleanly', async () => {
    let localCalls = 0
    mockCommands({
      list_tasks: () => [],
      list_change_summaries: () => ({ changes: [], errors: [] }),
      list_agent_runs: () => [],
      list_city_runs: () => [],
      list_local_agent_costs: () => {
        localCalls += 1
        return [
          {
            source: 'claude',
            model: 'claude-sonnet-4-5',
            input_tokens: 12_000,
            output_tokens: 3_000,
            cache_read_tokens: 8_000,
            cache_write_tokens: 1_000,
            cost_usd: 0.14,
            issue_id: null,
            session_id: 'sess-1',
            timestamp: '2026-12-25T10:00:00Z',
          },
        ]
      },
    })

    await renderApp(
      <SettingsProvider>
        <HashStateProvider>
          <CostAnalysisView />
        </HashStateProvider>
      </SettingsProvider>,
    )
    await settle()

    // Off by default: zero calls to list_local_agent_costs
    expect(localCalls).toBe(0)
    const toggleBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      b => b.textContent?.includes('Local logs: Off'),
    )
    expect(toggleBtn).toBeDefined()
    expect(toggleBtn!.getAttribute('aria-pressed')).toBe('false')

    // Enable opt-in local logs
    await click(toggleBtn!)
    await settle()

    expect(localCalls).toBeGreaterThanOrEqual(1)
    expect(document.body.textContent).toContain('Local logs: On')
    expect(document.body.textContent).toContain('Pricey & stalled specs')
    expect(document.body.textContent).toContain('Token-efficient quick wins')

    // Switch lens
    const quickWinsBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      b => b.textContent?.includes('Token-efficient quick wins'),
    )
    expect(quickWinsBtn).toBeDefined()
    await click(quickWinsBtn!)
    await settle()
    expect(document.body.textContent).toContain('Which finished items delivered value with the fewest tokens?')
  })
})

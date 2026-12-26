// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { LocalAgentCost } from '../../bindings'
import { HashStateProvider } from '../../contexts/HashStateContext'
import { SettingsProvider } from '../../contexts/SettingsContext'
import { useProjectStore } from '../../hooks/useProject'
import { button, cleanupApps, click, findButton, mockCommands, renderApp, settle } from '../../test/renderApp'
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

  const local = (issue_id: string, cost_usd_estimate: number): LocalAgentCost => ({
    session_id: issue_id, agent: 'codex', model: 'o3', project_cwd: '/repo/demo', issue_id, input_tokens: 10, output_tokens: 5, cache_tokens: 0,
    model_calls: 1, cost_usd_estimate, unpriced: 0, updated_at_ms: 1,
  })
  const task = (id: string, status: string, labels: string[]) => ({ id, title: `Title of ${id}`, status, task_type: 'task', labels, priority: 2, updated_at: '2026-12-25T10:00:00Z' })

  async function open(tasks: ReturnType<typeof task>[], folder: string) {
    mockCommands({
      list_tasks: () => ({ tasks, total_count: tasks.length, revision: 1 }),
      list_change_summaries: () => ({ revision: 1, beads_error: null, changes: [{
        info: { name: folder, slug: 'old-plan', is_archived: true, has_proposal: true, has_design: false, has_tasks: true, task_files: [], specs: [], last_modified: null },
        tasks: { state: 'counted', done: 1, total: 4 }, beads: { state: 'not_imported' },
      }] }),
      list_agent_runs: () => [],
      list_local_agent_costs: () => tasks.map(({ id }, i) => local(id, i + 1)),
    })
    useProjectStore.setState({ capabilities: { has_beads: true, has_openspec: true, has_gas_city: false, has_gitnexus: false, has_git: false, has_ruflo: false } as never })
    await renderApp(<SettingsProvider><HashStateProvider><CostAnalysisView /></HashStateProvider></SettingsProvider>)
    await settle()
    const off = findButton('Local logs: Off')
    if (off) await click(off)
    await settle()
  }

  it('opens an archived change by the name of its folder', async () => {
    await open([task('demo-1', 'open', ['openspec:old-plan'])], '2026-12-18-old-plan')
    await click(button(/^Old plan/))
    expect(JSON.parse(decodeURIComponent(window.location.hash.slice(1)))).toMatchObject({ view: 'changes', openspec: { change: '2026-12-18-old-plan' } })
  })

  it('draws the first rows of a long list, and the others on request', async () => {
    await open(Array.from({ length: 180 }, (_, i) => task(`demo-${i}`, i < 120 ? 'closed' : 'open', [])), 'old-plan')
    const rows = (title: string) => document.querySelectorAll(`section[aria-label="${title}"] li`).length
    await click(button('Token-efficient quick wins'))
    expect(rows('Token-efficient quick wins')).toBe(50)
    await click(button('Show all 120'))
    expect(rows('Token-efficient quick wins')).toBe(120)
    await click(button('Stuck & open burn'))
    expect(rows('Stuck & open burn')).toBe(50)
  })
})

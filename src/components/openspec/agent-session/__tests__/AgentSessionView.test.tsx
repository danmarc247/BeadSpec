// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AgentRunEnvelope, AgentRunSummary } from '../../../../bindings'
import { useProjectStore } from '../../../../hooks/useProject'
import { button, cleanupApps, click, mockCommands, renderApp, settle } from '../../../../test/renderApp'
import AgentSessionView from '../AgentSessionView'

const PROJECT = '/projects/harbor'
const CHANGE = 'add-berth-reservations'

beforeEach(() => {
  useProjectStore.setState({ activeProject: PROJECT })
})

afterEach(async () => {
  await cleanupApps()
})

describe('AgentSessionView', () => {
  it('starts a fake explore session, gates external drivers on explicit confirmation, and switches to Draft and Build', async () => {
    const runs: AgentRunSummary[] = []
    const logs = new Map<string, AgentRunEnvelope[]>()
    let startCalls = 0

    mockCommands({
      list_agent_runs: () => runs,
      list_change_worktrees: () => [],
      start_agent_run: (args) => {
        startCalls += 1
        const req = args.request as { mode: AgentRunSummary['mode']; driver: AgentRunSummary['driver'] }
        const summary: AgentRunSummary = {
          run_id: `run-${startCalls}`,
          project_path: PROJECT,
          change_name: CHANGE,
          worktree_path: null,
          driver: req.driver,
          mode: req.mode,
          permission_mode: 'plan_only',
          limits: { max_duration_secs: 300, max_cost_usd_estimate: 1, max_turns: 8 },
          status: 'waiting_for_input',
          started_at_ms: 1000,
          ended_at_ms: null,
          turns: 1,
          input_tokens: 200,
          output_tokens: 80,
          cost_usd_estimate: 0.01,
          pending_requests: 1,
          last_message: 'Explored the change.',
          stop_reason: null,
        }
        runs.unshift(summary)
        logs.set(summary.run_id, [
          {
            run_id: summary.run_id,
            seq: 1,
            event: {
              kind: 'message',
              id: 'm1',
              role: 'assistant',
              text: 'Explored the berth reservation constraints.',
              streaming: false,
              ts_ms: 1001,
            },
          },
          {
            run_id: summary.run_id,
            seq: 2,
            event: {
              kind: 'decision',
              id: 'd1',
              title: 'Retain cancelled entries',
              why: 'Needed for reporting.',
              confirmed_by_user: false,
              ts_ms: 1002,
            },
          },
        ])
        return summary
      },
      get_agent_run_log: (args) => {
        const id = String(args.runId)
        return {
          run: runs.find(r => r.run_id === id)!,
          events: logs.get(id) ?? [],
          truncated: false,
        }
      },
      stop_agent_run: (args) => {
        const id = String(args.runId)
        const target = runs.find(r => r.run_id === id)!
        target.status = 'stopped'
        target.stop_reason = 'Stopped by user.'
        return { ...target }
      },
      'plugin:store|load': () => null,
      'plugin:event|listen': () => 1,
      'plugin:event|unlisten': () => null,
    })

    const { host } = await renderApp(
      <AgentSessionView
        project={PROJECT}
        change={CHANGE}
        slug={CHANGE}
        source={undefined}
        canWrite
      />,
    )
    await settle()

    // Selecting an external driver disables Start until confirmation checkbox is checked.
    const driverSelect = host.querySelector<HTMLSelectElement>('select[aria-label="Explore agent driver"]')!
    expect(driverSelect.value).toBe('fake')
    await act(async () => {
      driverSelect.value = 'claude'
      driverSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await settle()

    expect((button('Start explore session') as HTMLButtonElement).disabled).toBe(true)
    expect(host.textContent).toContain('External agent requires confirmation')

    // Switch back to fake driver and start Explore.
    await act(async () => {
      driverSelect.value = 'fake'
      driverSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await settle()

    await click(button('Start explore session'))
    await settle()

    expect(startCalls).toBe(1)
    expect(host.textContent).toContain('Explored the berth reservation constraints.')
    expect(host.textContent).toContain('Retain cancelled entries')

    // Switch to Draft / Outline mode.
    await click(button('Draft / Outline'))
    await settle()
    expect(host.textContent).toContain('Nothing has been written yet')

    // Switch to Build mode and inspect Gas City handoff without starting any agent.
    await click(button('Build'))
    await settle()
    expect(host.textContent).toContain('Who does the work?')
    expect(host.textContent).toContain('Gas City handoff')
  })
})

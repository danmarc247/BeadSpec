// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { AgentActionResult, AgentId, AgentActionKind, CodingAgentsReport } from '../../bindings'
import { buildDemoAgentPlan, buildDemoAgentsReport } from '../../demo/agents'
import { PROJECT, button, cleanup, click, queryButton, renderApp } from '../gitnexus/__tests__/harness'
import { AgentsPage } from './AgentsPage'

const local = (patch: Partial<CodingAgentsReport> = {}): CodingAgentsReport => ({
  ...buildDemoAgentsReport(),
  environment_kind: 'local',
  environment_label: 'This computer (Linux)',
  ...patch,
})

const plan = (args: Record<string, unknown>) =>
  buildDemoAgentPlan(args.agentId as AgentId, args.action as AgentActionKind, args.replaceOwn as boolean)

const done: AgentActionResult = { agent_id: 'claude_code', action: 'install', outcome: 'succeeded', message: 'Claude Code is set up.' }

const row = (id: AgentId) => document.querySelector<HTMLElement>(`[data-testid="agent-row-${id}"]`)!

describe('AgentsPage', () => {
  afterEach(() => cleanup())

  it('shows for each agent whether it is there, its state and its settings folder', async () => {
    const { host } = await renderApp(<AgentsPage />, { inspect_coding_agents: () => local() })
    expect(host.textContent).toContain('4 of 5 found · 1 ready')
    expect(row('codex').textContent).toContain('0.179.0')
    expect(row('codex').textContent).toContain('~/.codex')
    expect(row('opencode').textContent).toContain('Update available')
    expect(row('pi').textContent).toContain('Not from BeadSpec+')
    expect(row('antigravity').textContent).toContain('Not found')
    expect(row('antigravity').querySelector('button')).toBeNull()
    expect(host.textContent).toContain('T3 Code and Paseo')
  })

  it('says when the tools are switched off, and does not count them as ready', async () => {
    const report = local()
    const agents = report.agents.map(agent => agent.id !== 'codex' ? agent : {
      ...agent,
      parts: agent.parts.map(part => part.kind === 'server' ? { ...part, off: true } : part),
    })
    const { host } = await renderApp(<AgentsPage />, { inspect_coding_agents: () => ({ ...report, agents }) })
    expect(host.textContent).toContain('0 ready')
    expect(row('codex').textContent).toContain('Switched off')
  })

  it('does not count an agent as ready that cannot use its setup', async () => {
    const report = local()
    const agents = report.agents.map(agent => agent.id === 'codex' ? { ...agent, blocked: 'Too old.' } : agent)
    const { host } = await renderApp(<AgentsPage />, { inspect_coding_agents: () => ({ ...report, agents }) })
    expect(host.textContent).toContain('0 ready')
  })

  it('changes nothing before the shown change is agreed to', async () => {
    const { argsOf } = await renderApp(<AgentsPage />, {
      inspect_coding_agents: () => local(),
      preview_coding_agent_change: plan,
      apply_coding_agent_change: () => done,
    })
    await click(button('Install for Claude Code'))
    expect(row('claude_code').textContent).toContain('claude mcp add-json --scope user beadspec -')
    expect(row('claude_code').textContent).toContain('"command": "/usr/bin/beadspec-mcp"')
    expect(argsOf('apply_coding_agent_change')).toEqual([])

    await click(button('Install'))
    expect(argsOf('apply_coding_agent_change')).toEqual([
      { targetPath: PROJECT, agentId: 'claude_code', action: 'install', replaceOwn: false, token: 'demo' },
    ])
    expect(document.querySelector('[data-testid="agent-result-claude_code"]')?.textContent).toContain('Done')
    expect(argsOf('inspect_coding_agents')).toHaveLength(2)
  })

  it('replaces what the person wrote only when they tick it', async () => {
    const { argsOf } = await renderApp(<AgentsPage />, {
      inspect_coding_agents: () => local(),
      preview_coding_agent_change: plan,
      apply_coding_agent_change: () => done,
    })
    await click(button('Install for Pi'))
    expect(row('pi').textContent).toContain('BeadSpec+ leaves it as it is')
    const tick = row('pi').querySelector<HTMLInputElement>('input[type=checkbox]')!
    expect(tick.checked).toBe(false)
    await click(tick)
    expect(row('pi').textContent).toContain('your present settings')
    await click(button('Install'))
    expect(argsOf('apply_coding_agent_change')[0]).toMatchObject({ replaceOwn: true })
  })

  it('keeps the question open and looks again when the change was refused', async () => {
    const { argsOf } = await renderApp(<AgentsPage />, {
      inspect_coding_agents: () => local(),
      preview_coding_agent_change: plan,
      apply_coding_agent_change: () => { throw 'Something changed in the meantime. Nothing was written.' },
    })
    await click(button('Remove BeadSpec+ from Codex'))
    await click(button('Remove'))
    expect(row('codex').querySelector('[role=alert]')?.textContent).toContain('Nothing was written')
    expect(document.querySelector('[data-testid="agent-plan-codex"]')).not.toBeNull()
    expect(argsOf('preview_coding_agent_change')).toHaveLength(2)
  })

  it('says why a change cannot be planned', async () => {
    await renderApp(<AgentsPage />, {
      inspect_coding_agents: () => local(),
      preview_coding_agent_change: () => { throw '~/.codex/config.toml is read-only.' },
    })
    await click(button('Remove BeadSpec+ from Codex'))
    expect(row('codex').textContent).toContain('is read-only')
    expect(queryButton('Remove')).toBeUndefined()
  })

  it('says when there is no server program', async () => {
    const { host } = await renderApp(<AgentsPage />, { inspect_coding_agents: () => buildDemoAgentsReport('no-server') })
    expect(host.querySelector('[data-testid="agents-server-problem"]')).not.toBeNull()
    expect(queryButton('Install for Claude Code')).toBeUndefined()
    expect(button('Remove BeadSpec+ from Codex')).toBeDefined()
  })

  it('offers another try when the computer cannot be reached', async () => {
    const { argsOf } = await renderApp(<AgentsPage />, { inspect_coding_agents: () => { throw 'no answer' } })
    await click(button('Try again'))
    expect(argsOf('inspect_coding_agents')).toHaveLength(2)
  })
})

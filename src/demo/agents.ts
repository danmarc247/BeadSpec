import type { AgentActionKind, AgentId, AgentPlan, CodingAgentsReport } from '../bindings'
import recorded from './agents.json'
import { fail } from './ipc'
import type { DemoOptions } from './options'

/** Written by the Rust test `the_demo_shows_real_reports_and_plans`. */
const DATA = recorded as unknown as {
  report: CodingAgentsReport
  without_server: CodingAgentsReport
  plans: Record<string, AgentPlan>
}

export function buildDemoAgentsReport(mode: DemoOptions['agents'] = 'mixed'): CodingAgentsReport {
  return mode === 'mixed' ? DATA.report : DATA.without_server
}

export function buildDemoAgentPlan(agentId: AgentId, action: AgentActionKind, replaceOwn: boolean): AgentPlan {
  return DATA.plans[`${agentId} ${action} ${replaceOwn}`] ?? fail('The demo has no such change.')
}

export function createAgentsHandlers(mode: DemoOptions['agents']) {
  return {
    inspectCodingAgents: () => buildDemoAgentsReport(mode),
    previewCodingAgentChange: (_path: string | null, agentId: AgentId, action: AgentActionKind, replaceOwn: boolean) =>
      buildDemoAgentPlan(agentId, action, replaceOwn),
    applyCodingAgentChange: () => fail('This is the demo. Changes are shown but not made.'),
  }
}

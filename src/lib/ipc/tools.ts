import type {
  AgentActionKind,
  AgentActionResult,
  AgentApp,
  AgentAppRequest,
  AgentAppsReport,
  AgentId,
  AgentPlan,
  AppRelease,
  CodingAgentsReport,
  ConfirmedAction,
  LatestCheck,
  ProjectToolPins,
  ToolActionResult,
  ToolSetup,
  ToolsEnvironmentReport,
} from '../../bindings'
import { commands, unwrap } from './core'

export function inspectTools(targetPath: string | null, check: LatestCheck): Promise<ToolsEnvironmentReport> {
  return unwrap(commands.inspectTools(targetPath, check))
}

export function readProjectToolPins(projectPath: string): Promise<ProjectToolPins> {
  return unwrap(commands.readProjectToolPins(projectPath))
}

export function checkAppRelease(check: LatestCheck): Promise<AppRelease> {
  return unwrap(commands.checkAppRelease(check))
}

export function planToolSetup(targetPath: string | null, toolIds: string[]): Promise<ToolSetup> {
  return unwrap(commands.planToolSetup(targetPath, toolIds))
}

export function downloadAppUpdate(version: string): Promise<boolean> {
  return unwrap(commands.downloadAppUpdate(version))
}

export function cancelAppUpdate(): Promise<boolean> {
  return commands.cancelAppUpdate()
}

export function listRunningWork(): Promise<string[]> {
  return commands.listRunningWork()
}

export function installAppUpdate(version: string): Promise<null> {
  return unwrap(commands.installAppUpdate(version))
}

export function runToolAction(targetPath: string | null, confirmed: ConfirmedAction): Promise<ToolActionResult> {
  return unwrap(commands.runToolAction(targetPath, confirmed))
}

export function cancelToolAction(): Promise<boolean> {
  return commands.cancelToolAction()
}

export function findAgentApps(targetPath: string | null, apps: AgentApp[]): Promise<AgentAppsReport> {
  return unwrap(commands.findAgentApps(targetPath, apps))
}

export function openInAgentApp(app: AgentApp, request: AgentAppRequest): Promise<null> {
  return unwrap(commands.openInAgentApp(app, request))
}

export function inspectCodingAgents(targetPath: string | null): Promise<CodingAgentsReport> {
  return unwrap(commands.inspectCodingAgents(targetPath))
}

export function previewCodingAgentChange(
  targetPath: string | null,
  agentId: AgentId,
  action: AgentActionKind,
  replaceOwn: boolean,
): Promise<AgentPlan> {
  return unwrap(commands.previewCodingAgentChange(targetPath, agentId, action, replaceOwn))
}

export function applyCodingAgentChange(
  targetPath: string | null,
  agentId: AgentId,
  action: AgentActionKind,
  replaceOwn: boolean,
  token: string,
): Promise<AgentActionResult> {
  return unwrap(commands.applyCodingAgentChange(targetPath, agentId, action, replaceOwn, token))
}

import type { ToolActionKind, ToolActionPlan, ToolStatus, ToolsEnvironmentReport } from '../bindings'

/** A tool with a newer version than the one that is installed. */
export interface ToolUpdate {
  id: string
  name: string
  version: string
}

export type OutdatedLevel = 'slightly' | 'far_behind'

/** An installed tool that is behind the newest or minimum supported version. */
export interface OutdatedTool {
  id: string
  name: string
  installedVersion: string | null
  latestVersion: string | null
  minSupportedVersion: string | null
  level: OutdatedLevel
  required: boolean
}

/** Tools included by default when running dependency-ordered setup for a project. */
export const SETUP_TOOL_IDS: readonly string[] = ['bd', 'openspec', 'gc', 'gitnexus', 'git']

export const hasUpdate = (tool: ToolStatus) =>
  tool.installed && tool.latest_version !== null && tool.latest_version !== tool.installed_version &&
  (tool.status === 'update_available' || tool.status === 'outdated_unsupported')

export const updatesOf = (report: ToolsEnvironmentReport): ToolUpdate[] =>
  report.tools.filter(hasUpdate).map(({ id, name, latest_version }) => ({ id, name, version: latest_version ?? '' }))

export const isRequiredTool = (tool: Pick<ToolStatus, 'group'>) =>
  tool.group === 'core' || tool.group === 'requirement'

export function parseSemver(raw: string | null): [number, number, number] | null {
  if (!raw) return null
  const match = /^v?(\d+)\.(\d+)\.(\d+)/i.exec(raw.trim())
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

export function compareSemver(a: [number, number, number], b: [number, number, number]): number {
  for (let index = 0; index < 3; index++) {
    if (a[index] !== b[index]) return a[index] - b[index]
  }
  return 0
}

export function isBelowMinSupported(installed: string | null, minSupported: string | null): boolean {
  const current = parseSemver(installed)
  const minimum = parseSemver(minSupported)
  return current !== null && minimum !== null && compareSemver(current, minimum) < 0
}

/**
 * Far behind means below the minimum supported version or at least one major version behind.
 * Any other available update is slightly outdated.
 */
export function outdatedLevel(tool: ToolStatus): OutdatedLevel | null {
  if (!tool.installed) return null
  if (tool.status === 'outdated_unsupported') return 'far_behind'
  if (!hasUpdate(tool)) return null
  const installed = parseSemver(tool.installed_version)
  const latest = parseSemver(tool.latest_version)
  if (installed && latest && latest[0] > installed[0]) return 'far_behind'
  return 'slightly'
}

export function outdatedToolsOf(report: ToolsEnvironmentReport): OutdatedTool[] {
  const result: OutdatedTool[] = []
  for (const tool of report.tools) {
    const level = outdatedLevel(tool)
    if (!level) continue
    result.push({
      id: tool.id,
      name: tool.name,
      installedVersion: tool.installed_version,
      latestVersion: tool.latest_version,
      minSupportedVersion: tool.min_supported_version,
      level,
      required: isRequiredTool(tool),
    })
  }
  return result
}

export const farBehindOf = (report: ToolsEnvironmentReport): OutdatedTool[] =>
  outdatedToolsOf(report).filter(tool => tool.level === 'far_behind')

const NO_COMMAND: ToolActionPlan = {
  action: 'restore', supported: false, method: 'unknown', method_label: 'By hand', command_preview: '', manual_command: null,
  needs_first: null, notes: ['The version before the update is not known.'],
}

export const planFor = (tool: ToolStatus, action: ToolActionKind): ToolActionPlan => tool.plans[action] ?? NO_COMMAND

/** The user saw the warning that something is running, so the backend may go on. */
export const showsInterruption = (tool: ToolStatus) => tool.update_warnings.some(({ kind }) => kind === 'running')

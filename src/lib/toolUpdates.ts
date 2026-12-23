import type { ToolActionKind, ToolActionPlan, ToolStatus, ToolsEnvironmentReport } from '../bindings'

/** A tool with a newer version than the one that is installed. */
export interface ToolUpdate {
  id: string
  name: string
  version: string
}

export const hasUpdate = (tool: ToolStatus) =>
  tool.installed && tool.latest_version !== null && tool.latest_version !== tool.installed_version &&
  (tool.status === 'update_available' || tool.status === 'outdated_unsupported')

export const updatesOf = (report: ToolsEnvironmentReport): ToolUpdate[] =>
  report.tools.filter(hasUpdate).map(({ id, name, latest_version }) => ({ id, name, version: latest_version ?? '' }))

const NO_COMMAND: ToolActionPlan = {
  action: 'restore', supported: false, method: 'unknown', method_label: 'By hand', command_preview: '', manual_command: null,
  notes: ['The version before the update is not known.'],
}

export const planFor = (tool: ToolStatus, action: ToolActionKind): ToolActionPlan => tool.plans[action] ?? NO_COMMAND

/** The user saw the warning that something is running, so the backend may go on. */
export const showsInterruption = (tool: ToolStatus) => tool.update_warnings.some(({ kind }) => kind === 'running')

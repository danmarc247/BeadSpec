import type { ActiveFilters } from './filterParser'

export type AppView = 'needs-you' | 'all' | 'focus' | 'ready' | 'progress' | 'health' | 'changes' | 'activity' | 'processes' | 'memory' | 'gascity' | 'tracker'

/** What the OpenSpec view shows. */
export interface OpenSpecState {
  tab?: 'specs'  // omit for the list of changes
  spec?: string  // open main spec
  change?: string  // open change
  section?: 'overview' | 'requirements' | 'code'  // omit to let the change decide
  requirement?: string  // key of the requirement to show first
}

/**
 * View state kept in the URL hash.
 *
 * The open issue is deliberately not part of it: tabs belong to the workspace
 * store and the hash only mirrors the active one. To open an issue use useOpenTask.
 */
export interface AppHashState {
  view?: AppView
  processId?: string
  symbolId?: string   // GitNexus symbol shown in the code flows view
  activityKinds?: string
  activityRange?: 'hour' | 'today' | 'week'
  memoryNamespace?: string
  impactSymbol?: string
  filters?: Record<string, string[] | string>  // e.g. { branch: ['main', 'fix'], search: 'foo' }
  groupBy?: string | null   // serialized GroupConfig, e.g. "field:status", "label:openspec", null
  healthTab?: 'checks' | 'findings' | 'formulas' | 'sessions' | 'reviews'  // sub-tab within health view
  openspec?: OpenSpecState
  gasCity?: string    // folder of the selected Gas City
  gasCityTab?: string // tab id from gas-city/tabs.ts
  trackerRow?: string // selected entry of the issue tracker view: `bead:<id>` or `issue:<key>`
  workspaceScope?: 'off'  // omit from hash when 'on' (default); include as 'off' when disabled
  systemItems?: 'on'      // omit from hash when hidden (default)
}

export const DEFAULT_FILTERS: Record<string, string[] | string> = { status: ['open', 'in_progress'] }

/** The view state of a project that was just opened. A new field has to be listed here too. */
export const NEW_PROJECT_STATE = {
  view: undefined,
  processId: undefined,
  symbolId: undefined,
  activityKinds: undefined,
  activityRange: undefined,
  memoryNamespace: undefined,
  impactSymbol: undefined,
  filters: DEFAULT_FILTERS,
  groupBy: null,
  healthTab: undefined,
  openspec: undefined,
  gasCity: undefined,
  gasCityTab: undefined,
  trackerRow: undefined,
  workspaceScope: undefined,
  systemItems: undefined,
} satisfies Record<keyof AppHashState, unknown>

export function isDefaultStatusFilter(filters: ActiveFilters): boolean {
  return JSON.stringify(filters.status) === JSON.stringify(DEFAULT_FILTERS.status)
}

/** Hash text, without the leading '#'. */
export function encodeHash(state: AppHashState, taskId: string | null = null): string {
  return encodeURIComponent(JSON.stringify(taskId ? { ...state, taskId } : state))
}

export function decodeHash(hash: string): { state: AppHashState; taskId: string | null } {
  try {
    const value: unknown = JSON.parse(decodeURIComponent(hash.replace(/^#/, '')))
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return { state: {}, taskId: null }
    const { taskId, ...state } = value as AppHashState & { taskId?: unknown }
    return { state, taskId: typeof taskId === 'string' && taskId ? taskId : null }
  } catch {
    return { state: {}, taskId: null }
  }
}

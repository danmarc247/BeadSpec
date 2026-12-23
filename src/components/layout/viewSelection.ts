import type { WorkspaceRole } from '../../stores/moduleSettings'

export type TopLevelView =
  | 'needs-you'
  | 'all'
  | 'focus'
  | 'ready'
  | 'progress'
  | 'health'
  | 'changes'
  | 'activity'
  | 'processes'
  | 'memory'
  | 'gascity'
  | 'tracker'

export interface ViewCapabilities {
  has_beads: boolean
  has_openspec: boolean
  has_gas_city: boolean
  has_gitnexus: boolean
  has_git: boolean
}

export interface ViewItem {
  id: TopLevelView
  label: string
  description: string
  feature?: 'openspec' | 'ruflo' | 'gascity' | 'git' | 'tracker'
}

export const ALL_VIEWS: ViewItem[] = [
  { id: 'needs-you', label: 'Needs you', description: 'Questions, decisions and stuck work that wait for a person' },
  { id: 'all', label: 'All', description: 'All tasks across the project' },
  { id: 'focus', label: 'Focus', description: 'Tasks assigned to you' },
  { id: 'ready', label: 'Ready', description: 'Tasks with no blockers' },
  { id: 'progress', label: 'Progress', description: 'How far open plans and items are, and what is active now' },
  { id: 'health', label: 'Health', description: 'Project health and metrics' },
  { id: 'activity', label: 'Activity', description: 'Workflow activity feed' },
  { id: 'processes', label: 'Code flows', description: 'How your code runs, step by step (GitNexus)', feature: 'git' },
  { id: 'memory', label: 'Memory', description: 'Ruflo memory browser', feature: 'ruflo' },
  { id: 'changes', label: 'OpenSpec', description: 'OpenSpec changes browser', feature: 'openspec' },
  { id: 'gascity', label: 'Gas City', description: 'Teams of coding agents and what they are doing', feature: 'gascity' },
  { id: 'tracker', label: 'Issue tracker', description: 'Which bead belongs to which outside issue', feature: 'tracker' },
]

export interface ViewVisibilityContext {
  hasProject: boolean
  openspecEnabled: boolean
  gasCityEnabled: boolean
  gitCodeViewsEnabled: boolean
  rufloAvailable: boolean
  /** Name of the project's issue tracker. Null without one, and while that module is off. */
  trackerName?: string | null
  /** Whether plan documents are open in tabs. */
  hasOpenDocuments?: boolean
  capabilities: ViewCapabilities | null
}

/** Without Beads the work area has no issues to list, so it only shows the open plan documents. */
const DOCUMENTS_VIEW: ViewItem = { id: 'all', label: 'Documents', description: 'Plan documents you have open' }

export function getVisibleViews(ctx: ViewVisibilityContext): ViewItem[] {
  const { hasProject, openspecEnabled, gasCityEnabled, gitCodeViewsEnabled, rufloAvailable, capabilities } = ctx
  const withoutBeads = capabilities !== null && !capabilities.has_beads ? capabilities : null

  return ALL_VIEWS.flatMap(view => {
    if (!hasProject && (view.id === 'needs-you' || view.id === 'activity' || view.id === 'processes' || view.id === 'memory')) return []

    // Global module toggles always take precedence
    if (view.feature === 'openspec' && !openspecEnabled) return []
    if (view.feature === 'gascity' && !gasCityEnabled) return []
    if (view.feature === 'git' && !gitCodeViewsEnabled) return []
    if (view.feature === 'ruflo' && !rufloAvailable) return []
    if (view.feature === 'tracker') return ctx.trackerName && !withoutBeads ? [{ ...view, label: ctx.trackerName }] : []
    if (!withoutBeads) return [view]

    // Without Beads, hide the issue views and the tabs of modules the project does not have
    switch (view.id) {
      case 'all':
        return openspecEnabled && ctx.hasOpenDocuments ? [DOCUMENTS_VIEW] : []
      case 'focus':
      case 'ready':
      case 'health':
        return []
      case 'progress':
        return withoutBeads.has_openspec && openspecEnabled ? [view] : []
      case 'changes':
        return withoutBeads.has_openspec ? [view] : []
      case 'gascity':
        return withoutBeads.has_gas_city ? [view] : []
      case 'processes':
        return withoutBeads.has_gitnexus || withoutBeads.has_git ? [view] : []
      default:
        return [view]
    }
  })
}

/**
 * Picks the best active view when the current view becomes hidden or when
 * landing on a partial (non-Beads) workspace.
 */
export function resolveBestView(
  visibleViews: ViewItem[],
  options: { capabilities: ViewCapabilities | null; role: WorkspaceRole },
): TopLevelView {
  const ids = new Set(visibleViews.map(v => v.id))
  const { capabilities, role } = options

  // Partial project without Beads: land on the project's primary module
  if (capabilities && !capabilities.has_beads) {
    if (capabilities.has_openspec && ids.has('changes')) return 'changes'
    if (capabilities.has_gas_city && ids.has('gascity')) return 'gascity'
    if (capabilities.has_gitnexus && ids.has('processes')) return 'processes'
    if (ids.has('progress')) return 'progress'
    return visibleViews[0]?.id ?? 'all'
  }

  // Managers prefer Progress when redirecting from a hidden view
  if (role === 'manager' && ids.has('progress')) return 'progress'
  if (ids.has('all')) return 'all'
  return visibleViews[0]?.id ?? 'all'
}

export function viewSelectionState(view: TopLevelView): { view: TopLevelView; memoryNamespace?: string } {
  if (view === 'memory') {
    return { view, memoryNamespace: undefined }
  }
  return { view }
}

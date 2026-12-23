import type { WorkspacePreset } from '../../stores/moduleSettings'

export type TopLevelView =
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
  feature?: 'openspec' | 'ruflo' | 'gascity' | 'git'
}

export const ALL_VIEWS: ViewItem[] = [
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
]

export interface ViewVisibilityContext {
  hasProject: boolean
  openspecEnabled: boolean
  gasCityEnabled: boolean
  gitCodeViewsEnabled: boolean
  rufloAvailable: boolean
  capabilities: ViewCapabilities | null
}

export function getVisibleViews(ctx: ViewVisibilityContext): ViewItem[] {
  const { hasProject, openspecEnabled, gasCityEnabled, gitCodeViewsEnabled, rufloAvailable, capabilities } = ctx
  const hasBeads = capabilities === null || capabilities.has_beads
  const partialNoBeads = hasProject && capabilities !== null && !capabilities.has_beads

  return ALL_VIEWS.filter(v => {
    if (!hasProject && (v.id === 'activity' || v.id === 'processes' || v.id === 'memory')) return false

    // Global module toggles always take precedence
    if (v.feature === 'openspec' && !openspecEnabled) return false
    if (v.feature === 'gascity' && !gasCityEnabled) return false
    if (v.feature === 'git' && !gitCodeViewsEnabled) return false
    if (v.feature === 'ruflo' && !rufloAvailable) return false

    // When a partial non-Beads project is open, hide Beads-only views and unrelated module tabs
    if (partialNoBeads) {
      if (v.id === 'all' || v.id === 'focus' || v.id === 'ready' || v.id === 'health') return false
      if (v.id === 'progress') return capabilities.has_openspec && openspecEnabled
      if (v.id === 'changes') return capabilities.has_openspec
      if (v.id === 'gascity') return capabilities.has_gas_city
      if (v.id === 'processes') return capabilities.has_gitnexus || capabilities.has_git
    }

    if (!hasBeads && (v.id === 'all' || v.id === 'focus' || v.id === 'ready' || v.id === 'health')) {
      return false
    }

    return true
  })
}

/**
 * Picks the best active view when the current view becomes hidden or when
 * landing on a partial (non-Beads) workspace.
 */
export function resolveBestView(
  visibleViews: ViewItem[],
  options: { capabilities: ViewCapabilities | null; preset: WorkspacePreset },
): TopLevelView {
  const ids = new Set(visibleViews.map(v => v.id))
  const { capabilities, preset } = options

  // Partial project without Beads: land on the project's primary module
  if (capabilities && !capabilities.has_beads) {
    if (capabilities.has_openspec && ids.has('changes')) return 'changes'
    if (capabilities.has_gas_city && ids.has('gascity')) return 'gascity'
    if (capabilities.has_gitnexus && ids.has('processes')) return 'processes'
    if (ids.has('progress')) return 'progress'
    return visibleViews[0]?.id ?? 'all'
  }

  // PM Mode prefers Progress when redirecting from a hidden view
  if (preset === 'pm' && ids.has('progress')) return 'progress'
  if (ids.has('all')) return 'all'
  return visibleViews[0]?.id ?? 'all'
}

export function viewSelectionState(view: TopLevelView): { view: TopLevelView; memoryNamespace?: string } {
  if (view === 'memory') {
    return { view, memoryNamespace: undefined }
  }
  return { view }
}

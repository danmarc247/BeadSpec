import { isAdvancedView } from '../../lib/advancedMode'
import { tabKey, type TabKey, type TopLevelView } from '../../lib/tabs'
import type { WorkspaceRole } from '../../stores/moduleSettings'
import type { IconName } from '../ui/Icon'

export type { TopLevelView }

export interface ViewCapabilities {
  has_beads: boolean
  has_openspec: boolean
  has_gas_city: boolean
  has_gitnexus: boolean
  has_git: boolean
}

export type ViewGroup = 'work' | 'insights' | 'modules'
export type SidebarGroup = 'work' | 'planning' | 'automation' | 'code'

export const SIDEBAR_GROUPS: ReadonlyArray<{ id: SidebarGroup; label: string }> = [
  { id: 'work', label: 'Work' },
  { id: 'planning', label: 'Planning' },
  { id: 'automation', label: 'Automation' },
  { id: 'code', label: 'Code' },
]

export const VIEW_ICON: Record<TopLevelView, IconName> = {
  'needs-you': 'Bell',
  all: 'ListTodo',
  focus: 'User',
  ready: 'CircleCheck',
  board: 'Columns3',
  progress: 'Gauge',
  costs: 'BarChart3',
  health: 'Activity',
  activity: 'Clock',
  processes: 'GitBranch',
  memory: 'Brain',
  changes: 'FileText',
  gascity: 'Bot',
  tracker: 'Link2',
  'past-sessions': 'TextSearch',
}

export interface ViewItem {
  id: TopLevelView
  label: string
  description: string
  group: ViewGroup
  sidebarGroup: SidebarGroup
  feature?: 'openspec' | 'ruflo' | 'gascity' | 'git' | 'tracker' | 'sessions'
}

export const ALL_VIEWS: ViewItem[] = [
  { id: 'needs-you', label: 'Needs you', description: 'Questions, decisions and stuck work that wait for a person', group: 'work', sidebarGroup: 'work' },
  { id: 'all', label: 'All', description: 'All tasks across the project', group: 'work', sidebarGroup: 'work' },
  { id: 'focus', label: 'Focus', description: 'Tasks assigned to you', group: 'work', sidebarGroup: 'work' },
  { id: 'ready', label: 'Ready', description: 'Tasks with no blockers', group: 'work', sidebarGroup: 'work' },
  { id: 'board', label: 'Board', description: 'Issues as cards in columns, by status, assignee, priority or plan', group: 'work', sidebarGroup: 'work' },
  { id: 'progress', label: 'Progress', description: 'How far open plans and items are, and what is active now', group: 'insights', sidebarGroup: 'planning' },
  { id: 'costs', label: 'Costs', description: 'Spend, token efficiency, abandoned specs, and quick wins', group: 'insights', sidebarGroup: 'planning' },
  { id: 'health', label: 'Health', description: 'Checks, formulas, sessions and reviews', group: 'insights', sidebarGroup: 'automation' },
  { id: 'activity', label: 'Activity', description: 'What happened, newest first', group: 'insights', sidebarGroup: 'automation' },
  { id: 'processes', label: 'Code flows', description: 'How your code runs, step by step (GitNexus)', group: 'modules', sidebarGroup: 'code', feature: 'git' },
  { id: 'memory', label: 'Memory', description: 'Notes that coding agents saved', group: 'modules', sidebarGroup: 'automation', feature: 'ruflo' },
  { id: 'changes', label: 'OpenSpec', description: 'Written plans and what they change', group: 'modules', sidebarGroup: 'planning', feature: 'openspec' },
  { id: 'gascity', label: 'Gas City', description: 'Teams of coding agents and what they are doing', group: 'modules', sidebarGroup: 'automation', feature: 'gascity' },
  { id: 'tracker', label: 'Issue tracker', description: 'Which bead belongs to which outside issue', group: 'modules', sidebarGroup: 'planning', feature: 'tracker' },
  { id: 'past-sessions', label: 'Past sessions', description: 'Search in earlier sessions of coding agents (CASS)', group: 'modules', sidebarGroup: 'automation', feature: 'sessions' },
]

/** Views the server of the Web View has the data for. The others would look empty there, or not set up. */
const WEB_VIEWS: ReadonlySet<TopLevelView> = new Set<TopLevelView>(['needs-you', 'all', 'focus', 'ready', 'board', 'progress', 'changes', 'costs', 'gascity'])

export interface ViewContext {
  browser?: boolean
  hasProject: boolean
  openspecEnabled: boolean
  gasCityEnabled: boolean
  gitCodeViewsEnabled: boolean
  /** Overrides GitNexus Code flows separately from Git views when specified. */
  gitnexusEnabled?: boolean
  rufloEnabled: boolean
  /** Whether Ruflo is installed where the project is. */
  rufloAvailable: boolean
  role: WorkspaceRole
  /** Name of the project's issue tracker. Null without one, and while that module is off. */
  trackerName?: string | null
  /** Whether the search in past sessions is switched on. */
  sessionSearchEnabled?: boolean
  /** Whether plan documents are open in tabs. */
  hasOpenDocuments?: boolean
  /** Whether power-user views (Health, Activity, Memory, Code flows, Past sessions) appear in the sidebar. */
  advancedMode?: boolean
  /** Collapse All, Focus, Ready, and Board into a single Work entry in the sidebar. */
  unifiedWorkNav?: boolean
  capabilities: ViewCapabilities | null
}

export interface AvailableView extends ViewItem {
  /** Opened by links and the command palette only. */
  unlisted?: boolean
}

/** Without Beads the work area has no issues to list, so it only shows the open plan documents. */
const DOCUMENTS_VIEW: ViewItem = { id: 'all', label: 'Documents', description: 'Plan documents you have open', group: 'work', sidebarGroup: 'work' }

/** Every view whose part is on. One whose tool is missing or not set up is among them, because it explains that. */
export function getAvailableViews(ctx: ViewContext): AvailableView[] {
  const { hasProject, capabilities, advancedMode = true, unifiedWorkNav = false } = ctx
  const withoutBeads = capabilities !== null && !capabilities.has_beads
  const gitnexusEnabled = ctx.gitnexusEnabled ?? ctx.gitCodeViewsEnabled
  const isOn = { openspec: ctx.openspecEnabled, gascity: ctx.gasCityEnabled, git: ctx.gitCodeViewsEnabled, ruflo: ctx.rufloEnabled, tracker: Boolean(ctx.trackerName), sessions: Boolean(ctx.sessionSearchEnabled) }
  const withAdvanced = (view: AvailableView): AvailableView =>
    !advancedMode && isAdvancedView(view.id) ? { ...view, unlisted: true } : view

  return ALL_VIEWS.flatMap((view): AvailableView[] => {
    if (ctx.browser && !WEB_VIEWS.has(view.id)) return []
    if (ctx.browser && view.id === 'gascity' && !capabilities?.has_gas_city) return []
    if (view.id === 'processes') return hasProject && gitnexusEnabled ? [withAdvanced(view)] : []
    if (view.feature && !isOn[view.feature]) return []
    switch (view.id) {
      case 'needs-you':
      case 'activity':
      case 'past-sessions':
        return hasProject ? [withAdvanced(view)] : []
      case 'memory':
        // Notes of agents are rarely what a manager looks for, so without Ruflo it is not advertised there.
        return hasProject ? [withAdvanced({ ...view, unlisted: !ctx.rufloAvailable && ctx.role === 'manager' })] : []
      case 'all': {
        if (withoutBeads && ctx.openspecEnabled && ctx.hasOpenDocuments) return [DOCUMENTS_VIEW]
        return [unifiedWorkNav ? { ...view, label: 'Work', description: 'All, Focus, Ready, and Board in one place' } : view]
      }
      case 'focus':
      case 'ready':
      case 'board':
        // One tab is enough to say that the project has no Beads.
        return [withAdvanced({ ...view, unlisted: withoutBeads || unifiedWorkNav })]
      case 'health':
        return [withAdvanced({ ...view, unlisted: withoutBeads })]
      case 'progress':
      case 'costs':
        return withoutBeads && !(capabilities.has_openspec && ctx.openspecEnabled) ? [] : [view]
      case 'tracker':
        return withoutBeads ? [] : [{ ...view, label: ctx.trackerName ?? view.label }]
      default:
        return [view]
    }
  })
}

export interface ChosenViews {
  /** For the navigation: the views that are on, and the open one. */
  views: ViewItem[]
  /** Everything that links and the command palette can open. */
  reachable: ViewItem[]
  /** The navigation as it is when no unlisted or hidden view is open. */
  listed: ViewItem[]
  activeView: TopLevelView
  /** Whether the open view was switched off by the user. */
  isHidden: boolean
}

export function chooseViews(ctx: ViewContext, { requested, hidden }: { requested: TopLevelView | undefined; hidden: readonly TabKey[] }): ChosenViews {
  const reachable = getAvailableViews(ctx)
  const usual = reachable.filter(view => !view.unlisted)
  const on = usual.filter(view => !hidden.includes(tabKey('view', view.id)))
  // Hidden tabs count for every project, and this one may have no others.
  const listed = on.length > 0 ? on : usual.slice(0, 1)
  const isListed = (id: TopLevelView) => listed.some(view => view.id === id)
  const hasBeads = ctx.capabilities?.has_beads ?? true
  const isUnifiedSubView = (id: TopLevelView) =>
    Boolean(ctx.unifiedWorkNav) && isListed('all') && (id === 'focus' || id === 'ready' || id === 'board')

  const activeView = requested && reachable.some(view => view.id === requested) ? requested
    : !requested && hasBeads && isListed('all') ? 'all'
    : resolveBestView(listed, ctx)
  return {
    reachable, listed, activeView,
    views: reachable.filter(view => isListed(view.id) || (view.id === activeView && !isUnifiedSubView(view.id))),
    isHidden: !isListed(activeView) && !isUnifiedSubView(activeView) && hidden.includes(tabKey('view', activeView)),
  }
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
    if (ids.has('all')) return 'all'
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

import type { ReadyIssue, Task } from '../bindings'
import { applyFilters, filterAndCountCoreFacets, hasActiveFilters, type ActiveFilters, type CoreFacetCounts } from './filterParser'
import { isDefaultStatusFilter } from './hashState'
import { NO_RUNS, countInRuns, workflowRuns, type RunMap } from './workflowRuns'

export interface TaskViewInput {
  /** Every issue of the project. */
  tasks: Task[]
  /** What Beads reports as ready; only given in the Ready view. */
  ready?: Task[]
  /** Whose issues to list; only given in the Focus view. */
  actor?: string
  filters: ActiveFilters
  /** Labels that tie an issue to this checkout. */
  scopeLabels: string[]
  scopeOn: boolean
  showSystem: boolean
  /** Show each workflow run as one row. Changes no count and no filter. */
  foldRuns: boolean
  /** The issues that changed since the user last looked at them. */
  changed?: { has: (id: string) => boolean }
  /** Lists these issues only, whatever their status. */
  only?: ReadonlySet<string> | null
  /** Leaves out the usual status filter. A status that the user picked still applies. */
  everyStatus?: boolean
}

export interface TaskView {
  /** Issues of the project, without Beads' own records unless they are shown. */
  projectTasks: Task[]
  /** What this view covers before scope and filters. */
  viewTasks: Task[]
  /** What the filters choose from; the base for every count next to a filter. */
  candidates: Task[]
  /** The rows to list. */
  visible: Task[]
  /** Single-pass facet counts for status, priority, due, and paused across FilterBar and KpiBar. */
  facets: CoreFacetCounts
  /** The filters in force, which can be fewer than the ones stored. */
  filters: ActiveFilters
  /** False when no issue carries the workspace labels, so scope would hide everything. */
  scopeUsable: boolean
  scopeApplied: boolean
  /** Matching issues that only the workspace scope keeps out. */
  hiddenByScope: number
  systemCount: number
  /** The workflow runs to fold, by id. Empty when their steps are listed separately. */
  runs: RunMap
  /** The rows of `visible` that belong to a workflow run, and the number of these runs. */
  inRuns: { issues: number; runs: number }
  /** Changed issues of this view that the filters would show, apart from the usual status filter. */
  changedCount: number
}

function hasAllLabels(task: Task, labels: string[]): boolean {
  return labels.every(label => task.labels.includes(label))
}

function isAssignedTo(task: Task, actor: string): boolean {
  const name = actor.trim().toLowerCase()
  if (!name) return false
  return task.assignee?.toLowerCase() === name || task.labels.some(l => l.toLowerCase() === `assignee:${name}`)
}

/** Everything the list, the filter bar and the header show, from one set of rules. */
export function buildTaskView(input: TaskViewInput): TaskView {
  const { tasks, ready, actor, scopeLabels, scopeOn, showSystem, foldRuns, changed, only, everyStatus } = input
  const shown = (list: Task[]) => showSystem ? list : list.filter(t => !t.is_system)

  const projectTasks = shown(tasks)
  let viewTasks = ready ? shown(ready) : projectTasks
  if (actor !== undefined) viewTasks = viewTasks.filter(t => isAssignedTo(t, actor))

  // Beads already decided which statuses are ready, so only a status the user picked applies.
  const { status, ...otherFilters } = input.filters
  // A changed issue may be closed by now, which is what the user wants to see.
  const withoutDefault = isDefaultStatusFilter(input.filters) ? otherFilters : { ...otherFilters, status }
  const filters = ready || only || everyStatus ? withoutDefault : { ...otherFilters, status }

  const scopeUsable = scopeLabels.length > 0 && projectTasks.some(t => hasAllLabels(t, scopeLabels))
  const scopeApplied = scopeOn && scopeUsable
  const inScope = scopeApplied ? viewTasks.filter(t => hasAllLabels(t, scopeLabels)) : viewTasks
  const candidates = only ? inScope.filter(t => only.has(t.id)) : inScope
  const { visible, facets } = filterAndCountCoreFacets(candidates, filters)
  const runs = workflowRuns(tasks)

  return {
    projectTasks,
    viewTasks,
    candidates,
    visible,
    facets,
    filters,
    scopeUsable,
    scopeApplied,
    hiddenByScope: scopeApplied && !only ? applyFilters(viewTasks, filters).length - visible.length : 0,
    systemCount: (ready ?? tasks).filter(t => t.is_system).length,
    runs: foldRuns ? runs : NO_RUNS,
    inRuns: countInRuns(visible, runs),
    changedCount: changed ? applyFilters(inScope.filter(t => changed.has(t.id)), withoutDefault).length : 0,
  }
}

let lastInput: TaskViewInput | undefined
let lastView: TaskView | undefined

/** `buildTaskView`, worked out once for the list and the header, which ask the same at the same time. */
export function sharedTaskView(input: TaskViewInput): TaskView {
  const isSame = lastInput !== undefined && (Object.keys(input) as Array<keyof TaskViewInput>).every(key => key === 'scopeLabels'
    ? input.scopeLabels.join('\n') === lastInput!.scopeLabels.join('\n')
    : input[key] === lastInput![key])
  if (!isSame || !lastView) lastView = buildTaskView(input)
  lastInput = input
  return lastView
}

export type ListState =
  | 'no-project' | 'loading' | 'error' | 'empty-project'
  | 'all-finished' | 'nothing-ready' | 'nothing-assigned' | 'nothing-changed' | 'no-match' | 'list'

/** All work of this view is closed, and nothing but the default status filter hides it. */
function isAllFinished(mode: 'all' | 'focus' | 'ready', { projectTasks, viewTasks, filters: { status, ...others } }: TaskView): boolean {
  // The Ready view never lists closed issues, so there the project decides, and the default status is not applied.
  const work = mode === 'ready' ? projectTasks : viewTasks
  const isDefault = mode === 'ready' ? status === undefined : isDefaultStatusFilter({ status })
  return isDefault && !hasActiveFilters(others) && work.length > 0 && work.every(task => task.status === 'closed')
}

/** Which one of its states the issue list is in. */
export function listState({ hasProject, isLoading, failed, mode, view, changedOnly = false }: {
  hasProject: boolean
  isLoading: boolean
  /** The load failed and there is nothing older to show. */
  failed: boolean
  mode: 'all' | 'focus' | 'ready'
  view: TaskView
  /** The list is limited to changed issues. */
  changedOnly?: boolean
}): ListState {
  if (!hasProject) return 'no-project'
  if (failed) return 'error'
  if (isLoading) return 'loading'
  if (view.visible.length > 0) return 'list'
  if (view.projectTasks.length === 0) return 'empty-project'
  if (changedOnly && view.candidates.length === 0) return 'nothing-changed'
  if (isAllFinished(mode, view)) return 'all-finished'
  if (view.viewTasks.length === 0 && mode === 'ready') return 'nothing-ready'
  if (view.viewTasks.length === 0 && mode === 'focus') return 'nothing-assigned'
  return 'no-match'
}

export interface TaskRef { id: string; title: string }

export interface ReadyNote {
  text: string | null
  unblockedBy: TaskRef[]
  unblocks: TaskRef[]
}

/** The short reason shown under a ready issue. Ids that are not listed anywhere are left out. */
export function readyNote(issue: ReadyIssue, tasksById: ReadonlyMap<string, Task>): ReadyNote {
  const resolve = (ids: string[]) => ids.flatMap(id => {
    const task = tasksById.get(id)
    return task ? [{ id, title: task.title }] : []
  })
  const unblockedBy = resolve(issue.unblocked_by)
  return {
    // Naming the closed blockers says more than Beads' own sentence about them.
    text: unblockedBy.length > 0 ? null : issue.reason === 'no blocking dependencies' ? 'No blockers' : issue.reason,
    unblockedBy,
    unblocks: resolve(issue.unblocks),
  }
}


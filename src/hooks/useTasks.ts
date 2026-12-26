import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { commands, unwrap } from '../ipc'
import type { ReadyIssue, Task } from '../bindings'
import { useAppStateValue } from '../contexts/HashStateContext'
import { useSettings } from '../contexts/SettingsContext'
import type { ActiveFilters } from '../lib/filterParser'
import { oncePer } from '../lib/oncePer'
import { listState, sharedTaskView } from '../lib/taskView'
import { useBoard } from '../stores/board'
import { useChangedOnly } from '../stores/changedOnly'
import { isGitContextKey, useGitViews } from '../stores/moduleSettings'
import { useActiveProject, useHasBeads, useProjectStore, useWorkspaceContext } from './useProject'
import { useUnseenIssues } from './useUnseen'
import { issueListKey } from '../lib/issueCache'

const NO_TASKS: Task[] = []
const NO_READY: ReadyIssue[] = []
const NONE: ReadonlySet<string> = new Set()
const NO_FILTERS: ActiveFilters = {}

// Shared, because `sharedTaskView` compares its input by identity.
const tasksOf = oncePer((ready: ReadyIssue[]) => ready.map(({ task }) => task))
const withoutGitFilters = oncePer((filters: ActiveFilters): ActiveFilters =>
  Object.fromEntries(Object.entries(filters).filter(([key]) => !isGitContextKey(key))))

function useTasksQuery() {
  const project = useActiveProject()
  const hasBeads = useHasBeads()
  return {
    queryKey: issueListKey(project),
    queryFn: () => unwrap(commands.listTasks(project!, null, null, null, null, null)),
    enabled: !!project && hasBeads,
    staleTime: 30_000,
  }
}

/** Every issue of the active project. Filtering happens in lib/taskView, on this one copy. */
export function useTasks() {
  const { data, isLoading, error, refetch } = useQuery(useTasksQuery())
  const allTasks = data?.tasks ?? NO_TASKS
  return {
    allTasks,
    totalCount: data?.total_count ?? allTasks.length,
    revision: data?.revision ?? 0,
    hasData: data !== undefined,
    isLoading,
    error,
    refetch,
  }
}

/** Something read from all issues. The component renders again only when that changes, not with every issue. */
export function useTasksValue<T>(select: (tasks: Task[]) => T): T {
  const { data } = useQuery({ ...useTasksQuery(), select: ({ tasks }) => select(tasks) })
  return data === undefined ? select(NO_TASKS) : data
}

/** The issues Beads itself reports as ready. */
export function useReadyIssues(enabled: boolean) {
  const project = useActiveProject()
  const hasBeads = useHasBeads()
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['ready', project],
    queryFn: () => unwrap(commands.listReadyIssues(project!)),
    enabled: enabled && !!project && hasBeads,
    staleTime: 30_000,
  })
  return { readyIssues: data ?? NO_READY, hasData: data !== undefined, isLoading, error, refetch }
}

/** The issues of the current view with its filters, plus the state the list should show. */
export function useTaskView() {
  const project = useActiveProject()
  const connecting = useProjectStore(s => s.connecting !== null)
  const workspace = useWorkspaceContext()
  const requested = useAppStateValue(state => state.view)
  const storedFilters = useAppStateValue(state => state.filters)
  const scopeOff = useAppStateValue(state => state.workspaceScope === 'off')
  const showSystem = useAppStateValue(state => state.systemItems === 'on')
  const foldRuns = useAppStateValue(state => state.workflowSteps !== 'separate')
  const changedOnly = useAppStateValue(state => state.changedOnly === 'on')
  const { byId: changed, isKnown: changesKnown } = useUnseenIssues()
  // Filled by the panel of the list, right after the changes are known.
  const kept = useChangedOnly(state => (state.project === project ? state.ids : null))
  const only = changedOnly ? kept ?? NONE : null
  const { settings } = useSettings()
  const gitViews = useGitViews()
  // The columns show the statuses, so the usual status filter would only leave out columns.
  const everyStatus = useBoard(state => state.by === 'status') && requested === 'board'
  const mode = requested === 'ready' || requested === 'focus' ? requested : 'all'
  const isReady = mode === 'ready'

  const all = useTasks()
  const ready = useReadyIssues(isReady)
  const { allTasks } = all
  const { readyIssues } = ready
  const actor = mode === 'focus' ? settings.actor : undefined

  // Filters on branch, worktree and repo wait, unseen, until Git details are shown again.
  const filters = gitViews ? storedFilters ?? NO_FILTERS : withoutGitFilters(storedFilters ?? NO_FILTERS)

  const view = useMemo(() => sharedTaskView({
    tasks: allTasks,
    ready: isReady ? tasksOf(readyIssues) : undefined,
    actor,
    filters,
    scopeLabels: workspace ? [workspace.label_worktree, workspace.label_repo] : [],
    scopeOn: gitViews && !scopeOff,
    showSystem,
    foldRuns,
    changed,
    only,
    everyStatus,
  }), [allTasks, readyIssues, isReady, actor, workspace, gitViews, filters, scopeOff, showSystem, foldRuns, changed, only, everyStatus])

  const hasData = all.hasData && (!isReady || ready.hasData)
  const error = all.error ?? (isReady ? ready.error : null)

  return {
    ...view,
    mode,
    changedOnly,
    readyIssues,
    error,
    listState: listState({
      hasProject: project !== null || connecting,
      isLoading: connecting || all.isLoading || (isReady && ready.isLoading) || (changedOnly && !changesKnown && !kept && !all.error),
      failed: error !== null && !hasData,
      mode,
      view,
      changedOnly,
    }),
    retry: () => {
      void all.refetch()
      if (isReady) void ready.refetch()
    },
  }
}

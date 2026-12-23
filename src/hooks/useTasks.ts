import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { commands, unwrap } from '../ipc'
import { useActiveProject, useWorkspaceContext } from './useProject'
import { useAppState } from '../contexts/HashStateContext'
import { applyFilters, deserializeGroupConfig } from '../lib/filterParser'
import type { GroupConfig } from '../lib/filterParser'
import type { Task } from '../bindings'

export interface TaskQueryParams {
  statusFilter?: string[] | null
  labelFilter?: string[] | null
  sortCol?: string | null
  sortDir?: string | null
}

/** Exported so tests can verify key construction without rendering. */
export function buildTaskQueryKey(projectId: string, params: TaskQueryParams) {
  return [
    'tasks',
    projectId,
    {
      statusFilter: params.statusFilter ?? null,
      labelFilter: params.labelFilter ?? null,
      sortCol: params.sortCol ?? null,
      sortDir: params.sortDir ?? null,
    },
  ] as const
}

const UNFILTERED_PARAMS: TaskQueryParams = {
  statusFilter: null,
  labelFilter: null,
  sortCol: null,
  sortDir: null,
}

const EMPTY_TASKS: Task[] = []
const EMPTY_FILTERS: Record<string, string[] | string> = {}

export function useTasks() {
  const project = useActiveProject()
  const { state } = useAppState()
  const activeFilters: Record<string, string[] | string> = state.filters ?? EMPTY_FILTERS
  const workspaceContext = useWorkspaceContext()

  // Fetch all tasks once per project from the shared Rust snapshot so faceted counts
  // (e.g. Closed, Blocked, Deferred) stay accurate under any active filter and toggling
  // status/label filters requires zero extra backend calls.
  const queryKey = project ? buildTaskQueryKey(project, UNFILTERED_PARAMS) : ['tasks', null]

  const { data, isLoading, error } = useQuery({
    queryKey,
    queryFn: () => unwrap(commands.listTasks(project!, null, null, null, null, null)),
    enabled: !!project,
    staleTime: 30_000,
  })

  const allTasks: Task[] = data?.tasks ?? EMPTY_TASKS
  const totalCount: number = data?.total_count ?? allTasks.length
  const revision: number = data?.revision ?? 0

  // Build workspace filter: scope is 'on' unless explicitly set to 'off' in hash
  const workspaceScope = state.workspaceScope === 'off' ? 'off' : 'on'
  const worktreeLabel = workspaceContext?.label_worktree ?? null
  const repoLabel = workspaceContext?.label_repo ?? null
  const workspaceLabels = useMemo(
    () => (worktreeLabel && repoLabel ? [worktreeLabel, repoLabel] : []),
    [worktreeLabel, repoLabel],
  )

  const filteredTasks = useMemo(
    () =>
      applyFilters(allTasks, activeFilters, {
        labels: workspaceLabels,
        enabled: workspaceScope === 'on' && workspaceLabels.length > 0,
      }),
    [allTasks, activeFilters, workspaceLabels, workspaceScope],
  )

  return { allTasks, filteredTasks, isLoading, error, activeFilters, totalCount, revision }
}

/**
 * Reads the groupBy field from hash state and returns the typed GroupConfig.
 * Gracefully degrades to null (flat list) for any unrecognized value.
 */
export function useGroupBy(): GroupConfig {
  const { state } = useAppState()
  return deserializeGroupConfig(state.groupBy)
}

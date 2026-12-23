import { useQuery } from '@tanstack/react-query'
import { getTaskSummaries } from '../ipc'
import { useActiveProject } from './useProject'

export interface TaskSummary {
  id: string
  title: string
  status: string
  priority: number
}

export interface LineageResult {
  /** Direct dependencies with status === 'closed' — these are what unblocked this task */
  unblockedBy: TaskSummary[]
  /** All direct dependents of this task — tasks this one will unblock */
  unblocks: TaskSummary[]
  isLoading: boolean
}

/**
 * Fetches dependency lineage for a single ready-task row using batched
 * `get_task_summaries` reads over the shared Rust snapshot (0 `bd show` calls).
 */
export function useLineageForTask(
  taskId: string,
  options: { enabled: boolean }
): LineageResult {
  const project = useActiveProject()
  const enabled = options.enabled && !!project && !!taskId

  const { data, isLoading } = useQuery({
    queryKey: ['task-summaries', project, 'lineage', taskId],
    queryFn: async () => {
      const selfRes = await getTaskSummaries(project!, [taskId])
      const self = selfRes.tasks[0]
      if (!self) return { unblockedBy: [] as TaskSummary[], unblocks: [] as TaskSummary[] }
      const neighborIds = [...new Set([...self.dependencies, ...self.dependents])]
      if (neighborIds.length === 0) {
        return { unblockedBy: [] as TaskSummary[], unblocks: [] as TaskSummary[] }
      }
      const neighborsRes = await getTaskSummaries(project!, neighborIds)
      const byId = new Map(neighborsRes.tasks.map(t => [t.id, t]))

      const unblockedBy: TaskSummary[] = self.dependencies
        .map(id => byId.get(id))
        .filter((d): d is NonNullable<typeof d> => d !== undefined && d.status === 'closed')
        .map(d => ({ id: d.id, title: d.title, status: d.status, priority: d.priority }))

      const unblocks: TaskSummary[] = self.dependents
        .map(id => byId.get(id))
        .filter((d): d is NonNullable<typeof d> => d !== undefined)
        .map(d => ({ id: d.id, title: d.title, status: d.status, priority: d.priority }))

      return { unblockedBy, unblocks }
    },
    enabled,
    staleTime: 60_000,
  })

  return {
    unblockedBy: data?.unblockedBy ?? [],
    unblocks: data?.unblocks ?? [],
    isLoading,
  }
}

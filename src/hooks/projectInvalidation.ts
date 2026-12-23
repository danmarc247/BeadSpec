import type { QueryClient } from '@tanstack/react-query'

const PER_TASK_FAMILIES = new Set([
  'task', 'task-history', 'doltHistory',
])

const ISSUE_QUERY_FAMILIES = new Set([
  'tasks', 'task', 'task-history', 'doltHistory', 'task-summaries', 'task-counts', 'store-health',
  'search', 'breadcrumb-titles', 'lineage-deps', 'lineage-dependents', 'dep-graph',
  'epicSnapshot', 'epicChildren',
  'openspec-change-summaries', 'openspec-beads-progress', 'openspec-dependencies',
  'openspec-progress', 'openspec-changes', 'openspec-artifact', 'openspec-doc',
  'worker-findings', 'activity-feed', 'gitnexus-process-issues', 'human-queue',
])

/** Reconcile every projection of issue state without refreshing another workspace. */
export function invalidateProjectData(client: QueryClient, project: string) {
  return client.invalidateQueries({
    predicate: query => query.queryKey[1] === project && ISSUE_QUERY_FAMILIES.has(String(query.queryKey[0])),
  })
}

/**
 * Reconcile after `tasks_changed` for specific issue IDs: refreshes list/summary
 * queries and ONLY the per-task detail/history caches for the listed IDs.
 */
export function invalidateChangedTasks(client: QueryClient, project: string, taskIds: string[]) {
  if (taskIds.length === 0) return invalidateProjectData(client, project)
  const changed = new Set(taskIds)
  return client.invalidateQueries({
    predicate: query => {
      if (query.queryKey[1] !== project) return false
      const family = String(query.queryKey[0])
      if (!ISSUE_QUERY_FAMILIES.has(family)) return false
      if (PER_TASK_FAMILIES.has(family)) {
        return changed.has(String(query.queryKey[2] ?? ''))
      }
      return true
    },
  })
}

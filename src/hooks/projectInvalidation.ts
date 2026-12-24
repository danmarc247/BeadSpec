import type { QueryClient } from '@tanstack/react-query'
import type { TraceSubject } from '../bindings'

const PER_TASK_FAMILIES = new Set([
  'task', 'task-history', 'doltHistory',
])

const ISSUE_QUERY_FAMILIES = new Set([
  'tasks', 'ready', 'task', 'task-history', 'doltHistory', 'task-summaries', 'task-counts', 'store-health',
  'search', 'breadcrumb-titles', 'lineage-deps', 'lineage-dependents', 'dep-graph',
  'epicSnapshot', 'epicChildren',
  'ready-issues', 'progress', 'progress-dashboard', 'reviews',
  'openspec-change-summaries', 'openspec-beads-progress', 'openspec-dependencies',
  'openspec-progress', 'openspec-changes', 'openspec-artifact', 'openspec-doc', 'openspec-specs',
  'spec-change', 'spec-review', 'spec-plan', 'spec-differences', 'spec-list',
  'worker-findings', 'activity-feed', 'gitnexus-process-issues', 'needs-you', 'needs-you-replies', 'needs-you-waiting', 'tracker-beads',
  'unseen-issues', 'unseen-plans',
])

export function isProjectDataQuery(project: string, queryKey: readonly unknown[]): boolean {
  return queryKey[1] === project && ISSUE_QUERY_FAMILIES.has(String(queryKey[0]))
}

/** Linked commits and pull requests of a changed issue: its labels and external reference decide about them. */
function isLinkedCodeOf(changed: ReadonlySet<string>, queryKey: readonly unknown[]): boolean {
  if (queryKey[0] !== 'trace-commits' && queryKey[0] !== 'trace-pulls') return false
  const subject = queryKey[2] as TraceSubject
  return subject.kind === 'issue' && changed.has(subject.id)
}

/** Reconcile every projection of Beads and OpenSpec state without refreshing another workspace. */
export function invalidateProjectData(client: QueryClient, project: string) {
  return client.invalidateQueries({
    predicate: query => isProjectDataQuery(project, query.queryKey),
  })
}

/**
 * The open issues that commits mention. Reading them searches the whole git history, so this is
 * left to changes made here, instead of every change of an issue.
 */
export const refreshMentioned = (client: QueryClient, project: string) =>
  client.invalidateQueries({ queryKey: ['needs-you-mentioned', project] })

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
      if (isLinkedCodeOf(changed, query.queryKey)) return true
      const family = String(query.queryKey[0])
      if (!ISSUE_QUERY_FAMILIES.has(family)) return false
      if (PER_TASK_FAMILIES.has(family)) {
        return changed.has(String(query.queryKey[2] ?? ''))
      }
      return true
    },
  })
}

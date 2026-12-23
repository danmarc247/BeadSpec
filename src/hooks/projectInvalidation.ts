import type { QueryClient } from '@tanstack/react-query'

const ISSUE_QUERY_FAMILIES = new Set([
  'tasks', 'ready', 'task', 'task-history', 'doltHistory', 'search', 'breadcrumb-titles',
  'lineage-deps', 'lineage-dependents', 'dep-graph', 'epicSnapshot', 'epicChildren',
  'ready-issues', 'progress-dashboard', 'reviews',
  'openspec-beads-progress', 'openspec-dependencies', 'openspec-progress',
  'openspec-changes', 'openspec-artifact', 'openspec-doc', 'openspec-specs',
  'spec-change', 'spec-review', 'spec-plan', 'spec-list',
  'worker-findings', 'activity-feed', 'gitnexus-process-issues', 'human-queue',
])

export function isProjectDataQuery(project: string, queryKey: readonly unknown[]): boolean {
  return queryKey[1] === project && ISSUE_QUERY_FAMILIES.has(String(queryKey[0]))
}

/** Reconcile every projection of Beads and OpenSpec state without refreshing another workspace. */
export function invalidateProjectData(client: QueryClient, project: string) {
  return client.invalidateQueries({
    predicate: query => isProjectDataQuery(project, query.queryKey),
  })
}

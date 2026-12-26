import type { Query, QueryClient } from '@tanstack/react-query'
import type { TasksResponse, TraceSubject } from '../bindings'
import type { Changes } from './changeCollector'
import { issueListKey } from '../lib/issueCache'

const PER_TASK_FAMILIES = new Set([
  'task', 'task-history', 'doltHistory',
])

/** Everything that shows issues, or plans together with their issues. */
export const ISSUE_QUERY_FAMILIES: ReadonlySet<string> = new Set([
  'tasks', 'ready', 'task', 'task-history', 'doltHistory', 'task-summaries', 'store-health',
  'search', 'breadcrumb-titles', 'dep-graph',
  'epicSnapshot', 'epicChildren',
  'progress', 'reviews',
  'openspec-change-summaries', 'openspec-beads-progress',
  'openspec-progress', 'openspec-changes', 'openspec-artifact', 'openspec-doc',
  'spec-change', 'spec-review', 'spec-plan', 'spec-differences', 'spec-list',
  'worker-findings', 'activity-feed', 'gitnexus-process-issues', 'needs-you', 'needs-you-replies', 'needs-you-waiting', 'tracker-beads',
  'unseen-issues', 'unseen-plans',
])

/**
 * The open issues that commits mention. Reading them searches the whole git history, so they are
 * loaded again only after a change made here, and when one of the listed issues changed elsewhere.
 */
export const MENTION_FAMILIES: ReadonlySet<string> = new Set(['needs-you-mentioned', 'merged-orphans'])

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
 * The same for a project whose issues are known to be at `revision` (0 when that is not known).
 * Issue lists of this revision are kept, and count as just loaded. Everything else can also
 * depend on the time or on files, so it is loaded again.
 */
export function refreshProjectData(client: QueryClient, project: string, revision: number) {
  const isCurrent = ({ state }: Query) => revision > 0 && state.status === 'success' && !state.isInvalidated
    && (state.data as TasksResponse).revision === revision
  const kept = new Set(client.getQueryCache().findAll({ queryKey: issueListKey(project), predicate: isCurrent }))
  for (const { queryKey, state } of kept) client.setQueryData(queryKey, state.data)
  return client.invalidateQueries({
    predicate: query => isProjectDataQuery(project, query.queryKey) && !kept.has(query),
  })
}

/** Loads the open issues that commits mention again, after a change made here. */
export const refreshMentioned = (client: QueryClient, project: string) =>
  client.invalidateQueries({
    predicate: ({ queryKey: [family, owner] }) => owner === project && MENTION_FAMILIES.has(String(family)),
  })

/** An issue that is listed because of a commit may be closed now. Other changes cannot make this list wrong. */
function mentionsOneOf(changed: ReadonlySet<string>, { queryKey, state }: Query): boolean {
  if (!MENTION_FAMILIES.has(String(queryKey[0])) || !Array.isArray(state.data)) return false
  return (state.data as { id?: string; issue_id?: string }[]).some(row => changed.has(row.id ?? row.issue_id ?? ''))
}

/**
 * Reconcile after issues changed elsewhere: refreshes list and summary queries, and the
 * per-task detail and history caches of these issues only, unless anything may have changed.
 * `mark` loads nothing now: the queries are loaded when they are shown again.
 */
export function invalidateChangedTasks(client: QueryClient, project: string, { ids, everything }: Changes, how: 'load' | 'mark' = 'load') {
  return client.invalidateQueries({
    refetchType: how === 'mark' ? 'none' : 'active',
    predicate: query => {
      if (query.queryKey[1] !== project) return false
      if (isLinkedCodeOf(ids, query.queryKey) || mentionsOneOf(ids, query)) return true
      const family = String(query.queryKey[0])
      if (!ISSUE_QUERY_FAMILIES.has(family)) return false
      if (PER_TASK_FAMILIES.has(family) && !everything) {
        return ids.has(String(query.queryKey[2] ?? ''))
      }
      return true
    },
  })
}

import type { ItemRef, SinceVisit, UnseenIssue, UnseenPlan, VisitGroup } from '../bindings'
import { MINUTE_MS } from '../lib/format/duration'
import { fail, type CommandHandlers } from './ipc'
import type { DemoOptions } from './options'
import type { DemoProject } from './project'

const issue = (id: string, over: Partial<UnseenIssue>): UnseenIssue => ({ id, is_new: false, status_before: null, text: false, comments: 0, ...over })
const plan = (slug: string, over: Partial<UnseenPlan>): UnseenPlan => ({ slug, is_new: false, closed: false, text: false, tasks_done: 0, ...over })

/** What others changed in Harbor while the user was away. */
const NEWS: UnseenIssue[] = [
  issue('harbor-h1w', { is_new: true }),
  issue('harbor-9k2.2', { comments: 2 }),
  issue('harbor-4fd', { comments: 1, text: true }),
  issue('harbor-t1a', { status_before: 'open' }),
  issue('harbor-c0e', { status_before: 'in_progress', comments: 1 }),
  issue('harbor-k4p', { text: true }),
  issue('harbor-m9s', { status_before: 'open' }),
]
const PLAN_NEWS: UnseenPlan[] = [
  plan('add-berth-reservations', { text: true }),
  plan('rotate-webhook-keys', { is_new: true }),
  plan('vessel-history-pages', { closed: true, tasks_done: 2 }),
]

const AWAY_MS = 184 * MINUTE_MS

type SeenHandlers = Pick<CommandHandlers,
  'getUnseenIssues' | 'getUnseenPlans' | 'markSeen' | 'markAllSeen' | 'undoMarkAllSeen' | 'noteVisit'>

/** Mirrors src-tauri/src/commands/seen.rs, with a fixed set of changes. */
export function createSeenHandlers({ news, scenario }: Pick<DemoOptions, 'news' | 'scenario'>, project: DemoProject): SeenHandlers {
  let issues = news === 'some' ? NEWS : []
  let plans = news === 'some' ? PLAN_NEWS : []
  let before: { issues: UnseenIssue[]; plans: UnseenPlan[] } | null = null
  const sinceMs = Date.now() - AWAY_MS

  const group = (...ids: string[]): VisitGroup => {
    const items = ids.flatMap((id): ItemRef[] => {
      const task = project.tasks.get(id)
      return task ? [{ id, title: task.title }] : []
    })
    return { total: items.length, items }
  }
  const visit = (): SinceVisit | null => {
    if (news === 'none') return null
    const nothing = group()
    return news === 'quiet'
      ? { since_ms: sinceMs, finished: nothing, started: nothing, added: nothing }
      : { since_ms: sinceMs, finished: group('harbor-9k2.1', 'harbor-m9s', 'harbor-t3c', 'harbor-p5y'), started: group('harbor-t1a', 'harbor-t2b'), added: group('harbor-h1w') }
  }

  return {
    getUnseenIssues: () => {
      if (scenario === 'error') return fail('connection_failed: connection refused (127.0.0.1:3307)')
      return { issues: issues.filter(({ id }) => project.tasks.has(id)), visit: visit() }
    },
    getUnseenPlans: () => plans.filter(({ slug }) => project.changes.some(change => change.slug === slug)),
    markSeen: (_path, ids, slugs) => {
      issues = issues.filter(({ id }) => !ids.includes(id))
      plans = plans.filter(({ slug }) => !slugs.includes(slug))
      return null
    },
    markAllSeen: (_path, withPlans) => {
      before = { issues, plans }
      issues = []
      if (withPlans) plans = []
      return null
    },
    undoMarkAllSeen: () => {
      if (!before) return false
      ;({ issues, plans } = before)
      before = null
      return true
    },
    noteVisit: () => false,
  }
}

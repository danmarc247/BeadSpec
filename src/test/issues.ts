import type {
  ChangeOutcome, ChangeResult, CloseRefusal, IssueChange, IssueState, NewIssue, SeenIssue, Task, UndoOutcome,
} from '../bindings'
import { isPlanLabel, planLabel } from '../lib/planLabels'
import { patchOf } from '../lib/issueFields'
import { HARBOR, detailOf, type Handlers } from './app'

/** Issues that can be changed, for tests of the whole app. The rules of bd itself are tested against the real bd. */
export function changeableIssues(start: readonly Task[] = HARBOR.tasks) {
  const tasks = new Map(start.map(task => [task.id, { ...task }]))
  const revisions = new Map<string, number>()
  /** The answer for an issue, in place of making the change. */
  const refuse = new Map<string, ChangeOutcome>()

  const state = (id: string): IssueState | null => {
    const task = tasks.get(id)
    return task ? {
      id, issue_type: task.task_type, status: task.status, priority: task.priority, assignee: task.assignee || null, labels: [...task.labels],
      defer_until: null, close_reason: null, revision: String(revisions.get(id) ?? 1), updated_at: null, value: null,
    } : null
  }

  /** A change by anybody, the test included. */
  const set = (id: string, patch: Partial<Task>) => {
    const task = tasks.get(id)
    if (!task) throw new Error(`No issue ${id}`)
    tasks.set(id, { ...task, ...patch })
    if (!patch.labels) revisions.set(id, (revisions.get(id) ?? 1) + 1)
  }

  const patchFor = (now: IssueState, change: IssueChange): Partial<Task> => {
    switch (change.kind) {
      case 'status': return { status: change.status }
      case 'priority': return { priority: change.priority }
      case 'assignee': return { assignee: change.assignee }
      case 'add_label': return { labels: [...now.labels, change.label] }
      case 'remove_label': return { labels: now.labels.filter(label => label !== change.label) }
      case 'plan': return { labels: [...now.labels.filter(label => !isPlanLabel(label)), ...(change.plan === null ? [] : [planLabel(change.plan)])] }
      case 'release': return { status: 'open', assignee: null }
      case 'put_off': return { status: 'deferred' }
      case 'close': return { status: 'closed' }
      // The fields that only an open issue has are tested with the sample project.
      case 'edit': return patchOf(change.field, change.value) as Partial<Task>
      case 'add_link':
      case 'remove_link': return {}
    }
  }

  const changeOne = (seen: SeenIssue, change: IssueChange): ChangeOutcome => {
    const answer = refuse.get(seen.id)
    if (answer && !(change.kind === 'close' && change.force)) return answer
    const before = state(seen.id)
    if (!before || seen.status !== before.status) return { kind: 'conflict', now: before }
    set(seen.id, patchFor(before, change))
    return { kind: 'changed', before, after: state(seen.id)! }
  }

  const undoOne = (change: IssueChange, before: IssueState, after: IssueState): UndoOutcome => {
    const now = state(after.id)
    if (!now || now.revision !== after.revision) return { kind: 'changed_since', now }
    set(after.id, change.kind === 'add_label' || change.kind === 'remove_label' || change.kind === 'plan'
      ? { labels: before.labels }
      : { status: before.status, priority: before.priority, assignee: before.assignee })
    return { kind: 'undone', now: state(after.id)! }
  }

  const list = () => [...tasks.values()]
  const handlers: Handlers = {
    list_tasks: () => ({ tasks: list(), total_count: tasks.size, revision: 1 }),
    get_task: ({ issueId }) => {
      const task = tasks.get(String(issueId))
      if (!task) throw 'not found'
      return detailOf(task)
    },
    change_issues: ({ issues, change }): ChangeResult[] =>
      (issues as SeenIssue[]).map(seen => ({ id: seen.id, outcome: changeOne(seen, change as IssueChange) })),
    undo_issue_change: ({ change, before, after }) => undoOne(change as IssueChange, before as IssueState, after as IssueState),
    create_issue: ({ issue }) => {
      const { title, issue_type, priority, assignee, labels } = issue as NewIssue
      const id = `harbor-new${tasks.size}`
      tasks.set(id, { ...start[0], id, title, task_type: issue_type, priority, assignee, labels, status: 'open' })
      return id
    },
  }

  return {
    handlers,
    refuse,
    set,
    get: (id: string) => tasks.get(id)!,
  }
}

export const refusal = (details: Partial<CloseRefusal>): ChangeOutcome =>
  ({ kind: 'failed', error: 'cannot close', refusal: { blockers: [], open_children: [], held_by: null, ...details } })

import type { ChangeOutcome, IssueChange_Deserialize, IssueState, IssueState_Deserialize, SeenIssue_Deserialize } from '../bindings'
import { isPlanLabel, planLabel } from '../lib/planLabels'
import { fail, type CommandHandlers } from './ipc'
import type { DemoOptions } from './options'
import type { DemoProject } from './project'

/** A day starts at midnight by the local clock. A time stays as it is. */
const timeOf = (until: string) => new Date(/^\d{4}-\d\d-\d\d$/.test(until) ? `${until}T00:00` : until).toISOString()

/** Mirrors src-tauri/src/commands/issue_changes.rs. */
export function createIssueChangeHandlers(
  { actor }: DemoOptions, project: DemoProject,
): Pick<CommandHandlers, 'changeIssues' | 'undoIssueChange' | 'createIssue'> {
  const closeReasons = new Map<string, string | null>()

  const read = (id: string): IssueState | null => {
    const task = project.tasks.get(id)
    if (!task) return null
    const { task_type: issue_type, status, priority, assignee, labels } = task
    return {
      id, issue_type, updated_at: task.updated_at, status, priority, assignee: assignee || null, labels, revision: String(project.version(id)),
      defer_until: project.deferUntil.get(id) ?? null, close_reason: closeReasons.get(id) ?? null,
    }
  }

  const write = (id: string, fields: Partial<IssueState_Deserialize>) => {
    const { status, priority, assignee, defer_until, close_reason } = { ...read(id)!, ...fields }
    const task = project.get(id)
    if (task.status !== status) project.setField(id, 'status', status)
    if (task.priority !== priority) project.setField(id, 'priority', String(priority))
    if ((task.assignee || '') !== (assignee ?? '')) project.setField(id, 'assignee', assignee ?? '')
    if (defer_until) project.deferUntil.set(id, defer_until)
    else project.deferUntil.delete(id)
    closeReasons.set(id, close_reason ?? null)
  }

  /** Replaces the plan labels. */
  const setPlans = (id: string, plans: readonly string[]) => {
    const { labels } = read(id)!
    for (const label of labels.filter(isPlanLabel)) if (!plans.includes(label)) project.removeLabel(id, label)
    for (const label of plans) if (!labels.includes(label)) project.addLabel(id, label)
  }
  const samePlans = (a: IssueState_Deserialize, b: IssueState_Deserialize) =>
    JSON.stringify(a.labels.filter(isPlanLabel).sort()) === JSON.stringify(b.labels.filter(isPlanLabel).sort())

  const isOutdated = (change: IssueChange_Deserialize, seen: SeenIssue_Deserialize, now: IssueState) => {
    if (change.kind === 'add_label' || change.kind === 'remove_label' || change.kind === 'plan') return false
    return seen.status !== now.status
      || (change.kind === 'priority' && seen.priority !== now.priority)
      || ((change.kind === 'assignee' || change.kind === 'release') && (seen.assignee || null) !== now.assignee)
      || (seen.shown?.is_question === true && !now.labels.includes('human'))
  }

  const refusal = (id: string) => {
    const task = project.get(id)
    const blockers = project.openBlockers(task)
    const held_by = task.status === 'in_progress' && task.assignee && task.assignee !== actor ? task.assignee : null
    return blockers.length > 0 || held_by ? { blockers, open_children: [], held_by } : null
  }

  const changeOne = (seen: SeenIssue_Deserialize, change: IssueChange_Deserialize): ChangeOutcome => {
    const before = read(seen.id)
    if (!before || isOutdated(change, seen, before)) return { kind: 'conflict', now: before }
    switch (change.kind) {
      case 'status':
        if (before.status === change.status) return { kind: 'unchanged' }
        write(seen.id, { status: change.status, defer_until: null, close_reason: null })
        break
      case 'priority':
        if (before.priority === change.priority) return { kind: 'unchanged' }
        write(seen.id, { priority: change.priority })
        break
      case 'assignee': {
        const holder = before.status === 'in_progress' && before.assignee !== actor ? before.assignee : null
        if (before.assignee === change.assignee) return { kind: 'unchanged' }
        if (holder) return { kind: 'failed', error: `${seen.id} is being worked on by ${holder}`, refusal: null }
        write(seen.id, { assignee: change.assignee })
        break
      }
      case 'add_label':
        if (before.labels.includes(change.label)) return { kind: 'unchanged' }
        project.addLabel(seen.id, change.label)
        break
      case 'remove_label':
        if (!before.labels.includes(change.label)) return { kind: 'unchanged' }
        project.removeLabel(seen.id, change.label)
        break
      case 'plan': {
        const plans = change.plan ? [planLabel(change.plan)] : []
        if (samePlans(before, { ...before, labels: plans })) return { kind: 'unchanged' }
        setPlans(seen.id, plans)
        break
      }
      case 'release':
        write(seen.id, { status: 'open', assignee: null, defer_until: null })
        break
      case 'put_off':
        write(seen.id, { status: 'deferred', defer_until: timeOf(change.until) })
        break
      case 'close': {
        if (before.status === 'closed') return { kind: 'unchanged' }
        const refused = change.force ? null : refusal(seen.id)
        if (refused) return { kind: 'failed', error: `cannot close ${seen.id}`, refusal: refused }
        write(seen.id, { status: 'closed', close_reason: change.reason })
      }
    }
    return { kind: 'changed', before, after: read(seen.id)! }
  }

  return {
    changeIssues: (_path, issues, change) => issues.map(seen => ({ id: seen.id, outcome: changeOne(seen, change) })),
    undoIssueChange: (_path, change, before, after) => {
      if (before.issue_type === 'gate' && after.status === 'closed') return fail('Closing a gate cannot be undone')
      const now = read(after.id)
      if (!now) return { kind: 'changed_since', now }
      if (change.kind === 'add_label' || change.kind === 'remove_label') {
        const added = change.kind === 'add_label'
        if (now.labels.includes(change.label) !== added) return { kind: 'changed_since', now }
        if (added) project.removeLabel(now.id, change.label)
        else project.addLabel(now.id, change.label)
      } else if (change.kind === 'plan') {
        if (!samePlans(now, after)) return { kind: 'changed_since', now }
        setPlans(now.id, before.labels.filter(isPlanLabel))
      } else {
        if (now.revision !== after.revision) return { kind: 'changed_since', now }
        write(now.id, before)
      }
      return { kind: 'undone', now: read(now.id)! }
    },
    createIssue: (_path, { title, description, issue_type, priority, assignee, labels, parent }) => {
      if (parent) project.get(parent)
      const id = project.create(title, description ?? null, priority, issue_type)
      if (assignee) project.setField(id, 'assignee', assignee)
      for (const label of labels) project.addLabel(id, label)
      return id
    },
  }
}

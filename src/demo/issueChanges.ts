import type { ChangeOutcome, IssueChange_Deserialize, IssueState, IssueState_Deserialize, SeenIssue_Deserialize } from '../bindings'
import { isPlanLabel, planLabel } from '../lib/planLabels'
import { fail, type CommandHandlers } from './ipc'
import type { DemoOptions } from './options'
import type { DemoProject } from './project'
import { patchOf, storedValue } from '../lib/issueFields'
import { isSameValue } from '../lib/issueChanges'

/** A day starts at midnight by the local clock. A time stays as it is. */
const timeOf = (until: string) => new Date(/^\d{4}-\d\d-\d\d$/.test(until) ? `${until}T00:00` : until).toISOString()

/** Mirrors src-tauri/src/commands/issue_changes.rs. */
export function createIssueChangeHandlers(
  { actor, edits }: DemoOptions, project: DemoProject,
): Pick<CommandHandlers, 'changeIssues' | 'undoIssueChange' | 'createIssue'> {
  /** The field that somebody else is about to change, right before the first edit. */
  let isRace = edits === 'conflict'
  const closeReasons = new Map<string, string | null>()

  /** What the change is about: the value of a field, or the kind of a link. */
  const valueOf = (id: string, change: IssueChange_Deserialize): string | null => {
    if (change.kind === 'edit') return storedValue(project.get(id), change.field) || null
    if (change.kind !== 'add_link' && change.kind !== 'remove_link') return null
    const { link } = change
    if (!project.tasks.has(link.id)) return null
    return link.outgoing ? project.linkKind(id, link.id) : project.linkKind(link.id, id)
  }

  const read = (id: string, change: IssueChange_Deserialize): IssueState | null => {
    const task = project.tasks.get(id)
    if (!task) return null
    const { task_type: issue_type, status, priority, assignee, labels } = task
    return {
      id, issue_type, updated_at: task.updated_at, status, priority, assignee: assignee || null, labels, revision: String(project.version(id)),
      defer_until: task.defer_until, close_reason: closeReasons.get(id) ?? null, value: valueOf(id, change),
    }
  }

  const write = (id: string, fields: Partial<IssueState_Deserialize>) => {
    const { status, priority, assignee, defer_until } = { ...project.get(id), ...fields }
    project.edit(id, { status, priority, assignee: assignee || null, defer_until: defer_until || null })
    if ('close_reason' in fields) closeReasons.set(id, fields.close_reason ?? null)
  }

  const edit = (id: string, change: Extract<IssueChange_Deserialize, { kind: 'edit' }>, value: string | null) => {
    project.edit(id, patchOf(change.field, change.field === 'due' && value ? timeOf(value) : value))
  }

  const link = (id: string, { link: { id: other, kind, outgoing } }: Extract<IssueChange_Deserialize, { kind: 'add_link' | 'remove_link' }>, add: boolean) => {
    const [from, to] = outgoing ? [id, other] : [other, id]
    if (add) project.addLink(from, to, kind)
    else project.removeLink(from, to, kind)
  }

  /** Replaces the plan labels. */
  const setPlans = (id: string, plans: readonly string[]) => {
    const { labels } = project.get(id)
    for (const label of labels.filter(isPlanLabel)) if (!plans.includes(label)) project.removeLabel(id, label)
    for (const label of plans) if (!labels.includes(label)) project.addLabel(id, label)
  }
  const samePlans = (a: IssueState_Deserialize, b: IssueState_Deserialize) =>
    JSON.stringify(a.labels.filter(isPlanLabel).sort()) === JSON.stringify(b.labels.filter(isPlanLabel).sort())

  const isOutdated = (change: IssueChange_Deserialize, seen: SeenIssue_Deserialize, now: IssueState) => {
    if (change.kind === 'add_label' || change.kind === 'remove_label' || change.kind === 'plan') return false
    if (change.kind === 'edit') return !isSameValue(change.field, seen.value ?? null, now.value) && !isSameValue(change.field, change.value ?? null, now.value)
    if (change.kind === 'add_link') return now.value !== null && now.value !== change.link.kind
    if (change.kind === 'remove_link') return false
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

  /** Stands for a colleague or an agent who is faster. */
  const raceWith = (id: string, change: Extract<IssueChange_Deserialize, { kind: 'edit' }>) => {
    isRace = false
    const now = storedValue(project.get(id), change.field)
    const theirs = {
      due: new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10),
      estimate: '480',
      external_ref: 'gh-204',
      parent: 'harbor-9k2',
    }
    edit(id, change, change.field in theirs ? theirs[change.field as keyof typeof theirs] : `${now}\n\nChecked with the harbour office on Monday.`.trim())
  }

  const changeOne = (seen: SeenIssue_Deserialize, change: IssueChange_Deserialize): ChangeOutcome => {
    if (isRace && change.kind === 'edit') raceWith(seen.id, change)
    const before = read(seen.id, change)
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
        if (change.until) write(seen.id, { status: 'deferred', defer_until: timeOf(change.until) })
        else write(seen.id, { status: before.status === 'deferred' ? 'open' : before.status, defer_until: null })
        break
      case 'edit':
        if (isSameValue(change.field, before.value, change.value ?? null)) return { kind: 'unchanged' }
        edit(seen.id, change, change.value ?? null)
        break
      case 'add_link':
        if (before.value === change.link.kind) return { kind: 'unchanged' }
        link(seen.id, change, true)
        break
      case 'remove_link':
        if (before.value !== change.link.kind) return { kind: 'unchanged' }
        link(seen.id, change, false)
        break
      case 'close': {
        if (before.status === 'closed') return { kind: 'unchanged' }
        const refused = change.force ? null : refusal(seen.id)
        if (refused) return { kind: 'failed', error: `cannot close ${seen.id}`, refusal: refused }
        write(seen.id, { status: 'closed', close_reason: change.reason })
      }
    }
    return { kind: 'changed', before, after: read(seen.id, change)! }
  }

  return {
    changeIssues: (_path, issues, change) => issues.map(seen => ({ id: seen.id, outcome: changeOne(seen, change) })),
    undoIssueChange: (_path, change, before, after) => {
      if (before.issue_type === 'gate' && after.status === 'closed') return fail('Closing a gate cannot be undone')
      const now = read(after.id, change)
      if (!now) return { kind: 'changed_since', now }
      if (change.kind === 'add_label' || change.kind === 'remove_label') {
        const added = change.kind === 'add_label'
        if (now.labels.includes(change.label) !== added) return { kind: 'changed_since', now }
        if (added) project.removeLabel(now.id, change.label)
        else project.addLabel(now.id, change.label)
      } else if (change.kind === 'plan') {
        if (!samePlans(now, after)) return { kind: 'changed_since', now }
        setPlans(now.id, before.labels.filter(isPlanLabel))
      } else if (change.kind === 'edit') {
        if (!isSameValue(change.field, now.value, after.value ?? null)) return { kind: 'changed_since', now }
        edit(now.id, change, before.value ?? null)
      } else if (change.kind === 'add_link' || change.kind === 'remove_link') {
        if (now.value !== (after.value ?? null)) return { kind: 'changed_since', now }
        link(now.id, change, change.kind === 'remove_link')
      } else {
        if (now.revision !== after.revision) return { kind: 'changed_since', now }
        write(now.id, before)
      }
      return { kind: 'undone', now: read(now.id, change)! }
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

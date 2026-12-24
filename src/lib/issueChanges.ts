import type { CloseRefusal, IssueChange, IssueChange_Deserialize, IssueState, SeenIssue_Deserialize, Shown, Task, TaskDetail, TaskLink } from '../bindings'
import { dateOf } from './dueDate'
import { HOUR_MS } from './format/duration'
import { formatUntil, localDay } from './format/date'
import { isPlanLabel, planLabel, planOf, planTitle } from './planLabels'
import { FIELD_LABELS, formatEstimate, patchOf, storedValue, type IssueField } from './issueFields'
import { priorityLabel } from './priority'
import { statusLabel } from './status'

/** What an action needs to know about an issue. */
export type IssueInfo = Pick<Task, 'id' | 'title' | 'status' | 'priority' | 'assignee' | 'labels' | 'task_type'> & {
  due_at?: string | null
  /** For an edit: what is in the field, as it is stored. For a link: its kind, if there is one. */
  value?: string | null
  /** Why the issue is shown, where the change must not go ahead once that is no longer so. */
  shown?: Shown
}

/** What this change replaces in an issue, as it is stored. */
const replacedValue = (issue: IssueInfo, change: IssueChange): string | null =>
  issue.value ?? ((change.kind === 'edit' && storedValue(issue as Partial<TaskDetail>, change.field)) || null)

export function seenIssue(issue: IssueInfo, change: IssueChange): SeenIssue_Deserialize {
  const { id, status, priority, assignee, shown } = issue
  return { id, status, priority, assignee: assignee || null, value: replacedValue(issue, change), ...(shown && { shown }) }
}

/** A day that was entered and the moment that Beads stores for it are the same. */
export function isSameValue(field: IssueField, a: string | null, b: string | null): boolean {
  if (field === 'due' && a && b) return dateOf(a)?.getTime() === dateOf(b)?.getTime()
  return (a || null) === (b || null)
}

/** What the loaded issues show of a change. */
export type ShownValues = Partial<TaskDetail> & { id: string; linked?: { link: TaskLink; isThere: boolean } }

/** The values of an issue as bd reported them, for the loaded list and the open issue. */
export function valuesOf(state: IssueState, change: IssueChange): ShownValues {
  const { id, status, priority, assignee, labels, defer_until, value } = state
  const values: ShownValues = { id, status, priority, assignee, labels, defer_until }
  if (change.kind === 'edit') return { ...values, ...patchOf(change.field, value) }
  if (change.kind === 'add_link' || change.kind === 'remove_link') {
    return { ...values, linked: { link: change.link, isThere: value === change.link.kind } }
  }
  return values
}

/** Whether the change does anything to this issue. bd has the last word. */
export function willChange(issue: IssueInfo, change: IssueChange): boolean {
  switch (change.kind) {
    case 'status': return issue.status !== change.status
    case 'priority': return issue.priority !== change.priority
    case 'assignee': return (issue.assignee || null) !== change.assignee
    case 'add_label': return !issue.labels.includes(change.label)
    case 'remove_label': return issue.labels.includes(change.label)
    case 'plan': return planOf(issue) !== change.plan
    case 'release': return issue.status !== 'open' || Boolean(issue.assignee)
    case 'put_off': return true
    case 'edit': return !isSameValue(change.field, replacedValue(issue, change), change.value)
    case 'add_link':
    case 'remove_link': return true
    case 'close': return issue.status !== 'closed'
  }
}

/** The issue as it will be. */
export function withChange(issue: IssueInfo, change: IssueChange): IssueInfo & ShownValues {
  switch (change.kind) {
    case 'status': return { ...issue, status: change.status }
    case 'priority': return { ...issue, priority: change.priority }
    case 'assignee': return { ...issue, assignee: change.assignee }
    case 'add_label': return { ...issue, labels: [...issue.labels, change.label] }
    case 'remove_label': return { ...issue, labels: issue.labels.filter(label => label !== change.label) }
    case 'plan': return { ...issue, labels: [...issue.labels.filter(label => !isPlanLabel(label)), ...(change.plan === null ? [] : [planLabel(change.plan)])] }
    case 'release': return { ...issue, status: 'open', assignee: null }
    case 'put_off':
      if (change.until !== null) return { ...issue, status: 'deferred', defer_until: change.until }
      return { ...issue, status: issue.status === 'deferred' ? 'open' : issue.status, defer_until: null }
    case 'edit': return { ...issue, value: change.value, ...patchOf(change.field, change.value) }
    case 'add_link': return { ...issue, linked: { link: change.link, isThere: true } }
    case 'remove_link': return { ...issue, linked: { link: change.link, isThere: false } }
    case 'close': return { ...issue, status: 'closed' }
  }
}

export const isClosing = (change: IssueChange_Deserialize) => change.kind === 'close' || (change.kind === 'status' && change.status === 'closed')

/** The issue as it was before `withChange`. */
export function withoutChange(issue: IssueInfo, change: IssueChange): IssueInfo & ShownValues {
  if (change.kind === 'edit') return { ...issue, ...patchOf(change.field, replacedValue(issue, change)) }
  if (change.kind === 'add_link' || change.kind === 'remove_link') {
    return { ...issue, linked: { link: change.link, isThere: change.kind === 'remove_link' } }
  }
  return issue
}

/** A value as people read it: "Jan 4, 2027", "1h 30m". */
export function readable(field: IssueField, value: string): string {
  if (field === 'due') return formatUntil(value)
  return field === 'estimate' ? formatEstimate(Number(value)) : value
}

/** Fields whose new value fits in a message. Of the others the message only says that they changed. */
const SHORT_FIELDS: readonly IssueField[] = ['due', 'estimate', 'external_ref', 'parent']

function editedText(field: IssueField, value: string | null): string {
  const name = FIELD_LABELS[field].toLowerCase()
  if (field === 'parent') return value ? `now part of ${value}` : 'no longer part of another issue'
  if (value === null) return `${name} removed`
  return SHORT_FIELDS.includes(field) ? `${name} is now ${readable(field, value)}` : `${name} changed`
}

/** "Set status to Blocked", for buttons and headings. */
export function describeChange(change: IssueChange): string {
  switch (change.kind) {
    case 'status': return `Set status to ${statusLabel(change.status)}`
    case 'priority': return `Set priority to ${priorityLabel(change.priority)}`
    case 'assignee': return change.assignee === null ? 'Remove the assignee' : `Assign to ${change.assignee}`
    case 'add_label': return `Add label ${change.label}`
    case 'remove_label': return `Remove label ${change.label}`
    case 'plan': return change.plan === null ? 'Take it out of its plan' : `Move to the plan ${planTitle(change.plan)}`
    case 'release': return 'Open it for others'
    case 'put_off': return change.until === null ? 'Bring back now' : `Put off until ${formatUntil(change.until)}`
    case 'edit': {
      const name = FIELD_LABELS[change.field].toLowerCase()
      if (change.value === null) return `Remove the ${name}`
      return SHORT_FIELDS.includes(change.field) ? `Set ${name} to ${readable(change.field, change.value)}` : `Change the ${name}`
    }
    case 'add_link': return `Link to ${change.link.id}`
    case 'remove_link': return `Remove the link to ${change.link.id}`
    case 'close': return change.force ? 'Close anyway' : 'Close'
  }
}

/** "H-1: status is now Blocked". `what` is an issue id or "3 issues". */
export function changedText(change: IssueChange, what: string): string {
  switch (change.kind) {
    case 'status': return `${what}: status is now ${statusLabel(change.status)}`
    case 'priority': return `${what}: priority is now ${priorityLabel(change.priority)}`
    case 'assignee': return change.assignee === null ? `${what}: no longer assigned` : `${what}: assigned to ${change.assignee}`
    case 'add_label': return `${what}: label ${change.label} added`
    case 'remove_label': return `${what}: label ${change.label} removed`
    case 'plan': return change.plan === null ? `${what}: no longer part of a plan` : `${what}: now part of the plan ${planTitle(change.plan)}`
    case 'release': return `${what}: open for others again`
    case 'put_off': return change.until === null ? `${what}: no longer put off` : `${what}: put off until ${formatUntil(change.until)}`
    case 'edit': return `${what}: ${editedText(change.field, change.value)}`
    case 'add_link': return `${what}: link to ${change.link.id} added`
    case 'remove_link': return `${what}: link to ${change.link.id} removed`
    case 'close': return `${what}: closed`
  }
}

export const countIssues = (count: number) => `${count.toLocaleString()} ${count === 1 ? 'issue' : 'issues'}`

export function describeRefusal({ blockers, open_children, held_by }: CloseRefusal): string {
  return [
    blockers.length > 0 && `Blocked by ${blockers.join(', ')}.`,
    open_children.length > 0 && `${open_children.length} open child ${open_children.length === 1 ? 'issue' : 'issues'}: ${open_children.join(', ')}.`,
    held_by && `${held_by} is working on it.`,
  ].filter(Boolean).join(' ')
}

/** Why a change has no way back, or null. Shown before it is made. */
export function noUndoReason(issues: readonly IssueInfo[], change: IssueChange): string | null {
  const gates = isClosing(change) ? issues.filter(issue => issue.task_type === 'gate' && issue.status !== 'closed').length : 0
  if (gates === 0) return null
  return `Closing ${gates === 1 ? 'a gate' : `${gates} gates`} cannot be undone: the work that waits for it can start at once.`
}

/** The day `days` after `from` in local time, as YYYY-MM-DD. */
export function dayAfter(from: Date, days: number): string {
  return localDay(new Date(from.getFullYear(), from.getMonth(), from.getDate() + days))
}

export interface NamedDay {
  name: string
  /** A day as YYYY-MM-DD, or a time. */
  until: string
}

/** The days that a due date offers by name. */
export function dueChoices(now: Date): NamedDay[] {
  // Sunday is 0, so this is the Friday after today, never today itself.
  const toFriday = ((5 - now.getDay() + 7) % 7) || 7
  return ([['Today', 0], ['Tomorrow', 1], ['Friday', toFriday], ['In two weeks', 14], ['In a month', 30]] as const)
    .map(([name, days]) => ({ name, until: dayAfter(now, days) }))
}

/** The times and days that putting off offers by name. */
export function putOffChoices(now: Date): NamedDay[] {
  // Sunday is 0, so this is the Monday after today, never today itself.
  const toMonday = ((8 - now.getDay()) % 7) || 7
  return [
    ...([['In 1 hour', 1], ['In 4 hours', 4]] as const)
      .map(([name, hours]) => ({ name, until: new Date(now.getTime() + hours * HOUR_MS).toISOString() })),
    ...([['Tomorrow', 1], ['Next Monday', toMonday], ['In two weeks', 14], ['In a month', 30]] as const)
      .map(([name, days]) => ({ name, until: dayAfter(now, days) })),
  ]
}

import type { CloseRefusal, IssueChange, IssueChange_Deserialize, SeenIssue_Deserialize, Shown, Task } from '../bindings'
import { HOUR_MS } from './format/duration'
import { formatUntil, localDay } from './format/date'
import { isPlanLabel, planLabel, planOf, planTitle } from './planLabels'
import { priorityLabel } from './priority'
import { statusLabel } from './status'

/** What an action needs to know about an issue. */
export type IssueInfo = Pick<Task, 'id' | 'title' | 'status' | 'priority' | 'assignee' | 'labels' | 'task_type'> & {
  /** Why the issue is shown, where the change must not go ahead once that is no longer so. */
  shown?: Shown
}

export const seenIssue = ({ id, status, priority, assignee, shown }: IssueInfo): SeenIssue_Deserialize =>
  ({ id, status, priority, assignee: assignee || null, ...(shown && { shown }) })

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
    case 'close': return issue.status !== 'closed'
  }
}

/** The issue as it will be. */
export function withChange(issue: IssueInfo, change: IssueChange): IssueInfo {
  switch (change.kind) {
    case 'status': return { ...issue, status: change.status }
    case 'priority': return { ...issue, priority: change.priority }
    case 'assignee': return { ...issue, assignee: change.assignee }
    case 'add_label': return { ...issue, labels: [...issue.labels, change.label] }
    case 'remove_label': return { ...issue, labels: issue.labels.filter(label => label !== change.label) }
    case 'plan': return { ...issue, labels: [...issue.labels.filter(label => !isPlanLabel(label)), ...(change.plan === null ? [] : [planLabel(change.plan)])] }
    case 'release': return { ...issue, status: 'open', assignee: null }
    case 'put_off': return { ...issue, status: 'deferred' }
    case 'close': return { ...issue, status: 'closed' }
  }
}

export const isClosing = (change: IssueChange_Deserialize) => change.kind === 'close' || (change.kind === 'status' && change.status === 'closed')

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
    case 'put_off': return `Put off until ${formatUntil(change.until)}`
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
    case 'put_off': return `${what}: put off until ${formatUntil(change.until)}`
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

/** The times and days that putting off offers by name. */
export function putOffChoices(now: Date): Array<{ name: string; until: string }> {
  // Sunday is 0, so this is the Monday after today, never today itself.
  const toMonday = ((8 - now.getDay()) % 7) || 7
  return [
    ...([['In 1 hour', 1], ['In 4 hours', 4]] as const)
      .map(([name, hours]) => ({ name, until: new Date(now.getTime() + hours * HOUR_MS).toISOString() })),
    ...([['Tomorrow', 1], ['Next Monday', toMonday], ['In two weeks', 14], ['In a month', 30]] as const)
      .map(([name, days]) => ({ name, until: dayAfter(now, days) })),
  ]
}

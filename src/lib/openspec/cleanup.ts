/** What can probably be tidied up: finished changes, and open issues that look forgotten. */
import type { ChangeInfo, ChangeSummary, Task } from '../../bindings'
import { countIssues } from '../issueChanges'

const DAY = 86_400_000
/** Days without a change until started work looks forgotten. */
export const STARTED_DAYS = 14
/** Days without a change until an open issue without an assignee looks forgotten. */
export const WAITING_DAYS = 90

export interface FinishedChange {
  info: ChangeInfo
  tasks: number
  /** Closed issues of the change. */
  issues: number
  /** The epic of the change, while it is still open. */
  openEpic: Task | null
}

export interface NearlyFinished {
  info: ChangeInfo
  /** What is missing, as a sentence. */
  missing: string
}

const modified = ({ last_modified }: ChangeInfo) => Number(last_modified) || 0

/** Changes whose tasks and issues are all done, and those where only one of the two is. The oldest come first. */
export function finishedChanges(changes: readonly ChangeSummary[], issues: readonly Task[]) {
  const byId = new Map(issues.map(issue => [issue.id, issue]))
  const finished: FinishedChange[] = []
  const nearly: NearlyFinished[] = []
  for (const { info, tasks, beads } of changes) {
    if (info.is_archived || tasks.state !== 'counted' || tasks.total === 0) continue
    const openTasks = tasks.total - tasks.done
    if (beads.state === 'unknown') {
      if (openTasks === 0) nearly.push({ info, missing: 'All tasks are ticked. Its issues could not be read.' })
      continue
    }
    const [closed, total] = beads.state === 'imported' ? [beads.done, beads.total] : [0, 0]
    if (openTasks === 0 && closed === total) {
      const epic = beads.state === 'imported' && beads.epic_id ? byId.get(beads.epic_id) : undefined
      finished.push({ info, tasks: tasks.total, issues: closed, openEpic: epic && epic.status !== 'closed' ? epic : null })
    } else if (openTasks === 0) {
      nearly.push({ info, missing: `All tasks are ticked, but ${total - closed} of ${countIssues(total)} ${total - closed === 1 ? 'is' : 'are'} open.` })
    } else if (total > 0 && closed === total) {
      nearly.push({ info, missing: `All issues are closed, but ${openTasks} of ${tasks.total} tasks ${openTasks === 1 ? 'is' : 'are'} not ticked.` })
    }
  }
  const oldestFirst = (a: { info: ChangeInfo }, b: { info: ChangeInfo }) => modified(a.info) - modified(b.info)
  return { finished: finished.sort(oldestFirst), nearly: nearly.sort(oldestFirst) }
}

/** The archived changes that are at least this many days old, the oldest first. Their names start with the date. */
export function archivedBefore(changes: readonly ChangeInfo[], days: number, now: number): ChangeInfo[] {
  const latest = new Date(now - days * DAY).toISOString().slice(0, 10)
  return changes
    .filter(({ is_archived, name }) => is_archived && (days === 0 || (/^\d{4}-\d\d-\d\d-/.test(name) && name.slice(0, 10) <= latest)))
    .sort((a, b) => (a.name < b.name ? -1 : 1))
}

export type ForgottenReason =
  | { kind: 'archived' | 'gone'; change: string }
  | { kind: 'started' | 'waiting'; days: number }

export interface ForgottenIssue {
  issue: Task
  reason: ForgottenReason
  /** Changes when there is a new reason to ask. "Still needed" counts for one stamp. */
  stamp: string
}

const PREFIX = 'openspec:'
/** Marks an issue as paused. It names no change. */
const PAUSED = 'openspec:paused'
/** Other states, such as deferred, were set to put the issue aside. */
const UNFINISHED = new Set(['open', 'in_progress', 'blocked'])
const ORDER: ReadonlyArray<ForgottenReason['kind']> = ['archived', 'gone', 'started', 'waiting']

/** Open issues that look forgotten, each with one reason. `changes` is null when they could not be read. */
export function forgottenIssues(issues: readonly Task[], changes: readonly ChangeInfo[] | null, now: number): ForgottenIssue[] {
  const active = new Set<string>()
  const archived = new Set<string>()
  for (const { slug, is_archived } of changes ?? []) (is_archived ? archived : active).add(slug)

  const reasonOf = (issue: Task): ForgottenReason | null => {
    const plans = issue.labels.filter(label => label.startsWith(PREFIX) && label !== PAUSED).map(label => label.slice(PREFIX.length))
    if (changes && plans.length > 0 && !plans.some(plan => active.has(plan))) {
      const change = plans.find(plan => archived.has(plan))
      return change ? { kind: 'archived', change } : { kind: 'gone', change: plans[0] }
    }
    if (issue.labels.includes(PAUSED)) return null
    const days = Math.floor((now - Date.parse(issue.updated_at)) / DAY)
    if (issue.status === 'in_progress') return days >= STARTED_DAYS ? { kind: 'started', days } : null
    return !issue.assignee && days >= WAITING_DAYS ? { kind: 'waiting', days } : null
  }

  return issues
    .flatMap((issue): ForgottenIssue[] => {
      // A workflow run goes on when one of its steps is closed.
      if (issue.is_system || issue.run_id !== null || !UNFINISHED.has(issue.status)) return []
      const reason = reasonOf(issue)
      return reason ? [{ issue, reason, stamp: 'change' in reason ? `${reason.kind} ${reason.change}` : issue.updated_at }] : []
    })
    .sort((a, b) => ORDER.indexOf(a.reason.kind) - ORDER.indexOf(b.reason.kind) || Date.parse(a.issue.updated_at) - Date.parse(b.issue.updated_at))
}

export function explainForgotten(reason: ForgottenReason): string {
  switch (reason.kind) {
    case 'archived': return `Its change ${reason.change} is archived.`
    case 'gone': return `Its change ${reason.change} is not in openspec/changes.`
    case 'started': return `Started, but not changed for ${reason.days} days.`
    case 'waiting': return `Not changed for ${reason.days} days, and it has no assignee.`
  }
}

import { formatDistanceStrict } from 'date-fns'
import { timesText } from '../gas-city/repeated'
import type { NeedAction, NeedItem } from './items'

export const ACTION_LABELS: Record<NeedAction, { title: string; hint: string }> = {
  answer: { title: 'Answer', hint: 'Somebody asked you something' },
  decide: { title: 'Decide', hint: 'Work goes on once you choose' },
  repair: { title: 'Repair', hint: 'Something is stuck or failed' },
  close: { title: 'Close', hint: 'Looks finished, but is still open' },
}

const issues = (count: number) => `${count} ${count === 1 ? 'issue' : 'issues'}`

/** How long ago, such as "3 days", or null without a date. */
export function age(since: string | null, now = Date.now()): string | null {
  const at = since === null ? NaN : Date.parse(since)
  return Number.isNaN(at) ? null : formatDistanceStrict(Math.min(at, now), now)
}

/** What the time of an item stands for, such as "Waiting for 6 minutes". */
export function sinceText({ kind, since }: Pick<NeedItem, 'kind' | 'since'>, now = Date.now()): string | null {
  const time = age(since, now)
  if (time === null) return null
  switch (kind) {
    case 'session': return `Waiting for ${time}`
    case 'stuck': return `Stuck for ${time}`
    case 'reply':
    case 'mail': return `Written ${time} ago`
    case 'due': return `Due ${time} ago`
    case 'failed': return `Failed ${time} ago`
    case 'finished': return `Finished ${time} ago`
    default: return `Last change ${time} ago`
  }
}

/** One sentence on why the item is in the list. */
export function reasonOf(item: NeedItem, now = Date.now()): string {
  switch (item.kind) {
    case 'question': return item.action === 'decide' ? 'Waits for your decision' : 'Waits for your answer'
    case 'reply': return `${item.reply.author || 'Somebody'} replied to you`
    case 'session': return `An agent waits for ${item.session.waiting_for === 'approval' || item.session.waiting_for === 'tool-approval' ? 'your permission' : 'your answer'}`
    case 'mail': return `Message from ${item.message.from}${item.earlier.length > 0 ? `, sent ${timesText(item.earlier.length + 1)}` : ''}`
    case 'due': return 'You put this off, and the date has passed'
    case 'failed': return item.step.run_title ? `A step of ${item.step.run_title} failed` : 'A workflow run failed'
    case 'stuck': return item.attention.detail ?? 'Stuck in Gas City'
    case 'blocked': return item.issue.reason ? `Paused: ${item.issue.reason}` : 'Marked as blocked, but nothing says by what'
    case 'quiet': return `Started, but no change for ${age(item.issue.since, now) ?? 'a week'}`
    case 'circle': return `${issues(item.issue.circle.length)} wait for each other`
    case 'finished': return item.issue.finished_children === 1 ? 'Its only part is done' : `All ${item.issue.finished_children} parts are done`
    case 'plan': return item.tasks === 1 ? 'Its only task is done' : `All ${item.tasks} tasks of this plan are done`
    case 'mentioned': return 'A commit mentions it, but it is still open'
  }
}

export function holdsText(holds: number): string | null {
  return holds === 0 ? null : `${issues(holds)} ${holds === 1 ? 'waits' : 'wait'} for this`
}

/** Said by "Put off", because the date is stored in the issue and everybody sees it. */
export const PUT_OFF_NOTE = 'The issue is marked as put off for everybody, so nobody and no agent picks it up until then. It comes back here on that day.'

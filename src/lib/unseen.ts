import type { UnseenIssue, UnseenPlan } from '../bindings'
import { statusLabel } from './status'

/** What is new about an issue or a plan, without which one it is. */
export type IssueNews = Omit<UnseenIssue, 'id'>
export type PlanNews = Omit<UnseenPlan, 'slug'>

const count = (n: number, one: string, several: string) => (n === 1 ? `1 ${one}` : `${n} ${several}`)
const present = (parts: Array<string | false | null>) => parts.filter((part): part is string => Boolean(part))
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** The parts for a row, which shows the present status next to them. */
export function issueNewsParts(news: IssueNews): string[] {
  if (news.is_new) return ['new']
  return present([
    news.status_before !== null && `was ${statusLabel(news.status_before)}`,
    news.comments > 0 && count(news.comments, 'new comment', 'new comments'),
    news.text && 'text changed',
  ])
}

export function planNewsParts(news: PlanNews): string[] {
  if (news.is_new) return ['new']
  return present([
    news.closed && 'closed',
    news.tasks_done > 0 && count(news.tasks_done, 'more task done', 'more tasks done'),
    news.text && 'text changed',
  ])
}

/** "Was Open · 2 new comments" */
export const newsLabel = (parts: readonly string[]) => capitalize(parts.join(' · '))

const sentence = (what: string, isNew: boolean, parts: readonly string[]) =>
  isNew ? `You have not opened this ${what} yet.` : `Since you last looked: ${parts.join(', ')}.`

/** For a workflow run whose steps are folded. */
export const runNewsSentence = (changed: number) =>
  `${changed.toLocaleString()} ${changed === 1 ? 'issue' : 'issues'} of this run changed since you last looked.`

/** The same as a sentence, for the open issue and for screen readers. */
export function issueNewsSentence(news: IssueNews, status: string): string {
  const parts = issueNewsParts(news)
  if (news.status_before !== null) parts[0] = `status changed from ${statusLabel(news.status_before)} to ${statusLabel(status)}`
  return sentence('issue', news.is_new, parts)
}

export const planNewsSentence = (news: PlanNews) => sentence('plan', news.is_new, planNewsParts(news))

/** What was new when the user came, together with what changed while the page stayed open. */
export function addIssueNews(before: IssueNews | null, later: IssueNews | null): IssueNews | null {
  if (!before || !later) return before ?? later
  return {
    is_new: before.is_new || later.is_new,
    status_before: before.status_before ?? later.status_before,
    text: before.text || later.text,
    comments: before.comments + later.comments,
  }
}

export function addPlanNews(before: PlanNews | null, later: PlanNews | null): PlanNews | null {
  if (!before || !later) return before ?? later
  return {
    is_new: before.is_new || later.is_new,
    closed: before.closed || later.closed,
    text: before.text || later.text,
    tasks_done: before.tasks_done + later.tasks_done,
  }
}

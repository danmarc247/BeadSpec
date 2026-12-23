import type {
  AttentionItem, ChangeSummary, CityMessage, CityNeeds, FailedStep, NeedsYouItem, ReplyItem, SessionRow,
} from '../../bindings'
import { groupRepeated } from '../gas-city/repeated'
import { parseOptions, type AnswerOption } from './options'

/** What a person has to do, in the order it is asked for. */
export const ACTIONS = ['answer', 'decide', 'repair', 'close'] as const
export type NeedAction = (typeof ACTIONS)[number]

/** An open issue that a commit mentions, from `bd orphans --json`. */
export interface MentionedIssue {
  issue_id: string
  title: string
  status: string
}

interface CityPlace {
  path: string
  name: string
}

interface NeedBase {
  /** The same for as long as this waits, so that selection and marks survive a refresh. */
  key: string
  action: NeedAction
  title: string
  since: string | null
  /** How many other issues wait for it. */
  holds: number
  /** The issue this is about, if it is one of the open project. */
  issueId: string | null
  /** Changes when there is something new to see under the same key. */
  stamp: string
}

export type NeedItem = NeedBase & (
  | { kind: 'question'; issue: NeedsYouItem; options: AnswerOption[] | null }
  | { kind: 'quiet' | 'blocked' | 'circle' | 'due' | 'finished'; issue: NeedsYouItem }
  | { kind: 'reply'; reply: ReplyItem }
  | { kind: 'session'; session: SessionRow; city: CityPlace }
  /** `earlier` has the same subject from the same sender, newest first. */
  | { kind: 'mail'; message: CityMessage; earlier: CityMessage[]; city: CityPlace }
  | { kind: 'failed'; step: FailedStep; city: CityPlace }
  | { kind: 'stuck'; attention: AttentionItem; city: CityPlace }
  | { kind: 'plan'; plan: ChangeSummary; tasks: number }
  | { kind: 'mentioned'; mentioned: MentionedIssue }
)
export type NeedItemKind = NeedItem['kind']

export function fromIssue(issue: NeedsYouItem): NeedItem {
  const base = {
    key: `issue:${issue.id}`,
    title: issue.title,
    since: issue.since,
    holds: issue.holds,
    issueId: issue.id,
    // A question stays the same one, whatever else changes in the issue.
    stamp: issue.kind === 'question' ? '' : `${issue.kind} ${issue.since}`,
  }
  switch (issue.kind) {
    case 'question': {
      const options = parseOptions(issue.text)
      const isDecision = issue.issue_type === 'decision' || options !== null
      return { ...base, kind: 'question', action: isDecision ? 'decide' : 'answer', issue, options }
    }
    case 'due': return { ...base, kind: 'due', action: 'decide', issue }
    case 'finished': return { ...base, kind: 'finished', action: 'close', issue }
    default: return { ...base, kind: issue.kind, action: 'repair', issue }
  }
}

export function fromReply(reply: ReplyItem): NeedItem {
  return {
    key: `reply:${reply.id}`, kind: 'reply', action: 'answer', title: reply.title, since: reply.at,
    holds: 0, issueId: reply.id, stamp: reply.at, reply,
  }
}

/** `rig` is the project's own name in the city. Null shows everything, as in the city folder. */
export function fromCity(needs: CityNeeds, rig: string | null): { items: NeedItem[]; elsewhere: number } {
  const city = { path: needs.info.city_path, name: needs.info.city_name }
  const base = { holds: 0, issueId: null }
  const all: Array<{ item: NeedItem; rig: string | null }> = [
    ...needs.questions.map(session => ({
      rig: session.rig,
      item: {
        ...base, key: `session:${city.path}:${session.id}`, kind: 'session' as const, action: 'answer' as const,
        title: session.title ?? session.agent ?? session.id, since: session.last_active,
        stamp: session.waiting_for ?? '', session, city,
      },
    })),
    ...groupRepeated(needs.mail, message => ({ between: [message.rig, message.from], ...message })).map(({ key, newest: message, earlier }) => ({
      rig: message.rig,
      item: {
        ...base, key: `mail:${city.path}:${key}`, kind: 'mail' as const, action: 'answer' as const,
        title: message.subject || 'Message without a subject', since: message.at, stamp: message.id, message, earlier, city,
      },
    })),
    ...needs.failed.map(step => ({
      rig: step.rig,
      item: {
        ...base, key: `step:${city.path}:${step.run_id}:${step.id}`, kind: 'failed' as const, action: 'repair' as const,
        title: step.title, since: step.at, stamp: '', step, city,
      },
    })),
    ...needs.stuck.map(attention => {
      const place = attention.bead?.rig ?? (attention.kind === 'rig' ? attention.target : null)
      const isOwn = place !== null && place === rig
      return {
        rig: place,
        item: {
          ...base, key: `stuck:${city.path}:${attention.kind}:${attention.bead?.id ?? attention.target ?? attention.title}`,
          kind: 'stuck' as const, action: 'repair' as const, title: attention.title, since: attention.at,
          issueId: isOwn ? attention.bead?.id ?? null : null, stamp: attention.at ?? '', attention, city,
        },
      }
    }),
  ]
  // gc uses the city's own name for what belongs to no project.
  const isHere = (place: string | null) => rig === null || place === null || place === rig || place === city.name
  const here = all.filter(entry => isHere(entry.rig))
  return { items: here.map(entry => entry.item), elsewhere: all.length - here.length }
}

/** The plans whose tasks are all ticked off, but which are not archived. */
export function fromPlans(changes: readonly ChangeSummary[]): NeedItem[] {
  return changes.flatMap(plan => {
    const { info, tasks, beads } = plan
    const isDone = !info.is_archived && tasks.state === 'counted' && tasks.total > 0 && tasks.done === tasks.total
    // Open issues of a plan say that work goes on, whatever its list says.
    if (!isDone || (beads.state === 'imported' && beads.done < beads.total)) return []
    return [{
      key: `plan:${info.slug}`, kind: 'plan' as const, action: 'close' as const, title: planTitle(info.slug),
      since: fromSeconds(info.last_modified), holds: 0,
      issueId: beads.state === 'imported' ? beads.epic_id : null, stamp: String(tasks.total), plan, tasks: tasks.total,
    }]
  })
}

/** Files have their time in seconds since 1970. */
function fromSeconds(time: string | null): string | null {
  const seconds = time === null ? NaN : Number.parseInt(time, 10)
  return Number.isNaN(seconds) ? null : new Date(seconds * 1000).toISOString()
}

function planTitle(slug: string): string {
  const words = slug.split(/[-_]/).filter(Boolean).join(' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function fromMentioned(issues: readonly MentionedIssue[]): NeedItem[] {
  // Work in progress has commits by nature.
  return issues.filter(issue => issue.status === 'open').map(mentioned => ({
    key: `mentioned:${mentioned.issue_id}`, kind: 'mentioned' as const, action: 'close' as const, title: mentioned.title,
    since: null, holds: 0, issueId: mentioned.issue_id, stamp: '', mentioned,
  }))
}

/** bd prints null, not [], when it finds none. */
export function parseMentioned(json: string): MentionedIssue[] {
  const rows: unknown = JSON.parse(json)
  if (!Array.isArray(rows)) return []
  return rows.filter((row): row is MentionedIssue =>
    typeof row === 'object' && row !== null && typeof row.issue_id === 'string' && typeof row.title === 'string')
}

const time = (item: NeedItem) => {
  const at = item.since === null ? NaN : Date.parse(item.since)
  return Number.isNaN(at) ? Infinity : at
}

export function compareNeeds(a: NeedItem, b: NeedItem): number {
  const order = ACTIONS.indexOf(a.action) - ACTIONS.indexOf(b.action) || b.holds - a.holds
  if (order !== 0) return order
  const [first, second] = [time(a), time(b)]
  // Infinity minus infinity is not a number.
  return first === second ? a.key.localeCompare(b.key) : first < second ? -1 : 1
}

/**
 * Everything in working order, with each issue only once: under the action that comes first.
 * A question comes before a reply to the same issue. It shows the reply too, and only there can
 * it be settled.
 */
export function mergeNeeds(items: readonly NeedItem[]): NeedItem[] {
  const seen = new Set<string>()
  const questions = new Set(items.flatMap(item => item.kind === 'question' ? [item.issueId] : []))
  return [...items].sort(compareNeeds).filter(item => {
    if (item.issueId === null) return true
    if (item.kind !== 'question' && questions.has(item.issueId)) return false
    if (seen.has(item.issueId)) return false
    seen.add(item.issueId)
    return true
  })
}

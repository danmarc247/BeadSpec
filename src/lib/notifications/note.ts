import { plural } from '../progress/words'
import type { FinishedItem, PlanRef } from './tracker'

export const MAX_NOTE_ITEMS = 20
const MAX_TITLE = 200

export type NoteItem = Pick<FinishedItem, 'kind' | 'id' | 'title' | 'how' | 'by' | 'folder'>

/** One message: everything that one comparison found, or that arrived while it was shown. */
export interface Note {
  id: string
  at: number
  read: boolean
  /** Sums up a pause, such as a hidden window. */
  away: boolean
  issues: number
  plansFinished: number
  plansClosed: number
  /** The plan all issues belong to, if it is the same one. */
  scope: PlanRef | null
  /** No unfinished issue is left in `scope`. */
  scopeDone: boolean
  /** Plans first. At most MAX_NOTE_ITEMS; the numbers above count all. */
  items: NoteItem[]
}

interface NoteInput {
  id: string
  at: number
  items: FinishedItem[]
  donePlans: string[]
  away: boolean
}

const shorten = (text: string) => (text.length > MAX_TITLE ? `${text.slice(0, MAX_TITLE - 1)}…` : text)
const plansFirst = (items: NoteItem[]) =>
  [...items.filter(item => item.kind === 'plan'), ...items.filter(item => item.kind === 'issue')].slice(0, MAX_NOTE_ITEMS)

export function createNote({ id, at, items, donePlans, away }: NoteInput): Note {
  const issues = items.filter(item => item.kind === 'issue')
  const plans = items.filter(item => item.kind === 'plan')
  const plan = issues[0]?.plan ?? null
  const scope = plan && issues.every(item => item.plan?.slug === plan.slug)
    ? { slug: plan.slug, title: shorten(plan.title) }
    : null
  return {
    id, at, away,
    read: false,
    issues: issues.length,
    plansFinished: plans.filter(item => item.how === 'finished').length,
    plansClosed: plans.filter(item => item.how === 'closed').length,
    scope,
    scopeDone: scope !== null && donePlans.includes(scope.slug),
    items: plansFirst(items).map(({ kind, id: itemId, title, how, by, folder }) =>
      ({ kind, id: itemId, title: shorten(title), how, ...(by ? { by: shorten(by) } : {}), ...(folder ? { folder } : {}) })),
  }
}

export function mergeNotes(shown: Note, added: Note): Note {
  const scope = shown.issues === 0 ? added.scope
    : added.issues === 0 || shown.scope?.slug === added.scope?.slug ? shown.scope
    : null
  return {
    id: shown.id,
    at: added.at,
    read: false,
    away: shown.away || added.away,
    issues: shown.issues + added.issues,
    plansFinished: shown.plansFinished + added.plansFinished,
    plansClosed: shown.plansClosed + added.plansClosed,
    scope,
    scopeDone: scope !== null && (added.issues > 0 ? added.scopeDone : shown.scopeDone),
    items: plansFirst([...shown.items, ...added.items]),
  }
}

export const totalOf = (note: Note) => note.issues + note.plansFinished + note.plansClosed

export function headlineOf(note: Note): string {
  if (totalOf(note) === 1) return note.items[0].title
  const finished = [
    note.issues > 0 && plural(note.issues, 'issue'),
    note.plansFinished > 0 && plural(note.plansFinished, 'plan'),
  ].filter(Boolean).join(' and ')
  const closed = note.plansClosed > 0 ? `${plural(note.plansClosed, 'plan')} closed` : ''
  const isOnlyIssues = note.plansFinished + note.plansClosed === 0
  const where = isOnlyIssues && note.scope ? ` in ${note.scope.title}` : ''
  return [finished && `${finished} finished${where}`, closed].filter(Boolean).join(', ')
}

/** What happened to one item, such as “Issue finished by maya”. */
export function describeItem(item: NoteItem): string {
  if (item.kind === 'issue') return item.by ? `Issue finished by ${item.by}` : 'Issue finished'
  return item.how === 'closed' ? 'Plan closed' : 'Plan finished: all tasks are done'
}

export function detailOf(note: Note): string {
  const text = describe(note)
  return note.away ? `While you were away: ${text}` : text
}

function describe(note: Note): string {
  const total = totalOf(note)
  const [first, second] = note.items
  if (total === 1) {
    if (first.kind === 'plan' || !note.scope) return describeItem(first)
    const by = first.by ? ` by ${first.by}` : ''
    return `${note.scopeDone ? 'Last open issue' : 'Issue'} finished${by} in ${note.scope.title}`
  }
  if (note.scopeDone && note.issues === total) return 'All issues of this plan are finished'
  if (total === 2) return `${first.title} and ${second.title}`
  return `${first.title}, ${second.title} and ${(total - 2).toLocaleString('en-GB')} more`
}

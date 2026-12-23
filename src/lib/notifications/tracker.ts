import type { ChangeInfo, ChangeSummariesResponse, ProgressOverview, Task } from '../../bindings'
import type { FinishedKind, OwnActions } from './ownActions'

/** Closed again this soon after it was reopened counts as the same finish. */
export const FLAP_WINDOW_MS = 10 * 60_000

const PLAN_LABEL = 'openspec:'
const PAUSED_LABEL = 'openspec:paused'
const MAX_CLOSERS = 1_000

export interface PlanRef { slug: string; title: string }

export interface FinishedItem {
  kind: FinishedKind
  /** Issue id, or the slug of the plan. */
  id: string
  title: string
  /** An issue is `finished`. A plan is `finished` when all tasks are done and `closed` when archived. */
  how: 'finished' | 'closed'
  /** Who or what closed it, when the Beads journal says so. */
  by?: string
  /** The plan an issue belongs to. */
  plan: PlanRef | null
  /** Folder of a plan. It gets a date when the plan is archived. */
  folder?: string
}

export interface FinishedIssues {
  items: FinishedItem[]
  /** Slugs of plans from `items` that have no unfinished issue left. */
  donePlans: string[]
}

/** `unknown` keeps what was known before, for example when a file could not be read. */
export type PlanState = 'open' | 'finished' | 'closed' | 'unknown'
export interface PlanSnapshotEntry { slug: string; folder: string; title: string; state: PlanState }

function planTitle(slug: string): string {
  const words = slug.split(/[-_]/).filter(Boolean).join(' ')
  return words ? words[0].toUpperCase() + words.slice(1) : slug
}

/** Like the Progress view: when a checklist and issues disagree, the lower figure counts. */
function planState(...measures: Array<{ done: number; total: number } | null>): PlanState {
  const counted = measures.filter(measure => measure !== null && measure.total > 0)
  return counted.length > 0 && counted.every(measure => measure!.done >= measure!.total) ? 'finished' : 'open'
}

export function plansFromSummaries({ changes }: ChangeSummariesResponse): PlanSnapshotEntry[] {
  return changes.map(({ info, tasks, beads }) => ({
    slug: info.slug,
    folder: info.name,
    title: planTitle(info.slug),
    state: info.is_archived ? 'closed'
      : tasks.state === 'unreadable' || beads.state === 'unknown' ? 'unknown'
      : tasks.state === 'missing' ? 'open'
      : planState(tasks, beads.state === 'imported' ? beads : null),
  }))
}

export function plansFromProgress({ pieces, closed_plans, items_error, plans_error }: ProgressOverview): PlanSnapshotEntry[] {
  if (plans_error !== null) return []
  const plans = pieces.flatMap((piece): PlanSnapshotEntry[] => {
    if (piece.kind !== 'plan' || !piece.slug) return []
    const total = Object.values(piece.counts).reduce((sum, count) => sum + count, 0)
    const state = piece.checklist_error || items_error !== null ? 'unknown'
      : piece.checklist === null ? 'open'
      : planState(piece.checklist, { done: piece.counts.done, total })
    return [{ slug: piece.slug, folder: piece.slug, title: piece.title, state }]
  })
  return [...plans, ...closed_plans.map((plan): PlanSnapshotEntry => ({ slug: plan.slug, folder: plan.folder, title: plan.name, state: 'closed' }))]
}

/** This list knows only which plans are archived. */
export function plansFromChanges(changes: ChangeInfo[]): PlanSnapshotEntry[] {
  return changes.map(({ slug, name, is_archived }) => ({ slug, folder: name, title: planTitle(slug), state: is_archived ? 'closed' : 'open' }))
}

const planOf = (task: Task) =>
  task.labels.find(label => label.startsWith(PLAN_LABEL) && label !== PAUSED_LABEL)?.slice(PLAN_LABEL.length) || null

/**
 * Finds what was finished between snapshots the app has loaded anyway. It keeps only the
 * previous state, asks for nothing itself, and starts silent: the first snapshot of each
 * list is the baseline. Make a new one for another project or after a pause without data.
 */
export function createFinishedTracker(project: string, own: OwnActions) {
  let seenTasks: Task[] | null = null
  let seenAt = 0
  let closedById = new Map<string, boolean>()
  /** Issues that went from closed to open, and when. */
  const reopened = new Map<string, number>()
  const closers = new Map<string, string>()
  /** Whether the latest closing in a plan came from this window. */
  const ownFinish = new Map<string, boolean>()

  const planLists = new Map<string, Map<string, PlanState>>()
  const reportedPlans = new Map<string, { state: PlanState; at: number }>()

  /** The plans of own closings that no issue snapshot has shown yet. */
  const hasPendingOwnIssue = (slug: string) =>
    own.size() > 0 && (seenTasks ?? []).some(task => task.status !== 'closed' && planOf(task) === slug && own.has(project, 'issue', task.id))

  function describePlans(tasks: Task[], slugs: Set<string>) {
    const titles = new Map<string, string>()
    const unfinished = new Set<string>()
    for (const task of tasks) {
      const slug = planOf(task)
      if (slug === null || !slugs.has(slug) || task.is_system) continue
      if (task.task_type !== 'epic') {
        if (task.status !== 'closed') unfinished.add(slug)
      } else if (!titles.has(slug) && task.title.trim() && !task.title.startsWith('OpenSpec:')) {
        titles.set(slug, task.title.trim())
      }
    }
    return { titles, unfinished }
  }

  return {
    observeIssues(tasks: Task[], now: number): FinishedIssues {
      const none: FinishedIssues = { items: [], donePlans: [] }
      const previousAt = seenAt
      seenAt = now
      // React Query keeps the same array when nothing changed.
      if (tasks === seenTasks) return none
      const isBaseline = seenTasks === null
      seenTasks = tasks

      const previous = closedById
      const next = new Map<string, boolean>()
      const found: Array<{ task: Task; slug: string | null }> = []
      const touchedPlans = new Map<string, boolean>()
      for (const [id, at] of reopened) if (now - at > FLAP_WINDOW_MS) reopened.delete(id)

      for (const task of tasks) {
        if (task.is_system) continue
        const closed = task.status === 'closed'
        next.set(task.id, closed)
        const wasClosed = previous.get(task.id)
        if (!closed) {
          if (wasClosed) reopened.set(task.id, now)
          continue
        }
        const wasOwn = own.take(project, 'issue', task.id)
        if (isBaseline || wasClosed) continue
        if (wasClosed === undefined && !(Date.parse(task.created_at) >= previousAt)) continue
        const slug = planOf(task)
        if (slug !== null) touchedPlans.set(slug, wasOwn && (touchedPlans.get(slug) ?? true))
        if (wasOwn || reopened.has(task.id)) continue
        found.push({ task, slug })
      }
      closedById = next
      for (const [slug, onlyOwn] of touchedPlans) ownFinish.set(slug, onlyOwn)
      if (found.length === 0) return none

      const slugs = new Set(found.flatMap(({ slug }) => slug ?? []))
      const { titles, unfinished } = describePlans(tasks, slugs)
      return {
        items: found.map(({ task, slug }) => {
          const by = closers.get(task.id)
          closers.delete(task.id)
          return {
            kind: 'issue', id: task.id, title: task.title, how: 'finished',
            ...(by ? { by } : {}),
            plan: slug === null ? null : { slug, title: titles.get(slug) ?? planTitle(slug) },
          }
        }),
        donePlans: [...slugs].filter(slug => !unfinished.has(slug)),
      }
    },

    /** `list` names where the snapshot comes from: each list has its own baseline. */
    observePlans(list: string, plans: PlanSnapshotEntry[], now: number): FinishedItem[] {
      const previous = planLists.get(list)
      const next = new Map(previous)
      planLists.set(list, next)
      const items: FinishedItem[] = []
      for (const { slug, folder, title, state } of plans) {
        if (state === 'unknown') continue
        const before = previous?.get(slug)
        next.set(slug, state)
        const wasOwn = state === 'closed' && own.take(project, 'plan', slug)
        if (before === undefined || before === state || before === 'closed' || state === 'open') continue

        const reported = reportedPlans.get(slug)
        const isRepeat = reported !== undefined && now - reported.at <= FLAP_WINDOW_MS && (reported.state === state || reported.state === 'closed')
        reportedPlans.set(slug, { state, at: now })
        if (wasOwn || isRepeat) continue
        if (state === 'finished' && (ownFinish.get(slug) || hasPendingOwnIssue(slug))) continue
        items.push({ kind: 'plan', id: slug, title, how: state, plan: null, folder })
      }
      return items
    },

    noteCloser(id: string, actor: string) {
      closers.delete(id)
      closers.set(id, actor)
      if (closers.size > MAX_CLOSERS) closers.delete(closers.keys().next().value!)
    },
  }
}

export type FinishedTracker = ReturnType<typeof createFinishedTracker>

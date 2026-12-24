import type { IssueChange, Task } from '../bindings'
import { statusChange } from './actions/issueActions'
import type { ActiveFilters } from './filterParser'
import { planOf, planTitle } from './planLabels'
import { PRIORITIES, priorityLabel } from './priority'
import { statusesInUse, statusLabel } from './status'
import { foldRuns, type RunMap, type WorkflowRun } from './workflowRuns'

export const BOARD_BY = ['status', 'assignee', 'priority', 'plan'] as const
/** What the columns of the board stand for. */
export type BoardBy = (typeof BOARD_BY)[number]

export const BOARD_BY_LABELS: Record<BoardBy, string> = { status: 'Status', assignee: 'Assignee', priority: 'Priority', plan: 'Plan' }

export const readBoardBy = (value: unknown): BoardBy => BOARD_BY.find(by => by === value) ?? 'status'

export interface BoardColumn {
  /** The status, name, priority or plan. Empty for issues without one. */
  key: string
  label: string
  tasks: Task[]
}

/** One card: an issue, or the steps of a workflow run that are in the same column. */
export interface BoardCard {
  /** The issue, or the run and its column. No two cards of the board have the same. */
  key: string
  /** The issues it stands for. An issue stands for itself. */
  tasks: readonly Task[]
  run?: WorkflowRun
  isOpen: boolean
  /** Under the card of its run. */
  isStep: boolean
}

/** The cards of a column. A run with one step here has no card of its own: the step says more. */
export function columnCards({ key: column, tasks }: BoardColumn, runs: RunMap, isOpen: (key: string) => boolean): BoardCard[] {
  const single = (task: Task, isStep: boolean): BoardCard => ({ key: task.id, tasks: [task], isOpen: false, isStep })
  if (runs.size === 0) return tasks.map(task => single(task, false))
  return foldRuns(tasks, runs).flatMap((row): BoardCard[] => {
    if ('task' in row) return [single(row.task, false)]
    if (row.tasks.length === 1) return [single(row.tasks[0], false)]
    const key = `run:${column}:${row.run.id}`
    const open = isOpen(key)
    return [{ key, tasks: row.tasks, run: row.run, isOpen: open, isStep: false }, ...(open ? row.tasks.map(task => single(task, true)) : [])]
  })
}

/** What dropping a card into a column does. */
export type Move =
  | { kind: 'change'; change: IssueChange }
  /** Needs a date, which is asked for first. */
  | { kind: 'put_off' }
  | { kind: 'none'; reason: string }

/** Statuses that belong to the way agents hand work around. */
const NOT_BY_HAND = new Set(['hooked', 'pinned'])

const byUrgency = (a: Task, b: Task) => a.priority - b.priority || b.updated_at.localeCompare(a.updated_at)
const byNewest = (a: Task, b: Task) => b.updated_at.localeCompare(a.updated_at)

const valueOf: Record<BoardBy, (task: Task) => string> = {
  status: task => task.status,
  assignee: task => task.assignee ?? '',
  priority: task => String(task.priority),
  plan: task => planOf(task) ?? '',
}

const picked = (filters: ActiveFilters, name: string) => {
  const values = filters[name]
  return Array.isArray(values) && values.length > 0 ? values : null
}

/** Which columns there are, also the empty ones that a card can be moved to. */
function columnsOf(by: BoardBy, present: ReadonlySet<string>, filters: ActiveFilters): Array<Omit<BoardColumn, 'tasks'>> {
  switch (by) {
    case 'status': {
      const only = picked(filters, 'status')
      return statusesInUse(present).filter(key => only?.includes(key) ?? true).map(key => ({ key, label: statusLabel(key) }))
    }
    case 'priority': {
      const only = picked(filters, 'priority')
      const known = PRIORITIES.map(({ value }) => String(value))
      const others = [...present].filter(key => !known.includes(key)).sort()
      return [...known, ...others].filter(key => only?.includes(key) ?? true).map(key => ({ key, label: priorityLabel(Number(key)) }))
    }
    case 'assignee':
    case 'plan': {
      const names = [...present].filter(Boolean).sort((a, b) => a.localeCompare(b))
      return [{ key: '', label: by === 'plan' ? 'No plan' : 'Not assigned' }, ...names.map(name => ({ key: name, label: by === 'plan' ? planTitle(name) : name }))]
    }
  }
}

/** The board, from the issues that the filters leave. */
export function boardColumns(tasks: readonly Task[], by: BoardBy, filters: ActiveFilters): BoardColumn[] {
  const found = new Map<string, Task[]>()
  for (const task of tasks) {
    const key = valueOf[by](task)
    const column = found.get(key)
    if (column) column.push(task)
    else found.set(key, [task])
  }
  return columnsOf(by, new Set(found.keys()), filters).map(column => ({
    ...column,
    tasks: (found.get(column.key) ?? []).sort(by === 'status' && column.key === 'closed' ? byNewest : byUrgency),
  }))
}

export function moveInto(by: BoardBy, key: string): Move {
  const change = (value: IssueChange): Move => ({ kind: 'change', change: value })
  switch (by) {
    case 'status':
      if (key === 'deferred') return { kind: 'put_off' }
      if (NOT_BY_HAND.has(key)) return { kind: 'none', reason: `Beads and its agents set the status ${statusLabel(key)}. A card cannot be moved there.` }
      return change(statusChange(key))
    case 'assignee': return change({ kind: 'assignee', assignee: key || null })
    case 'priority': return change({ kind: 'priority', priority: Number(key) })
    case 'plan': return change({ kind: 'plan', plan: key || null })
  }
}

/** The closest column on that side that takes cards, for moving with the keyboard. */
export function nextColumn(by: BoardBy, columns: readonly BoardColumn[], from: number, step: 1 | -1): number | null {
  for (let at = from + step; at >= 0 && at < columns.length; at += step) {
    if (moveInto(by, columns[at].key).kind !== 'none') return at
  }
  return null
}

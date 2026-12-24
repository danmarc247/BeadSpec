import type { Task } from '../bindings'

/** One run of a workflow: the issue it started with, and what its steps add up to. */
export interface WorkflowRun {
  id: string
  title: string
  /** Steps of the whole run, whatever the view and its filters show. */
  total: number
  done: number
  active: number
  blocked: number
  /** Open steps with a question for a person. */
  questions: number
}

export type RunMap = ReadonlyMap<string, WorkflowRun>

/** Records that hold a run together. They are never worked on, so they are no steps. */
const NO_STEP = new Set(['molecule', 'gate'])

export const NO_RUNS: RunMap = new Map()

/** The runs of the last lists, because every letter in the search asks for them again. */
const known = new WeakMap<readonly Task[], RunMap>()

/** Every workflow run with at least one step. `tasks` has to be all issues of the project. */
export function workflowRuns(tasks: readonly Task[]): RunMap {
  let runs = known.get(tasks)
  if (!runs) known.set(tasks, runs = findRuns(tasks))
  return runs
}

function findRuns(tasks: readonly Task[]): RunMap {
  const runs = new Map<string, WorkflowRun>()
  const titles = new Map<string, string>()
  for (const { id, run_id, title, status, task_type, labels } of tasks) {
    if (run_id === null) continue
    if (run_id === id) { titles.set(id, title); continue }
    if (NO_STEP.has(task_type)) continue
    let run = runs.get(run_id)
    if (!run) runs.set(run_id, run = { id: run_id, title: run_id, total: 0, done: 0, active: 0, blocked: 0, questions: 0 })
    run.total += 1
    if (status === 'closed') { run.done += 1; continue }
    if (status === 'in_progress') run.active += 1
    if (status === 'blocked') run.blocked += 1
    if (labels.includes('human')) run.questions += 1
  }
  for (const run of runs.values()) run.title = titles.get(run.id) ?? run.id
  return runs
}

/** What a run stands at, such as "3 of 7 steps done, 1 in progress". */
export function runSummary({ total, done, active, blocked, questions }: WorkflowRun): string {
  return [
    `${done} of ${total} ${total === 1 ? 'step' : 'steps'} done`,
    active > 0 && `${active} in progress`,
    blocked > 0 && `${blocked} blocked`,
    questions > 0 && `${questions} ${questions === 1 ? 'question' : 'questions'}`,
  ].filter(Boolean).join(', ')
}

export type FoldedRow = { task: Task } | { run: WorkflowRun; tasks: Task[] }

/** One row per run, at the place of its first issue. All other issues stay where they are. */
export function foldRuns(tasks: readonly Task[], runs: RunMap): FoldedRow[] {
  const rows: FoldedRow[] = []
  const members = new Map<string, Task[]>()
  for (const task of tasks) {
    const run = task.run_id === null ? undefined : runs.get(task.run_id)
    if (!run) { rows.push({ task }); continue }
    const found = members.get(run.id)
    if (found) { found.push(task); continue }
    const first = [task]
    members.set(run.id, first)
    rows.push({ run, tasks: first })
  }
  return rows
}

/** How many of these issues belong to a run, and to how many runs. */
export function countInRuns(tasks: readonly Task[], runs: RunMap): { issues: number; runs: number } {
  const seen = new Set<string>()
  let issues = 0
  for (const { run_id } of tasks) {
    if (run_id === null || !runs.has(run_id)) continue
    issues += 1
    seen.add(run_id)
  }
  return { issues, runs: seen.size }
}

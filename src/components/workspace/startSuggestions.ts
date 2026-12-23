import type { Task } from '../../bindings'

export type Reason = 'decision' | 'mine' | 'ready'

export interface Suggestion {
  task: Task
  reason: Reason
}

const byPriority = (a: Task, b: Task) => a.priority - b.priority
const HOW_MANY = 3

/**
 * What to look at first: something that waits for a decision, something you are working on,
 * and the most urgent work nobody has taken. More ready work fills the places left over.
 * `questions` are the issues that wait for a decision, as "Needs you" lists them.
 */
export function suggest(tasks: Task[], ready: Task[], actor: string, questions: readonly string[]): Suggestion[] {
  const isWork = (task: Task) => !task.is_system && !task.labels.includes('human')
  const decisions = questions.flatMap(id => tasks.find(task => task.id === id && task.status !== 'closed') ?? [])
  const mine = tasks.filter(task => isWork(task) && task.status === 'in_progress' && task.assignee === actor)
    .sort((a, b) => byPriority(a, b) || b.updated_at.localeCompare(a.updated_at))
  const free = ready.filter(task => !task.assignee && isWork(task)).sort(byPriority)

  const all = [
    ...decisions.slice(0, 1).map((task): Suggestion => ({ task, reason: 'decision' })),
    ...mine.slice(0, 1).map((task): Suggestion => ({ task, reason: 'mine' })),
    ...free.map((task): Suggestion => ({ task, reason: 'ready' })),
  ]
  const seen = new Set<string>()
  return all.filter(({ task: { id } }) => !seen.has(id) && seen.add(id)).slice(0, HOW_MANY)
}

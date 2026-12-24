/** What the user chooses from the preview of an import, and what follows from it. */
import type { ImportChoices, ImportIssue, ImportPreview, ImportTask } from '../../bindings'
import { countIssues } from '../issueChanges'

/** Which issue waits for which: as the texts of the tasks say, each for the one before, none, or set by hand. */
export type Order = 'texts' | 'chain' | 'none' | 'custom'

export interface ImportDraft {
  /** Lines of the tasks that get a new issue. */
  create: ReadonlySet<number>
  /** Issues that take over the number and text of their task. */
  rename: ReadonlySet<string>
  order: Order
  /** Lines each task waits for. Counts only with the order `custom`. */
  custom: ReadonlyMap<number, readonly number[]>
}

export interface Waiting {
  waitsFor: ImportTask[]
  /** Tasks that would come first, but get no issue. */
  leftOut: ImportTask[]
}

export const isOpen = (issue: ImportIssue) => issue.status !== 'closed'

export const canCreate = (task: ImportTask) => !task.done && (task.state === 'new' || task.state === 'rewritten')

/** Whether another issue can wait for this task. */
const canComeFirst = (task: ImportTask, { create }: ImportDraft) =>
  create.has(task.line) || (task.state !== 'unclear' && task.issues.some(isOpen))

/** Every new task gets an issue. What exists stays as it is until the user decides otherwise. */
export const startDraft = ({ tasks }: ImportPreview): ImportDraft => ({
  create: new Set(tasks.filter(task => task.state === 'new' && canCreate(task)).map(task => task.line)),
  rename: new Set(),
  order: 'texts',
  custom: new Map(),
})

/** What each task of the import waits for, in the order of `tasks.md`. */
export function waiting({ tasks }: ImportPreview, draft: ImportDraft): Map<number, Waiting> {
  const byLine = new Map(tasks.map(task => [task.line, task]))
  const result = new Map<number, Waiting>()
  let previous: ImportTask | undefined
  for (const task of tasks) {
    if (!draft.create.has(task.line)) continue
    const lines = draft.order === 'texts' ? task.after
      : draft.order === 'chain' ? (previous ? [previous.line] : [])
      : draft.order === 'custom' ? draft.custom.get(task.line) ?? []
      : []
    const first = [...lines].sort((a, b) => a - b).flatMap(line => byLine.get(line) ?? [])
    result.set(task.line, {
      waitsFor: first.filter(other => canComeFirst(other, draft)),
      leftOut: first.filter(other => !canComeFirst(other, draft)),
    })
    previous = task
  }
  return result
}

/** The tasks this one can wait for. Leaves out those that wait for it already. */
export function possibleFirst(preview: ImportPreview, draft: ImportDraft, line: number): ImportTask[] {
  const order = waiting(preview, draft)
  const followers = new Map<number, number[]>()
  for (const [follower, { waitsFor }] of order) {
    for (const first of waitsFor) followers.set(first.line, [...followers.get(first.line) ?? [], follower])
  }
  const later = new Set([line])
  // A set also visits what is added while it is walked through.
  for (const each of later) for (const follower of followers.get(each) ?? []) later.add(follower)
  return preview.tasks.filter(task => !later.has(task.line) && canComeFirst(task, draft))
}

/** Let one task wait for another, or no longer. The other tasks keep the order that is shown now. */
export function toggleFirst(preview: ImportPreview, draft: ImportDraft, line: number, first: number): ImportDraft {
  const custom = new Map(draft.order === 'custom' ? draft.custom
    : [...waiting(preview, draft)].map(([key, { waitsFor, leftOut }]) => [key, [...waitsFor, ...leftOut].map(task => task.line)]))
  const now = custom.get(line) ?? []
  custom.set(line, now.includes(first) ? now.filter(other => other !== first) : [...now, first])
  return { ...draft, order: 'custom', custom }
}

export function toggleCreate(draft: ImportDraft, lines: readonly number[], on: boolean): ImportDraft {
  const create = new Set(draft.create)
  for (const line of lines) {
    if (on) create.add(line)
    else create.delete(line)
  }
  return { ...draft, create }
}

/** What to do with an issue that no longer matches its task. */
export type Answer = 'keep' | 'rename' | 'create'

export function answerOf(task: ImportTask, { create, rename }: ImportDraft): Answer {
  if (create.has(task.line)) return 'create'
  return task.new_title !== null && rename.has(task.issues[0].id) ? 'rename' : 'keep'
}

export function answer(draft: ImportDraft, task: ImportTask, chosen: Answer): ImportDraft {
  const rename = new Set(draft.rename)
  for (const issue of task.issues) rename.delete(issue.id)
  if (chosen === 'rename') rename.add(task.issues[0].id)
  return { ...toggleCreate(draft, [task.line], chosen === 'create'), rename }
}

/** The answers that are possible for a task. */
export const answersFor = (task: ImportTask): Answer[] => [
  'keep',
  ...(task.new_title !== null ? ['rename' as const] : []),
  ...(canCreate(task) ? ['create' as const] : []),
]

export function toChoices(preview: ImportPreview, draft: ImportDraft): ImportChoices {
  return {
    fingerprint: preview.fingerprint,
    create: [...waiting(preview, draft)].map(([line, { waitsFor }]) => ({ line, after: waitsFor.map(task => task.line) })),
    rename: [...draft.rename],
  }
}

const joined = (parts: Array<string | false>) => parts.filter(part => part !== false).join(' and ')

/** What an import did or will do: "1 epic and 6 issues". */
export const describeNew = (epic: boolean, issues: number) =>
  joined([epic && '1 epic', issues > 0 && countIssues(issues)])

/** The name of the button that starts the import. */
export function importLabel({ create, rename }: ImportDraft): string {
  const text = joined([
    create.size > 0 && `create ${countIssues(create.size)}`,
    rename.size > 0 && (create.size > 0 ? `rename ${rename.size.toLocaleString()}` : `rename ${countIssues(rename.size)}`),
  ])
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : 'Import'
}

/** The import in one sentence, before it runs. */
export function importSummary({ epic, tasks, removed, other }: ImportPreview, { create, rename }: ImportDraft): string {
  const existing = new Set([...tasks.flatMap(task => task.issues), ...removed, ...other].map(issue => issue.id)).size
  const same = existing - rename.size
  const parts = [
    create.size > 0 && (epic
      ? `Creates ${countIssues(create.size)} in the epic ${epic.id}.`
      : `Creates ${describeNew(true, create.size)}.`),
    rename.size > 0 && `Renames ${countIssues(rename.size)}.`,
    create.size + rename.size === 0 && 'Nothing is created or changed.',
    same > 0 && `${countIssues(same)} ${same === 1 ? 'stays as it is' : 'stay as they are'}.`,
  ]
  return parts.filter(part => part !== false).join(' ')
}

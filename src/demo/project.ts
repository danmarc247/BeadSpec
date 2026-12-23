import type { ChangeInfo, HistoryEntry, ReadyIssue, Task, TaskDetail, TasksResponse } from '../bindings'
import { CHANGES, CONTEXT_LABELS, HISTORY, PROGRESS, generatedChange, generatedTask, seedTasks } from './data'
import type { DemoOptions } from './options'
import { fail } from './ipc'
import { DemoSpecs, LARGE_CHANGE } from './specs'

export interface DemoTask extends TaskDetail {
  /** Ruflo worker that filed the issue, if any. */
  worker: string | null
}

export interface TaskQuery {
  statuses: string[]
  labels: string[]
  priorities: number[]
  search: string | null
  sortCol: string | null
  sortDir: string | null
}

const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const time = (a: string, b: string) => Date.parse(a) - Date.parse(b)

/** The in-memory project behind the demo. Writes change it, so later reads show them. */
export class DemoProject {
  readonly tasks = new Map<string, DemoTask>()
  readonly changes: ChangeInfo[] = []
  readonly specs: DemoSpecs
  private readonly progress = new Map(Object.entries(PROGRESS))
  private readonly idsByLabel = new Map<string, Set<string>>()
  private readonly comments = new Map<string, HistoryEntry[]>()
  private created = 0

  constructor({ scenario, issues, changes, requirements }: Pick<DemoOptions, 'scenario' | 'issues' | 'changes' | 'requirements'>) {
    if (scenario !== 'empty') {
      // Archiving renames a change, so every project needs its own copies.
      this.changes.push(...CHANGES.map(change => ({ ...change })))
      if (requirements > 0) this.changes.push({ ...generatedChange(0), name: LARGE_CHANGE, slug: LARGE_CHANGE, specs: ['deadlines', 'exceptions'] })
      this.changes.push(...Array.from({ length: changes }, (_, i) => generatedChange(i)))
    }
    this.specs = new DemoSpecs(this.changes, name => this.changeProgress(name), requirements)
    if (scenario === 'empty') return

    for (let i = 0; i < changes; i++) {
      this.progress.set(generatedChange(i).slug, [i % 9, 8])
    }

    const seeds = [...seedTasks(), ...Array.from({ length: issues }, (_, i) => generatedTask(i, changes))]
    for (const task of seeds) {
      const context = scenario === 'unlabelled'
        ? []
        : CONTEXT_LABELS.filter(label => !label.startsWith('branch:') || !task.labels.some(l => l.startsWith('branch:')))
      this.insert({ ...task, labels: [...context, ...task.labels].sort() })
    }
    for (const task of this.tasks.values()) {
      for (const id of task.dependencies) this.tasks.get(id)?.dependents.push(task.id)
    }
  }

  get(id: string): DemoTask {
    return this.tasks.get(id) ?? fail(`Issue not found: ${id}`)
  }

  labelled(label: string): DemoTask[] {
    return [...(this.idsByLabel.get(label) ?? [])].map(id => this.get(id))
  }

  openBlockers(task: DemoTask): string[] {
    return task.dependencies.filter(id => this.get(id).status !== 'closed')
  }

  /** Mirrors filter_tasks() in src-tauri/src/commands/read.rs, including its default order. */
  query({ statuses, labels, priorities, search, sortCol, sortDir }: TaskQuery): TasksResponse {
    const needle = search?.toLowerCase()
    const matches = [...this.tasks.values()].filter(task =>
      (statuses.length === 0 || statuses.includes(task.status)) &&
      labels.every(label => task.labels.includes(label)) &&
      (priorities.length === 0 || priorities.includes(task.priority)) &&
      (!needle || `${task.id}\n${task.title}`.toLowerCase().includes(needle)))

    const direction = sortDir?.toLowerCase() === 'asc' ? 1 : -1
    const primary = (a: DemoTask, b: DemoTask) => {
      if (sortCol === 'status' || sortCol === 'title') return text(a[sortCol].toLowerCase(), b[sortCol].toLowerCase())
      if (sortCol === 'created_at') return time(a.created_at, b.created_at)
      return a.priority - b.priority
    }
    matches.sort((a, b) => primary(a, b) * direction || time(b.created_at, a.created_at) || text(a.id, b.id))
    return { tasks: matches.map(toTask), total_count: matches.length }
  }

  /** Mirrors ready_issues() in src-tauri/src/commands/read.rs, with the reasons bd gives. */
  ready(): ReadyIssue[] {
    const issues = [...this.tasks.values()].map(toTask).filter(task => !task.is_system)
    return issues
      .filter(task => task.status === 'open' && this.openBlockers(this.get(task.id)).length === 0)
      .sort((a, b) => a.priority - b.priority || text(a.id, b.id))
      .map(task => {
        const { dependencies, dependents } = this.get(task.id)
        return {
          task,
          reason: dependencies.length > 0 ? `${dependencies.length} blocker(s) resolved` : 'no blocking dependencies',
          unblocked_by: [...dependencies],
          unblocks: dependents.filter(id => this.get(id).status !== 'closed'),
        }
      })
  }

  create(title: string, description: string | null, priority: number | null, type: string | null): string {
    const now = new Date().toISOString()
    const id = `harbor-n${++this.created}`
    this.insert({
      id, title, description, status: 'open', priority: priority ?? 2, task_type: type ?? 'task', assignee: null,
      labels: [], dependencies: [], dependents: [], created_at: now, updated_at: now, worker: null,
    })
    return id
  }

  remove(id: string) {
    const task = this.get(id)
    for (const label of task.labels) this.idsByLabel.get(label)?.delete(id)
    for (const other of [...task.dependencies, ...task.dependents].map(otherId => this.get(otherId))) {
      other.dependencies = other.dependencies.filter(x => x !== id)
      other.dependents = other.dependents.filter(x => x !== id)
    }
    this.tasks.delete(id)
  }

  setField(id: string, field: string, value: string) {
    const task = this.get(id)
    if (field === 'priority') task.priority = Number(value)
    else if (field === 'title' || field === 'description' || field === 'assignee' || field === 'status') task[field] = value
    else fail(`Unsupported field: ${field}`)
    task.updated_at = new Date().toISOString()
  }

  addLabel(id: string, label: string) {
    const task = this.get(id)
    if (!task.labels.includes(label)) task.labels = [...task.labels, label].sort()
    this.index(label, id)
  }

  removeLabel(id: string, label: string) {
    const task = this.get(id)
    task.labels = task.labels.filter(l => l !== label)
    this.idsByLabel.get(label)?.delete(id)
  }

  link(blockedId: string, blockingId: string) {
    const [blocked, blocking] = [this.get(blockedId), this.get(blockingId)]
    if (blocked.dependencies.includes(blockingId)) return
    blocked.dependencies = [...blocked.dependencies, blockingId]
    blocking.dependents = [...blocking.dependents, blockedId]
  }

  unlink(blockedId: string, blockingId: string) {
    const [blocked, blocking] = [this.get(blockedId), this.get(blockingId)]
    blocked.dependencies = blocked.dependencies.filter(id => id !== blockingId)
    blocking.dependents = blocking.dependents.filter(id => id !== blockedId)
  }

  comment(id: string, body: string) {
    this.get(id)
    const added = this.comments.get(id) ?? []
    const timestamp = new Date().toISOString()
    added.push({
      id: `${id}-n${added.length + 1}`, field: 'comment', old_value: null, new_value: null,
      actor: 'me', timestamp, entry_type: 'comment', body,
    })
    this.comments.set(id, added)
  }

  history(id: string): HistoryEntry[] {
    return [...HISTORY(id), ...(this.comments.get(id) ?? [])]
  }

  /** Checked and total boxes in a change's tasks.md. */
  changeProgress(name: string) {
    const [done, total] = this.progress.get(slugOf(name)) ?? [0, 0]
    return { done, total }
  }

  private insert(task: DemoTask) {
    this.tasks.set(task.id, task)
    for (const label of task.labels) this.index(label, task.id)
  }

  private index(label: string, id: string) {
    const ids = this.idsByLabel.get(label) ?? new Set()
    this.idsByLabel.set(label, ids.add(id))
  }
}

/** The types used in data.ts that is_system_issue() in src-tauri/src/commands/read.rs hides. */
const SYSTEM_TYPES = new Set(['gate', 'molecule', 'message'])

/** Archived changes carry a date prefix that is not part of the slug. */
export const slugOf = (name: string) => name.replace(/^\d{4}-\d\d-\d\d-/, '')

export const toTask = (task: DemoTask): Task => ({
  id: task.id,
  title: task.title,
  status: task.status,
  priority: task.priority,
  task_type: task.task_type,
  assignee: task.assignee,
  labels: task.labels,
  worker_provenance: task.worker
    ? { worker: task.worker, notes_first_line: `Auto-filed by ruflo-${task.worker} worker on main` }
    : null,
  is_system: SYSTEM_TYPES.has(task.task_type),
  created_at: task.created_at,
  updated_at: task.updated_at,
})

import type {
  ChangeInfo,
  HistoryEntry,
  ReadyIssue,
  Task,
  TaskCounts,
  TaskDetail,
  TaskSummariesResponse,
  TasksPageResponse,
  TasksResponse,
} from '../bindings'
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
  private _revision = 1

  get revision(): number {
    return this._revision
  }

  constructor({ scenario, issues, changes, requirements }: Pick<DemoOptions, 'scenario' | 'issues' | 'changes' | 'requirements'>) {
    if (scenario !== 'empty' && scenario !== 'gascity-only' && scenario !== 'beads-only') {
      // Archiving renames a change, so every project needs its own copies.
      this.changes.push(...CHANGES.map(change => ({ ...change })))
      if (requirements > 0) this.changes.push({ ...generatedChange(0), name: LARGE_CHANGE, slug: LARGE_CHANGE, specs: ['deadlines', 'exceptions'] })
      this.changes.push(...Array.from({ length: changes }, (_, i) => generatedChange(i)))
    }
    this.specs = new DemoSpecs(this.changes, name => this.changeProgress(name), requirements)
    if (scenario === 'empty' || scenario === 'openspec-only' || scenario === 'gascity-only') return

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
    return { tasks: matches.map(toTask), total_count: matches.length, revision: this._revision }
  }

  queryPage(query: TaskQuery, offset: number, limit: number): TasksPageResponse {
    const all = this.query(query)
    const start = Math.min(offset, all.tasks.length)
    const end = Math.min(start + limit, all.tasks.length)
    return {
      tasks: all.tasks.slice(start, end),
      total_count: all.total_count,
      offset,
      limit,
      has_more: end < all.tasks.length,
      revision: this._revision,
    }
  }

  summaries(ids: string[]): TaskSummariesResponse {
    const seen = new Set<string>()
    const tasks: TaskSummariesResponse['tasks'] = []
    const missing: string[] = []
    for (const id of ids) {
      if (seen.has(id)) continue
      seen.add(id)
      const found = this.tasks.get(id)
      if (!found || found.status === 'deleted') {
        missing.push(id)
        continue
      }
      tasks.push({
        id: found.id,
        title: found.title,
        status: found.status,
        priority: found.priority,
        task_type: found.task_type,
        dependencies: [...found.dependencies],
        dependents: [...found.dependents],
      })
    }
    return { revision: this._revision, tasks, missing }
  }

  counts(labels: string[] = []): TaskCounts {
    const by_status: Record<string, number> = {}
    const by_priority: Record<number, number> = {}
    let total = 0
    for (const task of this.tasks.values()) {
      if (task.status === 'deleted') continue
      if (!labels.every(label => task.labels.includes(label))) continue
      total += 1
      by_status[task.status] = (by_status[task.status] ?? 0) + 1
      by_priority[task.priority] = (by_priority[task.priority] ?? 0) + 1
    }
    return { revision: this._revision, total, by_status, by_priority }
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
    this._revision += 1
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
    this._revision += 1
  }

  setField(id: string, field: string, value: string) {
    const task = this.get(id)
    if (field === 'priority') task.priority = Number(value)
    else if (field === 'title' || field === 'description' || field === 'assignee' || field === 'status') task[field] = value
    else fail(`Unsupported field: ${field}`)
    task.updated_at = new Date().toISOString()
    this._revision += 1
  }

  addLabel(id: string, label: string) {
    const task = this.get(id)
    if (!task.labels.includes(label)) task.labels = [...task.labels, label].sort()
    this.index(label, id)
    this._revision += 1
  }

  removeLabel(id: string, label: string) {
    const task = this.get(id)
    task.labels = task.labels.filter(l => l !== label)
    this.idsByLabel.get(label)?.delete(id)
    this._revision += 1
  }

  link(blockedId: string, blockingId: string) {
    const [blocked, blocking] = [this.get(blockedId), this.get(blockingId)]
    if (blocked.dependencies.includes(blockingId)) return
    blocked.dependencies = [...blocked.dependencies, blockingId]
    blocking.dependents = [...blocking.dependents, blockedId]
    this._revision += 1
  }

  unlink(blockedId: string, blockingId: string) {
    const [blocked, blocking] = [this.get(blockedId), this.get(blockingId)]
    blocked.dependencies = blocked.dependencies.filter(id => id !== blockingId)
    blocking.dependents = blocking.dependents.filter(id => id !== blockedId)
    this._revision += 1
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
    this._revision += 1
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

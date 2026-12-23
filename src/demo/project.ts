import type { ChangeInfo, HistoryEntry, Task, TaskDetail } from '../bindings'
import { historyOf } from './data'
import { loadChanges, loadTasks } from './sample'
import type { DemoOptions } from './options'
import { fail } from './ipc'
import { DemoSpecs, LARGE_CHANGE } from './specs'

export interface DemoTask extends TaskDetail {
  /** Ruflo worker that filed the issue, if any. */
  worker: string | null
}

/** The in-memory project behind the demo. Writes change it, so later reads show them. */
export class DemoProject {
  readonly tasks = new Map<string, DemoTask>()
  readonly changes: ChangeInfo[] = []
  readonly specs: DemoSpecs
  private readonly idsByLabel = new Map<string, Set<string>>()
  private readonly comments = new Map<string, HistoryEntry[]>()
  private created = 0

  constructor({ scenario, issues, changes, requirements }: Pick<DemoOptions, 'scenario' | 'issues' | 'changes' | 'requirements'>) {
    const documents = new Map<string, Record<string, string>>()
    if (scenario !== 'empty') {
      for (const { info, files } of loadChanges(changes)) {
        this.changes.push(info)
        documents.set(info.name, files)
      }
      if (requirements > 0) {
        this.changes.push({
          name: LARGE_CHANGE,
          slug: LARGE_CHANGE,
          is_archived: false,
          has_proposal: true,
          has_design: false,
          has_tasks: false,
          last_modified: String(Math.floor(Date.now() / 1000)),
          specs: ['deadlines', 'exceptions'],
        })
      }
    }
    this.specs = new DemoSpecs(this.changes, name => this.changeProgress(name), requirements, documents)
    if (scenario === 'empty') return

    for (const { comments, ...task } of loadTasks(issues, changes)) {
      const labels = scenario === 'unlabelled' ? task.labels.filter(label => !/^(branch|repo|worktree):/.test(label)) : task.labels
      this.insert({ ...task, labels })
      if (comments.length > 0) this.comments.set(task.id, comments)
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
    return [...historyOf(id), ...(this.comments.get(id) ?? [])].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
  }

  /** Text of a file in a change, such as `proposal.md` or `specs/webhooks/spec.md`. */
  document(change: string, path: string): string {
    return this.specs.document(change, path) ?? fail('File not found')
  }

  /** Checked and total boxes in a change's tasks.md. */
  changeProgress(change: string) {
    const boxes = this.specs.document(change, 'tasks.md')?.match(/^\s*- \[[ x]\]/gim) ?? []
    return { done: boxes.filter(box => /x/i.test(box)).length, total: boxes.length }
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
  created_at: task.created_at,
  updated_at: task.updated_at,
})

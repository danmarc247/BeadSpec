import type {
  ChangeInfo,
  HistoryEntry,
  ReadyIssue,
  Task,
  TaskDetail,
  TaskLink,
  TaskSummariesResponse,
} from '../bindings'
import { historyOf, REPLIED } from './data'
import { LEFTOVER_FILES, LEFTOVER_ISSUES } from './leftovers'
import { loadChanges, loadTasks } from './sample'
import type { DemoOptions } from './options'
import { fail } from './ipc'
import { DemoImports } from './imports'
import { DemoPlanning } from './planning'
import { DemoSpecs, LARGE_CHANGE } from './specs'
import { sampleRuns } from './workflows'

export interface DemoTask extends TaskDetail {
  /** Those that neither order the work nor build the hierarchy; see linksOf() for all of them. */
  links: TaskLink[]
  /** Ruflo worker that filed the issue, if any. */
  worker: string | null
  /** The issue that the workflow run around it started with. */
  run: string | null
}

type ProjectOptions = Pick<DemoOptions, 'scenario' | 'issues' | 'changes' | 'requirements' | 'runs'> & Partial<Pick<DemoOptions, 'leftovers' | 'sample'>>

/** The in-memory project behind the demo. Writes change it, so later reads show them. */
export class DemoProject {
  readonly tasks = new Map<string, DemoTask>()
  readonly changes: ChangeInfo[] = []
  readonly specs: DemoSpecs
  readonly planning: DemoPlanning
  readonly imports = new DemoImports(this)
  private readonly idsByLabel = new Map<string, Set<string>>()
  private readonly comments = new Map<string, HistoryEntry[]>()
  private readonly versions = new Map<string, number>()
  private created = 0
  private _revision = 1

  get revision(): number {
    return this._revision
  }

  constructor({ scenario, issues, changes, requirements, runs, leftovers = 'off', sample = 'harbor' }: ProjectOptions) {
    const documents = new Map<string, Record<string, string>>()
    if (scenario !== 'empty' && scenario !== 'gascity-only' && scenario !== 'beads-only') {
      for (const { info, files } of [...loadChanges(changes, sample), ...(leftovers === 'on' ? LEFTOVER_FILES : [])]) {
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
          task_files: [],
          last_modified: String(Math.floor(Date.now() / 1000)),
          specs: ['deadlines', 'exceptions'],
        })
      }
    }
    this.specs = new DemoSpecs(this.changes, name => this.changeProgress(name), requirements, documents)
    this.planning = new DemoPlanning(this.specs)
    if (sample !== 'harbor') this.specs.forgetAgentSettings()
    if (scenario === 'empty' || scenario === 'openspec-only' || scenario === 'gascity-only') return

    for (const { comments, ...task } of loadTasks(issues, changes, sample)) {
      const labels = scenario === 'unlabelled' ? task.labels.filter(label => !/^(branch|repo|worktree):/.test(label)) : task.labels
      this.insert({ ...task, labels, ...(scenario === 'all-closed' && { status: 'closed' }) })
      if (comments.length > 0) this.comments.set(task.id, comments)
    }
    for (const task of sampleRuns(runs)) this.insert(task)
    if (leftovers === 'on') for (const task of LEFTOVER_ISSUES) this.insert({ ...task, labels: [...task.labels], dependencies: [], dependents: [] })
    if (this.tasks.has(REPLIED.id)) this.comments.set(REPLIED.id, REPLIED.comments)
    for (const task of this.tasks.values()) {
      for (const id of task.dependencies) this.tasks.get(id)?.dependents.push(task.id)
      for (const { id, kind, outgoing } of task.links) if (outgoing) this.tasks.get(id)?.links.push({ id: task.id, kind, outgoing: false })
    }
  }

  get(id: string): DemoTask {
    return this.tasks.get(id) ?? fail(`Issue not found: ${id}`)
  }

  /** Moves with every change of a field, but not of labels, comments or links, like bd's own. */
  version(id: string): number {
    return this.versions.get(id) ?? 1
  }

  labelled(label: string): DemoTask[] {
    return [...(this.idsByLabel.get(label) ?? [])].map(id => this.get(id))
  }

  openBlockers(task: DemoTask): string[] {
    return task.dependencies.filter(id => this.get(id).status !== 'closed')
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
        links: this.linksOf(found),
      })
    }
    return { revision: this._revision, tasks, missing }
  }

  linksOf({ id, parent, dependencies, dependents, links }: DemoTask): TaskLink[] {
    const link = (kind: string, outgoing: boolean) => (other: string) => ({ id: other, kind, outgoing })
    const parts = [...this.tasks.values()].filter(task => task.parent === id && task.status !== 'deleted').map(task => task.id)
    return [
      ...dependencies.map(link('blocks', true)),
      ...(parent ? [parent] : []).map(link('parent-child', true)),
      ...dependents.map(link('blocks', false)),
      ...parts.map(link('parent-child', false)),
      ...links,
    ]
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
      id, title, description, design: null, acceptance_criteria: null, notes: null, status: 'open', priority: priority ?? 2, task_type: type ?? 'task',
      assignee: null, due_at: null, defer_until: null, estimated_minutes: null, external_ref: null, parent: null,
      labels: [], dependencies: [], dependents: [], links: [], created_at: now, updated_at: now, worker: null, run: null,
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
    for (const other of this.tasks.values()) {
      if (other.links.some(link => link.id === id)) other.links = other.links.filter(link => link.id !== id)
      if (other.parent === id) other.parent = null
    }
    this.tasks.delete(id)
    this._revision += 1
  }

  /** The issues as they are now, for an undo. */
  save(): ReadonlyMap<string, DemoTask> {
    return new Map([...this.tasks].map(([id, task]) => [id, { ...task }]))
  }

  restore(saved: readonly DemoTask[]) {
    for (const task of saved) {
      for (const label of this.tasks.get(task.id)?.labels ?? []) this.idsByLabel.get(label)?.delete(task.id)
      this.insert({ ...task })
    }
    this._revision += 1
  }

  addNote(id: string, text: string) {
    const task = this.get(id)
    task.notes = [task.notes, text.trim()].filter(Boolean).join('\n')
    this._revision += 1
  }

  setField(id: string, field: string, value: string) {
    if (field === 'priority') this.edit(id, { priority: Number(value) })
    else if (field === 'title' || field === 'description' || field === 'assignee' || field === 'status') this.edit(id, { [field]: value })
    else fail(`Unsupported field: ${field}`)
  }

  edit(id: string, values: Partial<DemoTask>) {
    Object.assign(this.get(id), values, { updated_at: new Date().toISOString() })
    this.versions.set(id, this.version(id) + 1)
    this._revision += 1
  }

  /** The kind of the link from one issue to another, if there is one. Beads allows one for each direction. */
  linkKind(from: string, to: string): string | null {
    return this.linksOf(this.get(from)).find(link => link.outgoing && link.id === to)?.kind ?? null
  }

  addLink(from: string, to: string, kind: string) {
    if (kind === 'blocks') return this.link(from, to)
    this.putLink(from, { id: to, kind, outgoing: true })
    this.putLink(to, { id: from, kind, outgoing: false })
    this._revision += 1
  }

  removeLink(from: string, to: string, kind: string) {
    if (kind === 'blocks') return this.unlink(from, to)
    const [source, target] = [this.get(from), this.get(to)]
    source.links = source.links.filter(link => !(link.id === to && link.kind === kind && link.outgoing))
    target.links = target.links.filter(link => !(link.id === from && link.kind === kind && !link.outgoing))
    this._revision += 1
  }

  private putLink(id: string, link: TaskLink) {
    const task = this.get(id)
    task.links = [...task.links, link]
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
    const added = [...this.comments.get(id) ?? []]
    const timestamp = new Date().toISOString()
    added.push({
      id: `${id}-n${added.length + 1}`, field: 'comment', old_value: null, new_value: null,
      actor: 'me', timestamp, entry_type: 'comment', body,
    })
    this.comments.set(id, added)
    this._revision += 1
  }

  commentCount(id: string): number {
    return this.comments.get(id)?.length ?? 0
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

  /** Adds issues that are linked to each other. */
  addAll(tasks: readonly DemoTask[]) {
    for (const task of tasks) this.insert(task)
    for (const task of tasks) {
      for (const id of task.dependencies) this.get(id).dependents.push(task.id)
    }
    this._revision += 1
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

const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** The types used in Harbor that is_system_issue() in src-tauri/src/commands/read.rs hides. */
const SYSTEM_TYPES = new Set(['gate', 'molecule', 'message'])

export const toTask = (task: DemoTask): Task => ({
  id: task.id,
  title: task.title,
  status: task.status,
  priority: task.priority,
  task_type: task.task_type,
  assignee: task.assignee,
  labels: task.labels,
  due_at: task.due_at,
  worker_provenance: task.worker
    ? { worker: task.worker, notes_first_line: `Auto-filed by ruflo-${task.worker} worker on main` }
    : null,
  is_system: SYSTEM_TYPES.has(task.task_type),
  run_id: task.run,
  created_at: task.created_at,
  updated_at: task.updated_at,
})

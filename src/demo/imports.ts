import type {
  ImportChoices, ImportIssue, ImportPreview, ImportRecord_Deserialize, ImportResult, ImportTask, ImportUndoOutcome, IssueMark,
  TaskDifference,
} from '../bindings'
import { fail } from './ipc'
import type { DemoProject, DemoTask } from './project'

const EPIC_TYPES = new Set(['epic', 'feature'])

const split = (title: string) => {
  const [, number, text] = /^(\d+(?:\.\d+)+)\s+(.+)$/.exec(title) ?? []
  return number ? { number, text } : { number: null, text: title }
}

/** The import of a change into Beads. It follows src-tauri/src/openspec_tasks/import.rs for the cases of the sample. */
export class DemoImports {
  /** Number and text of the task an issue was made for. Without an entry, the title counts. */
  private readonly taskOf = new Map([
    ['harbor-9k2.4', '3.1 Reservation calendar view'],
    ['harbor-9k2.5', '4.1 Email the skipper when a berth is reassigned'],
  ])

  constructor(private readonly project: DemoProject) {}

  preview(change: string): ImportPreview {
    const { project } = this
    const content = project.document(change, 'tasks.md')
    const issues = project.labelled(`openspec:${change}`)
    const epic = issues.find(issue => issue.task_type === 'epic')
    const left = new Set(issues.filter(issue => !EPIC_TYPES.has(issue.task_type)))
    const take = (matches: (ref: ReturnType<typeof split>) => boolean) => {
      const found = [...left].filter(issue => matches(split(this.taskOf.get(issue.id) ?? issue.title)))
      for (const issue of found) left.delete(issue)
      return found
    }

    let section: string | null = null
    const tasks: ImportTask[] = []
    for (const [index, text] of content.split(/\r?\n/).entries()) {
      if (text.startsWith('## ')) section = text.slice(3).trim()
      const [, mark, number, title] = /^- \[([ x])\] (\d+(?:\.\d+)+) (.+)$/i.exec(text) ?? []
      if (number) tasks.push({ file: 'tasks.md', line: index + 1, number, text: title, section, done: mark !== ' ', state: 'new', issues: [], new_title: null, after: [] })
    }
    if (tasks.length === 0) return fail('There is no numbered task in tasks.md, such as “- [ ] 1.1 Add a button”')
    for (const task of tasks) {
      const found = take(ref => ref.text === task.text)
      if (found.length === 0) continue
      const [issue] = found
      const { number, text } = split(this.taskOf.get(issue.id) ?? issue.title)
      const isMoved = number !== null && number !== task.number
      Object.assign(task, { state: isMoved ? 'renumbered' : 'linked', issues: found.map(toImportIssue) })
      if (isMoved && issue.status !== 'closed') task.new_title = `${task.number} ${text}`
    }
    for (const task of tasks) {
      if (task.issues.length > 0) continue
      const found = take(ref => ref.number === task.number)
      if (found.length > 0) {
        Object.assign(task, { state: 'rewritten', issues: found.map(toImportIssue) })
        if (found.length === 1 && found[0].status !== 'closed') task.new_title = `${task.number} ${task.text}`
      } else if (task.done) task.state = 'done'
    }
    for (const task of tasks) {
      if (task.done || (task.state !== 'new' && task.state !== 'rewritten')) continue
      const [, names] = /\(after ([\d., ]+)\)/.exec(task.text) ?? []
      const first = tasks.filter(other => names?.split(/[, ]+/).includes(other.number))
      task.after = first.filter(other => !other.done || other.issues.some(issue => issue.status !== 'closed')).map(other => other.line)
    }
    const rest = [...left]
    return {
      epic: epic ? toImportIssue(epic) : null,
      epic_title: `OpenSpec: ${change}`,
      labels: [`openspec:${change}`, 'branch:main', 'worktree:harbor', 'repo:harbor'],
      tasks,
      removed: rest.filter(issue => this.taskOf.has(issue.id)).map(toImportIssue),
      other: rest.filter(issue => !this.taskOf.has(issue.id)).map(toImportIssue),
      fingerprint: JSON.stringify([content, issues.map(issue => [issue.id, issue.title, issue.status])]),
    }
  }

  run(change: string, { fingerprint, create, rename }: ImportChoices): ImportResult {
    const { project } = this
    const preview = this.preview(change)
    if (preview.fingerprint !== fingerprint) return fail('The tasks or their issues changed after this preview. Nothing was imported.')
    const add = (title: string, type: string, parent: string | null) => {
      const id = project.create(title, null, 2, type)
      for (const label of preview.labels) project.addLabel(id, label)
      project.get(id).parent = parent
      return id
    }
    const epicId = preview.epic?.id ?? (create.length > 0 ? add(preview.epic_title, 'epic', null) : null)
    const byLine = new Map(preview.tasks.map(task => [task.line, task]))
    const created = new Map(create.map(({ line }) => {
      const { number, text } = byLine.get(line)!
      const id = add(`${number} ${text}`, 'task', epicId)
      this.taskOf.set(id, `${number} ${text}`)
      return [line, id]
    }))
    for (const { line, after } of create) {
      for (const first of after) {
        const issues = created.has(first) ? [created.get(first)!] : byLine.get(first)!.issues.map(issue => issue.id)
        for (const id of issues) project.link(created.get(line)!, id)
      }
    }
    const renamed = rename.map(id => {
      const task = preview.tasks.find(({ issues }) => issues.some(issue => issue.id === id))!
      const before = { title_before: project.get(id).title, spec_id_before: this.taskOf.get(id) ?? '' }
      project.setField(id, 'title', task.new_title!)
      this.taskOf.set(id, `${task.number} ${task.text}`)
      return { ...before, id }
    })
    const isNewEpic = preview.epic === null && epicId !== null
    return {
      epic_id: epicId,
      epic_created: isNewEpic,
      created: [...created.values()],
      renamed: rename,
      problems: [],
      undo: {
        created: [...(isNewEpic ? [epicId] : []), ...created.values()].map(id => this.mark(id)),
        renamed: renamed.map(({ id, ...before }) => ({ ...before, after: this.mark(id) })),
      },
    }
  }

  undo({ created, renamed }: ImportRecord_Deserialize): ImportUndoOutcome {
    const { project } = this
    const isChanged = (mark: { id: string }) => !project.tasks.has(mark.id) || JSON.stringify(this.mark(mark.id)) !== JSON.stringify(mark)
    const ids = [...created, ...renamed.map(issue => issue.after)].filter(isChanged).map(mark => mark.id)
    if (ids.length > 0) return { kind: 'changed_since', ids }
    for (const { id } of created) {
      project.remove(id)
      this.taskOf.delete(id)
    }
    for (const { after, title_before, spec_id_before } of renamed) {
      project.setField(after.id, 'title', title_before)
      if (spec_id_before) this.taskOf.set(after.id, spec_id_before)
      else this.taskOf.delete(after.id)
    }
    return { kind: 'undone' }
  }

  /** What only a person can settle between the tasks of a change and its issues. */
  differences(change: string): TaskDifference[] {
    const { tasks, removed } = this.preview(change)
    const ids = (issues: readonly ImportIssue[]) => issues.map(issue => issue.id)
    return [
      ...tasks.flatMap(({ state, done, issues, line, number, text }): TaskDifference[] => {
        const open = done && state !== 'rewritten' ? issues.filter(issue => issue.status !== 'closed') : []
        const kind = state === 'rewritten' ? 'text_changed' : open.length > 0 ? 'ticked_but_open' : null
        return kind ? [{ change, kind, file: 'tasks.md', line, task: `${number} ${text}`, issue_ids: ids(kind === 'text_changed' ? issues : open) }] : []
      }),
      ...removed.map((issue): TaskDifference => ({ change, kind: 'not_in_tasks', file: null, line: null, task: null, issue_ids: [issue.id] })),
    ]
  }

  private mark(id: string): IssueMark {
    const { labels, dependencies, dependents, parent } = this.project.get(id)
    const parts = [...this.project.tasks.values()].filter(task => task.parent === id).length
    return {
      id, revision: String(this.project.version(id)), labels: [...labels].sort(), comments: this.project.commentCount(id),
      links: dependencies.length + dependents.length + (parent ? 1 : 0) + parts,
    }
  }
}

const toImportIssue = ({ id, title, status, labels, dependencies }: DemoTask): ImportIssue =>
  ({ id, title, status, labels, waits_for: dependencies })

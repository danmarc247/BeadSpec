import type { ActionQuestion } from '../bindings'
import { toolAction } from '../lib/actions/toolActions'
import { fail, type CommandHandlers } from './ipc'
import type { DemoProject, DemoTask } from './project'

interface Entry {
  id: string
  title: string
  made_at: number
  /** The issues that the action changed. `after` is undefined for a deleted one. */
  changed: Array<{ before: DemoTask; after: DemoTask | undefined }>
}

/** A later change that was undone leaves only a new time. */
const isSame = (a: DemoTask | undefined, b: DemoTask | undefined) =>
  JSON.stringify({ ...a, updated_at: '' }) === JSON.stringify({ ...b, updated_at: '' })

/** Mirrors src-tauri/src/actions. */
export function createToolActionHandlers(project: DemoProject): Pick<CommandHandlers, 'runAction' | 'undoAction' | 'listUndo'> {
  const entries: Entry[] = []
  const questions = new Map<string, string>()
  let next = 1

  return {
    runAction: (_path, request, token) => {
      const info = toolAction(request.action)
      const { issues, values } = request
      const [id] = issues
      const fill = ([one, many]: readonly [string, string]) => {
        let out = (issues.length <= 1 ? one : many)
          .replace('{issue}', id ?? '')
          .replace('{count}', String(issues.length))
          .replace('{other}', values.other ?? '')
        for (const [name, value] of Object.entries(values)) out = out.replace(`{${name}}`, value)
        return out
      }
      const tasks = issues.map(issue => project.get(issue))
      if (values.other && project.linksOf(tasks[0]).some(link => link.id === values.other)) {
        fail(`${id} and ${values.other} are already linked. Remove that link first.`)
      }

      const about = JSON.stringify(request)
      const needsConfirm = issues.length > 1 || info.risk === 'consequences' || info.risk === 'destroys'
      if (needsConfirm && !(token && questions.get(token) === about)) {
        const undoInfo = info.undo
        const hasUndo = undoInfo.kind === 'rows'
        const details: string[] = undoInfo.kind === 'rows'
          ? ['You can undo this until one of these issues changes again.', ...(undoInfo.except ? [undoInfo.except] : [])]
          : [undoInfo.reason]
        const command = request.action === 'beads.delete'
          ? `bd delete ${issues.join(' ')} --force`
          : request.action === 'beads.prune_ephemeral'
            ? 'bd prune --force'
            : request.action === 'beads.resolve_gate'
              ? `bd gate resolve ${id} --reason "${values.reason ?? ''}"`
              : request.action === 'ruflo.delete_memory'
                ? `ruflo memory delete --key ${values.key ?? ''} --namespace ${values.namespace ?? ''}`
                : null
        const question: ActionQuestion = {
          token: String(next++),
          title: fill([info.question.one, info.question.many]),
          confirm: info.question.confirm,
          has_undo: hasUndo,
          issues: tasks.map(task => [task.id, task.title]),
          details,
          command,
        }
        questions.set(question.token, about)
        return { kind: 'asks', question }
      }

      if (request.action === 'gitnexus.reindex' || request.action === 'ruflo.delete_memory') {
        return { kind: 'done', message: fill(info.done), undo: null, error: null }
      }

      const before = project.save()
      switch (request.action) {
        case 'beads.note': project.addNote(id, values.text); break
        case 'beads.relate': project.addLink(id, values.other, 'relates-to'); break
        case 'beads.delete': for (const issue of issues) project.remove(issue); break
        case 'beads.resolve_gate': project.setField(id, 'status', 'closed'); break
        case 'beads.rename_label':
          for (const task of project.tasks.values()) {
            if (task.labels.includes(values.old_label)) {
              project.removeLabel(task.id, values.old_label)
              project.addLabel(task.id, values.new_label)
            }
          }
          break
        case 'beads.prune_ephemeral':
          break
        default:
          project.addLink(id, values.other, request.action === 'beads.duplicate' ? 'duplicates' : 'supersedes')
          project.setField(id, 'status', 'closed')
      }
      const after = project.save()
      const changed = [...before.values()].map(task => ({ before: task, after: after.get(task.id) })).filter(task => !isSame(task.before, task.after))
      const entry = { id: String(next++), title: fill(info.done), made_at: Date.now(), changed }
      if (changed.length > 0) entries.unshift(entry)
      return { kind: 'done', message: entry.title, undo: changed.length > 0 ? entry.id : null, error: null }
    },
    undoAction: (_path, id) => {
      const entry = entries.find(candidate => candidate.id === id)
      if (!entry) return fail('This cannot be undone any more')
      const { title, changed } = entry
      const others = changed.filter(({ before, after }) => !isSame(after, project.tasks.get(before.id)))
      if (others.length > 0) return { kind: 'changed_since', title, issues: others.map(({ before }) => before.id) }
      entries.splice(entries.indexOf(entry), 1)
      project.restore(changed.map(({ before }) => before))
      return { kind: 'undone', title, different: [] }
    },
    listUndo: () => entries.map(({ id, title, made_at }) => ({ id, title, made_at })),
  }
}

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
      const fill = ([one, many]: readonly [string, string]) => (issues.length === 1 ? one : many)
        .replace('{issue}', id).replace('{count}', String(issues.length)).replace('{other}', values.other ?? '')
      const tasks = issues.map(issue => project.get(issue))
      if (values.other && project.linksOf(tasks[0]).some(link => link.id === values.other)) {
        fail(`${id} and ${values.other} are already linked. Remove that link first.`)
      }

      const about = JSON.stringify(request)
      if (issues.length > 1 && !(token && questions.get(token) === about)) {
        const question: ActionQuestion = {
          token: String(next++), title: fill([info.question.one, info.question.many]), confirm: info.question.confirm, has_undo: true,
          issues: tasks.map(task => [task.id, task.title]),
          details: ['You can undo this until one of these issues changes again.', ...(info.undo.except ? [info.undo.except] : [])],
          command: `bd delete ${issues.join(' ')} --force`,
        }
        questions.set(question.token, about)
        return { kind: 'asks', question }
      }

      const before = project.save()
      switch (request.action) {
        case 'beads.note': project.addNote(id, values.text); break
        case 'beads.relate': project.addLink(id, values.other, 'relates-to'); break
        case 'beads.delete': for (const issue of issues) project.remove(issue); break
        default:
          project.addLink(id, values.other, request.action === 'beads.duplicate' ? 'duplicates' : 'supersedes')
          project.setField(id, 'status', 'closed')
      }
      const after = project.save()
      const changed = [...before.values()].map(task => ({ before: task, after: after.get(task.id) })).filter(task => !isSame(task.before, task.after))
      const entry = { id: String(next++), title: fill(info.done), made_at: Date.now(), changed }
      entries.unshift(entry)
      return { kind: 'done', message: entry.title, undo: entry.id, error: null }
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

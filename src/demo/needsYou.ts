import type {
  AnswerOutcome, CityNeeds, NeedKind, NeedsYouItem, SectionInfo, SessionQuestion,
} from '../bindings'
import { isOverdue } from '../lib/dueDate'
import { hoursAgo } from './data'
import { CITY_PATH, type createGasCityHandlers } from './gascity'
import { fail, type CommandHandlers } from './ipc'
import type { DemoOptions } from './options'
import type { DemoProject, DemoTask } from './project'

const days = (count: number) => hoursAgo(count * 24)
const inDays = (count: number) => new Date(Date.now() + count * 86_400_000).toISOString()

/** States that the sample issues do not have by themselves, so that every kind of item shows. */
const STAGED: Record<string, { kind: NeedKind; since: string } & Partial<NeedsYouItem>> = {
  'harbor-s6j': { kind: 'quiet', since: hoursAgo(5.2) },
  'harbor-b31': { kind: 'finished', since: days(2), finished_children: 3 },
  'harbor-e8m': { kind: 'circle', since: days(4) },
}
const CIRCLE = ['harbor-e8m', 'harbor-w8e']

type NeedsYouHandlers = Pick<CommandHandlers,
  | 'getNeedsYou' | 'listReplies' | 'listWaitingWork' | 'answerQuestion' | 'closeQuestion' | 'sendComment'
  | 'getCityNeeds' | 'getSessionQuestion' | 'answerCitySession' | 'replyToCityMail' | 'markCityMail'>

const SESSION = 'pc-harbor-reviewer'
const QUESTION: SessionQuestion = {
  request_id: 'tmux-7efa884fd5ae7282', kind: 'approval', tool: 'Bash', command: 'git push origin reservations',
  description: 'Share the reviewed reservation changes',
  prompt: 'Bash: git push origin reservations\nShare the reviewed reservation changes',
  is_complete: true,
}

/** The commands behind "Needs you". Answers change the project, so they stay after a refresh. */
export function createNeedsYouHandlers(
  { needs, scenario, actor, gascity }: DemoOptions,
  project: DemoProject,
  city: ReturnType<typeof createGasCityHandlers>,
): NeedsYouHandlers {
  const answeredSessions = new Set<string>()
  const readMail = new Set<string>()
  const isStaged = needs === 'default' && scenario === 'default'

  const later = project.tasks.get('harbor-u5p')
  if (later?.status === 'deferred') later.defer_until = inDays(12)
  const due = isStaged ? project.tasks.get('harbor-r2k') : undefined
  if (due) {
    due.status = 'deferred'
    due.defer_until = days(1)
  }

  const guard = () => {
    if (scenario === 'error') fail('connection_failed: connection refused (127.0.0.1:3307)')
    if (needs === 'failing') fail('database is locked by another process')
  }
  const open = () => needs === 'none' ? [] : [...project.tasks.values()].filter(task => task.status !== 'closed')
  const isQuestion = (task: DemoTask) => task.labels.includes('human')
  const isWaiting = (task: DemoTask) => ['open', 'blocked'].includes(task.status) && !isQuestion(task) && project.openBlockers(task).length > 0
  const holds = (task: DemoTask) => task.dependents.filter(id => project.get(id).status !== 'closed').length

  const toItem = (task: DemoTask): NeedsYouItem | null => {
    const stage = isStaged ? STAGED[task.id] : undefined
    // After a change it is not quiet any more.
    const isAsStaged = stage?.kind === 'quiet' ? project.version(task.id) === 1 : task.status === 'open'
    const until = task.defer_until
    const isPutOff = task.status === 'deferred'
    const isDue = isPutOff && until !== null && Date.parse(until) <= Date.now()
    const isLate = needs === 'default' && isOverdue(task)
    const kind: NeedKind | undefined = isPutOff && !isDue ? undefined
      : isQuestion(task) ? 'question'
      : isDue ? 'due'
      : task.status === 'blocked' && !isWaiting(task) ? 'blocked'
      : isAsStaged && stage && stage.kind !== 'quiet' ? stage.kind
      : isLate ? 'overdue'
      : isAsStaged ? stage?.kind : undefined
    if (!kind) return null
    return {
      id: task.id, title: task.title, issue_type: task.task_type, status: task.status, assignee: task.assignee,
      priority: task.priority, due_at: task.due_at, since: (isDue ? until : kind === 'overdue' ? task.due_at : stage?.since) ?? task.updated_at, holds: holds(task), kind,
      text: kind === 'question' ? task.description : null,
      reason: kind === 'blocked' ? 'waiting for the maintenance window' : null,
      circle: kind === 'circle' ? CIRCLE.map(id => ({ id, title: project.get(id).title })) : [],
      finished_children: stage?.finished_children ?? 0,
    }
  }

  return {
    getNeedsYou: () => {
      if (scenario === 'loading') return new Promise<never>(() => {})
      guard()
      const tasks = open()
      return {
        items: tasks.flatMap(task => toItem(task) ?? []),
        put_off: tasks.filter(task => task.status === 'deferred' && toItem(task) === null).map(task => ({
          id: task.id, title: task.title, until: task.defer_until, is_question: isQuestion(task),
        })),
        waiting_total: tasks.filter(isWaiting).length,
        revision: project.revision,
      }
    },
    listWaitingWork: () => {
      guard()
      return open().filter(isWaiting).map(task => {
        const blockers = project.openBlockers(task).map(id => project.get(id))
        return {
          id: task.id, title: task.title, priority: task.priority, waits_for_total: blockers.length,
          waits_for: blockers.slice(0, 5).map(({ id, title }) => ({ id, title })),
          needs_you: blockers.find(isQuestion)?.id ?? null,
        }
      })
    },
    listReplies: () => {
      if (scenario === 'error') guard()
      return {
        unchecked: 0,
        items: open().flatMap(task => {
          const comments = project.history(task.id).filter(entry => entry.entry_type === 'comment')
          const last = comments[comments.length - 1]
          const yours = comments.filter(comment => comment.actor === actor).pop()
          if (!yours || last === yours) return []
          return [{
            id: task.id, title: task.title, issue_type: task.task_type, status: task.status, priority: task.priority,
            author: last.actor, text: last.body ?? '', at: last.timestamp, your_text: yours.body ?? '',
          }]
        }),
      }
    },
    answerQuestion: (_path, id, text, then): AnswerOutcome => {
      const task = project.get(id)
      if (task.status === 'closed' || !isQuestion(task)) return { kind: 'not_waiting', status: task.status }
      if (then === 'close') {
        project.comment(id, `Response: ${text}`)
        project.setField(id, 'status', 'closed')
      } else {
        project.comment(id, text)
        project.removeLabel(id, 'human')
      }
      return { kind: 'done' }
    },
    closeQuestion: (_path, id): AnswerOutcome => {
      const { status } = project.get(id)
      if (status === 'closed' || !isQuestion(project.get(id))) return { kind: 'not_waiting', status }
      project.setField(id, 'status', 'closed')
      return { kind: 'done' }
    },
    sendComment: (_path, id, text) => { project.comment(id, text); return null },

    getCityNeeds: async (path): Promise<CityNeeds> => {
      const info: SectionInfo = (await city.getCityOverview(path, false)).info
      const nothing: CityNeeds = { info, questions: [], mail: [], failed: [], stuck: [], truncated: false }
      if (gascity !== 'running' || needs === 'none' || scenario === 'empty') return nothing
      if (needs === 'failing') return { ...nothing, info: { ...info, partial: true, problems: ['mail: the supervisor took too long to answer'] } }
      const { agents } = await city.listCityAgents(path, false)
      const { messages } = await city.listCityMail(path, false)
      const { stuck } = await city.getCityOverview(path, false)
      return {
        ...nothing,
        questions: agents.flatMap(({ session }) => session?.id === SESSION && !answeredSessions.has(SESSION)
          ? [{ ...session, waiting_for: 'approval' }] : []),
        mail: messages.filter(message => message.for_you && !message.read && !readMail.has(message.bead.id)).map(message => ({
          id: message.bead.id, rig: info.city_name, from: message.from, subject: message.subject, body: message.body, at: message.created_at,
        })),
        failed: [{
          id: 'harbor-wf7', title: 'Check the reservation requirements', run_id: 'harbor-wf1', run_title: 'plan-and-build', rig: 'harbor',
          reason: 'The check could not start: scripts/check-requirements.sh was not found', at: hoursAgo(3),
        }],
        stuck,
      }
    },
    getSessionQuestion: (path, id) => {
      if (path !== CITY_PATH) return fail(`No city at ${path}`)
      return id === SESSION && !answeredSessions.has(id) ? QUESTION : null
    },
    answerCitySession: (_path, id, shown) => {
      if (answeredSessions.has(id) || shown.request_id !== QUESTION.request_id) return 'not_waiting'
      answeredSessions.add(id)
      return 'sent'
    },
    replyToCityMail: (_path, id) => { readMail.add(id); return true },
    markCityMail: (_path, id, _rig, read) => {
      if (read) readMail.add(id)
      else readMail.delete(id)
      return null
    },
  }
}

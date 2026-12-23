import type {
  AnswerOutcome, CityNeeds, MoveOutcome, NeedKind, NeedsYouItem, PutOffOutcome, SectionInfo, SessionQuestion,
} from '../bindings'
import { hoursAgo } from './data'
import { CITY_PATH, type createGasCityHandlers } from './gascity'
import { fail, type CommandHandlers } from './ipc'
import type { DemoOptions } from './options'
import type { DemoProject, DemoTask } from './project'

const days = (count: number) => hoursAgo(count * 24)
const inDays = (count: number) => new Date(Date.now() + count * 86_400_000).toISOString()

/** States that the sample issues do not have by themselves, so that every kind of item shows. */
const STAGED: Record<string, { kind: NeedKind; since: string } & Partial<NeedsYouItem>> = {
  'harbor-s6j': { kind: 'quiet', since: days(9) },
  'harbor-r2k': { kind: 'due', since: days(1) },
  'harbor-b31': { kind: 'finished', since: days(2), finished_children: 3 },
  'harbor-e8m': { kind: 'circle', since: days(4) },
}
const CIRCLE = ['harbor-e8m', 'harbor-w8e']

type NeedsYouHandlers = Pick<CommandHandlers,
  | 'getNeedsYou' | 'listReplies' | 'listWaitingWork' | 'answerQuestion' | 'putOffIssue' | 'bringBackIssue'
  | 'closeQuestion' | 'moveSeenIssue' | 'sendComment'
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
  const putOffUntil = new Map<string, string>([['harbor-u5p', inDays(12)]])
  const settledStages = new Set<string>()
  const answeredSessions = new Set<string>()
  const readMail = new Set<string>()
  const isStaged = needs === 'default' && scenario === 'default'

  const guard = () => {
    if (scenario === 'error') fail('connection_failed: connection refused (127.0.0.1:3307)')
    if (needs === 'failing') fail('database is locked by another process')
  }
  const open = () => needs === 'none' ? [] : [...project.tasks.values()].filter(task => task.status !== 'closed')
  const isQuestion = (task: DemoTask) => task.labels.includes('human')
  const isWaiting = (task: DemoTask) => ['open', 'blocked'].includes(task.status) && !isQuestion(task) && project.openBlockers(task).length > 0
  const holds = (task: DemoTask) => task.dependents.filter(id => project.get(id).status !== 'closed').length

  const toItem = (task: DemoTask): NeedsYouItem | null => {
    const stage = isStaged && !settledStages.has(task.id) ? STAGED[task.id] : undefined
    const kind: NeedKind | undefined = task.status === 'deferred' ? undefined
      : isQuestion(task) ? 'question'
      : task.status === 'blocked' && !isWaiting(task) ? 'blocked'
      : stage?.kind
    if (!kind) return null
    return {
      id: task.id, title: task.title, issue_type: task.task_type, status: task.status, assignee: task.assignee,
      priority: task.priority, since: stage?.since ?? task.updated_at, holds: holds(task), kind,
      text: kind === 'question' ? task.description : null,
      reason: kind === 'blocked' ? 'waiting for the maintenance window' : null,
      circle: kind === 'circle' ? CIRCLE.map(id => ({ id, title: project.get(id).title })) : [],
      finished_children: stage?.finished_children ?? 0,
    }
  }
  const settle = (id: string) => { settledStages.add(id) }

  return {
    getNeedsYou: () => {
      if (scenario === 'loading') return new Promise<never>(() => {})
      guard()
      const tasks = open()
      return {
        items: tasks.flatMap(task => toItem(task) ?? []),
        put_off: tasks.filter(task => task.status === 'deferred').map(task => ({
          id: task.id, title: task.title, until: putOffUntil.get(task.id) ?? null, is_question: isQuestion(task),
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
    closeQuestion: (_path, id): MoveOutcome => {
      const { status, assignee } = project.get(id)
      if (status === 'closed' || !isQuestion(project.get(id))) return { kind: 'changed', status }
      project.setField(id, 'status', 'closed')
      return { kind: 'done', previous_assignee: assignee }
    },
    moveSeenIssue: (_path, id, seen, to, assignee): MoveOutcome => {
      const { status, assignee: previous } = project.get(id)
      if (status !== seen.status) return { kind: 'changed', status }
      settle(id)
      project.setField(id, 'status', to)
      if (assignee !== null) project.setField(id, 'assignee', assignee)
      return { kind: 'done', previous_assignee: previous }
    },
    sendComment: (_path, id, text) => { project.comment(id, text); return null },
    putOffIssue: (_path, id, until): PutOffOutcome => {
      const task = project.get(id)
      if (task.status === 'closed') return { kind: 'changed', status: 'closed' }
      const previous = { previous_status: task.status, previous_until: putOffUntil.get(id) ?? null }
      project.setField(id, 'status', 'deferred')
      putOffUntil.set(id, new Date(`${until}T00:00`).toISOString())
      return { kind: 'done', ...previous }
    },
    bringBackIssue: (_path, id, status, until): PutOffOutcome => {
      if (project.get(id).status !== 'deferred' && STAGED[id]?.kind !== 'due') return { kind: 'changed', status: project.get(id).status }
      const previous = { previous_status: 'deferred', previous_until: putOffUntil.get(id) ?? null }
      if (STAGED[id]?.kind === 'due') settle(id)
      project.setField(id, 'status', status)
      if (until) putOffUntil.set(id, until)
      else putOffUntil.delete(id)
      return { kind: 'done', ...previous }
    },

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

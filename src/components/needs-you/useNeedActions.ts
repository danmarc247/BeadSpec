import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { AnswerOutcome, AnswerThen, CityMessage, IssueChange, PutOffItem, SessionQuestion, Task, TaskDetail } from '../../bindings'
import { invalidateProjectData, refreshMentioned } from '../../hooks/projectInvalidation'
import { useIssueChanges } from '../../hooks/useIssueChanges'
import { useWebEditor } from '../../hooks/useWebEditor'
import { getWebCompanionToken } from '../../lib/ipcTransport'
import { createWebTransport } from '../../lib/webTransport'
import { useIsViewOnly } from '../../hooks/useProjectPermission'
import { dropIssue, dropSession, useRefreshCity } from '../../hooks/useNeedsYou'
import { commands, unwrap } from '../../ipc'
import { inTurn } from '../../lib/changeRunner'
import { errorMessage } from '../../lib/errorMessage'
import { seenIssue, willChange, type IssueInfo } from '../../lib/issueChanges'
import type { NeedItem } from '../../lib/needs-you/items'
import { setRunningWrite, useNeedWrites, type RunningWrite } from '../../stores/needWrites'
import { useNeedsYouMemory } from '../../stores/needsYouMemory'
import { useTextDrafts } from '../../stores/textDrafts'
import { useToast } from '../../stores/toasts'

/** `answer` is also the name under which earlier versions kept unsent answers. */
export const draftKey = (project: string, id: string) => `answer\n${project}\n${id}`
export const choiceKey = (project: string, id: string) => `choice\n${project}\n${id}`
/** The answer that is already saved as a comment, while the issue still waits. */
const savedKey = (project: string, id: string) => `commented\n${project}\n${id}`

type Report = Parameters<ReturnType<typeof useToast>['toast']>[1] & { message: string }

/** One after the other: a city that restarts its agents all the time is busy enough. */
async function markMail(city: string, messages: readonly CityMessage[], read: boolean) {
  for (const { id, rig } of messages) await unwrap(commands.markCityMail(city, id, rig, read))
}

/** A write came too late: somebody else was faster. Nothing was changed. */
class TooLate extends Error {}

/** What the item says about its issue. A change only goes ahead while that is still so. */
function shownIn(item: NeedItem): Partial<IssueInfo> & Pick<IssueInfo, 'status'> {
  if ('issue' in item) {
    const { title, status, priority, assignee, due_at, issue_type: task_type } = item.issue
    // On stuck work, any change means that somebody works on it after all.
    const updated_at = item.kind === 'quiet' || item.kind === 'blocked' ? item.since : null
    return { title, status, priority, assignee, due_at, task_type, shown: { is_question: item.kind === 'question', updated_at } }
  }
  return { title: item.title, status: item.kind === 'reply' ? item.reply.status : 'open' }
}

export interface NeedActions {
  running: RunningWrite | null
  /** Nothing can be written to the project. Items can still be hidden from the list. */
  isViewOnly: boolean
  webEditor: boolean
  errorOf: (key: string) => string | null
  answer: (item: NeedItem, id: string, text: string, then: AnswerThen) => Promise<void>
  closeUnanswered: (item: NeedItem, id: string) => Promise<void>
  comment: (item: NeedItem, id: string, text: string) => Promise<void>
  /** A change that the rest of the app can make too, with the same message and undo. */
  change: (item: NeedItem, id: string, change: IssueChange) => Promise<void>
  bringBack: (item: PutOffItem) => Promise<void>
  answerSession: (item: NeedItem & { kind: 'session' }, shown: SessionQuestion, allow: boolean) => Promise<void>
  replyToMail: (item: NeedItem & { kind: 'mail' }, text: string) => Promise<void>
  markMailRead: (item: NeedItem & { kind: 'mail' }) => Promise<void>
  hide: (item: NeedItem, message: string) => void
}

/**
 * Everything a person can do about an item. A write that fails keeps the typed text and shows
 * its error at the item.
 */
export function useNeedActions(project: string, all: readonly NeedItem[], { onDone, onRowGone }: {
  /** The item needs nothing more. */
  onDone: (item: NeedItem) => void
  /** A row below the items went away, together with the button that was used. */
  onRowGone: () => void
}): NeedActions {
  const client = useQueryClient()
  const refreshCity = useRefreshCity()
  const { toast } = useToast()
  const { apply } = useIssueChanges()
  const webEditor = useWebEditor(project)
  const isViewOnly = useIsViewOnly(project) && !webEditor
  const { hide: hideItem, unhide } = useNeedsYouMemory.getState()
  const { setDraft } = useTextDrafts.getState()
  const running = useNeedWrites(s => s.running[project]) ?? null
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})
  const onScreen = useRef(true)
  useEffect(() => {
    onScreen.current = true
    return () => { onScreen.current = false }
  }, [])

  const refresh = () => {
    void refreshMentioned(client, project)
    return invalidateProjectData(client, project)
  }
  const forget = (id: string) => {
    for (const key of [draftKey, choiceKey, savedKey]) setDraft(key(project, id), '')
  }

  /** Hides the other reasons why this issue is listed, until there is something new. */
  const hideOthers = (id: string, isOther: (item: NeedItem) => boolean) => {
    for (const item of all) if (item.issueId === id && isOther(item)) hideItem(project, item)
  }

  /**
   * One write at a time, so that a double click never sends anything twice. `write` resolves to
   * what to say, or, where the user was told already, to whether it was done.
   */
  const run = async (key: string, name: string, write: () => Promise<Report | boolean>, done: () => void) => {
    if (isViewOnly || useNeedWrites.getState().running[project]) return
    const focused = document.activeElement
    setRunningWrite(project, { key, name })
    setErrors(all => ({ ...all, [key]: undefined }))
    // A button loses the focus while it is disabled.
    const giveFocusBack = () => setTimeout(() => {
      if (document.activeElement === document.body && focused instanceof HTMLElement) focused.focus()
    })
    try {
      const report = await write()
      if (report === false) return void giveFocusBack()
      if (report !== true) {
        const { message, ...options } = report
        toast(message, options)
      }
      done()
    } catch (error) {
      const message = errorMessage(error)
      setErrors(all => ({ ...all, [key]: message }))
      if (!onScreen.current) toast(`That did not work: ${message} Text you typed is kept.`, { duration: 10_000 })
      // It may have failed because the list is out of date.
      if (error instanceof TooLate) void refresh()
      giveFocusBack()
    } finally {
      setRunningWrite(project, undefined)
    }
  }

  /** Text that was typed but not sent stays, and is listed as unsent if its item is gone. */
  const moved = (item: NeedItem, id: string) => {
    dropIssue(client, project, id)
    onDone(item)
  }
  const settled = (item: NeedItem, id: string) => () => {
    forget(id)
    moved(item, id)
    void refresh()
  }
  const tooLate = (status: string, what: string) =>
    new TooLate(`This was ${status === 'closed' ? 'closed' : 'answered'} in the meantime. ${what}`)

  const infoOf = (id: string, shown: Partial<IssueInfo> & Pick<IssueInfo, 'status'>): IssueInfo => {
    const known = client.getQueryData<{ tasks: Task[] }>(['tasks', project])?.tasks.find(task => task.id === id)
      ?? client.getQueryData<TaskDetail>(['task', project, id])
    const { title = id, priority = 2, assignee = null, labels = [], task_type = 'task' } = known ?? {}
    return { id, title, priority, assignee, labels, task_type, ...shown }
  }
  /** bd opens an issue when its time has come, so only the backend has to hear of the decision. */
  const takeUp = async (issue: IssueInfo, change: IssueChange): Promise<Report> => {
    const [{ outcome }] = await inTurn(project, () => unwrap(commands.changeIssues(project, [seenIssue(issue, change)], change)))
    if (outcome.kind === 'failed') throw new Error(outcome.error)
    if (outcome.kind === 'conflict') throw new TooLate('This issue changed in the meantime.')
    return { message: `${issue.id} is taken up again.` }
  }
  const toOpen: IssueChange = { kind: 'status', status: 'open' }
  const reopen = (id: string) => ({
    label: 'Reopen',
    onClick: () => void apply(project, [infoOf(id, { status: 'closed' })], toOpen),
  })

  return {
    running,
    isViewOnly,
    webEditor,
    errorOf: key => errors[key] ?? null,

    answer: (item, id, text, then) => run(item.key, then, async () => {
      const saved = savedKey(project, id)
      const isSaved = useTextDrafts.getState().drafts[saved] === text
      const outcome = await inTurn(project, () => webEditor
        ? createWebTransport({ baseUrl: '', token: getWebCompanionToken() }).invoke<AnswerOutcome>('answerQuestion', {
            projectPath: project, issueId: id, text, then, commentAdded: isSaved, expectedUpdatedAt: item.since,
          })
        : unwrap(commands.answerQuestion(project, id, text, then, isSaved)))
      if (outcome.kind === 'comment_only') {
        setDraft(saved, text)
        if (webEditor) void refresh()
        throw new Error(`Your answer is saved as a comment, but ${then === 'close' ? 'the issue is still open' : 'it is still marked as a question'}: ${outcome.error}. Trying again will not write the comment twice.`)
      }
      if (outcome.kind === 'not_waiting') throw tooLate(outcome.status, 'Your answer was not sent.')
      return then === 'close'
        ? { message: `Answered and closed ${id}.`, action: webEditor ? undefined : reopen(id) }
        : { message: `Answered. ${id} is open for work again.` }
    }, settled(item, id)),

    closeUnanswered: (item, id) => run(item.key, 'dismiss', async () => {
      const outcome = await inTurn(project, () => unwrap(commands.closeQuestion(project, id)))
      if (outcome.kind === 'not_waiting') throw tooLate(outcome.status, 'Nothing was changed.')
      return { message: `Closed ${id} without an answer.`, action: reopen(id) }
    }, settled(item, id)),

    comment: (item, id, text) => run(item.key, 'comment', async () => {
      await inTurn(project, () => unwrap(commands.sendComment(project, id, text)))
      return { message: `Comment added to ${id}.` }
    }, () => {
      // The question went out. The item comes back when something changes.
      hideOthers(id, () => true)
      settled(item, id)()
    }),

    change: (item, id, change) => run(item.key, change.kind, () => {
      const issue = infoOf(id, shownIn(item))
      return item.kind === 'due' && !willChange(issue, change) ? takeUp(issue, change) : apply(project, [issue], change)
    }, () => {
      // An old reply must not bring it back before its day. The typed answer stays, too.
      if (change.kind === 'put_off') hideOthers(id, other => other.kind === 'reply')
      moved(item, id)
    }),

    bringBack: ({ id, title }) =>
      run(`put-off:${id}`, 'bring-back', () => apply(project, [infoOf(id, { title, status: 'deferred' })], toOpen), onRowGone),

    answerSession: (item, shown, allow) => run(item.key, allow ? 'allow' : 'refuse', async () => {
      const outcome = await unwrap(commands.answerCitySession(item.city.path, item.session.id, shown, allow))
      if (outcome === 'not_waiting') {
        void refreshCity()
        throw new TooLate('The agent does not wait for this any more, so nothing was sent.')
      }
      return { message: `Sent to ${item.title}. Gas City passes it on to the agent.` }
    }, () => {
      dropSession(client, item.city.path, item.session.id)
      // gc hands the answer on in its own time. Asking at once would show the old question.
      setTimeout(() => void refreshCity(), 3_000)
      onDone(item)
    }),

    replyToMail: (item, text) => run(item.key, 'reply', async () => {
      const { id, rig, subject } = item.message
      const isRead = await unwrap(commands.replyToCityMail(item.city.path, id, rig, subject, text))
      // The reply is out. An error from here on must not look as if it could be sent again.
      const isAllRead = isRead && await markMail(item.city.path, item.earlier, true).then(() => true, () => false)
      const problem = item.earlier.length > 0 ? 'Not all of the messages could be marked as read, so they are only hidden here.'
        : 'The message could not be marked as read, so it is only hidden here.'
      return { message: `Reply sent to ${item.message.from}.${isAllRead ? '' : ` ${problem}`}` }
    }, () => { hideItem(project, item); setDraft(draftKey(project, item.key), ''); void refreshCity(); onDone(item) }),

    markMailRead: item => run(item.key, 'read', async () => {
      const messages = [item.message, ...item.earlier]
      const mark = (read: boolean) => markMail(item.city.path, messages, read)
      await mark(true)
      return {
        message: messages.length > 1 ? `Marked ${messages.length} messages as read.` : 'Marked as read.',
        undoFn: () => {
          void mark(false).then(() => { unhide(project, item.key); void refreshCity() },
            error => toast(`Could not undo: ${errorMessage(error)}`, { duration: 10_000 }))
        },
      }
    }, () => { hideItem(project, item); void refreshCity(); onDone(item) }),

    hide: (item, message) => {
      hideItem(project, item)
      toast(message, { undoFn: () => unhide(project, item.key) })
      onDone(item)
    },
  }
}

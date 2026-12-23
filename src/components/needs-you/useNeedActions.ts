import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { AnswerThen, MoveOutcome, PutOffItem, PutOffOutcome, SeenAs, SessionQuestion } from '../../bindings'
import { invalidateProjectData } from '../../hooks/projectInvalidation'
import { dropIssue, dropSession, refreshMentioned, useRefreshCity } from '../../hooks/useNeedsYou'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { formatAbsolute } from '../../lib/format/date'
import type { NeedItem } from '../../lib/needs-you/items'
import { setRunningWrite, useNeedWrites, type RunningWrite } from '../../stores/needWrites'
import { useNeedsYouMemory } from '../../stores/needsYouMemory'
import { useTextDrafts } from '../../stores/textDrafts'
import { useToast } from '../ui/useToast'

/** `answer` is also the name under which earlier versions kept unsent answers. */
export const draftKey = (project: string, id: string) => `answer\n${project}\n${id}`
export const choiceKey = (project: string, id: string) => `choice\n${project}\n${id}`
/** The answer that is already saved as a comment, while the issue still waits. */
const savedKey = (project: string, id: string) => `commented\n${project}\n${id}`

type Report = Parameters<ReturnType<typeof useToast>['toast']>[1] & { message: string }

/** A write came too late: somebody else was faster. Nothing was changed. */
class TooLate extends Error {}

/** Local day of a date, as the date field and bd use it. */
export function dayOf(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

export interface NeedActions {
  running: RunningWrite | null
  errorOf: (key: string) => string | null
  answer: (item: NeedItem, id: string, text: string, then: AnswerThen) => Promise<void>
  closeUnanswered: (item: NeedItem, id: string) => Promise<void>
  comment: (item: NeedItem, id: string, text: string) => Promise<void>
  setStatus: (item: NeedItem, id: string, seen: SeenAs, to: 'open' | 'closed', message: string) => Promise<void>
  putOff: (item: NeedItem, id: string, until: string, seen: SeenAs) => Promise<void>
  bringBack: (item: PutOffItem) => Promise<void>
  takeUp: (item: NeedItem, id: string) => Promise<void>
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

  /** One write at a time, so that a double click never sends anything twice. */
  const run = async (key: string, name: string, write: () => Promise<Report>, done: () => void) => {
    if (useNeedWrites.getState().running[project]) return
    const focused = document.activeElement
    setRunningWrite(project, { key, name })
    setErrors(all => ({ ...all, [key]: undefined }))
    try {
      const { message, ...options } = await write()
      toast(message, options)
      done()
    } catch (error) {
      const message = errorMessage(error)
      setErrors(all => ({ ...all, [key]: message }))
      if (!onScreen.current) toast(`That did not work: ${message} Text you typed is kept.`, { duration: 10_000 })
      // It may have failed because the list is out of date.
      if (error instanceof TooLate) void refresh()
      // A button loses the focus while it is disabled.
      setTimeout(() => {
        if (document.activeElement === document.body && focused instanceof HTMLElement) focused.focus()
      })
    } finally {
      setRunningWrite(project, undefined)
    }
  }

  /** An undo runs from a message, where there is no item left to show an error at. */
  const undo = (write: () => Promise<unknown>) => () => {
    void write().then(refresh, error => toast(`Could not undo: ${errorMessage(error)}`, { duration: 10_000 }))
  }

  /** Text that was typed but not sent stays, and is listed as unsent if its item is gone. */
  const moved = (item: NeedItem, id: string) => () => {
    dropIssue(client, project, id)
    void refresh()
    onDone(item)
  }
  const settled = (item: NeedItem, id: string) => () => {
    forget(id)
    moved(item, id)()
  }
  const seenAs = (status: string): SeenAs => ({ status, is_question: false, updated_at: null })
  const isUnchanged = <T extends { kind: string }>(outcome: T | { kind: 'changed'; status: string }, id: string): Exclude<T, { kind: 'changed' }> => {
    if (outcome.kind === 'changed') {
      const { status } = outcome as { status: string }
      throw new TooLate(status === 'closed'
        ? `Somebody closed ${id} in the meantime, so nothing was changed.`
        : `Somebody changed ${id} in the meantime, so nothing was changed.`)
    }
    return outcome as Exclude<T, { kind: 'changed' }>
  }
  const moveTo = async (id: string, seen: SeenAs, to: string, assignee: string | null = null) =>
    isUnchanged<MoveOutcome>(await unwrap(commands.moveSeenIssue(project, id, seen, to, assignee)), id)
  const reopen = (id: string) => ({
    label: 'Reopen',
    run: () => {
      void moveTo(id, seenAs('closed'), 'open')
        .then(refresh, error => toast(`${id} was not opened again: ${errorMessage(error)}`, { duration: 10_000 }))
    },
  })
  const putOffTo = async (id: string, until: string, seen: SeenAs) =>
    isUnchanged<PutOffOutcome>(await unwrap(commands.putOffIssue(project, id, until, seen)), id)
  const bringBackTo = async (id: string, status: string, until: string | null) => {
    const outcome = await unwrap(commands.bringBackIssue(project, id, status, until))
    if (outcome.kind === 'changed') throw new TooLate(`${id} is not put off any more.`)
    return outcome
  }

  return {
    running,
    errorOf: key => errors[key] ?? null,

    answer: (item, id, text, then) => run(item.key, then, async () => {
      const saved = savedKey(project, id)
      const isSaved = useTextDrafts.getState().drafts[saved] === text
      const outcome = await unwrap(commands.answerQuestion(project, id, text, then, isSaved))
      if (outcome.kind === 'comment_only') {
        setDraft(saved, text)
        throw new Error(`Your answer is saved as a comment, but ${then === 'close' ? 'the issue is still open' : 'it is still marked as a question'}: ${outcome.error}. Trying again will not write the comment twice.`)
      }
      if (outcome.kind === 'not_waiting') {
        throw new TooLate(outcome.status === 'closed'
          ? 'Somebody closed this in the meantime. Your answer was not sent.'
          : 'Somebody answered this in the meantime. Your answer was not sent.')
      }
      return then === 'close'
        ? { message: `Answered and closed ${id}.`, action: reopen(id) }
        : { message: `Answered. ${id} is open for work again.` }
    }, settled(item, id)),

    closeUnanswered: (item, id) => run(item.key, 'dismiss', async () => {
      isUnchanged<MoveOutcome>(await unwrap(commands.closeQuestion(project, id)), id)
      return { message: `Closed ${id} without an answer.`, action: reopen(id) }
    }, settled(item, id)),

    comment: (item, id, text) => run(item.key, 'comment', async () => {
      await unwrap(commands.sendComment(project, id, text))
      return { message: `Comment added to ${id}.` }
    }, () => {
      // The question went out. The item comes back when something changes.
      hideOthers(id, () => true)
      settled(item, id)()
    }),

    setStatus: (item, id, seen, to, message) => run(item.key, to, async () => {
      if (to === 'closed') {
        await moveTo(id, seen, to)
        return { message, action: reopen(id) }
      }
      // With a name on it, bd would refuse it to everybody else.
      const { previous_assignee: holder } = await moveTo(id, seen, to, item.kind === 'quiet' ? '' : null)
      return { message, undoFn: undo(() => moveTo(id, seenAs(to), seen.status, item.kind === 'quiet' ? holder ?? '' : null)) }
    }, moved(item, id)),

    putOff: (item, id, until, seen) => run(item.key, 'put-off', async () => {
      const before = await putOffTo(id, until, seen)
      return {
        message: `Put off until ${formatAbsolute(`${until}T00:00`)}.`,
        undoFn: undo(() => bringBackTo(id, before.previous_status, before.previous_until)),
      }
    }, () => {
      // An old reply must not bring it back before its day. The typed answer stays, too.
      hideOthers(id, other => other.kind === 'reply')
      moved(item, id)()
    }),

    bringBack: ({ id, until }) => run(`put-off:${id}`, 'bring-back', async () => {
      await bringBackTo(id, 'open', null)
      const day = until === null ? null : dayOf(new Date(until))
      const canUndo = day !== null && day > dayOf(new Date())
      return { message: `${id} is back.`, undoFn: canUndo ? undo(() => putOffTo(id, day, seenAs('open'))) : undefined }
    }, () => { void refresh(); onRowGone() }),

    takeUp: (item, id) => run(item.key, 'take-up', async () => {
      await bringBackTo(id, 'open', null)
      return { message: `${id} is open for work again.` }
    }, moved(item, id)),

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
      return { message: isRead ? `Reply sent to ${item.message.from}.` : `Reply sent to ${item.message.from}. The message could not be marked as read, so it is only hidden here.` }
    }, () => { hideItem(project, item); setDraft(draftKey(project, item.key), ''); void refreshCity(); onDone(item) }),

    markMailRead: item => run(item.key, 'read', async () => {
      const mark = (read: boolean) => unwrap(commands.markCityMail(item.city.path, item.message.id, item.message.rig, read))
      await mark(true)
      return {
        message: 'Marked as read.',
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

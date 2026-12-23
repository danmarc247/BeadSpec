import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { AnswerThen, PutOffItem } from '../../bindings'
import { invalidateProjectData } from '../../hooks/projectInvalidation'
import { dropIssue, dropSession, useRefreshCity } from '../../hooks/useNeedsYou'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { formatAbsolute } from '../../lib/format/date'
import type { NeedItem } from '../../lib/needs-you/items'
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
  /** The key of the item whose write is running, and the name of that write. */
  running: { key: string; name: string } | null
  errorOf: (key: string) => string | null
  answer: (item: NeedItem, id: string, text: string, then: AnswerThen) => Promise<void>
  closeUnanswered: (item: NeedItem, id: string) => Promise<void>
  comment: (item: NeedItem, id: string, text: string) => Promise<void>
  setStatus: (item: NeedItem, id: string, from: string, to: 'open' | 'closed', message: string) => Promise<void>
  putOff: (item: NeedItem, id: string, until: string) => Promise<void>
  bringBack: (item: PutOffItem) => Promise<void>
  takeUp: (item: NeedItem, id: string) => Promise<void>
  answerSession: (item: NeedItem & { kind: 'session' }, requestId: string, allow: boolean) => Promise<void>
  replyToMail: (item: NeedItem & { kind: 'mail' }, text: string) => Promise<void>
  markMailRead: (item: NeedItem & { kind: 'mail' }) => Promise<void>
  hide: (item: NeedItem, message: string) => void
}

/**
 * Everything a person can do about an item. A write that fails keeps the typed text and shows
 * its error at the item. `onDone` runs once the item needs nothing more.
 */
export function useNeedActions(project: string, onDone: (item: NeedItem) => void): NeedActions {
  const client = useQueryClient()
  const refreshCity = useRefreshCity()
  const { toast } = useToast()
  const { hide: hideItem, unhide } = useNeedsYouMemory.getState()
  const { setDraft } = useTextDrafts.getState()
  const [running, setRunning] = useState<NeedActions['running']>(null)
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})
  const busy = useRef(false)
  const onScreen = useRef(true)
  useEffect(() => {
    onScreen.current = true
    return () => { onScreen.current = false }
  }, [])

  const refresh = () => invalidateProjectData(client, project)
  const forget = (id: string) => {
    for (const key of [draftKey, choiceKey, savedKey]) setDraft(key(project, id), '')
  }

  /** One write at a time, so that a double click never sends anything twice. */
  const run = async (key: string, name: string, write: () => Promise<Report>, done: () => void) => {
    if (busy.current) return
    busy.current = true
    setRunning({ key, name })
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
    } finally {
      busy.current = false
      setRunning(null)
    }
  }

  /** An undo runs from a message, where there is no item left to show an error at. */
  const undo = (write: () => Promise<unknown>) => () => {
    void write().then(refresh, error => toast(`Could not undo: ${errorMessage(error)}`, { duration: 10_000 }))
  }

  const settled = (item: NeedItem, id: string) => () => {
    forget(id)
    dropIssue(client, project, id)
    void refresh()
    onDone(item)
  }
  const reopen = (id: string) => ({
    label: 'Reopen',
    run: () => {
      void unwrap(commands.changeTaskStatus(project, id, 'open', false))
        .then(refresh, error => toast(`${id} was not opened again: ${errorMessage(error)}`, { duration: 10_000 }))
    },
  })
  const putOffTo = async (id: string, until: string) => {
    const outcome = await unwrap(commands.putOffIssue(project, id, until))
    if (outcome.kind === 'changed') throw new TooLate(`${id} is already closed, so it was not put off.`)
    return outcome
  }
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
      await unwrap(commands.bdHumanDismiss(project, id))
      return { message: `Closed ${id} without an answer.`, action: reopen(id) }
    }, settled(item, id)),

    comment: (item, id, text) => run(item.key, 'comment', async () => {
      await unwrap(commands.addComment(project, id, text))
      return { message: `Comment added to ${id}.` }
    }, () => {
      // The question went out. The item comes back when something changes.
      hideItem(project, item)
      settled(item, id)()
    }),

    setStatus: (item, id, from, to, message) => run(item.key, to, async () => {
      await unwrap(commands.changeTaskStatus(project, id, to, false))
      return to === 'closed'
        ? { message, action: reopen(id) }
        : { message, undoFn: undo(() => unwrap(commands.changeTaskStatus(project, id, from, false))) }
    }, settled(item, id)),

    putOff: (item, id, until) => run(item.key, 'put-off', async () => {
      const before = await putOffTo(id, until)
      return {
        message: `Put off until ${formatAbsolute(`${until}T00:00`)}.`,
        undoFn: undo(() => bringBackTo(id, before.previous_status, before.previous_until)),
      }
    }, () => {
      // The typed answer stays for the day it comes back.
      dropIssue(client, project, id)
      void refresh()
      onDone(item)
    }),

    bringBack: ({ id, until }) => run(`put-off:${id}`, 'bring-back', async () => {
      await bringBackTo(id, 'open', null)
      const day = until === null ? null : dayOf(new Date(until))
      const canUndo = day !== null && day > dayOf(new Date())
      return { message: `${id} is back.`, undoFn: canUndo ? undo(() => putOffTo(id, day)) : undefined }
    }, () => { void refresh() }),

    takeUp: (item, id) => run(item.key, 'take-up', async () => {
      await bringBackTo(id, 'open', null)
      return { message: `${id} is open for work again.` }
    }, settled(item, id)),

    answerSession: (item, requestId, allow) => run(item.key, allow ? 'allow' : 'refuse', async () => {
      const outcome = await unwrap(commands.answerCitySession(item.city.path, item.session.id, requestId, allow))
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

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { MailRow } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { useTextDraft } from '../../../stores/textDrafts'
import { TextBox } from '../../needs-you/TextBox'
import { Button } from '../../ui/Button'
import { useToast } from '../../../stores/toasts'
import { useCityControls } from '../control/controls'
import { useCity } from '../shared/cityContext'
import { gcCommand } from '../shared/commands'
import { CopyCommand } from '../shared/CopyCommand'
import { GAS_CITY_KEY } from '../useGasCity'

interface Props {
  message: MailRow
  /** This message and the same one from before, as far as they are unread. */
  unread: MailRow[]
}

/** Answers a message to the user, or marks it as read. */
export function AnswerMail({ message, unread }: Props) {
  const { city } = useCity()
  const { canChange } = useCityControls()
  const client = useQueryClient()
  const { toast } = useToast()
  const [text, setText] = useTextDraft(`mail\n${city.path}\n${message.bead.id}`)
  const [running, setRunning] = useState<'reply' | 'read' | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  if (!canChange) {
    return (
      <>
        <CopyCommand label="Answer from a terminal" command={gcCommand(city.path, 'mail', 'reply', message.bead.id, '-m', 'Your answer')} />
        {unread.length > 0 && (
          <CopyCommand
            label={unread.length > 1 ? `Mark all ${unread.length} as read` : 'Mark as read'}
            command={unread.map(({ bead }) => gcCommand(city.path, 'mail', 'read', bead.id)).join('\n')}
          />
        )}
      </>
    )
  }

  const refresh = () => client.invalidateQueries({ queryKey: [GAS_CITY_KEY] })
  /** One after the other: a busy city answers slowly. */
  const mark = async (messages: MailRow[], read: boolean) => {
    for (const { bead, rig } of messages) await unwrap(commands.markCityMail(city.path, bead.id, rig, read))
  }
  const run = async (name: 'reply' | 'read', work: () => Promise<void>) => {
    if (running) return
    setRunning(name)
    setProblem(null)
    try {
      await work()
    } catch (error) {
      setProblem(errorMessage(error))
    }
    setRunning(null)
    void refresh()
  }
  const reply = () => {
    if (!text.trim()) return
    void run('reply', async () => {
      const isRead = await unwrap(commands.replyToCityMail(city.path, message.bead.id, message.rig, message.subject, text.trim()))
      setText('')
      toast(`Reply sent to ${message.from}.${isRead ? '' : ' The message could not be marked as read.'}`)
      // The reply is out, so a failure from here on is no failed reply.
      await mark(unread.filter(({ bead }) => bead.id !== message.bead.id), true).catch(() => undefined)
    })
  }
  const markRead = () => void run('read', async () => {
    await mark(unread, true)
    toast(unread.length > 1 ? `Marked ${unread.length} messages as read.` : 'Marked as read.', {
      undoFn: () => void mark(unread, false).catch(error => toast(errorMessage(error), { duration: 10_000 })).then(refresh),
    })
  })
  return (
    <>
      <TextBox label={`Reply to ${message.from}`} value={text} readOnly={running !== null} onChange={setText} onSend={reply} sends="send the reply" />
      {problem && <p role="alert" className="break-words text-xs text-(--color-danger-fg)">{problem}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={!text.trim() || running !== null} loading={running === 'reply'} onClick={reply}>Send reply</Button>
        {unread.length > 0 && <Button disabled={running !== null} loading={running === 'read'} onClick={markRead}>{unread.length > 1 ? `Mark all ${unread.length} as read` : 'Mark as read'}</Button>}
      </div>
      <p className="text-xs text-(--color-fg-muted)">A sent reply cannot be taken back. The agent may act on it.</p>
    </>
  )
}

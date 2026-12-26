import { useId, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { useTextDraft } from '../../../stores/textDrafts'
import { TextBox } from '../../needs-you/TextBox'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Field, TextInput } from '../../ui/Field'
import { useToast } from '../../../stores/toasts'
import { useCity } from '../shared/cityContext'
import { GAS_CITY_KEY, useAgents } from '../useGasCity'

/** A new message to an agent. Unlike a line in its session, it stays in the mailbox. */
export function WriteMail({ onClose }: { onClose: () => void }) {
  const { city } = useCity()
  const { data, error } = useAgents()
  const client = useQueryClient()
  const { toast } = useToast()
  const id = useId()
  const [to, setTo] = useState('')
  const [subject, setSubject] = useTextDraft(`new-mail-subject\n${city.path}`)
  const [body, setBody] = useTextDraft(`new-mail\n${city.path}`)
  const [isSending, setSending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  // gc delivers mail to sessions, and refuses it for an agent without one.
  const agents = data?.agents.filter(agent => agent.session && !agent.housekeeping) ?? []
  const isReady = to !== '' && subject.trim() !== '' && body.trim() !== ''

  const send = async () => {
    if (!isReady || isSending) return
    setSending(true)
    setProblem(null)
    try {
      await unwrap(commands.sendCityMail(city.path, to, subject.trim(), body.trim()))
      setSubject('')
      setBody('')
      toast(`Message sent to ${to}.`)
      void client.invalidateQueries({ queryKey: [GAS_CITY_KEY] })
      onClose()
    } catch (failure) {
      setProblem(errorMessage(failure))
      setSending(false)
    }
  }
  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    void send()
  }
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !isSending) onClose() }}>
      <Dialog.Content data-tour="gas-city-write-mail" aria-describedby={undefined}>
        <form onSubmit={onSubmit} className="flex min-h-0 flex-col">
          <Dialog.Header>Write to an agent</Dialog.Header>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm">
            <Field id={`${id}-to`} label="To" error={error ? errorMessage(error) : data && agents.length === 0 ? 'No agent has a session now, so none can receive mail.' : undefined}>
              <select
                id={`${id}-to`} value={to} onChange={event => setTo(event.target.value)}
                className="h-(--control-h) w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-2 text-sm text-(--color-fg)"
              >
                <option value="" disabled>Choose an agent</option>
                {agents.map(({ name }) => <option key={name}>{name}</option>)}
              </select>
            </Field>
            <Field id={`${id}-subject`} label="Subject">
              <TextInput id={`${id}-subject`} value={subject} onChange={event => setSubject(event.target.value)} />
            </Field>
            <TextBox label="Message" value={body} readOnly={isSending} rows={5} onChange={setBody} onSend={() => void send()} sends="send the message" />
            <p className="text-xs text-(--color-fg-muted)">A sent message cannot be taken back. The agent may act on it, which uses your account and can cost money.</p>
            {problem && <p role="alert" className="break-words text-xs text-(--color-danger-fg)">{problem}</p>}
          </div>
          <Dialog.Footer>
            <Button onClick={onClose} disabled={isSending}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={!isReady} loading={isSending}>Send message</Button>
          </Dialog.Footer>
        </form>
      </Dialog.Content>
    </Dialog.Root>
  )
}

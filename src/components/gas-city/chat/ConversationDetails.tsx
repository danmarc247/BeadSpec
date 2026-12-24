import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ExternalChat, ExternalConversationRow } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { cn } from '../../../lib/cn'
import { errorMessage } from '../../../lib/errorMessage'
import { formatAbsolute, formatRelative } from '../../../lib/format/date'
import { Button } from '../../ui/Button'
import { useCity } from '../shared/cityContext'
import { GAS_CITY_KEY } from '../useGasCity'
import type { ExternalQuestion } from './ExternalChat'
import { describeConversation, sessionName } from './external'
import { ChatField, ChatSelect } from './fields'

interface Props { row: ExternalConversationRow; external: ExternalChat; onAsk: (question: ExternalQuestion) => void }

/** Who reads a conversation, who takes part, and what was said. */
export function ConversationDetails({ row, external, onAsk }: Props) {
  return (
    <div className="space-y-4 rounded-md border border-(--color-border) p-3 [overflow-wrap:anywhere]">
      <Participants row={row} external={external} onAsk={onAsk} />
      {row.readers.length > 0 && (
        <section aria-label="Readers" className="space-y-1">
          <h5 className="font-medium">Readers</h5>
          <ul>{row.readers.map(({ name, read }) => <li key={name}>{sessionName(external, name)} <span className="text-(--color-fg-muted)">{read >= row.messages ? 'has read everything' : `has read ${read} of ${row.messages}`}</span></li>)}</ul>
        </section>
      )}
      <Messages row={row} external={external} />
    </div>
  )
}

function Participants({ row: { conversation, route, group }, external, onAsk }: Props) {
  const { sessions } = external
  const [handle, setHandle] = useState('')
  const [chosen, setChosen] = useState('')
  const [isPublic, setPublic] = useState(false)
  const session = sessions.some(({ id }) => id === chosen) ? chosen : sessions[0]?.id ?? ''
  const name = handle.trim().toLowerCase()
  const known = group?.participants.find(other => other.handle === name)
  return (
    <section aria-label="Participants" className="space-y-2">
      <h5 className="font-medium">Participants of the group</h5>
      <p className="text-(--color-fg-muted)">In a group, a message to a name goes to the session with this name. Other messages go to the last session that was addressed, or to the default one.{route && ' As long as the conversation has a route, every message goes there and the group is not used.'}</p>
      {group && group.participants.length > 0 && (
        <ul className="space-y-1">
          {group.participants.map(participant => (
            <li key={participant.handle} className="flex flex-wrap items-center justify-between gap-2">
              <span><strong className="font-medium">{participant.handle}</strong> <span className="text-(--color-fg-muted)">
                {participant.session_name || sessionName(external, participant.session_id)}{participant.handle === group.default_handle && ', default'}{participant.handle === group.last_handle && ', last addressed'}{participant.public && ', public'}
              </span></span>
              <Button size="sm" aria-label={`Remove ${participant.handle}`} onClick={() => onAsk({
                title: `Remove ${participant.handle} from the group?`, label: 'Remove', isDangerous: true,
                text: <><p>{describeConversation(conversation)}</p><p>Messages to {participant.handle} no longer reach its session. The session itself goes on.</p></>,
                change: { group: { conversation, group_id: group.id, handle: participant.handle, session_id: null, public: false } },
              })}>Remove…</Button>
            </li>
          ))}
        </ul>
      )}
      {!group && <p>There is no group yet. The first participant creates one and is its default.</p>}
      {sessions.length === 0 ? <p className="text-(--color-fg-muted)">No session runs that could take part.</p> : (
        <form className="grid items-start gap-3 @lg:grid-cols-2" onSubmit={event => {
          event.preventDefault()
          onAsk({
            title: known ? `Replace ${name} in the group?` : `Add ${name} to the group?`, label: known ? 'Replace' : 'Add',
            text: <><p>{describeConversation(conversation)}</p>
              <p>Messages to {name} go to the session {sessionName(external, session)}{known && ` in place of ${known.session_name || known.session_id}`}. People in this conversation can then give it work, and their messages may reach its AI provider.</p></>,
            change: { group: { conversation, group_id: group?.id ?? null, handle: name, session_id: session, public: isPublic } },
          })
        }}>
          <ChatField label="Name in the conversation" value={handle} onChange={setHandle} helper="The name that people write, such as reviewer." />
          <ChatSelect label="Session" value={session} onChange={setChosen} options={sessions.map(({ id, name }) => ({ value: id, label: name }))} />
          <label className="flex items-center gap-2 @lg:col-span-2"><input type="checkbox" checked={isPublic} onChange={event => setPublic(event.target.checked)} />Mark as public</label>
          <div><Button type="submit" size="sm" disabled={!name}>{known ? 'Replace participant…' : 'Add participant…'}</Button></div>
        </form>
      )}
    </section>
  )
}

/** Each step asks for all messages again, up to the most that Gas City gives. */
const STEPS = [50, 500] as const

function Messages({ row, external }: Pick<Props, 'row' | 'external'>) {
  const { city } = useCity()
  const [limit, setLimit] = useState<number>(STEPS[0])
  const messages = useQuery({
    queryKey: [GAS_CITY_KEY, 'external-chat', city.path, 'messages', row.conversation, limit], retry: false, refetchOnWindowFocus: false,
    queryFn: () => unwrap(commands.readExternalMessages(city.path, row.conversation, limit)),
  })
  const more = row.messages > limit
  return (
    <section aria-label="Messages" className="space-y-2">
      <h5 className="font-medium">Messages</h5>
      {messages.isPending && <p role="status">Reading messages…</p>}
      {messages.error && <p role="alert">{errorMessage(messages.error)}</p>}
      {messages.data?.length === 0 && <p className="text-(--color-fg-muted)">None. Gas City keeps a message only when it had a receiver.</p>}
      {more && (limit < STEPS[1]
        ? <Button size="sm" onClick={() => setLimit(STEPS[1])}>Show older messages</Button>
        : <p className="text-(--color-fg-muted)">Gas City gives the newest {STEPS[1]} messages.</p>)}
      {messages.data && messages.data.length > 0 && (
        // A scrolled area has to be reachable with the keyboard.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        <ol tabIndex={0} aria-label="Messages, oldest first" className="max-h-96 space-y-3 overflow-y-auto">
          {messages.data.map(message => (
            <li key={message.sequence} className={cn('border-l-2 pl-3', message.inbound ? 'border-(--color-border-strong)' : 'border-(--color-accent-border)')}>
              <p className="text-xs text-(--color-fg-muted)">
                {message.inbound ? message.author || 'Unknown' : `${sessionName(external, message.author)}, from the city`}{message.is_bot && ', bot'}
                {message.at && <> · <time dateTime={message.at} title={formatAbsolute(message.at)}>{formatRelative(message.at)}</time></>}
              </p>
              <p className="whitespace-pre-wrap">{message.text}</p>
              {message.attachments > 0 && <p className="text-xs text-(--color-fg-muted)">{message.attachments} {message.attachments === 1 ? 'attachment' : 'attachments'}</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

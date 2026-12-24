import { useState } from 'react'
import type { CityChat, ExternalChat, ExternalConversation, ExternalConversationRow } from '../../../bindings'
import { Button } from '../../ui/Button'
import { useCity } from '../shared/cityContext'
import type { ExternalQuestion } from './ExternalChat'
import { describeConversation, sessionName } from './external'
import { ChatField, ChatSelect } from './fields'

const KINDS = [{ value: 'room', label: 'Room or channel' }, { value: 'dm', label: 'Direct message' }, { value: 'thread', label: 'Thread' }]
const OTHER = 'other'

interface RouteFormProps {
  chat: CityChat
  external: ExternalChat
  /** The conversation is known. Only its receiver is asked for. */
  row?: ExternalConversationRow
  onAsk: (question: ExternalQuestion) => void
}

/** Chooses a conversation and who gets its messages. */
export function RouteForm({ chat, external, row, onAsk }: RouteFormProps) {
  const { city } = useCity()
  const { adapters, conversations, sessions } = external
  const [adapter, setAdapter] = useState(adapters.length ? '0' : OTHER)
  const [entered, setEntered] = useState<ExternalConversation>({ scope_id: city.name, provider: '', account_id: 'default', conversation_id: '', parent_conversation_id: '', kind: 'room' })
  const [picked, setPicked] = useState(OTHER)
  const [target, setTarget] = useState(chat.agents.length ? 'agent' : 'session')
  const [agent, setAgent] = useState(chat.agents[0] ?? '')
  const [session, setSession] = useState(sessions[0]?.id ?? '')
  const set = (part: Partial<ExternalConversation>) => setEntered(now => ({ ...now, ...part }))

  const known = adapters[Number(adapter)]
  const source = known ?? { provider: entered.provider.trim(), account_id: entered.account_id.trim() }
  const own = conversations.filter(other => other.conversation.provider === source.provider && other.conversation.account_id === source.account_id)
  const chosen = row ?? own[Number(picked)]
  const conversation: ExternalConversation = chosen?.conversation ?? {
    scope_id: entered.scope_id.trim(), provider: source.provider, account_id: source.account_id, conversation_id: entered.conversation_id.trim(), kind: entered.kind,
    parent_conversation_id: entered.kind === 'thread' ? entered.parent_conversation_id.trim() : '',
  }
  const before = (chosen ?? conversations.find(other => JSON.stringify(other.conversation) === JSON.stringify(conversation)))?.route
  const name = target === 'agent' ? agent : session
  const isComplete = name && conversation.provider && conversation.account_id && conversation.scope_id && conversation.conversation_id
  const receiver = target === 'agent' ? name : `the session ${sessionName(external, name)}`

  return (
    <form className="space-y-3" onSubmit={event => {
      event.preventDefault()
      onAsk({
        title: before ? 'Change the route of this conversation?' : 'Connect this conversation?', label: before ? 'Change route' : 'Connect', isDangerous: !!before,
        text: <>
          <p>{describeConversation(conversation)}</p>
          <p>Messages go to <strong>{receiver}</strong>.{before && ` This replaces ${sessionName(external, before.name)}, even if it is working on the conversation.`}</p>
          <p>People with access to this conversation can give the agent work. Their messages may reach its AI provider.</p>
        </>,
        change: { route: { action: before ? 'handoff' : 'bind', target, name, conversation } },
      })
    }}>
      <div className="grid items-start gap-3 @lg:grid-cols-2">
        {!row && <>
          {adapters.length > 0 && <ChatSelect label="Adapter" value={adapter} onChange={value => { setAdapter(value); setPicked(OTHER) }}
            options={[...adapters.map((other, at) => ({ value: String(at), label: `${other.name || other.provider} (${other.provider}, ${other.account_id})` })), { value: OTHER, label: 'Another adapter' }]} />}
          {!known && <>
            <ChatField label="Provider" value={entered.provider} onChange={provider => { set({ provider }); setPicked(OTHER) }} helper="The name that the adapter uses, such as telegram." />
            <ChatField label="Account ID" value={entered.account_id} onChange={account_id => { set({ account_id }); setPicked(OTHER) }} helper="The public ID of the account. Never enter a token." />
          </>}
          {own.length > 0 && <ChatSelect label="Conversation" value={picked} onChange={setPicked}
            options={[{ value: OTHER, label: 'Another conversation' }, ...own.map((other, at) => ({ value: String(at), label: describeConversation(other.conversation) }))]} />}
          {!chosen && <>
            <ChatField label="Conversation ID" value={entered.conversation_id} onChange={conversation_id => set({ conversation_id })} helper="The ID that the chat service gives the room, person or thread." />
            <ChatSelect label="Conversation type" value={entered.kind} onChange={kind => set({ kind })} options={KINDS} />
            {entered.kind === 'thread' && <ChatField label="Parent conversation ID (optional)" value={entered.parent_conversation_id} onChange={parent_conversation_id => set({ parent_conversation_id })} />}
            <ChatField label="Scope ID" value={entered.scope_id} onChange={scope_id => set({ scope_id })} helper="Adapters normally use the name of the city." />
          </>}
        </>}
        {chat.agents.length > 0 && <ChatSelect label="Route to" value={target} onChange={setTarget} options={[{ value: 'agent', label: 'An agent' }, { value: 'session', label: 'A session' }]} />}
        {target === 'agent'
          ? <ChatSelect label="Agent" value={agent} onChange={setAgent} options={chat.agents} helper="A message can start the agent. The route stays after a restart." />
          : sessions.length > 0
            ? <ChatSelect label="Session" value={session} onChange={setSession} options={sessions.map(({ id, name }) => ({ value: id, label: name }))} helper="Gets the messages until the session ends." />
            : <p className="text-(--color-fg-muted)">No session runs.</p>}
      </div>
      <Button type="submit" variant="primary" disabled={!isComplete}>{before ? 'Change route…' : 'Connect…'}</Button>
    </form>
  )
}

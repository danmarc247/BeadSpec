import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { CityChat, ExternalChatChange, ExternalConversation } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Field, TextInput } from '../../ui/Field'
import { useCity } from '../shared/cityContext'
import { Panel } from '../shared/Panel'
import { GAS_CITY_KEY } from '../useGasCity'
import { AgentSelect } from './Channels'

export function ChatField({ label, value, onChange, helper, error }: {
  label: string
  value: string
  onChange: (value: string) => void
  helper?: string
  error?: string
}) {
  const id = useId()
  return (
    <Field id={id} label={label} helper={helper} error={error}>
      <TextInput id={id} aria-describedby={error ? `${id}-error` : helper ? `${id}-helper` : undefined}
        value={value} onChange={event => onChange(event.target.value)} autoComplete="off" spellCheck={false} maxLength={512} invalid={!!error} />
    </Field>
  )
}

const labels = { bind: 'Connect', handoff: 'Hand off', unbind: 'Disconnect' }

function describe(c: ExternalConversation) {
  return `${c.provider} · ${c.account_id} · ${c.kind} ${c.conversation_id}${c.parent_conversation_id ? ` in ${c.parent_conversation_id}` : ''} · scope ${c.scope_id}`
}

export function ExternalChat({ chat }: { chat: CityChat }) {
  const { city } = useCity()
  const [open, setOpen] = useState(false)
  return (
    <Panel title="External conversations" icon="MessageSquare"
      aside={<Button size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide routes' : 'Manage routes'}</Button>}>
      <div className="space-y-4 p-4 text-sm">
        <p className="text-(--color-fg-muted)">A route decides which agent or session gets the messages of one conversation. The conversation comes from an adapter, which is a program that connects a chat service to Gas City. The Slack channels above also use a route, so connect and disconnect them there. The Discord pack has its own list of rooms and does not use these routes.</p>
        {open && (city.state === 'running'
          ? <Routes chat={chat} key={city.path} />
          : <p>These controls require a running local city.</p>)}
      </div>
    </Panel>
  )
}

function Routes({ chat }: { chat: CityChat }) {
  const { city } = useCity()
  const client = useQueryClient()
  const [selected, setSelected] = useState('')
  const [session, setSession] = useState('')
  const [agent, setAgent] = useState(chat.agents[0] ?? '')
  const [target, setTarget] = useState(chat.agents.length ? 'agent' : 'session')
  const [conversation, setConversation] = useState<ExternalConversation>({
    account_id: 'default', scope_id: city.name, conversation_id: '', provider: '', parent_conversation_id: '', kind: 'room',
  })
  const [review, setReview] = useState<ExternalChatChange>()
  const key = [GAS_CITY_KEY, 'external-chat', city.path]
  const list = useQuery({
    queryKey: [...key, selected], enabled: !!selected, retry: false,
    queryFn: () => unwrap(commands.listCityBindings(city.path, selected)),
  })
  const apply = useMutation({
    networkMode: 'always',
    mutationFn: (change: ExternalChatChange) => unwrap(commands.changeCityBinding(city.path, change)),
    retry: false,
    onSuccess: (_, change) => {
      setReview(undefined)
      if (change.target === 'session') setSelected(change.name)
      void client.invalidateQueries({ queryKey: key })
    },
  })
  function ask(change: ExternalChatChange) {
    apply.reset()
    setReview(change)
  }
  const name = target === 'agent' ? agent : session.trim()
  const canSubmit = name && conversation.provider.trim() && conversation.account_id.trim() && conversation.scope_id.trim() && conversation.conversation_id.trim()
  function prepare(action: keyof typeof labels) {
    ask({ action, target, name, conversation: {
      provider: conversation.provider.trim(), scope_id: conversation.scope_id.trim(),
      account_id: conversation.account_id.trim(), conversation_id: conversation.conversation_id.trim(),
      kind: conversation.kind, parent_conversation_id: conversation.kind === 'thread' ? conversation.parent_conversation_id.trim() : '',
    } })
  }

  return (
    <>
      <div className="grid items-start gap-3 @lg:grid-cols-2">
        <ChatField label="Provider" value={conversation.provider} onChange={provider => setConversation({ ...conversation, provider })} helper="Use the adapter name, such as telegram." />
        <ChatField label="Account ID" value={conversation.account_id} onChange={account_id => setConversation({ ...conversation, account_id })} helper="Use the public account ID. Never enter a token." />
        <ChatField label="Scope ID" value={conversation.scope_id} onChange={scope_id => setConversation({ ...conversation, scope_id })} />
        <AgentSelect label="Conversation type" agents={['room', 'dm', 'thread']} value={conversation.kind} onChange={kind => setConversation({ ...conversation, kind })} />
        <ChatField label="Conversation ID" value={conversation.conversation_id} onChange={conversation_id => setConversation({ ...conversation, conversation_id })} />
        {conversation.kind === 'thread' && <ChatField label="Parent conversation ID (optional)" value={conversation.parent_conversation_id} onChange={parent_conversation_id => setConversation({ ...conversation, parent_conversation_id })} />}
        <AgentSelect label="Route to" agents={chat.agents.length ? ['agent', 'session'] : ['session']} value={target} onChange={setTarget} />
        {target === 'agent' && <AgentSelect label="Receiving agent" agents={chat.agents} value={agent} onChange={setAgent} helper="An incoming message can wake the agent." />}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <ChatField label="Session ID" value={session} onChange={setSession} helper={target === 'session' ? 'Receives messages until the session ends.' : 'For looking up existing routes only.'} />
        <Button disabled={!session.trim() || list.isFetching} onClick={() => {
          if (selected === session.trim()) void list.refetch()
          else setSelected(session.trim())
        }}>Find routes</Button>
      </div>
      {selected && <div className="space-y-2 [overflow-wrap:anywhere]">
        <h4 className="font-medium">Routes for {selected}</h4>
        {list.isFetching && <p role="status">Reading routes…</p>}
        {list.error && <p role="alert">{errorMessage(list.error)}</p>}
        {list.data?.length === 0 && <p>No active routes found.</p>}
        {list.data?.map(row => (
          <div className="flex flex-wrap items-center justify-between gap-2" key={row.id}>
            <span>{describe(row.conversation)}{row.agent_name && ` · ${row.agent_name}`}</span>
            <Button size="sm" onClick={() => ask({ action: 'unbind', conversation: row.conversation, target: 'session', name: row.session_id })}>Disconnect route</Button>
          </div>
        ))}
      </div>}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={!canSubmit} onClick={() => prepare('bind')}>Connect…</Button>
        {target === 'agent' && <Button disabled={!canSubmit} onClick={() => prepare('handoff')}>Hand off…</Button>}
        <Button disabled={!canSubmit} onClick={() => prepare('unbind')}>Disconnect…</Button>
      </div>
      {apply.isSuccess && <p role="status">Conversation routing updated.</p>}
      {review && <Dialog.Root open onOpenChange={open => { if (!open && !apply.isPending) setReview(undefined) }}>
        <Dialog.Content>
          <Dialog.Header>{labels[review.action as keyof typeof labels]} this conversation?</Dialog.Header>
          <Dialog.Body className="space-y-3 [overflow-wrap:anywhere]">
            <p>{city.name} · {describe(review.conversation)}</p>
            <p>{review.action === 'unbind' ? 'Remove only the matching route to' : 'Messages will go to'} {review.target} <strong>{review.name}</strong>.</p>
            {review.action === 'handoff' && <p>This replaces the current destination, even if another agent is handling the conversation.</p>}
            {review.action !== 'unbind' && <p>People with access to this conversation can give the agent work. Their messages may reach its AI provider.</p>}
            {apply.error && <p role="alert">{errorMessage(apply.error)}</p>}
          </Dialog.Body>
          <Dialog.Footer>
            <Button disabled={apply.isPending} onClick={() => setReview(undefined)}>Cancel</Button>
            <Button variant={review.action === 'bind' ? 'primary' : 'danger'} loading={apply.isPending}
              onClick={() => apply.mutate(review)}>{labels[review.action as keyof typeof labels]}</Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>}
    </>
  )
}

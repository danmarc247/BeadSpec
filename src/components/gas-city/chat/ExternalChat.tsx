import { useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { CityChat, ExternalChat as External, ExternalChatChange, ExternalConversationRow, ExternalGroupChange } from '../../../bindings'
import { useViewOnlyProps } from '../../../hooks/useProjectPermission'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { formatAbsolute, formatRelative } from '../../../lib/format/date'
import { Notice } from '../../openspec/parts'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { useCity } from '../shared/cityContext'
import { Panel } from '../shared/Panel'
import { GAS_CITY_KEY } from '../useGasCity'
import { ConversationDetails } from './ConversationDetails'
import { RouteForm } from './RouteForm'
import { describeConversation, sessionName } from './external'

/** A change of a route or a group, as the question shows it. */
export interface ExternalQuestion {
  title: string
  text: ReactNode
  label: string
  isDangerous?: boolean
  change: { route: ExternalChatChange } | { group: ExternalGroupChange }
}

export function ExternalChat({ chat }: { chat: CityChat }) {
  const { city } = useCity()
  const [open, setOpen] = useState(false)
  return (
    <Panel title="External conversations" icon="MessageSquare"
      aside={<Button size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide conversations' : 'Show conversations'}</Button>}>
      <div className="space-y-4 p-4 text-sm">
        <p className="text-(--color-fg-muted)">A route decides which agent or session gets the messages of one conversation. The conversation comes from an adapter, which is a program that connects a chat service to Gas City. The Slack channels above also use a route, so connect and disconnect them there. The Discord pack has its own list of rooms and does not use these routes.</p>
        {open && (city.state === 'running'
          ? <Conversations chat={chat} key={city.path} />
          : <p>This needs a running city on this computer.</p>)}
      </div>
    </Panel>
  )
}

function Conversations({ chat }: { chat: CityChat }) {
  const { city } = useCity()
  const viewOnly = useViewOnlyProps(city.path)
  const client = useQueryClient()
  const key = [GAS_CITY_KEY, 'external-chat', city.path]
  const list = useQuery({ queryKey: [...key, 'list'], queryFn: () => unwrap(commands.listExternalChat(city.path)), retry: false, refetchOnWindowFocus: false })
  const [question, setQuestion] = useState<ExternalQuestion>()
  const apply = useMutation({
    networkMode: 'always', retry: false,
    mutationFn: ({ change }: ExternalQuestion) => unwrap('route' in change
      ? commands.changeCityBinding(city.path, change.route)
      : commands.changeExternalGroup(city.path, change.group)),
    onSuccess: () => {
      setQuestion(undefined)
      void client.invalidateQueries({ queryKey: key })
    },
  })
  const ask = (next: ExternalQuestion) => { apply.reset(); setQuestion(next) }

  if (list.isPending) return <p role="status">Reading conversations…</p>
  if (!list.data) return <Notice tone="danger" role="alert" action={<Button size="sm" onClick={() => void list.refetch()}>Try again</Button>}>{errorMessage(list.error)}</Notice>
  const { adapters, conversations, truncated } = list.data
  return (
    <>
      {list.isError && <p role="alert">This list is not current. {errorMessage(list.error)}</p>}
      <section aria-label="Adapters" className="space-y-1">
        <h4 className="font-medium">Adapters</h4>
        {adapters.length === 0
          ? <p className="text-(--color-fg-muted)">No adapter is registered. An adapter registers when it starts, and must do so again after a restart of the city.</p>
          : <ul>{adapters.map(({ provider, account_id, name }) => <li key={`${provider}|${account_id}`} className="[overflow-wrap:anywhere]">{name || provider} <span className="text-(--color-fg-muted)">{provider}, account {account_id}</span></li>)}</ul>}
      </section>
      <section aria-label="Conversations" className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-medium">Conversations</h4>
          <Button size="sm" loading={list.isFetching} onClick={() => void client.invalidateQueries({ queryKey: key })}>Reload</Button>
        </div>
        {conversations.length === 0 && <p className="text-(--color-fg-muted)">None yet. Gas City lists a conversation after it has a route or a group.</p>}
        {truncated && <p className="text-(--color-fg-muted)">There are more conversations than shown here.</p>}
        <ul className="divide-y divide-(--color-border)">
          {conversations.map(row => <Row key={JSON.stringify(row.conversation)} row={row} chat={chat} external={list.data} onAsk={ask} />)}
        </ul>
      </section>
      <details>
        <summary className="cursor-pointer font-medium">Connect a conversation</summary>
        <div className="mt-3"><RouteForm chat={chat} external={list.data} onAsk={ask} /></div>
      </details>
      {apply.isSuccess && <p role="status">The change is saved.</p>}
      {question && <Dialog.Root open onOpenChange={open => { if (!open && !apply.isPending) setQuestion(undefined) }}>
        <Dialog.Content>
          <Dialog.Header>{question.title}</Dialog.Header>
          <Dialog.Body className="space-y-3 [overflow-wrap:anywhere]">
            {question.text}
            {apply.error && <Notice tone="danger" role="alert">{errorMessage(apply.error)}</Notice>}
          </Dialog.Body>
          <Dialog.Footer>
            <Button disabled={apply.isPending} onClick={() => setQuestion(undefined)}>Cancel</Button>
            <Button variant={question.isDangerous ? 'danger' : 'primary'} loading={apply.isPending} onClick={() => apply.mutate(question)} {...viewOnly}>{question.label}</Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>}
    </>
  )
}

interface RowProps { row: ExternalConversationRow; chat: CityChat; external: External; onAsk: (question: ExternalQuestion) => void }

function Row({ row, chat, external, onAsk }: RowProps) {
  const [open, setOpen] = useState<'conversation' | 'route' | null>(null)
  const { conversation, route, group } = row
  const toggle = (part: typeof open) => setOpen(open === part ? null : part)
  const target = route && (route.target === 'agent' ? route.name : `the session ${sessionName(external, route.name)}`)
  return (
    <li className="space-y-3 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <p className="font-medium">{describeConversation(conversation)}</p>
          <p className="text-(--color-fg-muted)">
            {target ? <>Messages go to {target}</> : group ? <>A group of {group.participants.length} decides who gets a message</> : 'No route'}
            {route?.since && <>, since <time dateTime={route.since} title={formatAbsolute(route.since)}>{formatRelative(route.since)}</time></>}
            {` · ${row.messages} ${row.messages === 1 ? 'message' : 'messages'}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" aria-expanded={open === 'conversation'} onClick={() => toggle('conversation')}>Messages and participants</Button>
          <Button size="sm" aria-expanded={open === 'route'} onClick={() => toggle('route')}>{route ? 'Change route' : 'Connect'}</Button>
          {route && <Button size="sm" onClick={() => onAsk({
            title: 'Disconnect this conversation?', label: 'Disconnect', isDangerous: true,
            text: <><p>{describeConversation(conversation)}</p><p>Its messages no longer go to {target}. {group ? 'The group decides who gets them.' : 'They go to the default route of the provider in city.toml. Without one, no agent gets them.'}</p></>,
            change: { route: { action: 'unbind', conversation, target: route.target, name: route.name } },
          })}>Disconnect…</Button>}
        </div>
      </div>
      {open === 'conversation' && <ConversationDetails row={row} external={external} onAsk={onAsk} />}
      {open === 'route' && <RouteForm chat={chat} external={external} row={row} onAsk={onAsk} />}
    </li>
  )
}

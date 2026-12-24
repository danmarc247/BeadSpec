import { useId, useState, type FormEvent } from 'react'
import type { ChatAction, CityChat } from '../../../bindings'
import { Button } from '../../ui/Button'
import { Field, TextInput } from '../../ui/Field'
import { Icon } from '../../ui/Icon'
import { ChatActionDialog } from './ChatAction'

const CHANNEL = /^[CGD][A-Z0-9]{5,31}$/

export function AgentSelect({ label, helper, agents, value, onChange }: {
  label: string
  helper?: string
  agents: readonly string[]
  value: string
  onChange: (agent: string) => void
}) {
  const id = useId()
  return (
    <Field id={id} label={label} helper={helper}>
      <select
        id={id} aria-describedby={helper ? `${id}-helper` : undefined} value={value} onChange={event => onChange(event.target.value)}
        className="h-(--control-h) w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-2 text-sm text-(--color-fg)"
      >
        {agents.map(agent => <option key={agent} value={agent}>{agent}</option>)}
      </select>
    </Field>
  )
}

/** Asks for a channel and an agent. The commands are shown before they run. */
export function ChannelForm({ chat }: { chat: CityChat }) {
  const id = useId()
  const [channel, setChannel] = useState('')
  const [agent, setAgent] = useState(chat.slack.default_agent ?? chat.agents[0] ?? '')
  const [error, setError] = useState<string>()
  const [action, setAction] = useState<ChatAction | null>(null)

  function submit(event: FormEvent) {
    event.preventDefault()
    const wrong = CHANNEL.test(channel.trim()) ? undefined : 'A channel ID starts with C, G or D and has only capital letters and digits.'
    setError(wrong)
    if (!wrong) setAction({ kind: 'connect', channel: channel.trim(), agent })
  }

  return (
    <form onSubmit={submit} aria-label="Connect a channel" className="flex flex-col gap-4">
      <div className="grid items-start gap-4 @lg:grid-cols-2">
        <Field id={id} label="Channel ID" error={error} helper="In Slack, open the details of the channel. The ID is at the end.">
          <TextInput
            id={id} aria-describedby={`${id}-${error ? 'error' : 'helper'}`} invalid={!!error} value={channel} placeholder="C0123456789" autoComplete="off" spellCheck={false}
            onChange={event => setChannel(event.target.value)}
          />
        </Field>
        <AgentSelect label="Agent" helper="Gets every message in the channel." agents={chat.agents} value={agent} onChange={setAgent} />
      </div>
      {!chat.city_running && <p className="text-sm text-(--color-fg-muted)">The city has to run for this.</p>}
      <Button type="submit" className="self-start" disabled={!chat.city_running}>Connect the channel</Button>
      {action?.kind === 'connect' && (
        <ChatActionDialog action={action} title="Connect the channel" label="Connect" place={chat.environment_label} onClose={() => setAction(null)}>
          <p>{action.agent} gets every message in {action.channel}. Invite the bot to the channel as well.</p>
        </ChatActionDialog>
      )}
    </form>
  )
}

export function ChannelList({ chat }: { chat: CityChat }) {
  const [action, setAction] = useState<{ kind: 'disconnect' | 'send_test'; channel: string } | null>(null)
  const { channels } = chat.slack
  return (
    <>
      <ul aria-label="Connected channels" className="divide-y divide-(--color-border) rounded-lg border border-(--color-border)">
        {channels.map(channel => (
          <li key={channel.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 text-sm">
            <Icon name={channel.direct ? 'User' : 'MessageSquare'} size="sm" className="shrink-0 text-(--color-fg-subtle)" />
            <span className="font-mono text-xs text-(--color-fg)">{channel.id}</span>
            <span className="min-w-0 flex-1 basis-40 text-(--color-fg-muted) [overflow-wrap:anywhere]">{channel.direct && 'Direct message, '}goes to <strong className="font-medium text-(--color-fg)">{channel.agents.join(', ')}</strong></span>
            <span className="flex gap-1">
              <Button size="sm" variant="ghost" disabled={!chat.city_running} aria-label={`Send a test message to ${channel.id}`} onClick={() => setAction({ kind: 'send_test', channel: channel.id })}>Test message</Button>
              <Button size="sm" variant="ghost" disabled={!chat.city_running} aria-label={`Disconnect ${channel.id}`} onClick={() => setAction({ kind: 'disconnect', channel: channel.id })}>Disconnect</Button>
            </span>
          </li>
        ))}
      </ul>
      {action?.kind === 'send_test' && (
        <ChatActionDialog action={action} title="Send a test message" label="Send" place={chat.environment_label} onClose={() => setAction(null)}>
          <p>The bot posts one message in {action.channel}. Everyone in the channel sees it.</p>
        </ChatActionDialog>
      )}
      {action?.kind === 'disconnect' && (
        <ChatActionDialog action={action} title={`Disconnect ${action.channel}?`} label="Disconnect" danger place={chat.environment_label} onClose={() => setAction(null)}>
          <p>Messages in the channel then go to the default agent when they mention the bot.</p>
        </ChatActionDialog>
      )}
    </>
  )
}

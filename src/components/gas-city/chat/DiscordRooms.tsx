import { useId, useState, type FormEvent } from 'react'
import type { ChatAction, CityChat, DiscordReads, DiscordRoom } from '../../../bindings'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { ChatActionDialog } from './ChatAction'
import { agentOf, botName, discordAction, idError, READS, roomText } from './discordModel'
import { ChatField, ChatSelect } from './fields'

type Kind = DiscordRoom['kind']

const KINDS: { value: Kind; label: string }[] = [
  { value: 'room', label: 'A channel or thread' },
  { value: 'direct', label: 'Direct messages of one person' },
  { value: 'launch', label: 'A channel where messages start agents' },
]

/** Connects a channel, or changes a connected one. */
export function DiscordRoomForm({ chat, room, onSaved }: { chat: CityChat; room?: DiscordRoom; onSaved?: () => void }) {
  const id = useId()
  const { setup } = chat.discord
  const bots = setup?.bots.filter(bot => bot.token) ?? []
  const [kind, setKind] = useState<Kind>(room?.kind ?? 'room')
  const [bot, setBot] = useState(room?.bot ?? bots[0]?.name ?? '')
  const usual = bots.find(other => other.name === bot)?.servers
  const [entered, setServer] = useState<string>()
  const server = entered ?? (room?.server || (usual?.length === 1 ? usual[0] : ''))
  const [channel, setChannel] = useState(room?.channel ?? '')
  const [agents, setAgents] = useState<string[]>(room ? room.agents.map(session => agentOf(chat, session)) : chat.agents.slice(0, 1))
  const [reads, setReads] = useState<DiscordReads>(room?.reads ?? 'mentions')
  const [between, setBetween] = useState(room?.between_agents ?? false)
  const [isChecked, setIsChecked] = useState(false)
  const [action, setAction] = useState<ChatAction | null>(null)

  const errors = {
    server: kind === 'direct' ? undefined : idError(server),
    channel: idError(channel),
    agents: kind === 'launch' || agents.length > 0 ? undefined : 'Choose an agent.',
  }
  const shown: Partial<typeof errors> = isChecked ? errors : {}
  const toggle = (agent: string) => setAgents(now => now.includes(agent) ? now.filter(other => other !== agent) : [...now, agent])
  const mode = agents.length > 1 && reads === 'everything' ? 'named' : reads

  function submit(event: FormEvent) {
    event.preventDefault()
    setIsChecked(true)
    if (Object.values(errors).some(Boolean)) return
    const place = { server: server.trim(), channel: channel.trim() }
    setAction(discordAction(
      kind === 'direct' ? { kind: 'connect_direct', bot, channel: place.channel, agent: agents[0] }
        : kind === 'launch' ? { kind: 'launch', ...place }
        : { kind: 'connect', bot, ...place, agents, reads: mode, between_agents: between && agents.length > 1 },
    ))
  }

  return (
    <form onSubmit={submit} aria-label={room ? `Change ${room.channel}` : 'Connect a Discord channel'} className="flex flex-col gap-4">
      <div className="grid items-start gap-4 @lg:grid-cols-2">
        {!room && <ChatSelect label="What to connect" value={kind} onChange={value => setKind(value as Kind)} options={KINDS} />}
        {!room && kind !== 'launch' && bots.length > 1 && <ChatSelect label="Bot" value={bot} onChange={setBot} options={bots.map(({ name }) => ({ value: name, label: botName(name) }))} />}
        {kind !== 'direct' && <ChatField label="Server ID" value={server} onChange={setServer} error={shown.server} />}
        {!room && <ChatField label={kind === 'direct' ? 'ID of the direct message' : 'Channel ID'} value={channel} onChange={setChannel} error={shown.channel}
          helper={kind === 'direct' ? 'The last number in the address of the conversation in a browser.' : 'Right-click the channel in Discord and choose Copy Channel ID.'} />}
        {kind === 'direct' && <ChatSelect label="Agent" value={agents[0] ?? ''} onChange={agent => setAgents([agent])} options={chat.agents} />}
        {kind === 'room' && <ChatSelect label="Which messages agents get" value={mode} onChange={value => setReads(value as DiscordReads)}
          options={(['mentions', 'named', 'everything'] as const).filter(value => value !== 'everything' || agents.length < 2).map(value => ({ value, label: READS[value] }))}
          helper={mode === 'mentions' ? undefined : 'Needs the Message Content Intent at Discord.'} />}
      </div>
      {kind === 'launch' && <p className="text-sm text-(--color-fg-muted)">A message has to name an agent with @@, for example @@{chat.agents.find(agent => !agent.includes('/')) ?? 'mayor'}. The agent then answers in a thread. Leave out the rig: Gas City 1.5.3 does not find an agent by a name with a rig.</p>}
      {kind === 'room' && (
        <fieldset aria-describedby={shown.agents && `${id}-agents`} className="flex flex-col gap-2 text-sm">
          <legend className="mb-2 font-medium">Agents</legend>
          {chat.agents.map(agent => (
            <label key={agent} className="flex items-center gap-3">
              <input type="checkbox" checked={agents.includes(agent)} onChange={() => toggle(agent)} className="size-4 shrink-0 accent-(--color-accent)" />
              <span className="[overflow-wrap:anywhere]">{agent}</span>
            </label>
          ))}
          {shown.agents && <p id={`${id}-agents`} role="alert" className="text-(--color-danger-fg)">{shown.agents}</p>}
          {agents.length > 1 && (
            <label className="mt-2 flex items-start gap-3 border-t border-(--color-border) pt-3">
              <input type="checkbox" checked={between} onChange={() => setBetween(!between)} className="mt-0.5 size-4 shrink-0 accent-(--color-accent)" />
              <span>Agents also get the messages of the other agents in this channel <span className="block text-(--color-fg-muted)">This can use more paid tokens.</span></span>
            </label>
          )}
        </fieldset>
      )}
      <Button type="submit" className="self-start" disabled={bots.length === 0}>{room ? 'Save…' : 'Connect…'}</Button>
      {action && (
        <ChatActionDialog action={action} title={room ? `Change ${room.channel}` : 'Connect the channel'} label={room ? 'Save' : 'Connect'} place={chat.environment_label}
          onClose={isDone => { setAction(null); if (isDone) { setIsChecked(false); setChannel(room?.channel ?? ''); onSaved?.() } }}>
          <p>Everyone who can write there can give the agents work. The bot has to be on the server and able to see the channel.</p>
        </ChatActionDialog>
      )}
    </form>
  )
}

export function DiscordRoomList({ chat }: { chat: CityChat }) {
  const [open, setOpen] = useState<string | null>(null)
  const [asked, setAsked] = useState<{ kind: 'test' | 'disconnect'; room: DiscordRoom } | null>(null)
  const rooms = chat.discord.setup?.rooms ?? []
  const isDefault = rooms.every(room => room.bot === '')
  return (
    <>
      <ul aria-label="Discord channels" className="divide-y divide-(--color-border) rounded-lg border border-(--color-border)">
        {rooms.map(room => {
          const isOpen = open === room.id
          return (
            <li key={room.id} className="flex flex-col gap-3 px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Icon name={room.kind === 'direct' ? 'User' : 'MessageSquare'} size="sm" className="shrink-0 text-(--color-fg-subtle)" />
                <div className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">
                  <p className="font-mono text-xs">{room.channel}{!isDefault && <span className="font-sans text-(--color-fg-muted)">, {botName(room.bot)}</span>}</p>
                  <p className="text-(--color-fg-muted)">{roomText(chat, room)}{room.between_agents && room.agents.length > 1 && '. Agents read each other'}</p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {room.kind !== 'launch' && <Button size="sm" variant="ghost" disabled={!chat.city_running} aria-label={`Send a test message to ${room.channel}`} onClick={() => setAsked({ kind: 'test', room })}>Test message…</Button>}
                  {room.kind !== 'launch' && <Button size="sm" variant="ghost" aria-expanded={isOpen} aria-label={`Change ${room.channel}`} onClick={() => setOpen(isOpen ? null : room.id)}>Change</Button>}
                  <Button size="sm" variant="ghost" aria-label={`Disconnect ${room.channel}`} onClick={() => setAsked({ kind: 'disconnect', room })}>Disconnect…</Button>
                </div>
              </div>
              {isOpen && <DiscordRoomForm chat={chat} room={room} onSaved={() => setOpen(null)} />}
            </li>
          )
        })}
      </ul>
      {asked && (
        <ChatActionDialog
          action={discordAction({ kind: asked.kind, id: asked.room.id })} danger={asked.kind === 'disconnect'} place={chat.environment_label} onClose={() => setAsked(null)}
          title={asked.kind === 'test' ? 'Send a test message' : `Disconnect ${asked.room.channel}?`} label={asked.kind === 'test' ? 'Send' : 'Disconnect'}
        >
          <p>{asked.kind === 'test' ? 'The bot posts one message. Everyone in the channel sees it.' : 'Agents no longer get messages from there. The bot stays on the server.'}</p>
        </ChatActionDialog>
      )}
    </>
  )
}

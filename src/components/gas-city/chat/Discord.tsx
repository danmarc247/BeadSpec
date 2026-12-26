import { useState } from 'react'
import type { CityChat } from '../../../bindings'
import { useViewOnlyProps } from '../../../hooks/useProjectPermission'
import { formatAbsolute, formatRelative } from '../../../lib/format/date'
import { openChatSetup } from '../../../stores/chatSettings'
import { HelpLink } from '../../help/HelpLink'
import { Notice } from '../../openspec/parts'
import { OpenPage } from '../../trackers/OpenPage'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { useCity } from '../shared/cityContext'
import { Panel } from '../shared/Panel'
import { ChatActionDialog } from './ChatAction'
import { DISCORD_PACK, discordAction, discordParts, outcomeOf } from './discordModel'
import { DiscordBotForm, DiscordBotList } from './DiscordBots'
import { DiscordFixes } from './DiscordFixes'
import { DiscordRoomForm, DiscordRoomList } from './DiscordRooms'

const SERVICE: Record<string, { text: string; variant: 'success' | 'warning' | 'muted' }> = {
  ready: { text: 'Running', variant: 'success' },
  starting: { text: 'Starting', variant: 'muted' },
  degraded: { text: 'Does not work', variant: 'warning' },
}

// Constant, because the plan is asked for again when the action changes.
const RESTART = discordAction({ kind: 'restart' })
const REMOVE = discordAction({ kind: 'remove' })

/** Why messages do not arrive although everything runs. */
export function DiscordAddressNote({ chat }: { chat: CityChat }) {
  if (!chat.discord.address) return null
  return (
    <Notice tone="warning" role="status">
      {chat.discord.address === 'slack'
        ? 'Slack is set up on this computer too. Both packs read the setting GC_API_BASE_URL in different ways, so messages from Discord do not reach the agents. Use one of the two on this computer, or run the cities on two computers.'
        : 'Gas City does not use its usual address, and the Discord service does not get the other one. Add GC_SUPERVISOR_API_BASE_URL with this address to the environment of the background service.'}
    </Notice>
  )
}

/** The Discord pack of the city on screen: its bots, channels and commands. */
export function Discord({ chat }: { chat: CityChat }) {
  const { city } = useCity()
  const viewOnly = useViewOnlyProps(city.path)
  const [open, setOpen] = useState<'restart' | 'remove' | null>(null)
  const { pack, setup } = chat.discord
  const done = discordParts(chat)
  const state = SERVICE[pack?.service_state ?? ''] ?? { text: 'Not running', variant: 'muted' as const }
  const last = setup?.last_message
  const close = () => setOpen(null)
  if (!pack) return null
  return (
    <Panel title="Discord" icon="MessageSquare" aside={<Badge variant={state.variant}>{state.text}</Badge>} tour="chat-discord">
      <div className="flex flex-col gap-5 p-4 text-sm">
        <DiscordAddressNote chat={chat} />
        {pack.service_state === 'degraded' && pack.service_reason && <p className="font-mono text-xs [overflow-wrap:anywhere] text-(--color-fg-muted)">{pack.service_reason}</p>}
        {!setup && (
          <p>{pack.name === 'discord'
            ? 'The pack did not report its settings. It needs Python 3.11 or newer on the computer of the city.'
            : `The pack was added as ${pack.name}. Its instructions for the agents need the name discord. Remove it here and set Discord up again.`}</p>
        )}
        {setup && !done.bot && (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-(--color-fg-muted)">The city has the Discord pack, but no bot yet.</p>
            <Button variant="primary" disabled={chat.blocker !== null} onClick={() => openChatSetup(city.path, 'discord', 'discord')} {...viewOnly}>Continue the setup</Button>
          </div>
        )}
        {setup && setup.bots.length > 0 && (
          <section aria-labelledby="discord-bots" className="flex flex-col gap-3">
            <h4 id="discord-bots" className="font-medium">Bots</h4>
            <DiscordBotList chat={chat} />
            <details>
              <summary className="cursor-pointer text-(--color-fg-muted)">Add another bot</summary>
              <div className="mt-4"><DiscordBotForm chat={chat} key={setup.bots.length} /></div>
            </details>
          </section>
        )}
        {setup && done.bot && (
          <section aria-labelledby="discord-rooms" className="flex flex-col gap-3">
            <h4 id="discord-rooms" className="font-medium">Channels</h4>
            {done.room ? <DiscordRoomList chat={chat} /> : <p className="text-(--color-fg-muted)">None yet. Agents get messages only from connected channels.</p>}
            {last && <p className="text-(--color-fg-muted)">The last message{last.time && <>, <time dateTime={last.time} title={formatAbsolute(last.time)}>{formatRelative(last.time)}</time>,</>} {outcomeOf(last)}.</p>}
            <details>
              <summary className="cursor-pointer text-(--color-fg-muted)">Connect a channel</summary>
              <div className="mt-4"><DiscordRoomForm chat={chat} /></div>
            </details>
            <details>
              <summary className="cursor-pointer text-(--color-fg-muted)">Start fixes with /gc</summary>
              <div className="mt-4"><DiscordFixes chat={chat} /></div>
            </details>
          </section>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-(--color-border) px-4 py-3">
        {done.bot && <Button size="sm" onClick={() => openChatSetup(city.path, 'discord_test', 'discord')}>Try it</Button>}
        {setup && <Button size="sm" disabled={!chat.city_running} onClick={() => setOpen('restart')}>Restart the Discord service</Button>}
        <Button size="sm" variant="ghost" onClick={() => setOpen('remove')}>Remove Discord…</Button>
        <OpenPage size="sm" url={DISCORD_PACK}>Open the Discord pack</OpenPage>
        <span className="ml-auto"><HelpLink topic="gas-city.chat" text="Help" /></span>
      </div>
      {open === 'restart' && <ChatActionDialog action={RESTART} title="Restart the Discord service" label="Restart" place={chat.environment_label} onClose={close} />}
      {open === 'remove' && (
        <ChatActionDialog action={REMOVE} title="Remove Discord from this city?" label="Remove" danger place={chat.environment_label} onClose={close}>
          <p>Agents no longer get messages from Discord. The application at Discord stays. Reset its token there, which makes the old one invalid.</p>
        </ChatActionDialog>
      )}
    </Panel>
  )
}

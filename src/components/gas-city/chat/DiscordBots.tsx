import { useState, type FormEvent } from 'react'
import type { ChatAction, CityChat, DiscordBot } from '../../../bindings'
import { OpenPage } from '../../trackers/OpenPage'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { ChatActionDialog } from './ChatAction'
import { botName, discordAction, idError, idsError, idsOf, inviteLink } from './discordModel'
import { ChatField } from './fields'

const KEY = /^[a-f0-9]{64}$/i
const NAME = /^[a-z][a-z0-9_-]{0,31}$/
const TOKEN = /^[\w.-]{8,512}$/

type Errors = Partial<Record<'name' | 'application' | 'key' | 'token' | 'servers' | 'channels' | 'roles', string>>

/** Adds a bot or changes one. The token stays in this form until it is saved, and is then forgotten. */
export function DiscordBotForm({ chat, bot, onSaved }: { chat: CityChat; bot?: DiscordBot; onSaved?: () => void }) {
  const isFirst = bot ? bot.name === '' : !chat.discord.setup?.bots.some(other => other.name === '')
  const [name, setName] = useState(bot?.name ?? '')
  const [application, setApplication] = useState(bot?.application_id ?? '')
  const [key, setKey] = useState(bot?.public_key ?? '')
  const [token, setToken] = useState('')
  const [servers, setServers] = useState(bot?.servers.join(' ') ?? '')
  const [channels, setChannels] = useState(bot?.channels.join(' ') ?? '')
  const [roles, setRoles] = useState(bot?.roles.join(' ') ?? '')
  const [errors, setErrors] = useState<Errors>({})
  const [action, setAction] = useState<ChatAction | null>(null)

  function submit(event: FormEvent) {
    event.preventDefault()
    const found: Errors = {
      name: isFirst || (NAME.test(name) && name !== 'default') ? undefined : 'Start with a small letter. Small letters, digits, _ and - are allowed.',
      application: idError(application),
      key: KEY.test(key.trim()) ? undefined : 'The public key has 64 characters, 0 to 9 and a to f.',
      token: token.trim() ? (TOKEN.test(token.trim()) ? undefined : 'This is not a bot token.') : bot?.token ? undefined : 'Enter the bot token.',
      servers: idsError(servers), channels: idsError(channels), roles: idsError(roles),
    }
    setErrors(found)
    if (Object.values(found).some(Boolean)) return
    setAction(discordAction({
      kind: 'save_bot', name: isFirst ? '' : name, application_id: application.trim(), public_key: key.trim(),
      servers: idsOf(servers), channels: idsOf(channels), roles: idsOf(roles), with_token: token.trim() !== '',
    }))
  }

  return (
    <form onSubmit={submit} aria-label={bot ? `Change ${botName(bot.name)}` : 'Add a bot'} className="flex flex-col gap-4">
      {!isFirst && !bot && <p className="text-sm text-(--color-fg-muted)">Another bot has its own application at Discord. It can be in the same channel and speak for other agents.</p>}
      <div className="grid items-start gap-4 @lg:grid-cols-2">
        {!isFirst && !bot && <ChatField label="Name of the bot" value={name} onChange={setName} error={errors.name} helper="For BeadSpec+ and Gas City. Discord does not show it." />}
        <ChatField label="Application ID" value={application} onChange={setApplication} error={errors.application} helper="In the Developer Portal, General Information." isReadOnly={!!bot?.name} />
        <ChatField label="Public key" value={key} onChange={setKey} error={errors.key} helper="On the same page." />
        <ChatField label="Bot token" value={token} onChange={setToken} error={errors.token} secret helper={bot?.token ? 'Stored. Leave empty to keep it.' : 'In the Developer Portal, Bot, Reset Token.'} />
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">Who can use the bot</legend>
        <p className="text-sm text-(--color-fg-muted)">Separate several IDs with a space. An empty field sets no limit. To copy IDs, turn on Developer Mode in the settings of Discord.</p>
        <div className="grid items-start gap-4 @lg:grid-cols-3">
          <ChatField label="Allowed servers" value={servers} onChange={setServers} error={errors.servers} />
          <ChatField label="Allowed channels" value={channels} onChange={setChannels} error={errors.channels} />
          <ChatField label="Allowed roles" value={roles} onChange={setRoles} error={errors.roles} />
        </div>
      </fieldset>
      <Button type="submit" className="self-start">{bot ? 'Save…' : 'Add the bot…'}</Button>
      {action && (
        <ChatActionDialog action={action} token={token.trim()} title={bot ? `Change ${botName(bot.name)}` : 'Add the bot'} label="Save" place={chat.environment_label}
          onDone={() => setToken('')} onClose={isDone => { setAction(null); if (isDone) onSaved?.() }} />
      )}
    </form>
  )
}

/** The connection of a bot in words. A bot that tries again automatically does not wait for a person. */
function connection(chat: CityChat, bot: DiscordBot): { text: string; variant: 'success' | 'warning' | 'muted' } {
  if (!bot.token) return { text: 'Token is missing', variant: 'warning' }
  if (!chat.city_running) return { text: 'City is off', variant: 'muted' }
  if (bot.state === 'ready') return { text: 'Connected', variant: 'success' }
  return { text: bot.state === 'reconnecting' ? 'Trying to connect again' : 'Connecting', variant: 'muted' }
}

function limits({ servers, channels, roles }: DiscordBot): string {
  const parts = [[servers, 'server'], [channels, 'channel'], [roles, 'role']] as const
  const set = parts.filter(([ids]) => ids.length > 0).map(([ids, what]) => `${ids.length} ${what}${ids.length === 1 ? '' : 's'}`)
  return set.length > 0 ? `Limited to ${set.join(', ')}` : 'No limit: everyone who can write to the bot can give work'
}

export function DiscordBotList({ chat }: { chat: CityChat }) {
  const [open, setOpen] = useState<string | null>(null)
  const [action, setAction] = useState<{ bot: DiscordBot; action: ChatAction } | null>(null)
  return (
    <>
      <ul aria-label="Bots" className="divide-y divide-(--color-border) rounded-lg border border-(--color-border)">
        {chat.discord.setup?.bots.map(bot => {
          const { text, variant } = connection(chat, bot)
          const isOpen = open === bot.name
          return (
            <li key={bot.name} className="flex flex-col gap-3 px-4 py-3 text-sm">
              <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="flex flex-wrap items-center gap-2 font-medium">{botName(bot.name)} <Badge variant={variant} className="font-normal">{text}</Badge></p>
                  <p className="mt-0.5 text-(--color-fg-muted)">{limits(bot)}{bot.failed > 0 && `. ${bot.failed} of ${bot.failed + bot.delivered} messages did not reach an agent`}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <OpenPage size="sm" url={inviteLink(bot)}>Invite</OpenPage>
                  <Button size="sm" aria-expanded={isOpen} aria-label={`Change ${botName(bot.name)}`} onClick={() => setOpen(isOpen ? null : bot.name)}>Change</Button>
                  <Button size="sm" variant="ghost" aria-label={`Remove ${botName(bot.name)}`} onClick={() => setAction({ bot, action: discordAction({ kind: 'forget_bot', name: bot.name }) })}>Remove…</Button>
                </div>
              </div>
              {isOpen && <DiscordBotForm chat={chat} bot={bot} onSaved={() => setOpen(null)} />}
            </li>
          )
        })}
      </ul>
      {action && (
        <ChatActionDialog action={action.action} title={`Remove ${botName(action.bot.name)}?`} label="Remove" danger place={chat.environment_label} onClose={() => setAction(null)}>
          <p>The application at Discord stays. Reset its token there, which makes the old one invalid.</p>
        </ChatActionDialog>
      )}
    </>
  )
}

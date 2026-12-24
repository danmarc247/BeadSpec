import { useState } from 'react'
import { Button } from '../../ui/Button'
import { useCity } from '../shared/cityContext'
import { gcCommand } from '../shared/commands'
import { CopyCommand } from '../shared/CopyCommand'
import { ChatField } from './ExternalChat'
import { useCityChat } from './useChat'

const tokenFile = '"${DISCORD_TOKEN_FILE:?Set DISCORD_TOKEN_FILE first}"'
const snowflake = /^[1-9]\d{16,19}$/
const publicKey = /^[a-fA-F0-9]{64}$/
const sessionName = /^[a-zA-Z0-9_][a-zA-Z0-9._/-]{0,127}$/

function invalid(value: string, pattern: RegExp, message: string) {
  return value && !pattern.test(value) ? message : undefined
}

/** The pack owns these routes, separately from the city's extmsg adapters.
 * Only public IDs enter this form. Credentials stay on the city host. */
export function DiscordGuide() {
  const { city } = useCity()
  const chat = useCityChat()
  const [app, setApp] = useState('')
  const [key, setKey] = useState('')
  const [guild, setGuild] = useState('')
  const [channel, setChannel] = useState('')
  const [session, setSession] = useState('')
  const idError = (value: string) => invalid(value, snowflake, 'Use the numeric Discord ID (17–20 digits).')
  const ready = [app, guild, channel].every(id => snowflake.test(id)) && publicKey.test(key) && sessionName.test(session)
  const command = (...args: string[]) => gcCommand(city.path, 'discord', ...args)

  return (
    <div className="flex w-full min-w-0 flex-col gap-3 text-sm">
      <p>Give the default bot access to one server and one channel. In Discord, turn on Developer Mode to copy their IDs. Use the public key from the Developer Portal. Keep your bot token on the city host.</p>
      <div className="grid items-start gap-3 @lg:grid-cols-2">
        <ChatField label="Application ID" value={app} onChange={setApp} error={idError(app)} />
        <ChatField label="Public key" value={key} onChange={setKey} error={invalid(key, publicKey, 'Use the 64 hexadecimal characters shown under Public Key.')} />
        <ChatField label="Server ID" value={guild} onChange={setGuild} error={idError(guild)} />
        <ChatField label="Channel ID" value={channel} onChange={setChannel} error={idError(channel)} />
        <ChatField label="Named session" value={session} onChange={setSession} helper="Use the exact session name from Gas City."
          error={invalid(session, sessionName, 'Start with a letter, digit or underscore. Dots, slashes and hyphens are also allowed after that.')} />
      </div>
      {ready && <>
        <p>Set DISCORD_TOKEN_FILE in the terminal to the absolute path of a protected token file. Importing replaces the default bot’s allowed server and channel lists. Review these commands before running them.</p>
        <CopyCommand label="Import the default bot" command={`${command('import-app', '--application-id', app, '--public-key', key, '--guild-allowlist', guild, '--channel-allowlist', channel)} --bot-token-file ${tokenFile}`} />
        <CopyCommand label="Restart the gateway for all bots" command={gcCommand(city.path, 'service', 'restart', 'discord-gateway')} />
        <CopyCommand label="Route mentions in the channel" command={command('bind-room', '--guild-id', guild, channel, session)} />
        <p>Invite the bot to the channel and mention it. Check the named session for the message.</p>
      </>}
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" loading={chat.isFetching} onClick={() => void chat.refetch()}>Check gateway</Button>
        <span role="status">{chat.error ? 'Could not check the gateway.' : chat.data?.discord?.service_state ?? 'No gateway state reported.'}</span>
      </div>
    </div>
  )
}

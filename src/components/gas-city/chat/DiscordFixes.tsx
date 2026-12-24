import { useState, type FormEvent } from 'react'
import type { ChatAction, CityChat, DiscordFix } from '../../../bindings'
import { CopyCommand } from '../shared/CopyCommand'
import { Button } from '../../ui/Button'
import { ChatActionDialog } from './ChatAction'
import { discordAction, idError } from './discordModel'
import { ChatField, ChatSelect } from './fields'

/** The command `/gc fix` of Discord. It needs a public address, which most cities do not have. */
export function DiscordFixes({ chat }: { chat: CityChat }) {
  const { setup, rigs } = chat.discord
  const main = setup?.bots.find(bot => bot.name === '')
  const [entered, setServer] = useState<string>()
  const server = entered ?? (main?.servers.length === 1 ? main.servers[0] : '')
  const [place, setPlace] = useState('rig')
  const [channel, setChannel] = useState('')
  const [rig, setRig] = useState(rigs[0] ?? '')
  const [isChecked, setIsChecked] = useState(false)
  const [asked, setAsked] = useState<{ title: string; label: string; action: ChatAction; danger?: boolean } | null>(null)
  if (!setup) return null

  const wrong = { server: idError(server), channel: place === 'channel' ? idError(channel) : undefined }
  function submit(event: FormEvent) {
    event.preventDefault()
    setIsChecked(true)
    if (wrong.server || wrong.channel) return
    setAsked({ title: 'Allow /gc fix', label: 'Allow', action: discordAction({ kind: 'fix', server: server.trim(), channel: place === 'channel' ? channel.trim() : null, rig }) })
  }
  const offer = () => {
    setIsChecked(true)
    if (!wrong.server) setAsked({ title: 'Offer /gc on this server', label: 'Send to Discord', action: discordAction({ kind: 'offer_command', server: server.trim() }) })
  }
  const describe = (fix: DiscordFix) => fix.channel ? `In the channel ${fix.channel}: work starts in ${fix.rig}` : `On the server ${fix.server}: /gc fix ${fix.rig}`

  return (
    <div className="flex flex-col gap-4 text-sm">
      <p className="text-(--color-fg-muted)">People enter /gc fix in Discord and describe a problem. The agent polecat of the rig then works on it.</p>
      {setup.address
        ? <CopyCommand label="Interactions Endpoint URL, for General Information in the Developer Portal" command={setup.address} />
        : <p>The city has no public address, so Discord cannot send commands to it. An address comes from the platform that hosts Gas City, or from a proxy of your own.</p>}
      {setup.fixes.length > 0 && (
        <ul aria-label="Where /gc fix works" className="divide-y divide-(--color-border) rounded-lg border border-(--color-border)">
          {setup.fixes.map(fix => (
            <li key={fix.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
              <span className="min-w-0 [overflow-wrap:anywhere]">{describe(fix)}</span>
              <Button size="sm" variant="ghost" aria-label={`Remove /gc fix for ${fix.channel ?? fix.rig}`}
                onClick={() => setAsked({ title: 'Remove this entry?', label: 'Remove', danger: true, action: discordAction({ kind: 'forget_fix', id: fix.id }) })}>Remove…</Button>
            </li>
          ))}
        </ul>
      )}
      {!main ? <p>Add the main bot first. Commands work only with it.</p>
        : rigs.length === 0 ? <p>No rig of this city has an agent named polecat, which the pack needs for this.</p>
        : (
          <form onSubmit={submit} aria-label="Allow /gc fix" className="flex flex-col gap-4">
            <div className="grid items-start gap-4 @lg:grid-cols-2">
              <ChatField label="Server ID" value={server} onChange={setServer} error={isChecked ? wrong.server : undefined} />
              <ChatSelect label="Where the command works" value={place} onChange={setPlace} options={[{ value: 'rig', label: 'On the whole server, with the name of the rig' }, { value: 'channel', label: 'In one channel, without a name' }]} />
              {place === 'channel' && <ChatField label="Channel ID" value={channel} onChange={setChannel} error={isChecked ? wrong.channel : undefined} />}
              <ChatSelect label="Rig" value={rig} onChange={setRig} options={rigs} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="submit">Allow…</Button>
              <Button onClick={offer}>Offer /gc on this server…</Button>
            </div>
          </form>
        )}
      {asked && <ChatActionDialog {...asked} place={chat.environment_label} onClose={() => setAsked(null)} />}
    </div>
  )
}

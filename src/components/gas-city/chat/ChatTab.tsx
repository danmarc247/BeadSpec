import { useState } from 'react'
import type { CityChat, ChatPack } from '../../../bindings'
import { explainBlocker, finishedParts } from '../../../lib/chat/problems'
import { USE_CASES } from '../../../lib/chat/useCases'
import { errorMessage } from '../../../lib/errorMessage'
import { formatAbsolute, formatRelative } from '../../../lib/format/date'
import { openChatSetup } from '../../../stores/chatSettings'
import { HelpLink } from '../../help/HelpLink'
import { SetupText } from '../../setup/SetupPage'
import { OpenPage } from '../../trackers/OpenPage'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { ErrorState } from '../../ui/ErrorState'
import { Icon } from '../../ui/Icon'
import { Skeleton } from '../../ui/Skeleton'
import { useCity } from '../shared/cityContext'
import { folderOf, shellCommand } from '../shared/commands'
import { CopyCommand } from '../shared/CopyCommand'
import { Panel } from '../shared/Panel'
import { ChannelForm, ChannelList } from './Channels'
import { ChatActionDialog } from './ChatAction'
import { DiscordGuide } from './DiscordGuide'
import { ExternalChat } from './ExternalChat'
import { ChatSetup } from './ChatSetup'
import { ChatStatePill, ProblemNote } from './ChatStatus'
import { useCityChat, useWording } from './useChat'

export function ChatTab() {
  const query = useCityChat()
  if (query.isPending) {
    return (
      <div role="status" aria-label="Loading chat" className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }
  if (!query.data) return <ErrorState title="Could not read the chat settings of this city" description={errorMessage(query.error)} retry={() => void query.refetch()} />
  const chat = query.data
  const used = chat.slack.pack !== null || chat.discord !== null || chat.slack.state !== 'not_set_up'
  return (
    <>
      {query.isError && <p role="alert" className="text-sm text-(--color-warning-fg)">This is not current. The last try failed: {errorMessage(query.error)}</p>}
      {chat.blocker && <Blocker chat={chat} />}
      {used
        ? <>
            {chat.slack.state !== 'not_set_up' && <Slack chat={chat} />}
            {chat.discord && <Discord pack={chat.discord} />}
            {!chat.blocker && (chat.slack.state === 'not_set_up' || !chat.discord) && <Another chat={chat} />}
          </>
        : <Introduction chat={chat} />}
      <ExternalChat chat={chat} />
      <ChatSetup chat={chat} />
    </>
  )
}

function Blocker({ chat }: { chat: CityChat }) {
  const read = useWording()
  const { city } = useCity()
  if (!chat.blocker) return null
  const { title, text } = explainBlocker(chat.blocker)
  return (
    <section role="note" data-tour="chat-blocker" className="flex gap-3 rounded-lg bg-(--color-surface) p-4 text-sm shadow-(--shadow-panel)">
      <Icon name="Info" className="mt-0.5 shrink-0 text-(--color-info)" />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div>
          <h3 className="font-medium text-(--color-fg)">{title}</h3>
          <SetupText className="mt-0.5 text-sm">{read(text)}</SetupText>
        </div>
        {chat.blocker === 'no_service' && <CopyCommand command={shellCommand('gc', 'start', folderOf(city.path))} />}
      </div>
    </section>
  )
}

function Introduction({ chat }: { chat: CityChat }) {
  const { city } = useCity()
  return (
    <section aria-labelledby="chat-intro" data-tour="chat-intro" className="mx-auto flex max-w-2xl flex-col gap-6 py-6">
      <div>
        <h3 id="chat-intro" className="flex flex-wrap items-center gap-3 text-xl font-semibold">Chat with the agents <Badge variant="muted" className="font-normal">Optional</Badge></h3>
        <p className="mt-2 text-(--color-fg-muted)">Agents of this city can read and answer messages in Slack or Discord. People can then ask and decide without BeadSpec+.</p>
      </div>
      <ul className="flex flex-col gap-3 text-sm">
        {USE_CASES.map(entry => (
          <li key={entry.id} className="flex gap-3">
            <Icon name="MessageSquare" className="mt-0.5 shrink-0 text-(--color-fg-subtle)" />
            <div>
              <p className="font-medium text-(--color-fg)">{entry.title}{entry.only && <span className="font-normal text-(--color-fg-muted)"> (Discord)</span>}</p>
              {typeof entry.why === 'string' && <p className="mt-0.5 text-(--color-fg-muted)">{entry.why}</p>}
            </div>
          </li>
        ))}
      </ul>
      <p className="text-sm text-(--color-fg-muted)">If you work alone at this computer, you do not need it. Needs you shows the same questions.</p>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Button variant="primary" size="lg" disabled={chat.blocker !== null} onClick={() => openChatSetup(city.path)}>Set up chat</Button>
        <HelpLink topic="gas-city.chat" text="Help" />
      </div>
    </section>
  )
}

type Open = 'restart' | 'remove' | null

function Slack({ chat }: { chat: CityChat }) {
  const { city } = useCity()
  const [open, setOpen] = useState<Open>(null)
  const { slack } = chat
  const { pack, values, last_message: last } = slack
  const close = () => setOpen(null)

  if (pack && pack.kind !== 'slack_channel') {
    return (
      <Panel title="Slack" icon="MessageSquare" aside={<ChatStatePill state={slack.state} />}>
        <p className="p-4 text-sm text-(--color-fg-muted)">
          This city uses the pack <code className="font-mono text-xs text-(--color-fg)">{pack.name}</code>. BeadSpec+ sets up the pack Slack Channel only, so it shows the state of this one and does not change it.
        </p>
      </Panel>
    )
  }
  if (slack.state === 'unfinished') return <Unfinished chat={chat} />

  return (
    <>
      <ProblemNote chat={chat} onTokens={() => openChatSetup(city.path, 'tokens')} onSetUp={() => openChatSetup(city.path, 'install')} onRestart={() => setOpen('restart')} />
      <Panel title="Slack" icon="MessageSquare" aside={<ChatStatePill state={slack.state} />} tour="chat-slack">
        <dl className="grid gap-x-6 gap-y-4 p-4 text-sm @lg:grid-cols-3">
          <Fact name="Default agent">{slack.default_agent ?? 'None'}</Fact>
          <Fact name="Workspace"><span className="font-mono text-xs">{values.workspace ?? 'Unknown'}</span></Fact>
          <Fact name="Last message">
            {last ? <>{last.time ? <time dateTime={last.time} title={formatAbsolute(last.time)}>{formatRelative(last.time)}</time> : 'Received'}, to {last.agent}</> : 'None yet'}
          </Fact>
        </dl>
        <div className="flex flex-wrap items-center gap-2 border-t border-(--color-border) px-4 py-3">
          <Button size="sm" onClick={() => openChatSetup(city.path, 'test')}>Try it</Button>
          <Button size="sm" onClick={() => openChatSetup(city.path, 'tokens')}>Change the values</Button>
          <Button size="sm" disabled={!chat.city_running} onClick={() => setOpen('restart')}>Restart the service</Button>
          <Button size="sm" variant="ghost" onClick={() => setOpen('remove')}>Remove</Button>
          <span className="ml-auto"><HelpLink topic="gas-city.chat" text="Help" /></span>
        </div>
      </Panel>
      <Panel title="Channels with their own agent" icon="Users" tour="chat-channels">
        <div className="flex flex-col gap-4 p-4">
          {slack.channels.length > 0
            ? <ChannelList chat={chat} />
            : <p className="text-sm text-(--color-fg-muted)">None yet. In every channel the bot is in, a mention goes to {slack.default_agent ?? 'the default agent'}.</p>}
          <details>
            <summary className="cursor-pointer text-sm text-(--color-fg-muted)">Connect a channel</summary>
            <div className="mt-4"><ChannelForm chat={chat} /></div>
          </details>
        </div>
      </Panel>
      <p className="text-xs text-(--color-fg-muted)">Everyone in a connected channel can give work to its agent. The members of the channels are managed in Slack.</p>
      {open === 'restart' && (
        <ChatActionDialog action={RESTART} title="Restart the Slack service" label="Restart" place={chat.environment_label} onClose={close}>
          <p>Messages that arrive meanwhile are delivered later by Slack.</p>
        </ChatActionDialog>
      )}
      {open === 'remove' && (
        <ChatActionDialog action={REMOVE} title="Remove Slack from this city?" label="Remove" danger place={chat.environment_label} onClose={close}>
          <p>Agents no longer get messages from Slack. The app in Slack stays. Delete it at api.slack.com/apps to make the tokens invalid.</p>
        </ChatActionDialog>
      )}
    </>
  )
}

// Constant, because the plan is asked for again when the action changes.
const RESTART = { kind: 'restart' } as const
const REMOVE = { kind: 'remove' } as const

const Fact = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <div className="min-w-0"><dt className="text-xs text-(--color-fg-muted)">{name}</dt><dd className="mt-1 text-(--color-fg)">{children}</dd></div>
)

function Unfinished({ chat }: { chat: CityChat }) {
  const { city } = useCity()
  const done = finishedParts(chat)
  const parts = [
    { done: done.tokens, label: 'Tokens and workspace ID are stored' },
    { done: done.install, label: 'The city has the Slack service' },
  ]
  return (
    <Panel title="Slack" icon="MessageSquare" aside={<ChatStatePill state={chat.slack.state} />} tour="chat-unfinished">
      <div className="flex flex-col items-start gap-4 p-4 text-sm">
        <ul className="flex flex-col gap-2">
          {parts.map(part => (
            <li key={part.label} className="flex items-center gap-2">
              <Icon name={part.done ? 'CircleCheck' : 'Circle'} size="sm" className={part.done ? 'text-(--color-success)' : 'text-(--color-fg-subtle)'} />
              <span className="text-(--color-fg)">{part.label}</span><span className="text-xs text-(--color-fg-muted)">({part.done ? 'done' : 'missing'})</span>
            </li>
          ))}
        </ul>
        <Button variant="primary" disabled={chat.blocker !== null} onClick={() => openChatSetup(city.path)}>Continue the setup</Button>
      </div>
    </Panel>
  )
}

const DISCORD_STATE: Record<string, { text: string; variant: 'success' | 'warning' | 'muted' }> = {
  ready: { text: 'Running', variant: 'success' },
  starting: { text: 'Starting', variant: 'muted' },
  degraded: { text: 'Does not work', variant: 'warning' },
}

function Discord({ pack }: { pack: ChatPack }) {
  const state = DISCORD_STATE[pack.service_state ?? ''] ?? { text: 'Not running', variant: 'muted' as const }
  return (
    <Panel title="Discord" icon="MessageSquare" aside={<Badge variant={state.variant}>{state.text}</Badge>} tour="chat-discord">
      <div className="flex flex-col items-start gap-3 p-4 text-sm text-(--color-fg-muted)">
        <p>The city has the Discord pack. BeadSpec+ shows whether it runs. Its settings are changed in a terminal.</p>
        {pack.service_reason && <p className="font-mono text-xs [overflow-wrap:anywhere]">{pack.service_reason}</p>}
        <OpenPage size="sm" url="https://github.com/gastownhall/gascity-packs/tree/main/discord">Open the Discord pack</OpenPage>
        <details className="w-full">
          <summary className="mb-3 cursor-pointer">Set up a Discord channel</summary>
          <DiscordGuide />
        </details>
      </div>
    </Panel>
  )
}

function Another({ chat }: { chat: CityChat }) {
  const { city } = useCity()
  const missing = chat.slack.state === 'not_set_up' ? 'Slack' : 'Discord'
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-(--color-fg-muted)">
      <p>The city can use {missing} as well.</p>
      <Button size="sm" onClick={() => openChatSetup(city.path, 'app')}>{`Set up ${missing}`}</Button>
    </div>
  )
}

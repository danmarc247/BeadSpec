import { useState, type ReactNode } from 'react'
import type { CityChat } from '../../../bindings'
import { botNameFor, PUBLIC_POSTING, SLACK_PERMISSIONS, slackManifest } from '../../../lib/chat/manifest'
import { finishedParts, TOOL_LINKS } from '../../../lib/chat/problems'
import { USE_CASES, type ChatApp, type UseCase } from '../../../lib/chat/useCases'
import { errorMessage } from '../../../lib/errorMessage'
import { changeProgress, leaveChatSetup, type ChatProgress } from '../../../stores/chatSettings'
import { HelpLink } from '../../help/HelpLink'
import { StepPage } from '../../onboarding/StepPage'
import { useSetup } from '../../onboarding/setupContext'
import { SetupStep, SetupText } from '../../setup/SetupPage'
import { OpenPage } from '../../trackers/OpenPage'
import { Button } from '../../ui/Button'
import { Choice } from '../../ui/Choice'
import { Icon } from '../../ui/Icon'
import { Skeleton } from '../../ui/Skeleton'
import { useCity } from '../shared/cityContext'
import { gcCommand } from '../shared/commands'
import { CopyCommand } from '../shared/CopyCommand'
import { AgentSelect, ChannelForm, ChannelList } from './Channels'
import { PlanText, ResultText } from './ChatAction'
import { DiscordGuide } from './DiscordGuide'
import { Conversation } from './Conversation'
import { ProblemNote, Progress } from './ChatStatus'
import { SlackValuesForm, useSlackValues } from './SlackValuesForm'
import { useChatAction, useCityChat, useWording } from './useChat'

export interface PageProps {
  chat: CityChat
  progress: ChatProgress
}

/** Sets part of the saved progress of the city on screen. */
function useProgress() {
  const { city } = useCity()
  return (change: Partial<ChatProgress>) => changeProgress(city.path, change)
}

export function UsePage({ progress }: PageProps) {
  const change = useProgress()
  const read = useWording()
  const chosen = USE_CASES.find(entry => entry.id === progress.useCase) ?? USE_CASES[0]
  // Only Discord has slash commands.
  const choose = (entry: UseCase) => change({ useCase: entry.id, app: entry.only ?? (progress.app === 'discord' && !chosen.only ? 'discord' : 'slack') })
  return (
    <StepPage title="What is chat good for?" lead="Agents of this city can read and answer messages in Slack or Discord. Choose an example to see how it works." note={<HelpLink topic="gas-city.chat" text="Help" />}>
      <div className="grid gap-6 @2xl:grid-cols-2">
        <div role="radiogroup" aria-label="Example" className="flex flex-col gap-2">
          {USE_CASES.map(entry => (
            <Choice key={entry.id} name="chat-use" value={entry.id} checked={entry.id === chosen.id} onChoose={() => choose(entry)}>
              <span className="min-w-0 flex-1">
                <span className="font-medium">{entry.title}</span>
                {entry.only && <span className="text-(--color-fg-muted)"> (Discord)</span>}
              </span>
            </Choice>
          ))}
        </div>
        <div aria-live="polite" className="flex min-w-0 flex-col gap-3">
          <Conversation place={chosen.place} lines={chosen.lines} />
          <SetupText className="text-sm">{read(chosen.why)}</SetupText>
          <SetupText className="text-sm">{`**What it takes:** ${read(chosen.needs)}`}</SetupText>
        </div>
      </div>
      <section aria-label="When chat is not needed" className="mt-6 rounded-lg bg-(--color-surface) p-4 text-sm">
        <h2 className="font-medium">When chat is not needed</h2>
        <p className="mt-1 text-(--color-fg-muted)">
          If you work alone at this computer, Needs you in BeadSpec+ shows the same questions. Chat adds a service, two tokens and a way for others to give work to the agents.
        </p>
      </section>
    </StepPage>
  )
}

/** Why Slack cannot be set up here, in one city per computer and one pack per city. */
export function takenBy({ slack }: CityChat): string | null {
  if (slack.pack && slack.pack.kind !== 'slack_channel') return `This city has another Slack pack already, ${slack.pack.name}. A city can use one. BeadSpec+ shows its state and does not change it.`
  if (slack.values.other_city) return `The city ${slack.values.other_city} uses Slack on this computer already. One city per computer can use it. Remove Slack there first.`
  return null
}

const APPS: readonly { id: ChatApp; name: string; how: string; points: readonly string[] }[] = [
  {
    id: 'slack',
    name: 'Slack',
    how: 'BeadSpec+ sets it up step by step.',
    points: ['Mentions, direct messages and channels with their own agent', 'Needs no public address', 'Needs the right to add an app to the workspace', 'Needs Go on the computer of the city'],
  },
  {
    id: 'discord',
    name: 'Discord',
    how: 'BeadSpec+ explains it. The commands run in a terminal.',
    points: ['Direct messages, mentions and channels', 'Lists of allowed servers, channels and roles', 'Slash commands need a public address', 'Needs Python 3.11 or newer on the computer of the city'],
  },
]

export function AppPage({ chat, progress }: PageProps) {
  const change = useProgress()
  return (
    <StepPage
      title="Slack or Discord?" lead="Take the one your team uses already. The city can have both."
      primary={progress.app === 'slack' && takenBy(chat) ? { label: 'Close', onClick: leaveChatSetup } : undefined}
    >
      <div role="radiogroup" aria-label="App" className="grid gap-3 @xl:grid-cols-2">
        {APPS.map(app => (
          <Choice key={app.id} name="chat-app" value={app.id} checked={progress.app === app.id} onChoose={() => change({ app: app.id })} className="items-start p-4">
            <span className="min-w-0 flex-1">
              <span className="block text-base font-medium">{app.name}</span>
              <span className="mt-1 block text-(--color-fg-muted)">{app.how}</span>
              <span className="mt-3 flex flex-col gap-1.5 text-(--color-fg-muted)">
                {app.points.map(point => (
                  <span key={point} className="flex gap-2"><Icon name="Dot" size="sm" className="mt-0.5 shrink-0" />{point}</span>
                ))}
              </span>
            </span>
          </Choice>
        ))}
      </div>
      {progress.app === 'slack' && takenBy(chat) && (
        <div role="note" className="mt-4 flex gap-3 rounded-lg bg-(--color-surface) p-4 text-sm text-(--color-fg-muted)">
          <Icon name="Info" className="mt-0.5 shrink-0 text-(--color-info)" />
          <p>{takenBy(chat)}</p>
        </div>
      )}
    </StepPage>
  )
}

const ACCESS: Record<ChatApp, readonly { who: string; what: string }[]> = {
  slack: [
    { who: 'Everyone in a connected channel', what: 'Every message goes to the agent of the channel, also from guests.' },
    { who: 'Everyone who can mention the bot', what: 'In other channels that the bot is in, a mention goes to the default agent.' },
    { who: 'No list of allowed people', what: 'The pack cannot limit who writes. Choose the members of the channels with care.' },
  ],
  discord: [
    { who: 'Everyone who can write to the bot', what: 'This holds as long as no limits are set.' },
    { who: 'Limits are possible', what: 'The pack has lists for servers, channels and roles. An empty list limits nothing.' },
  ],
}

export function PeoplePage({ progress }: PageProps) {
  const change = useProgress()
  const read = useWording()
  const { next } = useSetup()
  const [asked, setAsked] = useState(false)
  const proceed = () => { if (progress.understood) next(); else setAsked(true) }
  return (
    <StepPage title="Who can write to the agents?" lead="Agents act on the messages they get. They can change code, close issues and use up paid tokens." primary={{ label: 'Continue', onClick: proceed }}>
      <dl className="divide-y divide-(--color-border) rounded-xl bg-(--color-surface) px-5 py-1 text-sm">
        {[
          ...ACCESS[progress.app],
          { who: 'The provider of the AI model', what: 'It gets the text of the messages, because the agent reads them.' },
          {
            who: 'The agents of the city',
            what: read({
              manager: 'They run under the same user account as the tokens and could read them.',
              developer: 'They run as your user, so they can read the file with the tokens and the environment of the service.',
            }),
          },
        ].map(({ who, what }) => (
          <div key={who} className="py-3">
            <dt className="font-medium text-(--color-fg)">{who}</dt>
            <dd className="mt-0.5 text-(--color-fg-muted)">{what}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-sm text-(--color-fg-muted)">A private channel with few members is a good start.</p>
      <label className="mt-4 flex items-start gap-3 text-sm text-(--color-fg)">
        <input
          type="checkbox" checked={progress.understood} aria-invalid={(asked && !progress.understood) || undefined} aria-describedby={asked && !progress.understood ? 'chat-understood-error' : undefined}
          onChange={event => change({ understood: event.target.checked })} className="mt-0.5 size-4 shrink-0 accent-(--color-accent)"
        />
        The people in these channels may give work to the agents.
      </label>
      {asked && !progress.understood && <p id="chat-understood-error" role="alert" className="mt-2 text-sm text-(--color-danger-fg)">Confirm this before you go on.</p>}
    </StepPage>
  )
}

export function CreatePage({ chat }: PageProps) {
  const [everywhere, setEverywhere] = useState(false)
  const name = botNameFor(chat.city_name)
  const permissions = everywhere ? [...SLACK_PERMISSIONS, PUBLIC_POSTING] : SLACK_PERMISSIONS
  return (
    <StepPage title="Create the Slack app" lead="The app is the bot that appears in Slack. It belongs to your workspace. Some workspaces need the approval of an administrator.">
      <ol className="flex flex-col gap-6">
        <SetupStep number={1} title="Open the list of apps at Slack">
          <p>Choose <strong className="font-medium text-(--color-fg)">Create New App</strong>, then <strong className="font-medium text-(--color-fg)">From a manifest</strong>, and choose your workspace.</p>
          <OpenPage url="https://api.slack.com/apps">Open Slack apps</OpenPage>
        </SetupStep>
        <SetupStep number={2} title="Paste this text">
          <p>It names the bot “{name}” and sets its permissions. Choose the format JSON.</p>
          <ManifestBox text={slackManifest(name, everywhere)} />
          <label className="flex items-start gap-3">
            <input type="checkbox" checked={everywhere} onChange={event => setEverywhere(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-(--color-accent)" />
            <span>Let the bot post in public channels it was not invited to</span>
          </label>
          <details className="w-full">
            <summary className="cursor-pointer">What the bot may do</summary>
            <ul className="mt-2 flex flex-col gap-1.5">
              {permissions.map(({ scope, means }) => (
                <li key={scope}>{means} <code className="font-mono text-xs text-(--color-fg-subtle)">{scope}</code></li>
              ))}
            </ul>
          </details>
        </SetupStep>
        <SetupStep number={3} title="Install the app">
          <p>Choose <strong className="font-medium text-(--color-fg)">Install App</strong> on the page of the new app and allow it. Slack then shows the bot token.</p>
        </SetupStep>
        <SetupStep number={4} title="Create an app-level token">
          <p>Go to <strong className="font-medium text-(--color-fg)">Basic Information</strong>, <strong className="font-medium text-(--color-fg)">App-Level Tokens</strong>. Create a token with the permission <code className="font-mono text-xs text-(--color-fg)">connections:write</code>. It lets the computer of the city receive messages without a public address.</p>
        </SetupStep>
      </ol>
    </StepPage>
  )
}

function ManifestBox({ text }: { text: string }) {
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null)
  return (
    <div className="w-full overflow-hidden rounded-md border border-(--color-border) bg-(--color-surface)">
      <div className="flex items-center justify-between gap-3 border-b border-(--color-border) px-3 py-2">
        <span className="text-xs">Manifest</span>
        <Button size="sm" variant="primary" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied('yes'), () => setCopied('failed'))}>
          <span aria-live="polite">{copied === 'yes' ? 'Copied' : copied === 'failed' ? 'Select it instead' : 'Copy the text'}</span>
        </Button>
      </div>
      {/* A scrolled area has to be reachable with the keyboard. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <pre role="region" tabIndex={0} aria-label="Manifest" className="max-h-28 overflow-auto p-3 font-mono text-xs text-(--color-fg-muted)">{text}</pre>
    </div>
  )
}

export function TokensPage({ chat }: PageProps) {
  const { next } = useSetup()
  const form = useSlackValues(chat)
  const proceed = async () => { if (await form.save()) next() }
  return (
    <StepPage title="Enter the tokens" lead="With them, the city signs in to Slack. They stay on the computer of the city." primary={{ label: 'Save and continue', onClick: () => void proceed(), loading: form.saving }}>
      <form onSubmit={event => { event.preventDefault(); void proceed() }}>
        <SlackValuesForm chat={chat} form={form} />
        <Button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </StepPage>
  )
}

export function InstallPage({ chat }: PageProps) {
  const { goTo, next } = useSetup()
  const query = useCityChat()
  const usual = chat.slack.default_agent ?? (chat.agents.includes('mayor') ? 'mayor' : chat.agents[0] ?? '')
  const [agent, setAgent] = useState(usual)
  const done = finishedParts(chat)
  const missing = chat.missing_tools.filter(tool => tool in TOOL_LINKS)
  const same = done.install && agent === chat.slack.default_agent
  const ready = done.tokens && missing.length === 0 && !same
  const { plan, run } = useChatAction(ready ? { kind: 'set_up', agent } : null)
  const failure = plan.error ?? run.error

  const primary = !done.tokens ? { label: 'Enter the tokens', onClick: () => goTo('tokens') }
    : missing.length > 0 ? { label: 'Look again', onClick: () => void query.refetch(), loading: query.isFetching }
    : same ? { label: 'Continue', onClick: next }
    : { label: run.data ? 'Try again' : 'Run the commands', onClick: () => { if (plan.data) run.mutate(plan.data.command) }, loading: run.isPending || plan.isPending }

  return (
    <StepPage title="Connect the city with Slack" lead="Gas City gets a Slack service. It is an open-source add-on by the makers of Gas City under the MIT licence." primary={primary}>
      <div className="flex flex-col gap-6">
        {!done.tokens && <p className="text-sm text-(--color-fg-muted)">The tokens are missing.</p>}
        {missing.length > 0 && (
          <section aria-label="Missing programs" className="flex flex-col gap-3 rounded-lg bg-(--color-surface) p-4 text-sm">
            <h2 className="font-medium">Install these programs first</h2>
            <ul className="flex flex-col gap-3">
              {missing.map(tool => (
                <li key={tool} className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-(--color-fg-muted)"><strong className="font-medium text-(--color-fg)">{TOOL_LINKS[tool].name}</strong> {TOOL_LINKS[tool].why}</span>
                  <OpenPage size="sm" url={TOOL_LINKS[tool].url}>{`Install ${TOOL_LINKS[tool].name}`}</OpenPage>
                </li>
              ))}
            </ul>
            <p className="text-(--color-fg-muted)">They have to be on: {chat.environment_label}.</p>
          </section>
        )}
        {done.tokens && missing.length === 0 && (
          <>
            <AgentSelect label="Default agent" helper="Gets the messages from channels that have no agent of their own." agents={chat.agents} value={agent} onChange={value => { setAgent(value); run.reset() }} />
            {plan.isPending && ready && <div role="status" aria-label="Preparing the commands"><Skeleton className="h-24 w-full" /></div>}
            {plan.data && ready && !run.data?.succeeded && <PlanText plan={plan.data} place={chat.environment_label} />}
          </>
        )}
        {failure && <p role="alert" className="text-sm text-(--color-danger-fg)">{errorMessage(failure)}</p>}
        {run.data && <ResultText result={run.data} />}
        {same && !run.data && <p role="status" className="flex items-center gap-2 text-sm text-(--color-fg-muted)"><Icon name="CircleCheck" className="shrink-0 text-(--color-success)" />The city has the Slack service.</p>}
      </div>
    </StepPage>
  )
}

export function ConnectPage({ chat }: PageProps) {
  const empty = chat.slack.channels.length === 0
  return (
    <StepPage
      title="Give channels their own agent" lead="In a connected channel, the agent gets every message. Without this step, a mention of the bot still reaches the default agent."
      note={empty ? 'This can be done later.' : undefined}
    >
      <div className="flex flex-col gap-6">
        <ChannelForm chat={chat} />
        {!empty && <ChannelList chat={chat} />}
      </div>
    </StepPage>
  )
}

export function TestPage(_: PageProps) {
  const { finish, goTo } = useSetup()
  const query = useCityChat(true)
  const chat = query.data
  const [before] = useState(() => chat?.slack.last_message?.time ?? null)
  if (!chat) return null
  const last = chat.slack.last_message
  const arrived = last !== null && last.time !== before
  const bot = botNameFor(chat.city_name)
  return (
    <StepPage title="Try it" lead="This page looks for the message every few seconds." primary={{ label: arrived ? 'Finish' : 'Finish without a test', onClick: finish }}>
      <div className="flex flex-col gap-6">
        <Progress chat={chat} arrived={arrived} />
        {chat.slack.problem ? <ProblemNote chat={chat} onTokens={() => goTo('tokens')} onSetUp={() => goTo('install')} />
          : chat.slack.connected && !arrived && (
            <ol className="flex flex-col gap-5">
              <SetupStep number={1} title="Invite the bot to a channel"><p>Write <code className="font-mono text-xs text-(--color-fg)">/invite @{bot}</code> in a channel in Slack.</p></SetupStep>
              <SetupStep number={2} title="Write to it"><p>Write <code className="font-mono text-xs text-(--color-fg)">@{bot} hello</code> in the same channel.</p></SetupStep>
            </ol>
          )}
        {arrived && <p className="text-sm text-(--color-fg-muted)">The message went to {last.agent}. The answer appears in Slack when the agent has read it, which can take some minutes while it works on something else.</p>}
      </div>
    </StepPage>
  )
}

const DISCORD_PACK = 'https://github.com/gastownhall/gascity-packs/tree/main/discord'

/** Names the pack and what it needs. It has no licence, so BeadSpec+ contains and runs nothing of it. */
export function DiscordPage({ chat }: PageProps) {
  const { finish } = useSetup()
  const { city } = useCity()
  return (
    <StepPage title="Set up Discord in a terminal" lead="The Discord pack of Gas City has no licence. BeadSpec+ therefore contains none of its files and does not run it. The instructions are on the page of the pack." primary={{ label: 'Finish', onClick: finish }}>
      <ol className="flex flex-col gap-6">
        <SetupStep number={1} title="Read the page of the pack">
          <p>It explains how to create the app at Discord and which values are needed.</p>
          <OpenPage url={DISCORD_PACK}>Open the Discord pack</OpenPage>
        </SetupStep>
        <SetupStep number={2} title="Add the pack to the city" done={chat.discord !== null}>
          <p>This changes pack.toml and packs.lock of the city. Run it on: {chat.environment_label}.</p>
          <CopyCommand className="w-full" command={gcCommand(city.path, 'import', 'add', DISCORD_PACK, '--name', 'discord')} />
        </SetupStep>
        <SetupStep number={3} title="Limit who can send messages">
          <Notes>
            <li>Pass the bot token as a file, as the page describes. A token in the command itself can be read by other programs.</li>
            <li>Set the lists of allowed servers and channels. Without them, everyone who can write to the bot can give work to the agents.</li>
            <li>To read messages without a mention, Discord needs the Message Content Intent.</li>
          </Notes>
        </SetupStep>
        <SetupStep number={4} title="Connect a channel to a named session">
          <DiscordGuide />
        </SetupStep>
      </ol>
      <p className="mt-6 text-sm text-(--color-fg-muted)">The Chat tab shows whether the pack is installed and running.</p>
    </StepPage>
  )
}

const Notes = ({ children }: { children: ReactNode }) => <ul className="list-disc space-y-1.5 pl-5">{children}</ul>

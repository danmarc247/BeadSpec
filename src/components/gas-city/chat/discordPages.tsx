import { useState, type ReactNode } from 'react'
import { errorMessage } from '../../../lib/errorMessage'
import { useSetup } from '../../onboarding/setupContext'
import { StepPage } from '../../onboarding/StepPage'
import { SetupStep } from '../../setup/SetupPage'
import { OpenPage } from '../../trackers/OpenPage'
import { Icon } from '../../ui/Icon'
import { Skeleton } from '../../ui/Skeleton'
import { PlanText, ResultText } from './ChatAction'
import { DiscordAddressNote } from './Discord'
import { DISCORD_PACK, DISCORD_PORTAL, discordAction, discordParts, inviteLink, outcomeOf } from './discordModel'
import { DiscordBotForm, DiscordBotList } from './DiscordBots'
import { DiscordRoomForm, DiscordRoomList } from './DiscordRooms'
import type { PageProps } from './setupPages'
import { useChatAction, useCityChat } from './useChat'

const INSTALL = discordAction({ kind: 'install' })
const Strong = ({ children }: { children: ReactNode }) => <strong className="font-medium text-(--color-fg)">{children}</strong>

/** Adds the pack. It has no licence, so BeadSpec+ contains nothing of it and says so before Gas City loads it. */
export function DiscordInstallPage({ chat }: PageProps) {
  const { next } = useSetup()
  const query = useCityChat()
  const { pack, python } = chat.discord
  const { plan, run } = useChatAction(!pack && python ? INSTALL : null)
  const failure = plan.error ?? run.error
  const primary = pack ? { label: 'Continue', onClick: next }
    : !python ? { label: 'Look again', onClick: () => void query.refetch(), loading: query.isFetching }
    : { label: run.data ? 'Try again' : 'Run the commands', onClick: () => { if (plan.data) run.mutate(plan.data.command) }, loading: run.isPending || plan.isPending }
  return (
    <StepPage title="Add Discord to the city" lead="Gas City gets a Discord service. It is an add-on by the makers of Gas City. They published it without a licence, so read its page before you use it." primary={primary}>
      <div className="flex flex-col gap-6 text-sm">
        <div className="self-start"><OpenPage url={DISCORD_PACK}>Open the Discord pack</OpenPage></div>
        {!pack && !python && (
          <section aria-label="Missing programs" className="flex flex-col items-start gap-3 rounded-lg bg-(--color-surface) p-4">
            <p>The pack needs Python 3.11 or newer on: {chat.environment_label}.</p>
            <OpenPage size="sm" url="https://www.python.org/downloads/">Install Python</OpenPage>
          </section>
        )}
        {!pack && python && plan.isPending && <div role="status" aria-label="Preparing the commands"><Skeleton className="h-24 w-full" /></div>}
        {plan.data && !run.data?.succeeded && <PlanText plan={plan.data} place={chat.environment_label} />}
        {failure && <p role="alert" className="text-(--color-danger-fg)">{errorMessage(failure)}</p>}
        {run.data && <ResultText result={run.data} />}
        {pack && !run.data && <p role="status" className="flex items-center gap-2 text-(--color-fg-muted)"><Icon name="CircleCheck" className="shrink-0 text-(--color-success)" />The city has the Discord pack.</p>}
        <DiscordAddressNote chat={chat} />
      </div>
    </StepPage>
  )
}

export function DiscordBotPage({ chat }: PageProps) {
  const setup = chat.discord.setup
  const main = setup?.bots.find(bot => bot.name === '')
  return (
    <StepPage title="Create the bot" lead="The bot belongs to an application in your account at Discord." note={discordParts(chat).bot ? undefined : 'The bot is not saved yet.'}>
      <ol className="flex flex-col gap-6">
        <SetupStep number={1} title="Create an application at Discord">
          <p>Choose <Strong>New Application</Strong>. The name of the application is the name of the bot.</p>
          <OpenPage url={DISCORD_PORTAL}>Open the Developer Portal</OpenPage>
        </SetupStep>
        <SetupStep number={2} title="Allow the bot to read messages">
          <p>On the page <Strong>Bot</Strong>, turn on <Strong>Message Content Intent</Strong>. Without it, the bot only reads messages that mention it.</p>
        </SetupStep>
        <SetupStep number={3} title="Enter its values" done={main?.token}>
          {!setup ? <p>Add the Discord pack first.</p>
            : main?.token ? <div className="w-full"><DiscordBotList chat={chat} /></div>
            : <div className="w-full"><DiscordBotForm chat={chat} bot={main} /></div>}
        </SetupStep>
        <SetupStep number={4} title="Invite the bot to your server">
          <p>Discord asks for the server. You need the right to manage it.</p>
          <OpenPage url={main ? inviteLink(main) : null}>Invite the bot</OpenPage>
        </SetupStep>
      </ol>
    </StepPage>
  )
}

export function DiscordRoomsPage({ chat }: PageProps) {
  const { room } = discordParts(chat)
  return (
    <StepPage title="Connect channels" lead="Agents get messages only from connected channels. Connect as many as you need." note={room ? undefined : 'This can be done later.'}>
      <div className="flex flex-col gap-6">
        {room && <DiscordRoomList chat={chat} />}
        <DiscordRoomForm chat={chat} />
      </div>
    </StepPage>
  )
}

export function DiscordTestPage(_: PageProps) {
  const { finish } = useSetup()
  const query = useCityChat(true)
  const setup = query.data?.discord.setup
  const [before] = useState(() => setup?.last_message?.time ?? null)
  if (!query.data) return null
  const last = setup?.last_message
  const arrived = last && last.time !== before
  const main = setup?.bots.find(bot => bot.token)
  return (
    <StepPage title="Try it" lead="This page looks for the message every few seconds." primary={{ label: arrived ? 'Finish' : 'Finish without a test', onClick: finish }}>
      <div className="flex flex-col gap-6 text-sm">
        <DiscordAddressNote chat={query.data} />
        <ol className="flex flex-col gap-5">
          <SetupStep number={1} title="The bot connects to Discord" done={main?.state === 'ready'}>
            <p>{!query.data.city_running ? 'The city is off. Start it first.' : main?.state === 'ready' ? 'It is connected.' : 'It is not connected yet. If this takes longer than a minute, check the token.'}</p>
          </SetupStep>
          <SetupStep number={2} title="Write to it" done={!!arrived}>
            <p>Mention the bot in a connected channel.</p>
          </SetupStep>
        </ol>
        {arrived && <p role="status">The message {outcomeOf(last)}. The answer appears in Discord when the agent has read it.</p>}
      </div>
    </StepPage>
  )
}

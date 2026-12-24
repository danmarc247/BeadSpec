import type { ReactNode } from 'react'
import type { ChatState, CityChat } from '../../../bindings'
import { explainProblem, PROFILE_LINE } from '../../../lib/chat/problems'
import { cn } from '../../../lib/cn'
import { useModuleSettingsStore } from '../../../stores/moduleSettings'
import { SetupText } from '../../setup/SetupPage'
import { OpenPage } from '../../trackers/OpenPage'
import { Button } from '../../ui/Button'
import { Icon, type IconName } from '../../ui/Icon'
import { CopyCommand } from '../shared/CopyCommand'
import { Pill } from '../shared/StatePill'
import { TONE_BOX, TONE_TEXT, type Tone } from '../shared/tone'
import { useWording } from './useChat'

const STATE: Record<ChatState, { label: string; tone: Tone; icon: IconName }> = {
  not_set_up: { label: 'Not set up', tone: 'neutral', icon: 'Circle' },
  unfinished: { label: 'Setup not finished', tone: 'neutral', icon: 'CircleDot' },
  city_stopped: { label: 'City is off', tone: 'neutral', icon: 'Moon' },
  starting: { label: 'Starting', tone: 'info', icon: 'Loader' },
  running: { label: 'Connected', tone: 'success', icon: 'CircleCheck' },
  failed: { label: 'Does not work', tone: 'warning', icon: 'TriangleAlert' },
}

export function ChatStatePill({ state }: { state: ChatState }) {
  const { label, tone, icon } = STATE[state]
  return <Pill tone={tone}><Icon name={icon} size="sm" className={cn('h-3 w-3', TONE_TEXT[tone])} />{label}</Pill>
}

/** What is wrong and the way out. Without a problem it shows nothing. */
export function ProblemNote({ chat, onTokens, onSetUp, onRestart, busy = false, children }: {
  chat: CityChat
  onTokens: () => void
  onSetUp: () => void
  onRestart?: () => void
  busy?: boolean
  children?: ReactNode
}) {
  const read = useWording()
  const developer = useModuleSettingsStore(state => state.role) === 'developer'
  const { problem, detail } = chat.slack
  if (!problem) return null
  const { title, text, repair, link } = explainProblem(problem)
  // A state that ends by itself does not wait for a person.
  const tone: Tone = repair === 'look' ? 'info' : 'warning'
  return (
    <section role={tone === 'warning' ? 'alert' : 'status'} aria-label={title} data-tour="chat-problem" className={cn('flex gap-3 rounded-lg border p-4 text-sm', TONE_BOX[tone])}>
      <Icon name={tone === 'info' ? 'Loader' : 'TriangleAlert'} className={cn('mt-0.5 shrink-0', TONE_TEXT[tone])} />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
        <div className="min-w-0">
          <h3 className="font-medium text-(--color-fg)">{title}</h3>
          <SetupText className="mt-0.5 text-sm">{read(text)}</SetupText>
        </div>
        {detail && (
          <details className="w-full min-w-0">
            <summary className="cursor-pointer text-xs text-(--color-fg-muted)">Message of the service</summary>
            <p className="mt-1 font-mono text-xs text-(--color-fg-muted) [overflow-wrap:anywhere]">{detail}</p>
          </details>
        )}
        {problem === 'values_missing' && developer && <CopyCommand className="w-full" label="Line for the shell profile" command={PROFILE_LINE} />}
        <div className="flex flex-wrap gap-2 empty:hidden">
          {repair === 'tokens' && <Button variant="primary" onClick={onTokens}>Change the values</Button>}
          {repair === 'set-up' && <Button variant="primary" onClick={onSetUp}>Set up again</Button>}
          {repair === 'restart' && onRestart && <Button variant="primary" loading={busy} onClick={onRestart}>Restart the service</Button>}
          {link && <OpenPage url={link.url}>{link.label}</OpenPage>}
          {children}
        </div>
      </div>
    </section>
  )
}

type PartState = 'done' | 'waiting' | 'stuck' | 'later'

const PART: Record<PartState, { icon: IconName; colour: string; text: string }> = {
  done: { icon: 'CircleCheck', colour: 'text-(--color-success)', text: 'done' },
  waiting: { icon: 'Loader', colour: 'text-(--color-info)', text: 'waiting' },
  stuck: { icon: 'TriangleAlert', colour: 'text-(--color-warning)', text: 'stuck' },
  later: { icon: 'Circle', colour: 'text-(--color-fg-subtle)', text: 'not yet' },
}

/** The way of the first message, from the city to the agent. */
export function Progress({ chat, arrived }: { chat: CityChat; arrived: boolean }) {
  const { slack, city_running } = chat
  const built = slack.connected || slack.state === 'running'
  const parts = [
    { done: city_running, label: 'The city is running', hint: 'Start it in a terminal with gc start.' },
    { done: built, label: 'The Slack service is running', hint: 'The first start takes a few minutes, because the program is built on this computer.' },
    { done: slack.connected, label: 'Connected to Slack' },
    { done: arrived, label: arrived && slack.last_message ? `A message in ${slack.last_message.channel} reached ${slack.last_message.agent}` : 'A message reached an agent' },
  ]
  const current = parts.findIndex(part => !part.done)
  return (
    <ol aria-label="Connection" aria-live="polite" className="flex flex-col gap-3 rounded-lg bg-(--color-surface) p-4 text-sm">
      {parts.map(({ done, label, hint }, index) => {
        const state: PartState = done ? 'done' : index !== current ? 'later' : slack.state === 'failed' && slack.problem !== 'city_not_ready' ? 'stuck' : 'waiting'
        const { icon, colour, text } = PART[state]
        return (
          <li key={index} className="flex gap-3">
            <Icon name={icon} className={cn('mt-0.5 shrink-0', colour, state === 'waiting' && 'animate-spin [animation-duration:2s] motion-reduce:animate-none')} />
            <div>
              <p className={state === 'later' ? 'text-(--color-fg-muted)' : 'text-(--color-fg)'}>{label} <span className="text-xs text-(--color-fg-muted)">({text})</span></p>
              {state === 'waiting' && hint && <p className="mt-0.5 text-xs text-(--color-fg-muted)">{hint}</p>}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

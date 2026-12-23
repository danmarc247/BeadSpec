import type { CityState } from '../../../bindings'
import { cn } from '../../../lib/cn'
import { Icon } from '../../ui/Icon'
import { AGENT_STATE, CITY_STATE, TONE_BOX, TONE_TEXT, type ShownAgentState, type Tone } from './tone'

const PILL = 'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium'

export function Pill({ tone, children, className, title }: { tone: Tone; children: React.ReactNode; className?: string; title?: string }) {
  return <span title={title} className={cn(PILL, TONE_BOX[tone], className)}>{children}</span>
}

export function CityStatePill({ state }: { state: CityState }) {
  const { label, tone } = CITY_STATE[state]
  return (
    <Pill tone={tone}>
      <span aria-hidden className={cn('h-1.5 w-1.5 rounded-full bg-current', TONE_TEXT[tone], state === 'starting' && 'animate-pulse motion-reduce:animate-none')} />
      {label}
    </Pill>
  )
}

export function AgentStatePill({ state }: { state: ShownAgentState }) {
  const { label, tone, icon, help } = AGENT_STATE[state]
  return (
    <Pill tone={tone} title={help}>
      <Icon name={icon} size="sm" className={cn('h-3 w-3', TONE_TEXT[tone])} />
      {label}
    </Pill>
  )
}

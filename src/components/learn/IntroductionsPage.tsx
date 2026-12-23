import { wordingFor, type HelpAudience } from '../../lib/help'
import { introductionsFor, type Introduction } from '../../lib/learn'
import { openIntroduction, readProgress, useLearnStore } from '../../stores/learn'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { TOOL_ICONS } from './toolIcons'

export function IntroductionsPage({ audience }: { audience: HelpAudience }) {
  return (
    <div className="@container mx-auto w-full max-w-5xl px-5 py-6">
      <h2 className="text-xl font-semibold text-balance">Learn the tools by using them</h2>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-(--color-fg-muted)">
        Each introduction opens BeadSpec with Harbor, a made-up project, and gives you one thing to try per step.
        Your own projects are not touched, and none of the tools has to be installed. You can stop at any time and go on later.
      </p>
      <ul className="mt-6 divide-y divide-(--color-border) border-y border-(--color-border)">
        {introductionsFor(audience).map(intro => <Row key={intro.id} intro={intro} audience={audience} />)}
      </ul>
    </div>
  )
}

function Row({ intro, audience }: { intro: Introduction; audience: HelpAudience }) {
  const progress = useLearnStore(state => state.progress[intro.id])
  const { steps, done, isStarted, isFinished } = readProgress(intro.id, progress, audience)
  const title = wordingFor(intro.title, audience)
  return (
    <li className="grid items-center gap-x-6 gap-y-3 py-5 @regular:grid-cols-[minmax(0,1fr)_10rem_5.5rem]">
      <div className="flex gap-3">
        <Icon name={TOOL_ICONS[intro.tool]} className="mt-1 shrink-0 text-(--color-fg-muted)" />
        <div className="min-w-0">
          <h3 className="text-base font-semibold">{title}</h3>
          <p className="mt-0.5 text-sm leading-6 text-(--color-fg-muted)">{wordingFor(intro.about, audience)}</p>
        </div>
      </div>
      <p className="flex items-center gap-1.5 text-sm text-(--color-fg-muted) tabular-nums @max-regular:pl-7">
        {isFinished && <Icon name="CircleCheck" size="sm" className="text-(--color-success-fg)" />}
        {done.size > 0 ? `${done.size} of ${steps.length} steps done` : `${steps.length} steps`}
      </p>
      <div className="@max-regular:pl-7 @regular:justify-self-end">
        <Button variant={isStarted && !isFinished ? 'primary' : 'secondary'} size="sm" aria-label={`${label(isStarted, isFinished)}: ${title}`} onClick={() => openIntroduction(intro.id)}>
          {label(isStarted, isFinished)}
        </Button>
      </div>
    </li>
  )
}

const label = (isStarted: boolean, isFinished: boolean) => (isFinished ? 'Open again' : isStarted ? 'Go on' : 'Start')

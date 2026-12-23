import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { wordingFor, type HelpAudience, type Wording } from '../../lib/help'
import { PICTURE, type SetupId } from '../../lib/toolFacts'
import { Flow, FlowLine } from '../explainer/Flow'
import { MarkdownView } from '../markdown/MarkdownView'
import { Icon, type IconName } from '../ui/Icon'

/** Which tool answers which question, and what passes between them. All of it is text, so it needs no second description. */
export function ToolsPicture({ setup, audience }: { setup: SetupId; audience: HelpAudience }) {
  const read = (text: Wording) => wordingFor(text, audience)
  const withPlan = setup !== 'beads'
  const part = (id: 'openspec' | 'beads' | 'code', icon: IconName) => (
    <Part icon={icon} name={read(PICTURE[id].name)}>{read(PICTURE[id].question)}</Part>
  )
  return (
    <figure className="mt-4 rounded-lg bg-(--color-surface) p-4 shadow-(--shadow-panel)">
      <Flow className={cn(
        'grid items-stretch gap-3',
        withPlan
          ? '@regular:grid-cols-[minmax(0,1fr)_minmax(8rem,0.85fr)_minmax(0,1fr)_minmax(8rem,0.85fr)_minmax(0,1fr)]'
          : '@regular:grid-cols-[minmax(0,1fr)_minmax(8rem,0.85fr)_minmax(0,1fr)]',
      )}>
        {withPlan && (
          <>
            {part('openspec', 'FileText')}
            <div className="grid grid-cols-2 gap-3 @regular:grid-cols-1 @regular:content-center @regular:gap-5">
              <Arrow step={0}>{read(PICTURE.import)}</Arrow>
              <Arrow step={2} direction="back">{read(PICTURE.tick)}</Arrow>
            </div>
          </>
        )}
        {part('beads', 'ListTodo')}
        <div className="flex flex-col justify-center"><Arrow step={withPlan ? 1 : 0} direction="both">{read(PICTURE.link)}</Arrow></div>
        {part('code', 'Code')}
      </Flow>
      <p className="mt-3 flex items-start gap-2 rounded-md bg-(--color-surface-hi) px-3 py-2.5 text-sm">
        <Icon name={setup === 'gas-city' ? 'Building2' : 'Users'} className="mt-0.5 shrink-0 text-(--color-fg-muted)" />
        {read(PICTURE.workers[setup])}
      </p>
      <figcaption className="mt-3 text-center text-xs text-(--color-fg-muted)">{read(PICTURE.beadspec)}</figcaption>
    </figure>
  )
}

function Part({ icon, name, children }: { icon: IconName; name: string; children: ReactNode }) {
  return (
    <div className="rounded-md bg-(--color-surface-hi) p-3">
      <p className="flex items-center gap-2 text-sm font-semibold"><Icon name={icon} className="shrink-0 text-(--color-accent-text)" />{name}</p>
      <p className="mt-1 text-sm text-(--color-fg-muted)">{children}</p>
    </div>
  )
}

/** Points right, or down where the parts are stacked. The step is its turn in the example: import, commit, tick. */
function Arrow({ step, direction, children }: { step: number; direction?: 'back' | 'both'; children: string }) {
  return (
    <div className="flex items-stretch gap-3 text-xs @regular:flex-col @regular:gap-1 @regular:text-center">
      <FlowLine step={step} direction={direction} className="-my-2 ml-3 @regular:-mx-2 @regular:my-0 @regular:flow-right" />
      <MarkdownView source={children} project={null} className="self-center text-xs [&_code]:whitespace-nowrap text-(--color-fg-muted)" />
    </div>
  )
}

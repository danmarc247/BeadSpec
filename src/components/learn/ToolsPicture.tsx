import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { wordingFor, type HelpAudience, type Wording } from '../../lib/help'
import { PICTURE, type SetupId } from '../../lib/toolFacts'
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
      <div className={cn(
        'grid items-stretch gap-3',
        withPlan
          ? '@regular:grid-cols-[minmax(0,1fr)_minmax(8rem,0.7fr)_minmax(0,1fr)_minmax(8rem,0.7fr)_minmax(0,1fr)]'
          : '@regular:grid-cols-[minmax(0,1fr)_minmax(8rem,0.7fr)_minmax(0,1fr)]',
      )}>
        {withPlan && (
          <>
            {part('openspec', 'FileText')}
            <div className="flex flex-col justify-center gap-3">
              <Arrow>{read(PICTURE.import)}</Arrow>
              <Arrow back>{read(PICTURE.tick)}</Arrow>
            </div>
          </>
        )}
        {part('beads', 'ListTodo')}
        <div className="flex flex-col justify-center"><Arrow both>{read(PICTURE.link)}</Arrow></div>
        {part('code', 'Code')}
      </div>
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

/** Points right, or down where the parts are stacked. */
function Arrow({ back = false, both = false, children }: { back?: boolean; both?: boolean; children: string }) {
  const icon: IconName = both ? 'ArrowLeftRight' : back ? 'ArrowLeft' : 'ArrowRight'
  return (
    <div className="flex items-center gap-2 text-xs @regular:flex-col @regular:gap-0.5 @regular:text-center">
      <Icon name={icon} size="sm" className="shrink-0 rotate-90 text-(--color-accent-text) @regular:rotate-0" />
      <MarkdownView source={children} project={null} className="text-xs text-(--color-fg-muted)" />
    </div>
  )
}

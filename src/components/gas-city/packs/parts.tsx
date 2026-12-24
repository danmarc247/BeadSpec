import type { PackContents, PackProblem } from '../../../bindings'
import { cn } from '../../../lib/cn'
import { Icon, type IconName } from '../../ui/Icon'
import { Skeleton } from '../../ui/Skeleton'
import { automaticText, packIcon, partCounts } from './packModel'

export function PackPicture({ contents, large = false }: { contents: PackContents | null | undefined; large?: boolean }) {
  return (
    <span aria-hidden className={cn('flex shrink-0 items-center justify-center rounded-lg bg-(--color-surface-hi) text-(--color-fg-muted)', large ? 'h-12 w-12' : 'h-9 w-9')}>
      <Icon name={packIcon(contents)} size={large ? 'lg' : 'md'} />
    </span>
  )
}

/** "28 agents, 11 formulas", with small pictures. */
export function PartCounts({ contents, loading, className }: { contents: PackContents | null | undefined; loading: boolean; className?: string }) {
  if (!contents) return loading ? <Skeleton className={cn('h-4 w-40', className)} /> : null
  const counts = partCounts(contents)
  const automatic = automaticText(contents)
  return (
    <span className={cn('flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-(--color-fg-muted)', className)}>
      {counts.length === 0 && <span>Settings only</span>}
      {counts.map(({ kind, icon, text }) => <Count key={kind} icon={icon}>{text}</Count>)}
      {automatic && <Count icon="Play">{automatic}</Count>}
    </span>
  )
}

function Count({ icon, children }: { icon: IconName; children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Icon name={icon} size="sm" className="h-3.5 w-3.5 text-(--color-fg-subtle)" />
      {children}
    </span>
  )
}

/** Why the contents of a pack are not known. */
export const PROBLEM_TEXT: Record<PackProblem, { title: string; text: string }> = {
  no_git: { title: 'BeadSpec+ needs git to look into packs', text: 'Install git on this computer, then read the list again. Without it, only the entry in the registry is known.' },
  unreachable: { title: 'The files of this pack could not be downloaded', text: 'There may be no connection. What the pack adds and runs is therefore unknown.' },
  gone: { title: 'This pack cannot be added right now', text: 'The registry lists it, but its files are no longer in the repository.' },
  unreadable: { title: 'The files of this pack could not be read', text: 'What it adds and runs is unknown. Look at its source before you add it.' },
}

/** The same for a pack of an own registry, whose repository can be private. */
export const PRIVATE_TEXT = {
  title: 'What this pack contains is not known yet',
  text: 'Its repository is not public, or no longer there. Before the pack is added, Gas City downloads it, and BeadSpec+ then shows what it runs.',
}

import type { BeadLink } from '../../../bindings'
import { cn } from '../../../lib/cn'
import { Icon } from '../../ui/Icon'
import { useCityNavigation } from './useCityNavigation'
import { PlainButton } from './PlainButton'

/** A link to a bead. When it is in another project, it says which one it opens. */
export function BeadButton({ bead, label, className }: { bead: BeadLink; label?: string; className?: string }) {
  const { isOpen, openBead } = useCityNavigation()
  const text = label ?? bead.title ?? bead.id
  const content = (
    <>
      {/* The space separates title and id for speech input and screen readers. It takes no room. */}
      {text !== bead.id && <><span className="min-w-0 truncate">{text}</span>{' '}</>}
      <span className="shrink-0 font-mono text-2xs text-(--color-fg-muted)">{bead.id}</span>
    </>
  )
  const shape = cn('inline-flex min-w-0 max-w-full shrink items-baseline gap-1.5 text-left', className)
  if (!bead.project_path) return <span className={shape}>{content}</span>
  const elsewhere = !isOpen(bead.project_path, bead.rig)
  const where = elsewhere ? ` in project ${bead.rig ?? bead.project_path}` : ''
  return (
    <PlainButton
      onClick={() => void openBead(bead)}
      title={`Open ${bead.id}${where}`}
      aria-label={`Open ${text}${text === bead.id ? '' : `, ${bead.id}`}${where}`}
      className={cn(shape, 'rounded-sm text-(--color-fg) hover:text-(--color-accent) hover:underline underline-offset-2')}
    >
      {content}
      {elsewhere && <Icon name="ArrowUpRight" size="sm" className="h-3 w-3 shrink-0 text-(--color-fg-subtle)" />}
    </PlainButton>
  )
}

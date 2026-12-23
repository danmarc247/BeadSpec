import { useState } from 'react'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'

/** What went wrong. `folded` keeps the exact messages behind a button. */
export function Problems({ title, problems, folded = false }: { title: string; problems: string[]; folded?: boolean }) {
  const [open, setOpen] = useState(!folded)
  return (
    <div className="rounded-lg border border-(--color-warning)/40 bg-(--color-warning)/10 px-3 py-2 text-sm text-(--color-fg)">
      <div className="flex flex-wrap items-center gap-2">
        <Icon name="TriangleAlert" size="sm" className="text-(--color-warning)" />
        <span>{title}</span>
        {folded && problems.length > 0 && (
          <Button variant="link" size="xs" className="h-auto" aria-expanded={open} onClick={() => setOpen(value => !value)}>
            {open ? 'Hide details' : 'Details'}
          </Button>
        )}
      </div>
      {open && problems.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 break-words pl-8 text-xs text-(--color-fg-muted)">
          {problems.map(problem => <li key={problem}>{problem}</li>)}
        </ul>
      )}
    </div>
  )
}

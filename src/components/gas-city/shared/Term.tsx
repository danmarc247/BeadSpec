import type { ReactNode } from 'react'
import { useSetAppState } from '../../../contexts/HashStateContext'
import { Button } from '../../ui/Button'
import { Popover } from '../../ui/Popover'
import { findTerm, type TermId } from '../../../lib/help/gasCityGlossary'
import { PlainButton } from './PlainButton'

/** A Gas City word that explains itself when clicked. */
export function Term({ id, children }: { id: TermId; children?: ReactNode }) {
  const setState = useSetAppState()
  const { term, meaning } = findTerm(id)
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <PlainButton
          aria-label={`${typeof children === 'string' ? children : term}: what does it mean?`}
          className="cursor-help rounded-sm font-[inherit] text-inherit underline decoration-(--color-fg-subtle) decoration-dotted underline-offset-4 hover:decoration-(--color-accent)"
        >
          {children ?? term}
        </PlainButton>
      </Popover.Trigger>
      <Popover.Content className="w-72 p-3 text-left text-sm font-normal">
        <p className="font-medium">{term}</p>
        <p className="mt-1 text-(--color-fg-muted)">{meaning}</p>
        <Button variant="link" size="xs" className="mt-1.5 px-0" onClick={() => setState({ view: 'gascity', gasCityTab: 'about' })}>
          All Gas City words
        </Button>
      </Popover.Content>
    </Popover.Root>
  )
}

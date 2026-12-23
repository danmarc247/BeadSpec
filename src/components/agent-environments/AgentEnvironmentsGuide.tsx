import { useEffect, useRef } from 'react'
import { cn } from '../../lib/cn'
import { ENVIRONMENTS } from '../../lib/agentEnvironments/facts'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { EnvironmentPage } from './EnvironmentPage'
import { useGuideStore } from './guideState'
import { useEnvironmentSwitches } from './useEnvironments'

/** The setup wizard for agent environments: one page for each. */
export function AgentEnvironmentsGuide() {
  const { open } = useGuideStore()
  return (
    <Dialog.Root open={open} onOpenChange={next => useGuideStore.setState({ open: next })}>
      <Dialog.Content aria-describedby={undefined} className="h-[85vh] max-w-[62rem]">
        <GuideContent />
      </Dialog.Content>
    </Dialog.Root>
  )
}

function GuideContent() {
  const page = useGuideStore(state => state.page)
  const { on } = useEnvironmentSwitches()
  const environment = ENVIRONMENTS.find(({ id }) => id === page) ?? ENVIRONMENTS[0]
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => { body.current?.scrollTo?.({ top: 0 }) }, [page])

  return (
    <>
      <Dialog.Header className="flex items-center justify-between py-3">
        <h2 className="text-lg font-semibold">Agent environments</h2>
        <Dialog.Close asChild>
          <Button variant="ghost" size="sm" aria-label="Close agent environments"><Icon name="X" size="sm" /></Button>
        </Dialog.Close>
      </Dialog.Header>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <nav aria-label="Agent environments" className="flex shrink-0 gap-0.5 overflow-x-auto border-b border-(--color-border) p-2 md:w-44 md:flex-col md:border-r md:border-b-0">
          {ENVIRONMENTS.map(({ id, name }) => (
            <button
              key={id}
              type="button"
              aria-current={id === page ? 'page' : undefined}
              onClick={() => useGuideStore.setState({ page: id })}
              className={cn(
                'flex h-8 shrink-0 items-center justify-between gap-2 rounded-md px-2.5 text-left text-sm focus-visible:outline-offset-[-2px]',
                id === page
                  ? 'bg-(--color-accent-subtle) font-medium text-(--color-fg)'
                  : 'text-(--color-fg-muted) hover:bg-(--color-surface-hi) hover:text-(--color-fg)',
              )}
            >
              {name}
              {on.includes(id) && <span className="text-2xs text-(--color-fg-muted)">On</span>}
            </button>
          ))}
        </nav>
        {/* Focusable, so that the arrow keys scroll it. */}
        <div ref={body} tabIndex={0} role="region" aria-label={environment.name} className="@container min-h-0 min-w-0 flex-1 overflow-y-auto px-6 py-5 focus-visible:outline-offset-[-2px]">
          <EnvironmentPage key={environment.id} environment={environment} />
        </div>
      </div>
    </>
  )
}

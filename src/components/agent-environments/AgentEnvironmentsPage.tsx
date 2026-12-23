import { cn } from '../../lib/cn'
import { ENVIRONMENTS } from '../../lib/agentEnvironments/facts'
import { EnvironmentPage } from './EnvironmentPage'
import { useGuideStore } from './guideState'
import { useEnvironmentSwitches } from './useEnvironments'

/** Settings → Agent environments: one guide for each. It reads nothing until it is asked to. */
export function AgentEnvironmentsPage() {
  const page = useGuideStore(state => state.page)
  const { on } = useEnvironmentSwitches()
  const environment = ENVIRONMENTS.find(({ id }) => id === page) ?? ENVIRONMENTS[0]

  return (
    <div className="@container" data-tour="agent-environments">
      <p className="px-6 pt-4 text-sm text-(--color-fg-muted)">
        These programs run your coding agents. You don’t need any of them. Choose one to see how it works
        with BeadSpec, and what does not work.
      </p>
      <nav aria-label="Agent environments" className="flex flex-wrap gap-0.5 border-b border-(--color-border) px-4 py-3">
        {ENVIRONMENTS.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            aria-current={id === environment.id ? 'page' : undefined}
            onClick={() => useGuideStore.setState({ page: id })}
            className={cn(
              'flex h-8 items-center gap-2 rounded-md px-2.5 text-sm',
              id === environment.id
                ? 'bg-(--color-accent-subtle) font-medium text-(--color-fg)'
                : 'text-(--color-fg-muted) hover:bg-(--color-surface-hi) hover:text-(--color-fg)',
            )}
          >
            <span><span className="sr-only">Guide for </span>{name}</span>
            {on.includes(id) && <span className="text-2xs text-(--color-fg-muted)"><span className="sr-only">, switched </span>On</span>}
          </button>
        ))}
      </nav>
      <div className="px-6 py-5">
        <EnvironmentPage key={environment.id} environment={environment} />
      </div>
    </div>
  )
}

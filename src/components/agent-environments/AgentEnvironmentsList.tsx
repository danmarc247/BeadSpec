import { ENVIRONMENTS } from '../../lib/agentEnvironments/facts'
import { Button } from '../ui/Button'
import { EnvironmentSwitch } from './EnvironmentSwitch'
import { openAgentEnvironments } from './guideState'

/** The section in Settings. It reads nothing from this computer. */
export function AgentEnvironmentsList() {
  return (
    <div className="@container flex flex-col gap-3 px-6 py-4" data-tour="agent-environments">
      <p className="text-xs text-(--color-fg-muted)">
        These programs run your coding agents. You don’t need any of them. Each guide says how it works
        with BeadSpec, and what does not work. Switch on the ones that you use, and BeadSpec can open your work in them.
      </p>
      <ul className="divide-y divide-(--color-border) border-y border-(--color-border)">
        {ENVIRONMENTS.map(environment => (
          <li key={environment.id} className="flex flex-col gap-2 py-3 @md:flex-row @md:items-center @md:justify-between">
            <div className="min-w-0">
              <div className="text-sm font-medium text-(--color-fg)">{environment.name}</div>
              <p className="text-xs text-(--color-fg-muted)">{environment.summary}</p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <Button size="sm" aria-label={`Guide for ${environment.name}`} onClick={() => openAgentEnvironments(environment.id)}>
                Guide
              </Button>
              <EnvironmentSwitch environment={environment} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

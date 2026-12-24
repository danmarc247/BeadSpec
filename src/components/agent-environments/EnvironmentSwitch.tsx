import { cn } from '../../lib/cn'
import type { Environment } from '../../lib/agentEnvironments/types'
import { Button } from '../ui/Button'
import { useEnvironmentSwitches } from './useEnvironments'

export function EnvironmentSwitch({ environment, label }: { environment: Environment; label?: string }) {
  const { on, setOn } = useEnvironmentSwitches()
  const isOn = on.includes(environment.id)
  return (
    <div className="flex items-center gap-2 text-xs text-(--color-fg)">
      {label && <span aria-hidden="true">{label}</span>}
      <Button
        variant="ghost"
        role="switch"
        aria-label={`Use ${environment.name} with BeadSpec+`}
        aria-checked={isOn}
        onClick={() => setOn(environment.id, !isOn)}
        className={cn(
          'h-6 w-10 rounded-full px-1 motion-reduce:transition-none',
          isOn
            ? 'justify-end border-transparent bg-(--color-accent) hover:bg-(--color-accent-hover)'
            : 'justify-start border-(--color-border-control) bg-(--color-surface-hi)',
        )}
      >
        <span className={cn('h-4 w-4 rounded-full', isOn ? 'bg-(--color-accent-fg)' : 'bg-(--color-border-control)')} />
      </Button>
    </div>
  )
}

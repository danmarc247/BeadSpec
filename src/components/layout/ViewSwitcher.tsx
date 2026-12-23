import { useEffect } from 'react'
import { useAppState } from '../../contexts/HashStateContext'
import { Tooltip } from '../ui/Tooltip'
import { Button } from '../ui/Button'
import { useViews } from './useViews'
import { viewSelectionState } from './viewSelection'

export function ViewSwitcher() {
  const { state, setState } = useAppState()
  const { views, activeView } = useViews()
  const requested = state.view ?? 'all'

  // Keep the address in step with what is on screen.
  useEffect(() => {
    if (requested !== activeView) setState({ view: activeView })
  }, [requested, activeView, setState])

  return (
    <nav aria-label="Main views" className="min-w-0 overflow-x-auto">
      <div className="flex w-max items-center gap-1 rounded-lg bg-(--color-surface)/70 p-0.5">
        {views.map(v => (
          <Tooltip key={v.id} label={v.label} description={v.description}>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => setState(viewSelectionState(v.id))}
              aria-current={activeView === v.id ? 'page' : undefined}
              className={[
                'h-auto whitespace-nowrap border-0 px-2.5 py-1',
                activeView === v.id
                  ? 'bg-(--color-surface-hi) text-(--color-fg)'
                  : 'text-(--color-fg-subtle) hover:text-(--color-fg-muted)',
              ].join(' ')}
            >
              {v.label}
            </Button>
          </Tooltip>
        ))}
      </div>
    </nav>
  )
}

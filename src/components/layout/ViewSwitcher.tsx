import { useEffect } from 'react'
import { useAppStateValue, useSetAppState } from '../../contexts/HashStateContext'
import { Tooltip } from '../ui/Tooltip'
import { useNeedsYou } from '../../hooks/useNeedsYou'
import { Button } from '../ui/Button'
import { useViews } from './useViews'
import { viewSelectionState } from './viewSelection'

export function ViewSwitcher() {
  const setState = useSetAppState()
  const { views, activeView } = useViews()
  const requested = useAppStateValue(state => state.view) ?? 'all'
  const { items } = useNeedsYou()
  const waiting = items.length

  // Keep the address in step with what is on screen.
  useEffect(() => {
    if (requested !== activeView) setState({ view: activeView })
  }, [requested, activeView, setState])

  return (
    <nav aria-label="Main views" className="min-w-0 overflow-x-auto overflow-y-hidden">
      <div className="flex w-max items-center gap-1 rounded-lg bg-(--color-surface)/70 p-0.5">
        {views.map(v => (
          <Tooltip key={v.id} label={v.label} description={v.description}>
            <Button
              variant="ghost"
              size="xs"
              aria-current={activeView === v.id ? 'page' : undefined}
              aria-label={v.id === 'needs-you' && waiting > 0 ? `${v.label}, ${waiting} ${waiting === 1 ? 'item' : 'items'}` : undefined}
              data-tour={v.id === 'needs-you' ? 'needs-you-nav' : 'view'}
              data-tour-item={v.id}
              onClick={() => setState(viewSelectionState(v.id))}
              className={[
                'h-auto whitespace-nowrap border-0 px-2.5 py-1',
                activeView === v.id
                  ? 'bg-(--color-surface-hi) text-(--color-fg)'
                  : 'text-(--color-fg-subtle) hover:text-(--color-fg-muted)',
              ].join(' ')}
            >
              {v.label}
              {v.id === 'needs-you' && waiting > 0 && (
                <span className="inline-flex items-center gap-1">
                  <span className="size-1.5 rounded-full bg-(--color-warning)" />
                  <span className="font-semibold tabular-nums text-(--color-fg)">{waiting}</span>
                </span>
              )}
            </Button>
          </Tooltip>
        ))}
      </div>
    </nav>
  )
}

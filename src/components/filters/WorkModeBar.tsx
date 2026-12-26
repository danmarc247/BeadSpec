import { useAppStateValue, useSetAppState } from '../../contexts/HashStateContext'
import { cn } from '../../lib/cn'
import type { TopLevelView } from '../../lib/tabs'
import { Button } from '../ui/Button'
import { Icon, type IconName } from '../ui/Icon'

export type WorkMode = 'all' | 'focus' | 'ready' | 'board'

const WORK_MODES: ReadonlyArray<{ id: WorkMode; label: string; icon: IconName }> = [
  { id: 'all', label: 'All', icon: 'ListTodo' },
  { id: 'focus', label: 'Focus', icon: 'User' },
  { id: 'ready', label: 'Ready', icon: 'CircleCheck' },
  { id: 'board', label: 'Board', icon: 'Columns3' },
]

export function isWorkMode(view: TopLevelView | undefined): view is WorkMode {
  return view === 'all' || view === 'focus' || view === 'ready' || view === 'board'
}

/**
 * Compact inline segmented switcher for the four overlapping work lenses
 * (`All`, `Focus`, `Ready`, `Board`). Lets users switch between list subsets
 * and Board in one click without leaving the work pane.
 */
export function WorkModeBar() {
  const active = useAppStateValue(state => state.view) ?? 'all'
  const setState = useSetAppState()

  if (!isWorkMode(active)) return null

  return (
    <div
      role="group"
      aria-label="Work mode"
      data-testid="work-mode-bar"
      className="flex flex-shrink-0 items-center gap-1 border-b border-(--color-border) bg-(--color-surface) px-3 py-1.5"
    >
      {WORK_MODES.map(mode => {
        const selected = active === mode.id
        return (
          <Button
            key={mode.id}
            variant="ghost"
            size="xs"
            aria-pressed={selected}
            onClick={() => setState({ view: mode.id })}
            className={cn(
              'gap-1.5 rounded-sm border px-2',
              selected
                ? 'border-(--color-accent-border) bg-(--color-accent-subtle) font-medium text-(--color-accent-text) hover:bg-(--color-accent-subtle)'
                : 'border-transparent text-(--color-fg-muted) hover:bg-(--color-surface-hi) hover:text-(--color-fg)',
            )}
          >
            <Icon name={mode.icon} size="sm" className="h-3 w-3 shrink-0" />
            <span>{mode.label}</span>
          </Button>
        )
      })}
    </div>
  )
}

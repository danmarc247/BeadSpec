import { useRef, useState } from 'react'
import { useAppStateValue, useSetAppState } from '../../contexts/HashStateContext'
import { useNeedsYou } from '../../hooks/useNeedsYou'
import { useActiveProject } from '../../hooks/useProject'
import { cn } from '../../lib/cn'
import { openHelp, useHelpStore } from '../../stores/help'
import { Button } from '../ui/Button'
import { Icon, type IconName } from '../ui/Icon'
import { Popover } from '../ui/Popover'
import { LiveModeToggle } from './LiveModeToggle'
import { RefreshButton } from './RefreshButton'
import { useViews } from './useViews'
import { viewSelectionState, type TopLevelView } from './viewSelection'

const PRIMARY_ORDER: TopLevelView[] = ['needs-you', 'all', 'board', 'progress', 'changes', 'gascity']

const VIEW_ICON: Record<TopLevelView, IconName> = {
  'needs-you': 'Bell',
  all: 'ListTodo',
  focus: 'User',
  ready: 'CircleCheck',
  board: 'Columns3',
  progress: 'Gauge',
  health: 'Activity',
  activity: 'Clock',
  processes: 'GitBranch',
  memory: 'Brain',
  changes: 'FileText',
  gascity: 'Bot',
  tracker: 'Link2',
  'past-sessions': 'TextSearch',
}

/**
 * Portrait-native bottom navigation bar for mobile web views (< 640px).
 * Replaces the horizontal desktop ViewSwitcher strip with 4 thumb-reachable primary tabs
 * plus a "More" sheet for the other views and the controls that the top bar has no room for.
 */
export function MobileNavBar() {
  const setState = useSetAppState()
  const { views, activeView } = useViews()
  const hasProject = useActiveProject() !== null
  const { items } = useNeedsYou()
  const waiting = items.length
  const [moreOpen, setMoreOpen] = useState(false)
  const moreButton = useRef<HTMLButtonElement>(null)
  const requested = useAppStateValue(state => state.view) ?? 'all'

  if (!hasProject && views.length === 0) return null

  const byId = new Map(views.map(v => [v.id, v]))
  const primary = PRIMARY_ORDER.flatMap(id => {
    const view = byId.get(id)
    return view ? [view] : []
  }).slice(0, 4)
  const primaryIds = new Set(primary.map(v => v.id))
  const overflow = views.filter(v => !primaryIds.has(v.id))
  const overflowActive = overflow.some(v => v.id === activeView || v.id === requested)

  const select = (id: TopLevelView) => {
    setMoreOpen(false)
    setState(viewSelectionState(id))
  }

  const openHelpFromHere = () => {
    // The help gives the focus back to where it was opened, and this menu is gone by then.
    moreButton.current?.focus()
    setMoreOpen(false)
    openHelp({ kind: 'home' })
  }

  return (
    <nav
      aria-label="Mobile views"
      data-mobile-nav
      className="flex shrink-0 items-stretch border-t border-(--color-border) bg-(--color-surface) px-1 pb-[env(safe-area-inset-bottom)]"
    >
      {primary.map(view => {
        const active = activeView === view.id
        const badge = view.id === 'needs-you' && waiting > 0 ? waiting : 0
        return (
          <Button
            key={view.id}
            variant="ghost"
            size="xs"
            aria-current={active ? 'page' : undefined}
            aria-label={badge > 0 ? `${view.label}, ${badge} ${badge === 1 ? 'item' : 'items'}` : view.label}
            onClick={() => select(view.id)}
            className={cn(
              'relative flex h-13 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-none border-0 px-1 py-1.5 text-2xs font-medium',
              active ? 'text-(--color-accent-text)' : 'text-(--color-fg-subtle)',
            )}
          >
            {/* The name comes first and a space separates it from the number, for speech input. */}
            <span className="order-last max-w-full truncate">{view.label}</span>
            {badge > 0 && ' '}
            <span className="relative">
              <Icon name={VIEW_ICON[view.id]} size="sm" />
              {badge > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-4 rounded-full bg-(--color-warning-fg) px-1 text-center text-2xs font-semibold leading-4 text-(--color-bg) tabular-nums">
                  {badge > 99 ? '99+' : badge}
                </span>
              )}
            </span>
          </Button>
        )
      })}

      <Popover.Root open={moreOpen} onOpenChange={setMoreOpen}>
        <Popover.Trigger asChild>
          <Button
            variant="ghost"
            size="xs"
            ref={moreButton}
            aria-label="More views"
            data-help-button
            aria-expanded={moreOpen}
            className={cn(
              'flex h-13 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-none border-0 px-1 py-1.5 text-2xs font-medium',
              overflowActive || moreOpen ? 'text-(--color-accent-text)' : 'text-(--color-fg-subtle)',
            )}
          >
            <Icon name="Ellipsis" size="sm" />
            <span>More</span>
          </Button>
        </Popover.Trigger>
        <Popover.Content
          side="top"
          align="end"
          sideOffset={8}
          aria-label="More views"
          // The help takes the focus itself.
          onCloseAutoFocus={event => { if (useHelpStore.getState().open) event.preventDefault() }}
          className="w-56 p-1.5"
        >
          <div className="flex flex-col gap-0.5">
            {overflow.map(view => {
              const active = activeView === view.id
              return (
                <Button
                  key={view.id}
                  variant="ghost"
                  size="sm"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => select(view.id)}
                  className={cn(
                    'h-auto w-full justify-start gap-2.5 px-2.5 py-2 text-left text-xs',
                    active ? 'bg-(--color-accent-subtle) text-(--color-accent-text)' : 'text-(--color-fg)',
                  )}
                >
                  <Icon name={VIEW_ICON[view.id]} size="sm" className="shrink-0" />
                  <span className="flex-1 truncate">{view.label}</span>
                </Button>
              )
            })}
            {overflow.length > 0 && <div className="my-1 border-t border-(--color-border)" />}
            <div className="flex items-center justify-between px-2.5 py-1">
              <LiveModeToggle />
              <RefreshButton />
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={openHelpFromHere}
              className="h-auto w-full justify-start gap-2.5 px-2.5 py-2 text-left text-xs text-(--color-fg-muted)"
            >
              <Icon name="CircleHelp" size="sm" className="shrink-0" />
              <span>Help</span>
            </Button>
          </div>
        </Popover.Content>
      </Popover.Root>
    </nav>
  )
}

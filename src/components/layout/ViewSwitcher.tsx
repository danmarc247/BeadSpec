import { useEffect, useMemo, useRef, type KeyboardEvent, type MouseEvent } from 'react'
import { useAppStateValue, useSetAppState } from '../../contexts/HashStateContext'
import { useSettings } from '../../contexts/SettingsContext'
import { isWorkMode } from '../filters/WorkModeBar'
import { useNeedsYou } from '../../hooks/useNeedsYou'
import { useActiveProject, useHasBeads } from '../../hooks/useProject'
import { cn } from '../../lib/cn'
import { tabKey } from '../../lib/tabs'
import { hasDocumentTab, useWorkspaceStore } from '../../stores/workspace'
import { openSettingsPage } from '../settings/SettingsDialog'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { Tooltip } from '../ui/Tooltip'
import { useTabMenu } from './useTabMenu'
import { useViews } from './useViews'
import { SIDEBAR_GROUPS, VIEW_ICON, viewSelectionState, type ViewItem } from '../../lib/viewSelection'

interface NeedsYouNavButtonProps {
  v: ViewItem
  active: boolean
  rail: boolean
  onSelect: () => void
  menuProps: { onContextMenu: (event: MouseEvent<HTMLElement>) => void }
}

/** Isolated so `useNeedsYou()` updates only re-render the Needs-you button, not all nav buttons. */
function NeedsYouNavButton({ v, active, rail, onSelect, menuProps }: NeedsYouNavButtonProps) {
  const { items } = useNeedsYou()
  const waiting = items.length

  return (
    <Tooltip label={v.label} description={v.description}>
      <Button
        variant="ghost"
        size="sm"
        aria-current={active ? 'page' : undefined}
        aria-label={waiting > 0 ? `${v.label}, ${waiting} ${waiting === 1 ? 'item' : 'items'}` : undefined}
        data-tour="needs-you-nav"
        data-tour-item={v.id}
        onClick={onSelect}
        {...menuProps}
        className={cn(
          'relative border-0 font-normal',
          rail
            ? 'mx-auto h-9 w-9 justify-center rounded-md px-0'
            : 'h-8 w-full justify-start gap-2 rounded-md px-2 text-left text-xs',
          active
            ? 'bg-(--color-accent-subtle) font-medium text-(--color-fg) hover:bg-(--color-accent-subtle)'
            : 'text-(--color-fg-muted) hover:bg-(--color-surface-hi) hover:text-(--color-fg)',
        )}
      >
        {active && (
          <span
            aria-hidden="true"
            className="absolute top-1 bottom-1 left-0 w-0.5 rounded-r-sm bg-(--color-accent)"
          />
        )}
        <Icon
          name={VIEW_ICON[v.id]}
          size="md"
          className={cn('shrink-0', active ? 'text-(--color-accent-text)' : 'text-(--color-fg-subtle)')}
        />
        {rail ? (
          <>
            <span className="sr-only">{v.label}</span>
            {waiting > 0 && (
              <span
                aria-hidden="true"
                className="absolute top-1 right-1 size-1.5 rounded-full bg-(--color-warning)"
              />
            )}
          </>
        ) : (
          <>
            <span className="min-w-0 flex-1 truncate">{v.label}</span>
            {/* The space separates name and number for speech input. It takes no room. */}
            {waiting > 0 && ' '}
            {waiting > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-(--color-warning)" />
                <span className="text-2xs font-semibold tabular-nums text-(--color-fg)">
                  {waiting > 999 ? '999+' : waiting}
                </span>
              </span>
            )}
          </>
        )}
      </Button>
    </Tooltip>
  )
}

export interface ViewSwitcherProps {
  /** Compact narrow icon rail mode. */
  collapsed?: boolean
  /** Toggles between full sidebar and narrow icon rail. */
  onToggleCollapse?: () => void
  /** Rendered inside a narrow-desktop slide-over drawer. */
  drawer?: boolean
  /** Closes the slide-over drawer after selecting a view or pressing Close. */
  onCloseDrawer?: () => void
}

export function ViewSwitcher({ collapsed = false, onToggleCollapse, drawer = false, onCloseDrawer }: ViewSwitcherProps = {}) {
  const setState = useSetAppState()
  const { settings } = useSettings()
  const { views, activeView } = useViews()
  const requested = useAppStateValue(state => state.view) ?? 'all'
  const hasProject = useActiveProject() !== null
  const { tabProps, menu } = useTabMenu()
  const navRef = useRef<HTMLElement>(null)
  useLeaveClosedDocuments()

  const rail = collapsed && !drawer

  // Keep the address in step with what is on screen. Until a project is open, the view is a guess, and in
  // the address it would count as the view that was asked for.
  useEffect(() => {
    if (hasProject && requested !== activeView) setState({ view: activeView })
  }, [hasProject, requested, activeView, setState])

  const grouped = useMemo(
    () => SIDEBAR_GROUPS
      .map(group => ({
        ...group,
        items: views.filter(v => v.sidebarGroup === group.id),
      }))
      .filter(group => group.items.length > 0),
    [views],
  )

  const selectView = (id: ViewItem['id']) => {
    setState(viewSelectionState(id))
    if (drawer) onCloseDrawer?.()
  }

  const onNavKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const buttons = [...(navRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
    if (buttons.length === 0) return
    const currentIndex = buttons.findIndex(btn => btn === document.activeElement)
    let nextIndex = currentIndex
    if (event.key === 'ArrowDown') nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % buttons.length
    else if (event.key === 'ArrowUp') nextIndex = currentIndex < 0 ? buttons.length - 1 : (currentIndex - 1 + buttons.length) % buttons.length
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = buttons.length - 1
    event.preventDefault()
    buttons[nextIndex]?.focus()
  }

  return (
    <aside
      data-sidebar={rail ? 'rail' : drawer ? 'drawer' : 'full'}
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-(--color-border) bg-(--color-surface)',
        rail ? 'w-14' : 'w-48',
      )}
    >
      {drawer && (
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-(--color-border) px-3">
          <span className="text-xs font-medium text-(--color-fg-muted)">Views</span>
          <IconButton size="sm" label="Close navigation" onClick={onCloseDrawer}>
            <Icon name="X" size="sm" />
          </IconButton>
        </div>
      )}

      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <nav
        ref={navRef}
        aria-label="Main views"
        onKeyDown={onNavKeyDown}
        className={cn('min-h-0 flex-1 overflow-y-auto py-2', rail ? 'px-1' : 'px-2')}
      >
        {grouped.map((group, groupIndex) => (
          <div key={group.id} className={groupIndex > 0 ? (rail ? 'mt-2 border-t border-(--color-border) pt-2' : 'mt-3') : ''}>
            {!rail && (
              <div className="px-2 pb-1 text-2xs font-medium text-(--color-fg-subtle)">
                {group.label}
              </div>
            )}
            <div className="flex flex-col gap-0.5">
              {group.items.map(v => {
                const active = activeView === v.id || (settings.unifiedWorkNav && v.id === 'all' && isWorkMode(activeView))
                if (v.id === 'needs-you') {
                  return (
                    <NeedsYouNavButton
                      key={v.id}
                      v={v}
                      active={active}
                      rail={rail}
                      onSelect={() => selectView(v.id)}
                      menuProps={tabProps(tabKey('view', v.id), v.label)}
                    />
                  )
                }
                return (
                  <Tooltip key={v.id} label={v.label} description={v.description}>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-current={active ? 'page' : undefined}
                      data-tour="view"
                      data-tour-item={v.id}
                      onClick={() => selectView(v.id)}
                      {...tabProps(tabKey('view', v.id), v.label)}
                      className={cn(
                        'relative border-0 font-normal',
                        rail
                          ? 'mx-auto h-9 w-9 justify-center rounded-md px-0'
                          : 'h-8 w-full justify-start gap-2 rounded-md px-2 text-left text-xs',
                        active
                          ? 'bg-(--color-accent-subtle) font-medium text-(--color-fg) hover:bg-(--color-accent-subtle)'
                          : 'text-(--color-fg-muted) hover:bg-(--color-surface-hi) hover:text-(--color-fg)',
                      )}
                    >
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute top-1 bottom-1 left-0 w-0.5 rounded-r-sm bg-(--color-accent)"
                        />
                      )}
                      <Icon
                        name={VIEW_ICON[v.id]}
                        size="md"
                        className={cn('shrink-0', active ? 'text-(--color-accent-text)' : 'text-(--color-fg-subtle)')}
                      />
                      <span className={rail ? 'sr-only' : 'min-w-0 flex-1 truncate'}>{v.label}</span>
                    </Button>
                  </Tooltip>
                )
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Footer actions sit outside <nav> so nav button queries only return view items. */}
      <div className={cn(
        'flex shrink-0 items-center border-t border-(--color-border) py-2',
        rail ? 'flex-col gap-1 px-1' : 'justify-between gap-1 px-2',
      )}>
        {rail ? (
          <IconButton size="sm" label="Choose tabs" onClick={() => openSettingsPage('view')}>
            <Icon name="SlidersHorizontal" size="sm" />
          </IconButton>
        ) : (
          <Button
            variant="ghost"
            size="xs"
            aria-label="Choose tabs"
            leadingIcon={<Icon name="SlidersHorizontal" size="sm" />}
            onClick={() => {
              if (drawer) onCloseDrawer?.()
              openSettingsPage('view')
            }}
            className="h-8 justify-start px-2 text-xs text-(--color-fg-subtle) hover:text-(--color-fg)"
          >
            Choose tabs
          </Button>
        )}
        {onToggleCollapse && !drawer && (
          <IconButton
            size="sm"
            label={rail ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={onToggleCollapse}
          >
            <Icon name={rail ? 'ArrowRightToLine' : 'ArrowLeftToLine'} size="sm" />
          </IconButton>
        )}
      </div>
      {menu}
    </aside>
  )
}

/** Without Beads, the work area holds nothing once the last plan document is closed. */
function useLeaveClosedDocuments() {
  const setState = useSetAppState()
  const isWorkArea = useAppStateValue(state => state.view) === 'all'
  const hasBeads = useHasBeads()
  const hasDocuments = useWorkspaceStore(hasDocumentTab)
  const had = useRef(hasDocuments)
  useEffect(() => {
    if (had.current && !hasDocuments && !hasBeads && isWorkArea) setState({ view: undefined })
    had.current = hasDocuments
  }, [hasDocuments, hasBeads, isWorkArea, setState])
}

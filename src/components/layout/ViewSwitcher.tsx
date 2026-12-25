import { Fragment, useEffect, useRef, type MouseEvent } from 'react'
import { useAppStateValue, useSetAppState } from '../../contexts/HashStateContext'
import { useNeedsYou } from '../../hooks/useNeedsYou'
import { useActiveProject, useHasBeads } from '../../hooks/useProject'
import { tabKey } from '../../lib/tabs'
import { hasDocumentTab, useWorkspaceStore } from '../../stores/workspace'
import { openSettingsPage } from '../settings/SettingsDialog'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { Tooltip } from '../ui/Tooltip'
import { useTabMenu } from './useTabMenu'
import { useViews } from './useViews'
import { viewSelectionState, type ViewItem } from './viewSelection'

interface NeedsYouNavButtonProps {
  v: ViewItem
  active: boolean
  onSelect: () => void
  menuProps: { onContextMenu: (event: MouseEvent<HTMLElement>) => void }
}

/** Isolated so `useNeedsYou()` updates only re-render the Needs-you button, not all 12 nav buttons. */
function NeedsYouNavButton({ v, active, onSelect, menuProps }: NeedsYouNavButtonProps) {
  const { items } = useNeedsYou()
  const waiting = items.length

  return (
    <Tooltip label={v.label} description={v.description}>
      <Button
        variant="ghost"
        size="xs"
        aria-current={active ? 'page' : undefined}
        aria-label={waiting > 0 ? `${v.label}, ${waiting} ${waiting === 1 ? 'item' : 'items'}` : undefined}
        data-tour="needs-you-nav"
        data-tour-item={v.id}
        onClick={onSelect}
        {...menuProps}
        className={[
          'h-auto whitespace-nowrap border-0 px-2.5 py-1',
          active
            ? 'bg-(--color-surface-hi) text-(--color-fg)'
            : 'text-(--color-fg-subtle) hover:text-(--color-fg-muted)',
        ].join(' ')}
      >
        {v.label}
        {/* The space separates name and number for speech input. It takes no room. */}
        {waiting > 0 && ' '}
        {waiting > 0 && (
          <span className="inline-flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-(--color-warning)" />
            <span className="font-semibold tabular-nums text-(--color-fg)">{waiting}</span>
          </span>
        )}
      </Button>
    </Tooltip>
  )
}

export function ViewSwitcher() {
  const setState = useSetAppState()
  const { views, activeView } = useViews()
  const requested = useAppStateValue(state => state.view) ?? 'all'
  const hasProject = useActiveProject() !== null
  const { tabProps, menu } = useTabMenu()
  useLeaveClosedDocuments()

  // Keep the address in step with what is on screen. Until a project is open, the view is a guess, and in
  // the address it would count as the view that was asked for.
  useEffect(() => {
    if (hasProject && requested !== activeView) setState({ view: activeView })
  }, [hasProject, requested, activeView, setState])

  return (
    <div className="flex min-w-0 items-center gap-1">
      <nav aria-label="Main views" className="min-w-0 overflow-x-auto overflow-y-hidden">
        <div className="flex w-max items-center gap-1 rounded-lg bg-(--color-surface)/70 p-0.5">
          {views.map((v, i) => (
            <Fragment key={v.id}>
              {i > 0 && views[i - 1].group !== v.group && (
                <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-(--color-border-strong)" />
              )}
              {v.id === 'needs-you' ? (
                <NeedsYouNavButton
                  v={v}
                  active={activeView === v.id}
                  onSelect={() => setState(viewSelectionState(v.id))}
                  menuProps={tabProps(tabKey('view', v.id), v.label)}
                />
              ) : (
                <Tooltip label={v.label} description={v.description}>
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-current={activeView === v.id ? 'page' : undefined}
                    data-tour="view"
                    data-tour-item={v.id}
                    onClick={() => setState(viewSelectionState(v.id))}
                    {...tabProps(tabKey('view', v.id), v.label)}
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
              )}
            </Fragment>
          ))}
        </div>
      </nav>
      <IconButton size="sm" label="Choose tabs" onClick={() => openSettingsPage('view')}><Icon name="SlidersHorizontal" size="sm" /></IconButton>
      {menu}
    </div>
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

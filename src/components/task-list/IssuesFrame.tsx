import { useEffect, type ReactNode } from 'react'
import { useSetAppState } from '../../contexts/HashStateContext'
import { useSettings } from '../../contexts/SettingsContext'
import { useActiveProject, useProjectStore } from '../../hooks/useProject'
import { useIsIssueViewOnly } from '../../hooks/useProjectPermission'
import type { useTaskView } from '../../hooks/useTasks'
import { useUnseenIssues } from '../../hooks/useUnseen'
import { hasActiveFilters } from '../../lib/filterParser'
import { viewOnlyExplanation } from '../../lib/projectGovernance'
import { formatCombo, isMac } from '../../lib/shortcuts'
import type { ListState } from '../../lib/taskView'
import { useChangedOnly } from '../../stores/changedOnly'
import { openNewIssue } from '../../stores/newIssue'
import { areTabsAlone, useWorkspaceStore } from '../../stores/workspace'
import { FilterBar } from '../filters/FilterBar'
import { WorkModeBar } from '../filters/WorkModeBar'
import { openSettingsPage } from '../settings/SettingsDialog'
import { useShortcut } from '../shortcuts/useShortcut'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { TaskListSkeleton } from '../ui/Skeleton'

type View = ReturnType<typeof useTaskView>

interface IssuesFrameProps {
  view: View
  label: string
  layout?: 'list' | 'board'
  /** What is shown while there are issues. */
  children: ReactNode
}

/** The filters above the issues, and what stands in their place while there are none. */
export function IssuesFrame({ view, label, layout = 'list', children }: IssuesFrameProps) {
  useKeepChanged(view.changedOnly)
  const showFilters = !['no-project', 'loading', 'error'].includes(view.listState)

  useShortcut('focusSearch', () => {
    const focus = () => document.getElementById('filter-search')?.focus()
    const workspace = useWorkspaceStore.getState()
    if (!areTabsAlone(workspace)) return focus()
    workspace.showList()
    requestAnimationFrame(focus)
  }, showFilters)

  return (
    <section aria-label={label} className="h-full flex flex-col overflow-hidden">
      {showFilters && <WorkModeBar />}
      {showFilters && <FilterBar view={view} layout={layout} />}
      {showFilters && view.error !== null && (
        <div role="alert" className="flex flex-shrink-0 items-center gap-2 border-b border-(--color-border) px-3 py-2 text-xs text-(--color-fg-muted)">
          <Icon name="CircleAlert" size="sm" className="flex-shrink-0 text-(--color-danger)" />
          <span className="min-w-0 flex-1 truncate" title={String(view.error)}>
            Could not refresh. This is the last loaded list.
          </span>
          <Button variant="link" size="xs" onClick={view.retry} className="h-auto p-0">Try again</Button>
        </div>
      )}
      {view.listState === 'list'
        ? children
        : <div className="flex-1 overflow-y-auto"><ListPlaceholder state={view.listState} view={view} /></div>}
    </section>
  )
}

/** While the list is limited to changed issues, new changes join it and seen ones stay. */
function useKeepChanged(changedOnly: boolean) {
  const project = useActiveProject()
  const { byId, isKnown } = useUnseenIssues()
  useEffect(() => {
    const { keep, reset } = useChangedOnly.getState()
    if (!changedOnly) reset()
    else if (project && isKnown) keep(project, byId.keys())
  }, [changedOnly, project, byId, isKnown])
}

function ListPlaceholder({ state, view }: { state: Exclude<ListState, 'list'>; view: View }) {
  const setState = useSetAppState()
  const { settings } = useSettings()
  const setSwitcherOpen = useProjectStore(s => s.setSwitcherOpen)
  const project = useActiveProject()
  const isViewOnly = useIsIssueViewOnly(project)

  switch (state) {
    case 'loading':
      return <div role="status" aria-label="Loading issues"><TaskListSkeleton /></div>
    case 'no-project':
      return (
        <EmptyState
          icon={<Icon name="FolderOpen" size="sm" />}
          title="No project open"
          description="Open a folder that uses Beads to see its issues."
          action={<Button variant="secondary" size="sm" onClick={() => setSwitcherOpen(true)}>Choose a project</Button>}
        />
      )
    case 'error':
      return (
        <ErrorState
          title="Could not load issues"
          description={String(view.error)}
          retry={view.retry}
          action={<Button variant="ghost" size="sm" onClick={() => setState({ view: 'health', healthTab: 'checks' })}>Open Health</Button>}
        />
      )
    case 'empty-project':
      return (
        <EmptyState
          icon={<Icon name="Inbox" size="sm" />}
          title="No issues yet"
          description={isViewOnly
            ? viewOnlyExplanation()
            : `Add the first one here, or from anywhere with ${formatCombo(settings.quickCaptureShortcut, isMac())}.`}
          action={(
            <Button
              variant="primary"
              size="sm"
              disabled={isViewOnly}
              title={isViewOnly ? viewOnlyExplanation() : undefined}
              onClick={() => openNewIssue(project)}
            >
              New issue
            </Button>
          )}
        />
      )
    case 'all-finished':
      return (
        <EmptyState
          icon={<Icon name="CircleCheck" size="sm" />}
          title="Everything is finished"
          description={view.mode === 'focus' ? 'Every issue assigned to you is closed.' : 'Every issue in this project is closed.'}
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setState({ ...(view.mode === 'ready' && { view: 'all' as const }), filters: { status: ['closed'] } })}
            >
              Show closed issues
            </Button>
          }
        />
      )
    case 'nothing-ready':
      return (
        <EmptyState
          icon={<Icon name="CircleCheck" size="sm" />}
          title="Nothing is ready to start"
          description="Every open issue is blocked, deferred or already in progress."
          action={<Button variant="secondary" size="sm" onClick={() => setState({ view: 'all' })}>Show all issues</Button>}
        />
      )
    case 'nothing-assigned':
      return (
        <EmptyState
          icon={<Icon name="User" size="sm" />}
          title={settings.actor.trim() ? `Nothing is assigned to ${settings.actor}` : 'Your name is not set'}
          description="Focus lists the issues assigned to the name in Settings."
          action={<Button variant="secondary" size="sm" onClick={() => openSettingsPage('view', 'Your name')}>Set your name</Button>}
        />
      )
    case 'nothing-changed':
      return (
        <EmptyState
          icon={<Icon name="CircleCheck" size="sm" />}
          title="Nothing changed"
          description="No issue of this list changed since you last looked at it."
          action={<Button variant="secondary" size="sm" onClick={() => setState({ changedOnly: undefined })}>Show all issues</Button>}
        />
      )
    case 'no-match':
      return (
        <EmptyState
          icon={<Icon name="Search" size="sm" />}
          title="No matching issues"
          description={view.hiddenByScope > 0
            ? `Workspace scope hides ${view.hiddenByScope} that would match.`
            : 'Nothing here fits the current filters.'}
          action={view.hiddenByScope > 0
            ? <Button variant="secondary" size="sm" onClick={() => setState({ workspaceScope: 'off' })}>Show all</Button>
            : hasActiveFilters(view.filters) && (
              <Button variant="secondary" size="sm" onClick={() => setState({ filters: {} })}>Clear filters</Button>
            )}
        />
      )
  }
}

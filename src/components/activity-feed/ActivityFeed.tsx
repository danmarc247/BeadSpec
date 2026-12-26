import { useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useActiveProject } from '../../hooks/useProject'
import { useViewFilters } from '../../hooks/useViewFilters'
import { useGitViews } from '../../stores/moduleSettings'
import type { ActivityEvent } from '../../bindings'
import { useActivityStream } from './useActivityStream'
import { useAutoFollow } from './useAutoFollow'
import { ACTIVITY_LIMIT } from '../../lib/activityCache'
import { activityFilters, activityFiltersWithoutGit } from './activityFilters'
import { ActivityRow } from './ActivityRow'
import { countText } from '../filters/countText'
import { NoMatches } from '../filters/NoMatches'
import { ViewFilterBar } from '../filters/ViewFilterBar'
import { PanelHeader } from '../shared/PanelHeader'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { TaskRowSkeleton } from '../ui/Skeleton'

const NO_EVENTS: ActivityEvent[] = []

export function ActivityFeed() {
  const project = useActiveProject()
  const [autoFollow, setAutoFollow] = useState(true)
  const scrollRef = useRef<HTMLDivElement>(null)
  const query = useActivityStream(project)

  const gitViews = useGitViews()
  const events = useMemo(() => {
    const all = query.data ?? NO_EVENTS
    return gitViews ? all : all.filter(event => event.source !== 'gitnexus')
  }, [query.data, gitViews])
  const view = useViewFilters('activity', gitViews ? activityFilters : activityFiltersWithoutGit, events)
  const filtered = view.rows
  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 58,
    overscan: 8,
    // By event, so that filtering does not mix up the measured heights.
    getItemKey: index => filtered[index].id,
  })
  const { onScroll, scrollToBottom } = useAutoFollow(scrollRef, autoFollow, filtered.length, () => setAutoFollow(false))
  // The first match is what someone looks for after changing the filters.
  useEffect(() => { scrollToBottom() }, [view.state, scrollToBottom])

  if (!project) return (
    <div className="h-full flex flex-col overflow-hidden">
      <PanelHeader title="Activity Feed" description="Recent workflow events" help="beadspec.activity" />
      <EmptyState
        icon={<Icon name="FolderOpen" size="lg" />}
        title="No project connected"
        description="Connect a project to see workflow activity."
      />
    </div>
  )

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PanelHeader title="Activity Feed" description="Recent workflow events" help="beadspec.activity" />
      <ViewFilterBar view={view} />
      <p className="border-b border-(--color-border) bg-(--color-surface)/40 px-5 py-1.5 text-xs text-(--color-fg-subtle)">
        {(query.data?.length ?? 0) >= ACTIVITY_LIMIT && `Only the newest ${countText(ACTIVITY_LIMIT, activityFilters.noun)} are listed. `}
        Recent activity may exclude events from before live updates were enabled or outside retained history.
      </p>
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="relative flex-1 overflow-auto px-5 py-4"
      >
        {query.error ? (
          <ErrorState
            title="Could not load activity"
            description={query.error instanceof Error ? query.error.message : 'The activity feed could not be loaded.'}
            retry={() => query.refetch()}
          />
        ) : query.isLoading ? (
          <div className="overflow-hidden rounded border border-(--color-border)/60">
            <TaskRowSkeleton />
            <TaskRowSkeleton />
            <TaskRowSkeleton />
          </div>
        ) : view.total === 0 ? (
          <EmptyState
            icon={<Icon name="Activity" size="lg" />}
            title="No activity yet"
            description="Events appear here as your team works."
          />
        ) : filtered.length === 0 ? (
          <NoMatches view={view} />
        ) : (
          <div className="mx-auto max-w-5xl" style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map(item => (
              <div
                key={filtered[item.index].id}
                ref={virtualizer.measureElement}
                data-index={item.index}
                className="absolute left-0 right-0 pb-2"
                style={{ transform: `translateY(${item.start}px)` }}
              >
                <ActivityRow event={filtered[item.index]} />
              </div>
            ))}
          </div>
        )}
        {!autoFollow && (
          <Button
            variant="primary"
            size="xs"
            onClick={() => { setAutoFollow(true); scrollToBottom() }}
            className="absolute right-4 bottom-4 shadow-lg"
          >
            Jump to latest
          </Button>
        )}
      </div>
    </div>
  )
}

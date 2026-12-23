import { useMemo } from 'react'
import { useAppState } from '../../contexts/HashStateContext'
import { useTaskView } from '../../hooks/useTasks'
import { countsExcludingDim } from '../../lib/filterParser'
import { STATUS_PALETTE } from '../../lib/palettes'
import { statusLabel, statusesInUse } from '../../lib/status'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'
import { Tooltip } from '../ui/Tooltip'
import { StatusDot } from '../ui/StatusDot'

export function KpiBar() {
  const { projectTasks, candidates, filters, listState } = useTaskView()
  const { state, setState } = useAppState()

  const statuses = useMemo(() => statusesInUse(projectTasks.map(t => t.status)), [projectTasks])
  // What the list would show with only that status picked.
  const statusCounts = useMemo(() => countsExcludingDim(candidates, filters, 'status'), [candidates, filters])
  const pausedCount = useMemo(
    () => countsExcludingDim(candidates, filters, 'openspec').paused ?? 0,
    [candidates, filters],
  )

  if (listState === 'no-project' || listState === 'error') return null
  if (listState === 'loading') return <Skeleton className="mx-1 h-4 w-40" />

  const total = projectTasks.length
  const activeStatuses = Array.isArray(filters.status) ? filters.status : []
  const activeOpenSpec = Array.isArray(filters.openspec) ? filters.openspec : []
  const pausedActive = activeOpenSpec.includes('paused')

  const toggle = (dimension: string, current: string[], value: string) => {
    const next = current.includes(value) ? current.filter(v => v !== value) : [...current, value]
    const updated = { ...state.filters }
    if (next.length) updated[dimension] = next
    else delete updated[dimension]
    setState({ filters: updated })
  }

  return (
    <div data-tour="issue-counts" className="flex items-center gap-2 px-1">
      {/* Project total — click to reset all filters */}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setState({ filters: {} })}
        className="h-auto border-0 px-1 py-0.5 text-sm font-semibold tabular-nums text-(--color-fg) hover:text-(--color-fg-muted) flex-shrink-0"
        aria-label={`${total} issues in this project. Clear all filters`}
      >
        {total} <span className="text-xs font-normal text-(--color-fg-subtle)">{total === 1 ? 'issue' : 'issues'}</span>
      </Button>

      {/* Proportional segmented bar */}
      <div className="flex flex-1 h-1.5 rounded-full overflow-hidden bg-(--color-surface-hi)/60 min-w-8">
        {statuses.map(key => {
          const count = statusCounts[key] ?? 0
          if (count === 0) return null
          const isActive = activeStatuses.includes(key)
          const palette = STATUS_PALETTE[key] ?? STATUS_PALETTE.open
          return (
            <Tooltip key={key} label={`${count} ${statusLabel(key)}`}>
              <Button
                variant="ghost"
                aria-label={`Filter by ${statusLabel(key)}: ${count}`}
                style={{ flexBasis: `${(count / total) * 100}%` }}
                onClick={() => toggle('status', activeStatuses, key)}
                className={[
                  'h-full rounded-none border-0 p-0 transition-all duration-150 hover:brightness-125 motion-reduce:transition-none flex-shrink-0',
                  palette.dot,
                  isActive ? 'ring-1 ring-inset ring-(--color-fg)' : '',
                ].join(' ')}
              />
            </Tooltip>
          )
        })}
      </div>

      {/* Per-status counts — compact labels */}
      <div className="flex items-center gap-0.5">
        {statuses.map(key => {
          const count = statusCounts[key] ?? 0
          const isActive = activeStatuses.includes(key)
          if (count === 0 && !isActive) return null
          return (
            <Tooltip key={key} label={statusLabel(key)}>
              <Button
                variant="ghost"
                size="xs"
                aria-label={`${statusLabel(key)}: ${count}`}
                aria-pressed={isActive}
                onClick={() => toggle('status', activeStatuses, key)}
                className={[
                  'h-auto gap-1 border-0 px-2 py-1 text-xs tabular-nums transition-colors',
                  count === 0 ? 'opacity-40' : '',
                  isActive
                    ? 'bg-(--color-surface-hi)/80 text-(--color-fg)'
                    : 'text-(--color-fg-subtle) hover:text-(--color-fg-muted) hover:bg-(--color-surface-hi)/40',
                ].join(' ')}
              >
                <StatusDot status={key} size="sm" glow={false} />
                <span className="font-semibold">{count}</span>
              </Button>
            </Tooltip>
          )
        })}
      </div>

      {/* Paused pill — only when paused issues exist */}
      {(pausedCount > 0 || pausedActive) && (
        <Button
          variant="ghost"
          size="xs"
          aria-label={`Paused: ${pausedCount}`}
          aria-pressed={pausedActive}
          onClick={() => toggle('openspec', activeOpenSpec, 'paused')}
          className={[
            'h-auto gap-1.5 border-0 px-2 py-1 text-xs transition-colors',
            pausedActive
              ? 'bg-(--color-surface-active) text-(--color-fg)'
              : 'text-(--color-fg-muted) hover:bg-(--color-surface-hi)',
          ].join(' ')}
        >
          <Icon name="Pause" size="sm" className="w-3 h-3" />
          <span className="font-semibold tabular-nums">{pausedCount}</span>
        </Button>
      )}
    </div>
  )
}

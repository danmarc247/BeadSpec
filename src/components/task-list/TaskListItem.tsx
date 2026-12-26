import { memo } from 'react'
import type { Task } from '../../bindings'
import type { WorkerProvenance } from '../../lib/worker-findings'
import { parsePausedNote } from '../../lib/parsePausedNote'
import { LABEL_CHIP_CLASS, resolveStatus } from '../../lib/palettes'
import { formatWorkCostDetail, formatWorkCostShort, type WorkCost } from '../../lib/workCosts'
import { isGitContextLabel, useModuleSettingsStore } from '../../stores/moduleSettings'
import { issueNewsParts, issueNewsSentence, type IssueNews } from '../../lib/unseen'
import { NewsMark } from '../unseen/News'
import { DueNote } from '../shared/DueNote'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { PriorityChip } from '../ui/PriorityChip'

const COMPACT_PREFIXES = new Set(['branch', 'repo', 'worktree', 'worker'])

export function formatLabel(label: string): string {
  const idx = label.indexOf(':')
  if (idx > 0) {
    const prefix = label.slice(0, idx)
    if (COMPACT_PREFIXES.has(prefix)) return label.slice(idx + 1)
  }
  return label
}

export function labelChipClass(_label: string): string {
  return LABEL_CHIP_CLASS
}

interface TaskListItemProps {
  task: Pick<Task, 'id' | 'title' | 'status' | 'priority' | 'labels'> & {
    due_at?: string | null
    notes?: string | null
    description?: string | null
    is_system?: boolean
    task_type?: string
  }
  provenance?: WorkerProvenance | null
  /** Recorded cost and token usage for this issue, when available. */
  cost?: WorkCost
  /** What changed since the user last looked at it. */
  news?: IssueNews
  isActive?: boolean
  isFocused?: boolean
  isSelected?: boolean
  onClick?: (e: React.MouseEvent) => void
  onDoubleClick?: () => void
  onFocus?: () => void
}

export const TaskListItem = memo(function TaskListItem({ task, provenance, cost, news, isActive, isFocused, isSelected, onClick, onDoubleClick, onFocus }: TaskListItemProps) {
  const enableGitCodeViews = useModuleSettingsStore(s => s.enableGitCodeViews)
  // The worker that filed the issue has a chip of its own.
  const filteredLabels = task.labels.filter(l =>
    (enableGitCodeViews || !isGitContextLabel(l)) && l !== `worker:${provenance?.worker}`)
  const visibleLabels = filteredLabels.slice(0, 2)
  const systemType = task.is_system && task.task_type ? task.task_type : null
  const isPaused = task.labels.includes('openspec:paused')
  const pauseReason = parsePausedNote(task.notes ?? task.description ?? null) ?? undefined
  const statusSpec = resolveStatus(isPaused ? 'paused' : task.status)
  const isClosed = task.status === 'closed' || task.status === 'done'

  const newsMark = news && <NewsMark parts={issueNewsParts(news)} sentence={issueNewsSentence(news, task.status)} className="mx-1 max-w-32 flex-shrink-0" />

  return (
    <Button
      variant="ghost"
      size="md"
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onFocus={onFocus}
      data-issue-row={task.id}
      data-tour="issue-row"
      data-tour-item={task.id}
      aria-current={isActive || undefined}
      className={[
        'relative flex w-full h-full justify-start rounded-none border-0 border-b border-(--color-border) pl-8 pr-3 text-left font-normal transition-colors overflow-hidden',
        isActive
          ? 'bg-(--color-accent-subtle) text-(--color-fg) hover:bg-(--color-accent-subtle)'
          : isSelected
            ? 'bg-(--color-surface-active)'
            : isFocused
              ? 'bg-(--color-surface-hi)'
              : 'hover:bg-(--color-surface-hi)',
      ].join(' ')}
    >
      {/* Active indicator — 2px left edge only when this row is the active item */}
      {isActive && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-0 h-full w-0.5 shrink-0 bg-(--color-accent)"
        />
      )}

      {/* Main content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-(--space-inline)">
          <span
            role="img"
            aria-label={statusSpec.label}
            title={pauseReason ?? statusSpec.label}
            className="inline-flex shrink-0 items-center"
          >
            <Icon name={statusSpec.glyph} size="sm" className={statusSpec.classes.glyph} />
          </span>
          <span
            className={[
              'text-xs truncate flex-1',
              isActive
                ? 'font-medium text-(--color-fg)'
                : isClosed
                  ? 'text-(--color-fg-muted)'
                  : 'text-(--color-fg)',
            ].join(' ')}
          >
            {task.title}
          </span>
        </div>
        {/* One line high: what does not fit wraps out of sight as a whole, instead of being cut off. */}
        <div data-row-facts className="mt-1 flex h-4.5 flex-wrap content-start items-center gap-x-1 gap-y-2 overflow-hidden pl-(--space-page-x)">
          <span className="flex-shrink-0 text-2xs font-mono text-(--color-fg-subtle)">{task.id}</span>
          {systemType && (
            <span
              data-system-type={systemType}
              title={`System record: ${systemType}`}
              className="flex-shrink-0 rounded-sm border border-(--color-border) bg-(--color-surface-hi) px-1 py-0 font-mono text-2xs leading-4 text-(--color-fg-muted)"
            >
              {systemType}
            </span>
          )}
          {newsMark}
          <DueNote status={task.status} dueAt={task.due_at} className="text-2xs" />
          {cost && (
            <span
              title={formatWorkCostDetail(cost)}
              className="flex-shrink-0 rounded-sm border border-(--color-border) bg-(--color-surface-hi) px-1 py-0 font-mono text-2xs leading-4 text-(--color-fg-muted) tabular-nums"
            >
              {formatWorkCostShort(cost)}
            </span>
          )}
          {provenance && (
            <span
              className={`text-2xs px-1 py-0 rounded-sm font-mono leading-4 max-w-24 truncate ${labelChipClass(`worker:${provenance.worker}`)}`}
              title={provenance.firstLine}
              aria-label={`Filed by ruflo-${provenance.worker}`}
            >
              {formatLabel(`worker:${provenance.worker}`)}
            </span>
          )}
          {visibleLabels.map(l => (
            <span
              key={l}
              className={`text-2xs px-1 py-0 rounded-sm font-mono leading-4 max-w-24 truncate ${labelChipClass(l)}`}
              title={l}
            >
              {formatLabel(l)}
            </span>
          ))}
          {filteredLabels.length > visibleLabels.length && (
            <span className="text-2xs text-(--color-fg-subtle)">+{filteredLabels.length - visibleLabels.length}</span>
          )}
        </div>
      </div>

      {/* Priority chip */}
      <span className="shrink-0 ml-2">
        <PriorityChip value={task.priority} size="sm" />
      </span>
    </Button>
  )
})

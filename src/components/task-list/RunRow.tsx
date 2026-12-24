import type { Task } from '../../bindings'
import { cn } from '../../lib/cn'
import { runSummary, type WorkflowRun } from '../../lib/workflowRuns'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { NewsMark } from '../unseen/News'
import { SelectBox } from './SelectBox'

interface RunRowProps {
  run: WorkflowRun
  /** The issues of the run that this list has. The filters can leave some out. */
  issues: Task[]
  isOpen: boolean
  height: number
  isFocused: boolean
  /** The open issue is the run, or one of the issues folded here. */
  hasActive: boolean
  /** How many of `issues` are ticked. */
  selected: number
  /** How many of `issues` changed since the user last looked, while they are folded. */
  changed: number
  onClick: (event: React.MouseEvent) => void
  onFocus: () => void
  onToggleSelected: () => void
  /** Show the issue that the run started with. */
  onOpen: () => void
  onContextMenu: (event: React.MouseEvent) => void
}

/** One workflow run in the issue list. Its steps are under it when it is open. */
export function RunRow({ run, issues, isOpen, height, isFocused, hasActive, selected, changed, onClick, onFocus, onToggleSelected, onOpen, onContextMenu }: RunRowProps) {
  const isTicked = selected === issues.length
  return (
    <div className="relative border-b border-(--color-border)/40" onContextMenu={onContextMenu}>
      <div style={{ height }}>
        <Button
          variant="ghost"
          size="md"
          aria-expanded={isOpen}
          aria-current={hasActive || undefined}
          data-run-row={run.id}
          data-tour="workflow-run"
          onClick={onClick}
          onFocus={onFocus}
          className={cn(
            'relative flex h-full w-full justify-start gap-2 overflow-hidden rounded-none border-0 pl-8 pr-10 text-left font-normal transition-colors hover:bg-(--color-surface-hi)',
            isTicked ? 'bg-(--color-surface-active)' : isFocused && 'bg-(--color-surface-hi)',
            hasActive && 'bg-(--color-accent-subtle) hover:bg-(--color-accent-subtle)',
          )}
        >
          {hasActive && <span aria-hidden className="absolute left-0 top-0 h-full w-0.5 bg-(--color-accent)" />}
          <Icon
            name="ChevronDown"
            size="sm"
            className={cn('h-3 w-3 shrink-0 text-(--color-fg-subtle) transition-transform motion-reduce:transition-none', !isOpen && '-rotate-90')}
          />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="min-w-0 flex-1 truncate text-xs text-(--color-fg)">{run.title}</span>
              {changed > 0 && (
                <NewsMark
                  parts={[`${changed.toLocaleString()} changed`]}
                  sentence={`${changed.toLocaleString()} ${changed === 1 ? 'issue' : 'issues'} of this run changed since you last looked.`}
                  className="flex-shrink-0"
                />
              )}
              <span className="shrink-0 rounded-sm border border-(--color-border) px-1.5 text-2xs leading-4 text-(--color-fg-muted)">
                Workflow, {issues.length.toLocaleString()} {issues.length === 1 ? 'issue' : 'issues'}
              </span>
            </span>
            <span className="mt-1 flex items-center gap-2">
              <span aria-hidden className="h-1 w-12 shrink-0 overflow-hidden rounded-full bg-(--color-border-strong)">
                <span
                  className={cn('block h-full', run.done === run.total ? 'bg-(--color-success)' : 'bg-(--color-accent)')}
                  style={{ width: `${(run.done / run.total) * 100}%` }}
                />
              </span>
              <span className="min-w-0 truncate text-2xs text-(--color-fg-subtle)" title={runSummary(run)}>{runSummary(run)}</span>
            </span>
          </span>
        </Button>
        <SelectBox label={`Select the ${issues.length} listed issues of ${run.title}`} checked={isTicked} isMixed={selected > 0 && !isTicked} onToggle={onToggleSelected} />
        <IconButton
          label={`Open ${run.id}`}
          size="sm"
          tabIndex={-1}
          onClick={onOpen}
          className="absolute right-2 top-1/2 -translate-y-1/2"
        >
          <Icon name="ArrowRight" size="sm" />
        </IconButton>
      </div>
    </div>
  )
}

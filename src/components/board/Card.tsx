import { memo, type ReactNode } from 'react'
import { useDraggable } from '../../lib/dnd'
import type { Task } from '../../bindings'
import type { BoardBy, BoardCard } from '../../lib/board'
import { cn } from '../../lib/cn'
import { countIssues } from '../../lib/issueChanges'
import { issueNewsParts, issueNewsSentence, runNewsSentence, type IssueNews } from '../../lib/unseen'
import { formatCostShort, formatWorkCostDetail, type WorkCost } from '../../lib/workCosts'
import { runSummary, type WorkflowRun } from '../../lib/workflowRuns'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { PriorityChip } from '../ui/PriorityChip'
import { StatusPill } from '../ui/StatusPill'
import { NewsMark } from '../unseen/News'

export interface CardPlace { column: string; row: number }

export interface CardActions {
  click: (card: BoardCard, place: CardPlace, event: React.MouseEvent) => void
  open: (id: string, pin: boolean) => void
  highlight: (card: BoardCard, place: CardPlace) => void
  openMenu: (card: BoardCard, point: { x: number; y: number }) => void
  toggleSelected: (card: BoardCard) => void
}

/** The list of cards is new after every change of the board. A card is the same while its issues are. */
function isSameCard<Props extends SharedProps>({ card: before, ...a }: Props, { card: after, ...b }: Props): boolean {
  const names = Object.keys(b) as Array<keyof typeof b>
  return before.key === after.key && before.isOpen === after.isOpen && before.isStep === after.isStep
    && before.tasks.length === after.tasks.length && before.tasks.every((task, index) => task === after.tasks[index])
    && names.every(name => Object.is(a[name], b[name]))
}

interface CardFaceProps {
  task: Task
  by: BoardBy
  news?: IssueNews
  cost?: WorkCost
}

/** What a card says. The value that its column stands for is left out. */
export function CardFace({ task, by, news, cost }: CardFaceProps) {
  const isPaused = task.labels.includes('openspec:paused')
  const showsAssignee = by !== 'assignee' && Boolean(task.assignee)
  const showsStatus = by !== 'status' || isPaused
  return (
    <span className="flex h-full w-full min-w-0 flex-col justify-between gap-1">
      <span className="line-clamp-2 pr-6 text-xs leading-4 whitespace-normal text-(--color-fg)" title={task.title}>{task.title}</span>
      <span className="flex min-w-0 items-center gap-1.5 text-2xs text-(--color-fg-subtle)">
        <span className="flex-shrink-0 font-mono">{task.id}</span>
        {cost && (
          <span
            title={formatWorkCostDetail(cost)}
            className="flex-shrink-0 rounded-sm border border-(--color-border) bg-(--color-surface-hi) px-1 py-0 font-mono text-2xs leading-4 text-(--color-fg-muted) tabular-nums"
          >
            {formatCostShort(cost.costUsd)}
          </span>
        )}
        {news && <NewsMark parts={issueNewsParts(news)} sentence={issueNewsSentence(news, task.status)} isShort={showsAssignee || showsStatus} className="max-w-28" />}
        <span className="ml-auto flex min-w-0 items-center gap-1.5">
          {showsAssignee && (
            <span className="flex min-w-0 items-center gap-0.5" title={`Assigned to ${task.assignee}`}>
              <Icon name="User" size="sm" className="h-3 w-3 flex-shrink-0" />
              <span className="truncate">{task.assignee}</span>
            </span>
          )}
          {showsStatus && <StatusPill status={isPaused ? 'paused' : task.status} className="flex-shrink-0 py-0 leading-4" />}
          {by !== 'priority' && <PriorityChip value={task.priority} size="sm" className="flex-shrink-0" />}
        </span>
      </span>
    </span>
  )
}

interface SharedProps {
  card: BoardCard
  column: string
  row: number
  isActive: boolean
  isFocused: boolean
  /** Whether it is being dragged. */
  isMoving: boolean
  actions: CardActions
}

interface CardFrameProps extends SharedProps {
  isSelected: boolean
  isMixed?: boolean
  selectLabel: string
  button: Partial<React.ComponentProps<typeof Button>> & { [data: `data-${string}`]: string }
  children: ReactNode
}

/** What all cards have: they are dragged, ticked, highlighted and have a menu. */
function CardFrame({ card, column, row, isActive, isFocused, isSelected, isMixed = false, isMoving, actions, selectLabel, button, children }: CardFrameProps) {
  // An issue has one card. The column is part of the data, because the card can move while it is dragged.
  const { setNodeRef, listeners } = useDraggable({ id: card.key, data: { card, column } })
  const place = { column, row }
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      data-board-card={card.key}
      className={cn('relative h-full', card.isStep && 'pl-3', isMoving && 'opacity-40')}
      onContextMenu={event => {
        event.preventDefault()
        actions.highlight(card, place)
        // The menu key of a keyboard reports no useful place.
        const { left, bottom } = event.currentTarget.getBoundingClientRect()
        actions.openMenu(card, event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : { x: left + 24, y: bottom })
      }}
    >
      <Button
        variant="ghost"
        size="md"
        aria-current={isActive || undefined}
        onClick={event => actions.click(card, place, event)}
        onFocus={() => actions.highlight(card, place)}
        className={cn(
          'h-full w-full items-stretch justify-start overflow-hidden rounded-md border bg-(--color-surface) px-2.5 py-2 text-left font-normal shadow-(--shadow-panel) transition-colors hover:bg-(--color-surface-hi)',
          isActive ? 'border-(--color-accent) bg-(--color-accent-subtle) hover:bg-(--color-accent-subtle)'
            : isSelected ? 'border-(--color-accent-border) bg-(--color-surface-active)'
              : isFocused ? 'border-(--color-border-control) bg-(--color-surface-hi)'
                : 'border-(--color-border)',
        )}
        {...button}
      >
        {children}
      </Button>
      <input
        type="checkbox"
        aria-label={selectLabel}
        checked={isSelected}
        ref={box => { if (box) box.indeterminate = isMixed }}
        onChange={() => actions.toggleSelected(card)}
        // The card and the X key reach it, as in the list.
        tabIndex={-1}
        className="absolute top-2.5 right-2.5 h-3.5 w-3.5 cursor-pointer"
      />
    </div>
  )
}

interface CardProps extends SharedProps {
  by: BoardBy
  news?: IssueNews
  cost?: WorkCost
  isSelected: boolean
}

export const Card = memo(function Card({ by, news, cost, ...shared }: CardProps) {
  const [task] = shared.card.tasks
  return (
    <CardFrame
      {...shared}
      selectLabel={`Select ${task.id}`}
      button={{ 'data-issue-row': task.id, onDoubleClick: () => shared.actions.open(task.id, true) }}
    >
      <CardFace task={task} by={by} news={news} cost={cost} />
    </CardFrame>
  )
}, isSameCard)

interface RunCardProps extends SharedProps {
  run: WorkflowRun
  /** How many of its issues are ticked. */
  selected: number
  /** How many of its issues changed since the user last looked. */
  changed: number
}

/** The steps of one workflow run in this column. They are under it when it is open. */
export const RunCard = memo(function RunCard({ run, selected, changed, ...shared }: RunCardProps) {
  const { tasks, isOpen } = shared.card
  const isSelected = selected === tasks.length
  const summary = runSummary(run)
  return (
    <CardFrame
      {...shared}
      isSelected={isSelected}
      isMixed={selected > 0 && !isSelected}
      selectLabel={`Select the ${tasks.length} listed issues of ${run.title}`}
      button={{ 'aria-expanded': isOpen, 'data-run-row': run.id }}
    >
      <span className="flex h-full w-full min-w-0 flex-col justify-between gap-1">
        <span className="flex min-w-0 items-center gap-1 pr-6 text-xs leading-4 text-(--color-fg)" title={run.title}>
          <Icon
            name="ChevronDown"
            size="sm"
            className={cn('h-3 w-3 flex-shrink-0 text-(--color-fg-subtle) transition-transform motion-reduce:transition-none', !isOpen && '-rotate-90')}
          />
          <span className="truncate">{run.title}</span>
        </span>
        <span className="truncate text-2xs text-(--color-fg-subtle)" title={summary}>{summary}</span>
        <span className="flex min-w-0 items-center gap-1.5 text-2xs text-(--color-fg-muted)">
          <span className="truncate">Workflow, {countIssues(tasks.length)} here</span>
          {changed > 0 && <NewsMark parts={[`${changed.toLocaleString()} changed`]} sentence={runNewsSentence(changed)} className="flex-shrink-0" />}
        </span>
      </span>
    </CardFrame>
  )
}, isSameCard)

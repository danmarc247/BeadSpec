import { useOpenTask } from '../../hooks/useOpenTask'
import { Button } from '../ui/Button'

interface TaskLinkChipProps {
  id: string
  title: string
  /** The issue this chip is shown on, so "back" can return to it. */
  fromTaskId?: string
}

/**
 * A small pill button that navigates to a task's detail pane when clicked.
 * Shows: "{id} · {title truncated to 24 chars}"
 */
export function TaskLinkChip({ id, title, fromTaskId }: TaskLinkChipProps) {
  const { openTask } = useOpenTask()

  const truncatedTitle = title.length > 24 ? title.slice(0, 24) + '…' : title
  const shortId = id.split('-').pop() ?? id

  function handleClick(e: React.MouseEvent) {
    e.stopPropagation()
    openTask(id, { from: fromTaskId })
  }

  return (
    <Button
      variant="ghost"
      size="xs"
      onClick={handleClick}
      title={`${id} — ${title}`}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-2xs font-mono
        bg-(--color-surface-hi)/80 text-(--color-fg-muted) border border-(--color-border-strong)/50
        hover:bg-(--color-surface-hi)/80 hover:text-(--color-fg) hover:border-(--color-border-control)
        transition-colors cursor-pointer leading-4 max-w-[200px] truncate"
    >
      <span className="text-(--color-fg-subtle) flex-shrink-0">{shortId}</span>
      <span className="text-(--color-fg-subtle) flex-shrink-0">·</span>
      <span className="truncate">{truncatedTitle}</span>
    </Button>
  )
}

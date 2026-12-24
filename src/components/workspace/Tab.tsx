// Single workspace tab — preview (italic) or pinned (solid).
import { cn } from '../../lib/cn'
import { useWorkspaceStore } from '../../stores/workspace'
import { Button } from '../ui/Button'
import { IconButton } from '../ui/IconButton'

interface TabProps {
  taskId: string
  paneId: string
  label: string
  isPreview: boolean
  isActive: boolean
}

/** One button opens the item and one closes it. A `tab` could not hold the second one. */
export function Tab({ taskId, paneId, label, isPreview, isActive }: TabProps) {
  const { closeTab, promoteToPinned, setActiveTab } = useWorkspaceStore.getState()
  const isDoc = taskId.startsWith('doc:')

  function closeWithMiddleButton(e: React.MouseEvent) {
    if (e.button !== 1) return
    e.preventDefault()
    closeTab(paneId, taskId)
  }

  return (
    <div
      className={cn(
        'group flex h-full shrink-0 items-center border-r border-(--color-border) pr-3 text-sm transition-colors select-none',
        isActive
          ? 'bg-(--color-surface)/60 text-(--color-fg)'
          : 'bg-(--color-surface)/20 text-(--color-fg-muted) hover:bg-(--color-surface)/40 hover:text-(--color-fg)',
      )}
    >
      <Button
        variant="ghost"
        aria-current={isActive || undefined}
        title={label === taskId ? taskId : `${label} (${taskId})`}
        onClick={() => setActiveTab(paneId, taskId)}
        onDoubleClick={() => promoteToPinned(taskId)}
        onMouseDown={closeWithMiddleButton}
        className={cn(
          'h-auto gap-1.5 self-stretch rounded-none border-0 py-1.5 pr-1.5 pl-3 text-sm font-normal text-inherit hover:bg-transparent hover:text-inherit focus-visible:outline-offset-[-2px]',
          isPreview && !isDoc && 'italic',
        )}
      >
        {isDoc && <span className="text-xs leading-none text-(--color-fg-subtle)">·</span>}
        <span className="max-w-[160px] truncate">{label}</span>
      </Button>
      <IconButton
        size="sm"
        label="Close tab"
        onClick={() => closeTab(paneId, taskId)}
        onMouseDown={closeWithMiddleButton}
        className="text-(--color-fg-subtle) opacity-0 transition-opacity group-hover:opacity-100 hover:text-(--color-fg-muted) focus-visible:opacity-100"
      >
        ×
      </IconButton>
    </div>
  )
}

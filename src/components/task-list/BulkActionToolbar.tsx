import { useMemo, useState } from 'react'
import type { Task } from '../../bindings'
import { useTasks } from '../../hooks/useTasks'
import { findAction, actionLabel } from '../../lib/actions/registry'
import { useSelectedIds, useSelection } from '../../stores/selection'
import { ActionMenu } from '../actions/ActionMenu'
import { useActionContext } from '../actions/useActionContext'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'

/** Most used first. "More" has the rest of the action list. */
const BUTTONS = ['issue.status', 'issue.priority', 'issue.assign'] as const

/** What can be done with the ticked issues. Every change is shown before it is made. */
export function BulkActionToolbar({ visible }: { visible: readonly Task[] }) {
  const selected = useSelectedIds()
  const { allTasks } = useTasks()
  const getContext = useActionContext()
  const [open, setOpen] = useState<string | null>(null)
  // Issues that were deleted since are no longer counted.
  const issues = useMemo(() => (selected.size > 0 ? allTasks.filter(task => selected.has(task.id)) : []), [allTasks, selected])
  const outside = useMemo(() => {
    if (issues.length === 0) return 0
    const shown = new Set(visible.map(task => task.id))
    return issues.filter(issue => !shown.has(issue.id)).length
  }, [issues, visible])

  if (issues.length === 0) return null
  const { audience } = getContext(issues)
  const menu = (id: string) => ({ issues, open: open === id, onOpenChange: (next: boolean) => setOpen(next ? id : null) })

  return (
    <div
      role="toolbar"
      aria-label="Actions for the selected issues"
      data-tour="bulk-actions"
      className="flex flex-shrink-0 items-center gap-1 border-b border-(--color-accent-border) bg-(--color-accent-subtle) px-2 py-1"
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
        <span role="status" className="mr-0.5 whitespace-nowrap text-2xs font-medium text-(--color-fg)">
          {issues.length.toLocaleString()} selected{outside > 0 && <span className="font-normal text-(--color-fg-muted)">, {outside.toLocaleString()} outside this list</span>}
        </span>
        {BUTTONS.map(id => {
          const action = findAction(id)
          return (
            <ActionMenu
              key={id}
              {...menu(id)}
              actionId={id}
              trigger={<Button size="xs" className="px-1 text-2xs" aria-label={actionLabel(action, audience)}>{id === 'issue.status' ? 'Status' : id === 'issue.priority' ? 'Priority' : 'Assign'}</Button>}
            />
          )
        })}
        <ActionMenu {...menu('more')} without={BUTTONS} trigger={<Button size="xs" className="gap-0.5 px-1 text-2xs" trailingIcon={<Icon name="ChevronDown" size="sm" />}>More</Button>} />
      </div>
      <IconButton size="sm" label="Clear the selection" shortcut="Esc" onClick={useSelection.getState().clear}><Icon name="X" size="sm" /></IconButton>
    </div>
  )
}

import { useState } from 'react'
import { commands, unwrap } from '../../ipc'
import type { TaskDetail } from '../../bindings'
import { useTaskEdit } from '../../hooks/useTaskEdit'
import { PRIORITIES, priorityName } from '../../lib/priority'
import { Popover } from '../ui/Popover'
import { Button } from '../ui/Button'
import { PriorityChip } from '../ui/PriorityChip'

interface Props {
  task: TaskDetail
  project: string
}

export function PrioritySelector({ task, project }: Props) {
  const [open, setOpen] = useState(false)
  const editTask = useTaskEdit(project, task.id)

  const select = async (priority: number) => {
    setOpen(false)
    if (priority === task.priority) return
    await editTask('priority', () => ({ priority }), () =>
      unwrap(commands.updateTaskField(project, task.id, 'priority', String(priority))))
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          size="xs"
          aria-label={`Priority: ${priorityName(task.priority)}`}
          className="h-auto gap-1.5 border-0 rounded px-1.5 py-1 text-(--color-fg-subtle) hover:text-(--color-fg) hover:bg-(--color-surface-hi)/60"
        >
          <PriorityChip value={task.priority} size="md" />
          <span className="text-xs text-(--color-fg-muted)">{priorityName(task.priority)}</span>
        </Button>
      </Popover.Trigger>

      <Popover.Content align="start" className="flex min-w-[140px] flex-col py-1">
        {PRIORITIES.map(({ value: p, name }) => (
          <Button
            key={p}
            variant="ghost"
            size="xs"
            onClick={() => select(p)}
            className={[
              'h-auto w-full justify-start gap-2 rounded-none border-0 px-3 py-1.5',
              p === task.priority ? 'bg-(--color-surface-hi)/60 text-(--color-fg)' : 'text-(--color-fg-muted)',
            ].join(' ')}
          >
            <PriorityChip value={p} size="sm" />
            <span className="text-xs">{name}</span>
          </Button>
        ))}
      </Popover.Content>
    </Popover.Root>
  )
}

import { useState } from 'react'
import type { TaskDetail } from '../../bindings'
import { useIssueChanges } from '../../hooks/useIssueChanges'
import { useIsIssueViewOnly } from '../../hooks/useProjectPermission'
import { PRIORITIES, priorityLabel, priorityName } from '../../lib/priority'
import { viewOnlyExplanation } from '../../lib/projectGovernance'
import { Popover } from '../ui/Popover'
import { Button } from '../ui/Button'
import { PriorityChip } from '../ui/PriorityChip'

interface Props {
  task: TaskDetail
  project: string
}

export function PrioritySelector({ task, project }: Props) {
  const [open, setOpen] = useState(false)
  const { apply } = useIssueChanges()
  const isViewOnly = useIsIssueViewOnly(project)

  const select = (priority: number) => {
    setOpen(false)
    if (isViewOnly) return
    void apply(project, [task], { kind: 'priority', priority })
  }

  return (
    <Popover.Root open={!isViewOnly && open} onOpenChange={next => { if (!isViewOnly) setOpen(next) }}>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          size="xs"
          disabled={isViewOnly}
          title={isViewOnly ? viewOnlyExplanation() : undefined}
          aria-label={`Priority: ${priorityLabel(task.priority)}`}
          className="h-auto gap-1.5 border-0 rounded px-1.5 py-1 text-(--color-fg-subtle) hover:text-(--color-fg) hover:bg-(--color-surface-hi)/60"
        >
          <PriorityChip value={task.priority} size="md" />
          {/* The space separates both parts for speech input. It takes no room. */}
          {' '}
          <span className="text-xs text-(--color-fg-muted)">{priorityName(task.priority)}</span>
        </Button>
      </Popover.Trigger>

      <Popover.Content
        align="start"
        className="flex min-w-[140px] flex-col py-1"
        onCloseAutoFocus={event => {
          // The exit animation can finish after the next field has received focus.
          // Leave that field alone, but still return keyboard users to the trigger.
          const active = document.activeElement
          if (active && active !== document.body && !(event.currentTarget instanceof Node && event.currentTarget.contains(active))) event.preventDefault()
        }}
      >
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

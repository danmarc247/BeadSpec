import { useState } from 'react'
import { useGroupConfig } from '../../hooks/useGroupConfig'
import type { GroupConfig } from '../../lib/filterParser'
import type { Task } from '../../bindings'
import { onDemand } from '../onDemand'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Popover } from '../ui/Popover'

const GroupByOptions = onDemand(async () => (await import('./GroupByOptions')).GroupByOptions)

const FIELD_LABELS: Record<string, string> = {
  status: 'Status',
  priority: 'Priority',
  assignee: 'Assignee',
  task_type: 'Type',
}

function getGroupByLabel(config: GroupConfig): string {
  if (config === null) return 'Group'
  if (config.type === 'field') return FIELD_LABELS[config.field] ?? 'Group'
  if (config.type === 'label-prefix') return config.prefix
  return 'Group'
}

export function GroupByDropdown({ allTasks, visibleTasks }: { allTasks: Task[]; visibleTasks: Task[] }) {
  const [open, setOpen] = useState(false)
  const config = useGroupConfig()
  const isActive = config !== null

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          variant="secondary"
          size="xs"
          className={[
            'gap-1 rounded-md px-2 py-1',
            isActive
              ? 'border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-accent-text) hover:bg-(--color-accent-subtle)'
              : 'border-(--color-border) bg-(--color-surface-hi) text-(--color-fg-muted) hover:border-(--color-border-strong) hover:text-(--color-fg)',
          ].join(' ')}
        >
          <Icon name="Group" size="sm" className="h-3 w-3" />
          <span>Group</span>
          {isActive && (
            <span className="rounded-sm bg-(--color-accent) px-1.5 text-2xs font-semibold leading-4 text-(--color-accent-fg)">
              {getGroupByLabel(config)}
            </span>
          )}
          <Icon
            name="ChevronDown"
            size="sm"
            className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </Button>
      </Popover.Trigger>

      {open && (
        <Popover.Content align="start" className="min-w-44 p-0">
          <GroupByOptions allTasks={allTasks} visibleTasks={visibleTasks} config={config} close={() => setOpen(false)} />
        </Popover.Content>
      )}
    </Popover.Root>
  )
}

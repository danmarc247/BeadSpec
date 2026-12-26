import { useState } from 'react'
import type { TaskDetail } from '../../bindings'
import { useIssueChanges } from '../../hooks/useIssueChanges'
import { useIsIssueViewOnly } from '../../hooks/useProjectPermission'
import { statusChange } from '../../lib/actions/issueActions'
import { STATUS_PALETTE } from '../../lib/palettes'
import { viewOnlyExplanation } from '../../lib/projectGovernance'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Popover } from '../ui/Popover'

interface Props {
  task: TaskDetail
  project: string
}

function statusClass(status: string) {
  const palette = STATUS_PALETTE[status] ?? STATUS_PALETTE.open
  return `${palette.bg} ${palette.text} ${palette.border}`
}

const STATUS_OPTIONS = ['open', 'in_progress', 'blocked', 'closed'] as const
type Status = typeof STATUS_OPTIONS[number]

const STATUS_ICONS: Record<Status, 'Circle' | 'Loader2' | 'Ban' | 'CheckCircle2'> = {
  open: 'Circle',
  in_progress: 'Loader2',
  blocked: 'Ban',
  closed: 'CheckCircle2',
}

function statusLabel(s: string) {
  return s.replace('_', ' ')
}

export function StatusDropdown({ task, project }: Props) {
  const [open, setOpen] = useState(false)
  const { apply } = useIssueChanges()
  const isViewOnly = useIsIssueViewOnly(project)

  const select = (status: Status) => {
    setOpen(false)
    if (isViewOnly) return
    void apply(project, [task], statusChange(status))
  }

  const colorClass = statusClass(task.status)

  return (
      <Popover.Root open={!isViewOnly && open} onOpenChange={next => { if (!isViewOnly) setOpen(next) }}>
        <Popover.Trigger asChild>
          <Button
            variant="ghost"
            size="xs"
            disabled={isViewOnly}
            title={isViewOnly ? viewOnlyExplanation() : undefined}
            className={`h-auto gap-1 rounded-full border px-2 py-0.5 text-xs font-medium cursor-pointer hover:opacity-80 ${colorClass}`}
          >
            <Icon name={STATUS_ICONS[task.status as Status] ?? 'Circle'} size="sm" className="h-3 w-3" />
            {statusLabel(task.status)}
          </Button>
        </Popover.Trigger>

        <Popover.Content align="start" className="flex min-w-[130px] flex-col bg-(--color-surface) py-1">
            {STATUS_OPTIONS.map(s => (
              <Button
                key={s}
                variant="ghost"
                size="xs"
                onClick={() => select(s)}
                className={`h-auto w-full justify-start rounded-none border-0 px-3 py-1.5 text-left ${s === task.status ? 'font-semibold' : ''}`}
              >
                <span className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 ${statusClass(s)}`}>
                  <Icon name={STATUS_ICONS[s]} size="sm" className="h-3 w-3" />
                  {statusLabel(s)}
                </span>
              </Button>
            ))}
        </Popover.Content>
      </Popover.Root>
  )
}

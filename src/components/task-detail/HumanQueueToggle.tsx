import type { TaskDetail } from '../../bindings'
import { useIssueChanges } from '../../hooks/useIssueChanges'
import { HUMAN_LABEL } from '../../lib/actions/issueActions'
import { Tooltip } from '../ui/Tooltip'
import { Button } from '../ui/Button'

interface Props {
  task: TaskDetail
  project: string
}

export function HumanQueueToggle({ task, project }: Props) {
  const { apply } = useIssueChanges()
  const isHuman = (task.labels ?? []).includes(HUMAN_LABEL)

  const toggle = () => void apply(project, [task], { kind: isHuman ? 'remove_label' : 'add_label', label: HUMAN_LABEL })

  if (isHuman) {
    return (
      <Tooltip label="Remove human decision flag">
        <Button
          variant="secondary"
          size="xs"
          onClick={toggle}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-(--color-warning-subtle) border border-(--color-warning)/40 text-(--color-warning-fg) hover:border-(--color-warning) transition-colors"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-(--color-warning)" />
          Needs decision
        </Button>
      </Tooltip>
    )
  }

  return (
    <Tooltip label="Flag for human decision" description="Mark this task as requiring a human decision">
      <Button
        variant="ghost"
        size="xs"
        onClick={toggle}
        className="h-auto border-0 px-0 py-0 text-xs font-normal text-(--color-fg-subtle) hover:text-(--color-fg)"
      >
        Flag for decision
      </Button>
    </Tooltip>
  )
}

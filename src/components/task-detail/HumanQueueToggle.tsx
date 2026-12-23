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
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-500/20 border border-amber-500/40 text-amber-300 hover:bg-amber-500/10 hover:border-amber-500/20 hover:text-amber-400 transition-colors"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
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
        className="h-auto border-0 px-0 py-0 text-xs font-normal text-(--color-fg-subtle) hover:text-amber-400"
      >
        Flag for decision
      </Button>
    </Tooltip>
  )
}

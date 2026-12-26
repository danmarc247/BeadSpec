import type { TaskDetail } from '../../bindings'
import { useIssueChanges } from '../../hooks/useIssueChanges'
import { useIsIssueViewOnly } from '../../hooks/useProjectPermission'
import { HUMAN_LABEL } from '../../lib/actions/issueActions'
import { viewOnlyExplanation } from '../../lib/projectGovernance'
import { Tooltip } from '../ui/Tooltip'
import { Button } from '../ui/Button'

interface Props {
  task: TaskDetail
  project: string
}

/** Shown while the issue waits for a decision. Asking for one is in the menu of the issue. */
export function HumanQueueToggle({ task, project }: Props) {
  const { apply } = useIssueChanges()
  const isViewOnly = useIsIssueViewOnly(project)
  const isHuman = (task.labels ?? []).includes(HUMAN_LABEL)

  if (!isHuman) return null

  return (
    <Tooltip label={isViewOnly ? 'View only' : 'Remove human decision flag'} description={isViewOnly ? viewOnlyExplanation() : undefined}>
      <Button
        variant="secondary"
        size="xs"
        disabled={isViewOnly}
        title={isViewOnly ? viewOnlyExplanation() : undefined}
        onClick={() => void apply(project, [task], { kind: 'remove_label', label: HUMAN_LABEL })}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-(--color-warning-subtle) border border-(--color-warning)/40 text-(--color-warning-fg) hover:border-(--color-warning) transition-colors"
      >
        <span className="w-1.5 h-1.5 rounded-full bg-(--color-warning)" />
        Needs decision
      </Button>
    </Tooltip>
  )
}

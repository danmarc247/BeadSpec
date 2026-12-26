import type { TaskDetail } from '../../bindings'
import { useWebEditor } from '../../hooks/useWebEditor'
import { useIsViewOnly } from '../../hooks/useProjectPermission'
import { viewOnlyExplanation } from '../../lib/projectGovernance'
import { Button } from '../ui/Button'
import { Tooltip } from '../ui/Tooltip'
import { isTyping, LineInput } from './LineInput'
import { useFieldDraft } from './useFieldDraft'

interface Props {
  task: TaskDetail
  project: string
}

export function InlineTitle({ task, project }: Props) {
  const editing = useFieldDraft(task, project, 'title')
  const editor = useWebEditor(project)
  const isViewOnly = useIsViewOnly(project) && !editor

  if (!isViewOnly && isTyping(editing)) return <LineInput field="title" editing={editing} className="grow basis-64 text-base font-semibold leading-snug" />

  if (isViewOnly) {
    return (
      <h1
        title={viewOnlyExplanation()}
        className="min-w-0 grow basis-64 text-base font-semibold leading-snug text-(--color-fg) select-text [overflow-wrap:anywhere]"
      >
        {task.title}
      </h1>
    )
  }

  return (
    <h1 className="min-w-0 grow basis-64 text-base font-semibold leading-snug text-(--color-fg)">
      <Tooltip label="Click to edit title">
        <Button
          variant="ghost"
          onClick={editing.start}
          className="-mx-1 h-auto w-full cursor-text justify-start rounded border-0 px-1 py-0 text-left text-base font-semibold leading-snug whitespace-normal text-(--color-fg) select-text hover:bg-(--color-surface-hi)/60 [overflow-wrap:anywhere]"
        >
          {editing.draft?.text.trim() || task.title}
        </Button>
      </Tooltip>
    </h1>
  )
}

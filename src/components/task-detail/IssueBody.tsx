import { useState } from 'react'
import type { TaskDetail } from '../../bindings'
import { formatAbsolute } from '../../lib/format/date'
import { TEXT_FIELDS, type TextField } from '../../lib/issueFields'
import { draftKey, getDraft, startDraft } from '../../stores/fieldDrafts'
import { IssueFacts } from './IssueFacts'
import { TextFieldEditor } from './TextFieldEditor'

interface Props {
  task: TaskDetail
  project: string
  onOpenImpact?: (symbol: string) => void
  onShowLinks: () => void
}

/** Everything that can be written about an issue. Empty fields take no space. */
export function IssueBody({ task, project, onOpenImpact, onShowLinks }: Props) {
  /** The text that was started from the menu. */
  const [started, setStarted] = useState<TextField | null>(null)
  const write = (field: TextField) => {
    const key = draftKey(project, task.id, field)
    if (!getDraft(key)) startDraft(key, '')
    setStarted(field)
  }

  return (
    <div className="px-(--space-page-x) py-(--space-page-y)">
      <IssueFacts task={task} project={project} onWrite={write} onShowLinks={onShowLinks} />
      <div className="flex flex-col gap-(--space-section)">
        {TEXT_FIELDS.map(field => (
          <TextFieldEditor key={field} task={task} project={project} field={field} focusOnOpen={started === field} onOpenImpact={onOpenImpact} />
        ))}
      </div>
      <div className="mt-3 flex items-center gap-(--space-inline) text-xs text-(--color-fg-subtle)">
        <span>Created {formatAbsolute(task.created_at) || '—'}</span>
        <span>·</span>
        <span>Updated {formatAbsolute(task.updated_at) || '—'}</span>
      </div>
    </div>
  )
}

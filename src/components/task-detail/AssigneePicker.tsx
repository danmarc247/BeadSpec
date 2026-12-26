import { useState, useRef, useEffect } from 'react'
import type { TaskDetail } from '../../bindings'
import { useIssueChanges } from '../../hooks/useIssueChanges'
import { useIsIssueViewOnly } from '../../hooks/useProjectPermission'
import { viewOnlyExplanation } from '../../lib/projectGovernance'
import { Tooltip } from '../ui/Tooltip'
import { Button } from '../ui/Button'

interface Props {
  task: TaskDetail
  project: string
}

export function AssigneePicker({ task, project }: Props) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(task.assignee ?? '')
  const inputRef = useRef<HTMLInputElement>(null)
  const { apply } = useIssueChanges()
  const isViewOnly = useIsIssueViewOnly(project)

  useEffect(() => {
    setValue(task.assignee ?? '')
  }, [task.assignee])

  useEffect(() => {
    if (!isViewOnly && editing) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [editing, isViewOnly])

  const save = async () => {
    const assignee = value.trim() || null
    setEditing(false)
    if (assignee === (task.assignee || null)) return
    const saved = await apply(project, [task], { kind: 'assignee', assignee })
    if (!saved) setValue(task.assignee ?? '')
  }

  const cancel = () => {
    setValue(task.assignee ?? '')
    setEditing(false)
  }

  if (!isViewOnly && editing) {
    return (
      <input
        ref={inputRef}
        value={value}
        onChange={e => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); save() }
          if (e.key === 'Escape') { e.preventDefault(); cancel() }
        }}
        placeholder="Assignee…"
        className="text-xs bg-(--color-surface-hi) text-(--color-fg-muted) px-2 py-0.5 rounded
                   border border-(--color-accent) outline-none w-32"
      />
    )
  }

  return (
    <Tooltip label={isViewOnly ? 'View only' : 'Edit assignee'} description={isViewOnly ? viewOnlyExplanation() : undefined}>
      <Button
        variant="ghost"
        size="xs"
        disabled={isViewOnly}
        title={isViewOnly ? viewOnlyExplanation() : undefined}
        onClick={() => setEditing(true)}
        className="h-auto border-0 px-0 py-0 text-xs font-normal text-(--color-fg-subtle) hover:text-(--color-fg-muted)"
      >
        {task.assignee ? `→ ${task.assignee}` : '+ assignee'}
      </Button>
    </Tooltip>
  )
}

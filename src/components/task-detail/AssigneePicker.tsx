import { useState, useRef, useEffect } from 'react'
import { commands, unwrap } from '../../ipc'
import type { TaskDetail } from '../../bindings'
import { useTaskEdit } from '../../hooks/useTaskEdit'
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
  const editTask = useTaskEdit(project, task.id)

  useEffect(() => {
    setValue(task.assignee ?? '')
  }, [task.assignee])

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [editing])

  const save = async () => {
    const trimmed = value.trim()
    const newAssignee = trimmed || null
    if (newAssignee === task.assignee) {
      setEditing(false)
      return
    }

    setEditing(false)
    const saved = await editTask('assignee', () => ({ assignee: newAssignee }), () =>
      unwrap(commands.updateTaskField(project, task.id, 'assignee', trimmed)))
    if (!saved) setValue(task.assignee ?? '')
  }

  const cancel = () => {
    setValue(task.assignee ?? '')
    setEditing(false)
  }

  if (editing) {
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
    <Tooltip label="Edit assignee">
      <Button
        variant="ghost"
        size="xs"
        onClick={() => setEditing(true)}
        className="h-auto border-0 px-0 py-0 text-xs font-normal text-(--color-fg-subtle) hover:text-(--color-fg-muted)"
      >
        {task.assignee ? `→ ${task.assignee}` : '+ assignee'}
      </Button>
    </Tooltip>
  )
}

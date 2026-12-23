import { useState, useRef, useEffect } from 'react'
import { commands, unwrap } from '../../ipc'
import type { TaskDetail } from '../../bindings'
import { useTaskEdit } from '../../hooks/useTaskEdit'
import { Tooltip } from '../ui/Tooltip'

interface Props {
  task: TaskDetail
  project: string
}

export function InlineTitle({ task, project }: Props) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(task.title)
  const inputRef = useRef<HTMLInputElement>(null)
  const editTask = useTaskEdit(project, task.id)

  useEffect(() => {
    setValue(task.title)
  }, [task.title])

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [editing])

  const save = async () => {
    const trimmed = value.trim()
    if (!trimmed || trimmed === task.title) {
      setValue(task.title)
      setEditing(false)
      return
    }

    setEditing(false)
    const saved = await editTask('title', () => ({ title: trimmed }), () =>
      unwrap(commands.updateTaskField(project, task.id, 'title', trimmed)))
    if (!saved) setValue(task.title)
  }

  const cancel = () => {
    setValue(task.title)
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
        className="min-w-0 grow basis-64 bg-(--color-surface-hi) text-base font-semibold text-(--color-fg) leading-snug
                   px-2 py-0.5 rounded border border-(--color-accent) outline-none w-full"
      />
    )
  }

  return (
    <Tooltip label="Click to edit title">
      <h1
        onClick={() => setEditing(true)}
        className="text-base font-semibold text-(--color-fg) leading-snug min-w-0 grow basis-64
                   cursor-text hover:bg-(--color-surface-hi)/60 rounded px-1 -mx-1 transition-colors"
      >
        {task.title}
      </h1>
    </Tooltip>
  )
}

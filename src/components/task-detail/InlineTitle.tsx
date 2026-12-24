import { useState, useRef, useEffect } from 'react'
import { commands, unwrap } from '../../ipc'
import type { TaskDetail } from '../../bindings'
import { useTaskEdit } from '../../hooks/useTaskEdit'
import { Button } from '../ui/Button'
import { Tooltip } from '../ui/Tooltip'

interface Props {
  task: TaskDetail
  project: string
}

export function InlineTitle({ task, project }: Props) {
  /** The text in the field, or null while the title is only shown. */
  const [typed, setTyped] = useState<string | null>(null)
  const editing = typed !== null
  const inputRef = useRef<HTMLInputElement>(null)
  const editTask = useTaskEdit(project, task.id)

  useEffect(() => {
    // After a failed save the field comes back on its own. By then the person may be typing elsewhere.
    if (!editing || (document.activeElement && document.activeElement !== document.body)) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [editing])

  const save = async () => {
    const title = typed?.trim()
    setTyped(null)
    if (!title || title === task.title) return
    const saved = await editTask('title', () => ({ title }), () =>
      unwrap(commands.updateTaskField(project, task.id, 'title', title)))
    // Back to the field with the text, unless the title is being edited again.
    if (!saved) setTyped(current => current ?? title)
  }

  if (typed !== null) {
    return (
      <input
        ref={inputRef}
        aria-label="Title"
        value={typed}
        onChange={e => setTyped(e.target.value)}
        onBlur={() => void save()}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); void save() }
          if (e.key === 'Escape') { e.preventDefault(); setTyped(null) }
        }}
        className="min-w-0 grow basis-64 bg-(--color-surface-hi) text-base font-semibold text-(--color-fg) leading-snug
                   px-2 py-0.5 rounded border border-(--color-accent) outline-none w-full"
      />
    )
  }

  return (
    <h1 className="min-w-0 grow basis-64 text-base font-semibold leading-snug text-(--color-fg)">
      <Tooltip label="Click to edit title">
        <Button
          variant="ghost"
          onClick={() => { (document.activeElement as HTMLElement | null)?.blur(); setTyped(task.title) }}
          className="-mx-1 h-auto w-full cursor-text justify-start rounded border-0 px-1 py-0 text-left text-base font-semibold leading-snug whitespace-normal text-(--color-fg) select-text hover:bg-(--color-surface-hi)/60 [overflow-wrap:anywhere]"
        >
          {task.title}
        </Button>
      </Tooltip>
    </h1>
  )
}

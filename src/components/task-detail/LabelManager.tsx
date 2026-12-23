import { useState, useRef, useEffect } from 'react'
import { commands, unwrap } from '../../ipc'
import type { TaskDetail } from '../../bindings'
import { useTaskEdit } from '../../hooks/useTaskEdit'
import { isGitContextLabel, useModuleSettingsStore } from '../../stores/moduleSettings'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

interface Props {
  task: TaskDetail
  project: string
}

export function LabelManager({ task, project }: Props) {
  const [adding, setAdding] = useState(false)
  const [newLabel, setNewLabel] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const editTask = useTaskEdit(project, task.id)
  const enableGitCodeViews = useModuleSettingsStore(s => s.enableGitCodeViews)
  const displayedLabels = enableGitCodeViews
    ? (task.labels ?? [])
    : (task.labels ?? []).filter(l => !isGitContextLabel(l))

  useEffect(() => {
    if (adding) {
      inputRef.current?.focus()
    }
  }, [adding])

  const removeLabel = (label: string) =>
    editTask('labels', old => ({ labels: old.labels.filter(l => l !== label) }), () =>
      unwrap(commands.removeLabel(project, task.id, label)))

  const addLabel = async () => {
    const trimmed = newLabel.trim()
    if (!trimmed) {
      setAdding(false)
      setNewLabel('')
      return
    }
    if ((task.labels ?? []).includes(trimmed)) {
      setAdding(false)
      setNewLabel('')
      return
    }

    setAdding(false)
    setNewLabel('')
    await editTask('labels', old => ({ labels: [...old.labels, trimmed] }), () =>
      unwrap(commands.addLabel(project, task.id, trimmed)))
  }

  const cancelAdd = () => {
    setNewLabel('')
    setAdding(false)
  }

  return (
    <div className="flex flex-wrap gap-1.5 mt-2 items-center">
      {displayedLabels.map(l => (
        <span
          key={l}
          className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded
                     bg-(--color-surface-hi) text-(--color-fg-muted) font-mono group"
        >
          {l}
          <Button
            variant="ghost"
            size="xs"
            aria-label={`Remove ${l}`}
            onClick={() => removeLabel(l)}
            className="text-(--color-fg-subtle) hover:text-(--color-fg-muted) transition-colors
                       h-auto border-0 px-0 py-0 leading-none -mr-0.5 opacity-0 group-hover:opacity-100"
          >
            <Icon name="X" size="sm" />
          </Button>
        </span>
      ))}

      {adding ? (
        <input
          ref={inputRef}
          value={newLabel}
          onChange={e => setNewLabel(e.target.value)}
          onBlur={cancelAdd}
          onKeyDown={e => {
            if (e.key === 'Enter') { e.preventDefault(); addLabel() }
            if (e.key === 'Escape') { e.preventDefault(); cancelAdd() }
          }}
          placeholder="label…"
          className="text-xs bg-(--color-surface-hi) text-(--color-fg-muted) px-2 py-0.5 rounded
                     border border-blue-500 outline-none font-mono w-24"
        />
      ) : (
        <Button
          variant="ghost"
          size="xs"
          onClick={() => setAdding(true)}
          className="h-auto border-0 px-0 py-0 text-xs font-normal text-(--color-fg-subtle) hover:text-(--color-fg-muted)"
        >
          + Add label
        </Button>
      )}
    </div>
  )
}

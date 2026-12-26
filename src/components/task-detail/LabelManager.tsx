import { useState, useRef, useEffect } from 'react'
import type { TaskDetail } from '../../bindings'
import { useIssueChanges } from '../../hooks/useIssueChanges'
import { useIsIssueViewOnly } from '../../hooks/useProjectPermission'
import { viewOnlyExplanation } from '../../lib/projectGovernance'
import { isGitContextLabel, useGitViews } from '../../stores/moduleSettings'
import { cn } from '../../lib/cn'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

interface Props {
  task: TaskDetail
  project: string
}

export function LabelManager({ task, project }: Props) {
  const [adding, setAdding] = useState(false)
  /** Touch screens have no hover, so there the remove buttons are switched on. */
  const [editing, setEditing] = useState(false)
  const [newLabel, setNewLabel] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const { apply } = useIssueChanges()
  const isViewOnly = useIsIssueViewOnly(project)
  const enableGitCodeViews = useGitViews()
  const displayedLabels = enableGitCodeViews
    ? (task.labels ?? [])
    : (task.labels ?? []).filter(l => !isGitContextLabel(l))

  useEffect(() => {
    if (adding) {
      inputRef.current?.focus()
    }
  }, [adding])

  const removeLabel = (label: string) => apply(project, [task], { kind: 'remove_label', label })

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
    await apply(project, [task], { kind: 'add_label', label: trimmed })
  }

  const cancelAdd = () => {
    setNewLabel('')
    setAdding(false)
  }

  return (
    <div className="flex flex-wrap gap-1.5 mt-2 items-center">
      {displayedLabels.map(l => (
        <LabelChip key={l} label={l} editing={editing} readOnly={isViewOnly} onRemove={() => void removeLabel(l)} />
      ))}

      {!isViewOnly && adding ? (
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
          aria-label="New label"
          className="h-6 w-32 rounded-sm border border-(--color-border-control) bg-transparent px-2 text-xs text-(--color-fg)"
        />
      ) : (
        <Button
          variant="ghost"
          size="xs"
          disabled={isViewOnly}
          title={isViewOnly ? viewOnlyExplanation() : undefined}
          onClick={() => setAdding(true)}
          className="h-auto border-0 px-0 py-0 text-xs font-normal text-(--color-fg-subtle) hover:text-(--color-fg-muted)"
        >
          + Add label
        </Button>
      )}
      {!isViewOnly && displayedLabels.length > 0 && (
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={editing}
          onClick={() => setEditing(on => !on)}
          className="hidden text-xs font-normal pointer-coarse:inline-flex"
        >
          {editing ? 'Done' : 'Edit labels'}
        </Button>
      )}
    </div>
  )
}

/** The remove button lies over the end of the label, so a chip has the same width at rest, on hover and on focus. */
function LabelChip({ label, editing, readOnly, onRemove }: { label: string; editing: boolean; readOnly: boolean; onRemove: () => void }) {
  return (
    <span className="group relative inline-flex h-6 max-w-full items-center rounded-sm bg-(--color-surface-hi) px-2 text-xs text-(--color-fg-muted)">
      <span className="truncate" title={label}>{label}</span>
      {!readOnly && (
        <Button
          variant="ghost"
          size="xs"
          aria-label={`Remove ${label}`}
          onClick={onRemove}
          className={cn(
            'h-6 w-6 border-0 bg-(--color-surface-hi) p-0 hover:bg-(--color-surface-active)',
            editing
              ? '-mr-2 ml-1'
              : 'absolute inset-y-0 right-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:hidden',
          )}
        >
          <Icon name="X" size="sm" />
        </Button>
      )}
    </span>
  )
}

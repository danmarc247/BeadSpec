import { useEffect, useRef, type FocusEvent, type KeyboardEvent } from 'react'
import { cn } from '../../lib/cn'
import { FIELD_LABELS, type IssueField } from '../../lib/issueFields'
import { ValueConflict } from './FieldConflict'
import type { FieldEditing } from './useFieldDraft'

interface Props {
  field: IssueField
  editing: FieldEditing
  placeholder?: string
  className?: string
}

/** Whether the input takes the place of the value. While it saves, the new value is shown already. */
export const isTyping = ({ draft }: FieldEditing) => draft !== null && draft.status !== 'saving'

/** One line of text. Enter or leaving saves, Escape drops it. */
export function LineInput({ field, editing, placeholder, className }: Props) {
  const { draft, startedHere, conflict } = editing
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    // After a failed save the field comes back on its own. By then the person may be typing elsewhere.
    if (!startedHere || (document.activeElement && document.activeElement !== document.body)) return
    input.current?.focus()
    input.current?.select()
  }, [startedHere])

  if (!draft) return null

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && !conflict) {
      event.preventDefault()
      void editing.save()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      editing.discard()
    }
  }
  const onBlur = (event: FocusEvent) => {
    // The window lost the focus, and the field did not.
    if (document.activeElement === event.target) return
    if (draft.status !== 'failed' && !conflict) void editing.save()
  }

  return (
    <div className={cn('min-w-0', className)}>
      {conflict && <ValueConflict field={field} editing={editing} />}
      <input
        ref={input}
        aria-label={FIELD_LABELS[field]}
        aria-invalid={draft.status === 'failed' || undefined}
        value={draft.text}
        placeholder={placeholder}
        onChange={event => editing.change(event.target.value)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        className={cn(
          'w-full rounded border border-(--color-accent) bg-(--color-surface-hi) px-2 py-0.5 text-(--color-fg) outline-none placeholder:text-(--color-fg-subtle)',
          draft.status === 'failed' && 'border-(--color-danger)',
        )}
      />
      {draft.status === 'failed' && <p role="alert" className="mt-1 text-xs text-(--color-danger-fg)">{draft.error}</p>}
    </div>
  )
}

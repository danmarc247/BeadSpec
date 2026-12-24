import type { ReactNode } from 'react'
import { readable } from '../../lib/issueChanges'
import { FIELD_LABELS, type IssueField } from '../../lib/issueFields'
import { onDemand } from '../onDemand'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { keepFocus } from './MarkdownField'
import type { FieldEditing } from './useFieldDraft'

/** The comparison is needed rarely, so it is not in the first load. */
export const OtherVersion = onDemand(async () => (await import('./OtherVersion')).OtherVersion)

/** A message about a field that needs a decision, with its buttons. */
export function FieldNotice({ message, children }: { message: string; children: ReactNode }) {
  return (
    <div role="alert" className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-(--color-danger) px-3 py-2 text-sm text-(--color-fg)">
      <Icon name="TriangleAlert" size="sm" className="shrink-0 text-(--color-danger)" />
      <span className="min-w-0 flex-1 basis-56">{message}</span>
      {children}
    </div>
  )
}

/** The same text was changed here and elsewhere. The editor below this holds the typed version. */
export function TextConflict({ field, editing }: { field: IssueField; editing: FieldEditing }) {
  return (
    <>
      <FieldNotice message={`${FIELD_LABELS[field]} was changed elsewhere while you were editing. Nothing was overwritten.`}>
        <Button variant="secondary" size="xs" onMouseDown={keepFocus} onClick={editing.keepMine}>Use mine</Button>
        <Button variant="secondary" size="xs" onMouseDown={keepFocus} onClick={editing.discard}>Use the other version</Button>
        <Button variant="ghost" size="xs" onMouseDown={keepFocus} onClick={editing.merge}>Merge by hand</Button>
      </FieldNotice>
      <OtherVersion mine={editing.draft?.text ?? ''} other={editing.current} />
    </>
  )
}

/** The same for a short value: both are named, and one is chosen. */
export function ValueConflict({ field, editing }: { field: IssueField; editing: FieldEditing }) {
  const { draft, current } = editing
  if (!draft) return null
  const name = (value: string) => {
    // Text that cannot be read as a value is shown as it was typed.
    try { return value ? readable(field, value) : 'empty' } catch { return value }
  }
  const mine = field === 'estimate' ? draft.text || 'empty' : name(draft.text)
  return (
    <FieldNotice message={`Changed elsewhere in the meantime. You entered: ${mine}. Now in the issue: ${name(current)}.`}>
      <Button variant="secondary" size="xs" onMouseDown={keepFocus} onClick={editing.keepMine}>Use mine</Button>
      <Button variant="secondary" size="xs" onMouseDown={keepFocus} onClick={editing.discard}>Keep the other</Button>
    </FieldNotice>
  )
}

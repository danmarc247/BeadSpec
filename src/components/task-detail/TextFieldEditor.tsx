import { useEffect, useRef, type FocusEvent, type KeyboardEvent } from 'react'
import type { TaskDetail } from '../../bindings'
import { FIELD_LABELS, type TextField } from '../../lib/issueFields'
import { useWebEditor } from '../../hooks/useWebEditor'
import { useIsViewOnly } from '../../hooks/useProjectPermission'
import { viewOnlyExplanation } from '../../lib/projectGovernance'
import { formatCombo, isMac } from '../../lib/shortcuts'
import type { FieldDraft } from '../../stores/fieldDrafts'
import { MarkdownView } from '../markdown/MarkdownView'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { FieldNotice, OtherVersion, TextConflict } from './FieldConflict'
import { keepFocus, MarkdownField } from './MarkdownField'
import { useFieldDraft, type FieldEditing } from './useFieldDraft'

const PLACEHOLDERS: Record<TextField, string> = {
  description: 'Describe the issue in markdown',
  acceptance_criteria: 'What has to be true before this issue can be closed',
  design: 'How it is going to be done',
  notes: 'What was found out or decided during the work',
}

interface Props {
  task: TaskDetail
  project: string
  field: TextField
  /** The user asked for this field, so its editor takes the keyboard. */
  focusOnOpen?: boolean
  onOpenImpact?: (symbol: string) => void
}

/** Shows a text of an issue as markdown, and edits its source as plain text. An empty one is offered elsewhere, except for the description. */
export function TextFieldEditor({ task, project, field, focusOnOpen = false, onOpenImpact }: Props) {
  const editing = useFieldDraft(task, project, field)
  const editor = useWebEditor(project) && field === 'description'
  const isViewOnly = useIsViewOnly(project) && !editor
  const { draft, current } = editing
  const label = FIELD_LABELS[field]
  const editButton = useRef<HTMLButtonElement>(null)
  const wasEditing = useRef(draft !== null)

  useEffect(() => {
    // Closing the editor removes the focused field. Keep keyboard users where they were.
    if (!draft && wasEditing.current && document.activeElement === document.body) editButton.current?.focus()
    wasEditing.current = draft !== null
  }, [draft])

  if (!draft && !current && field !== 'description') return null

  return (
    <section aria-label={label} data-tour={`issue-field-${field}`}>
      <div className="mb-3 flex h-7 items-center gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-(--color-fg-subtle)">{label}</h3>
        <span role="status" className="text-xs text-(--color-fg-muted)">{editing.statusText}</span>
        {!draft && current && (
          <Button
            ref={editButton} variant="ghost" size="xs" className="ml-auto"
            disabled={isViewOnly}
            title={isViewOnly ? viewOnlyExplanation() : undefined}
            onClick={editing.start} leadingIcon={<Icon name="Pencil" size="sm" />}
            aria-label={field === 'description' ? undefined : `Edit ${label.toLowerCase()}`}
          >
            Edit
          </Button>
        )}
      </div>

      {!isViewOnly && draft ? (
        <DraftEditor
          field={field} draft={draft} editing={editing} project={project} focusOnOpen={focusOnOpen || editing.startedHere} onOpenImpact={onOpenImpact}
        />
      ) : current ? (
        <MarkdownView source={current} project={project} onOpenImpact={onOpenImpact} />
      ) : (
        <Button
          ref={editButton} variant="secondary" size="sm"
          disabled={isViewOnly}
          title={isViewOnly ? viewOnlyExplanation() : undefined}
          onClick={editing.start} leadingIcon={<Icon name="Plus" size="sm" />}
        >
          Add a description
        </Button>
      )}
    </section>
  )
}

/** The summary of a symbol belongs to the preview, although it is rendered outside of it. */
const isMentionPopover = (target: EventTarget | null) => target instanceof Element && target.closest('[data-mention-popover]') !== null

interface DraftEditorProps {
  field: TextField
  draft: FieldDraft
  editing: FieldEditing
  project: string
  focusOnOpen: boolean
  onOpenImpact?: (symbol: string) => void
}

function DraftEditor({ field, draft, editing, project, focusOnOpen, onOpenImpact }: DraftEditorProps) {
  const { conflict, discard } = editing
  const saving = draft.status === 'saving'
  const isMerging = draft.other !== undefined && !conflict
  const save = () => void editing.save()

  const handleKeys = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      discard()
    } else if ((event.metaKey || event.ctrlKey) && (event.key === 'Enter' || event.key.toLowerCase() === 's')) {
      event.preventDefault()
      save()
    }
  }

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget
    if (event.currentTarget.contains(next) || isMentionPopover(next)) return
    // A failed save, a conflict and a merge wait for the user.
    if (draft.status === 'failed' || conflict || isMerging) return
    // When only the window lost focus, the field is still the active element: save, and keep editing.
    void editing.save(document.activeElement !== event.target)
  }

  return (
    <div onBlur={handleBlur}>
      {draft.status === 'failed' && !conflict && (
        <FieldNotice message={`Could not save: ${draft.error}. Your text is kept here.`}>
          <Button variant="secondary" size="xs" onMouseDown={keepFocus} onClick={save}>Try again</Button>
        </FieldNotice>
      )}
      {conflict && <TextConflict field={field} editing={editing} />}
      {isMerging && <OtherVersion mine={draft.text} other={draft.other ?? ''} />}
      <MarkdownField
        label={`${FIELD_LABELS[field]}, markdown source`}
        value={draft.text}
        onChange={editing.change}
        project={project}
        placeholder={PLACEHOLDERS[field]}
        focusOnOpen={focusOnOpen}
        onKeyDown={handleKeys}
        onOpenImpact={onOpenImpact}
      >
        <Button variant="ghost" size="xs" onMouseDown={keepFocus} onClick={discard} disabled={saving}>Cancel</Button>
        <Button variant="primary" size="xs" onMouseDown={keepFocus} onClick={save} disabled={conflict} loading={saving}>Save</Button>
      </MarkdownField>

      <p className="mt-1.5 text-xs text-(--color-fg-muted)">
        {isMerging
          ? 'Take over what you need from the version above. Saving replaces it with your text.'
          : `Markdown. ${formatCombo('mod+enter', isMac())} saves, Esc cancels.`}
      </p>
    </div>
  )
}

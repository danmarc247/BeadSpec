import { useEffect, useRef, type FocusEvent, type KeyboardEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  draftKey, editDraft, getDraft, isDirty, restoreDraft, saveDraft, setDraft, startDraft, useDescriptionDrafts,
  type DescriptionDraft,
} from '../../stores/descriptionDrafts'
import { formatCombo, isMac } from '../../lib/shortcuts'
import { MarkdownView } from '../markdown/MarkdownView'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/useToast'
import { keepFocus, MarkdownField } from './MarkdownField'

interface Props {
  taskId: string
  project: string
  description: string | null
  onOpenImpact?: (symbol: string) => void
}

/** Shows a description as markdown, and edits its source as plain text. */
export function DescriptionEditor({ taskId, project, description, onOpenImpact }: Props) {
  const current = description ?? ''
  const key = draftKey(project, taskId)
  const draft = useDescriptionDrafts(s => s.drafts[key])
  const justSaved = useDescriptionDrafts(s => s.justSaved === key)
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const mounted = useRef(true)
  const editButton = useRef<HTMLButtonElement>(null)
  // True only after the user asks to edit here, so that a reopened draft does not grab the keyboard.
  const takeFocus = useRef(false)
  const wasEditing = useRef(!!draft)

  const edit = () => {
    takeFocus.current = true
    startDraft(key, current)
  }

  const save = async (close: boolean) => {
    const outcome = await saveDraft(queryClient, project, taskId, { close })
    if (!mounted.current && (outcome === 'failed' || outcome === 'conflict')) {
      toast(`The description of ${taskId} was not saved. Open the issue to finish; your text is kept.`, { duration: 10_000 })
    }
  }

  const discard = () => {
    const discarded = getDraft(key)
    if (!discarded || discarded.status === 'saving') return
    setDraft(key, null)
    if (isDirty(discarded)) toast('Description changes discarded', { undoFn: () => void undoDiscard(discarded) })
  }

  const undoDiscard = async (discarded: DescriptionDraft) => {
    if (await restoreDraft(project, taskId, discarded)) return
    toast(`${taskId} has newer unsaved changes. Save or cancel them, then undo.`, {
      undoFn: () => void undoDiscard(discarded), duration: 15_000,
    })
  }

  // Leaving by keyboard or by closing the tab does not always blur the text area first.
  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (getDraft(key)?.status === 'editing') void saveRef.current(true)
    }
  }, [key])

  // Follow outside changes as long as nothing the user typed would be lost.
  const canFollow = draft && draft.status !== 'saving' && draft.base !== current && (!isDirty(draft) || draft.text === current)
  useEffect(() => {
    if (canFollow) setDraft(key, { text: current, base: current, status: 'editing' })
  }, [canFollow, key, current])

  useEffect(() => {
    // Closing the editor removes the focused field. Keep keyboard users where they were.
    if (!draft && wasEditing.current && document.activeElement === document.body) editButton.current?.focus()
    wasEditing.current = !!draft
  }, [draft])

  return (
    <section aria-label="Description">
      <div className="mb-3 flex h-7 items-center gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-(--color-fg-subtle)">Description</h3>
        <span role="status" className="text-xs text-(--color-fg-muted)">{statusText(draft, justSaved)}</span>
        {!draft && current && (
          <Button ref={editButton} variant="ghost" size="xs" className="ml-auto" onClick={edit} leadingIcon={<Icon name="Pencil" size="sm" />}>
            Edit
          </Button>
        )}
      </div>

      {draft ? (
        <DraftEditor
          draft={draft}
          latest={current}
          project={project}
          focusOnOpen={takeFocus.current}
          onChange={text => editDraft(key, text)}
          onSave={close => void save(close)}
          onDiscard={discard}
          onOverwrite={() => { setDraft(key, { ...draft, base: current }); void save(true) }}
          onOpenImpact={onOpenImpact}
        />
      ) : current ? (
        <MarkdownView source={current} project={project} onOpenImpact={onOpenImpact} />
      ) : (
        <Button ref={editButton} variant="secondary" size="sm" onClick={edit} leadingIcon={<Icon name="Plus" size="sm" />}>
          Add a description
        </Button>
      )}
    </section>
  )
}

function statusText(draft: DescriptionDraft | undefined, justSaved: boolean) {
  if (draft?.status === 'saving') return 'Saving…'
  if (draft?.status === 'failed') return 'Not saved'
  if (draft && isDirty(draft)) return 'Unsaved changes'
  return justSaved ? 'Saved' : ''
}

/** The summary of a symbol belongs to the preview, although it is rendered outside of it. */
const isMentionPopover = (target: EventTarget | null) => target instanceof Element && target.closest('[data-mention-popover]') !== null

interface DraftEditorProps {
  draft: DescriptionDraft
  /** The stored description, which may have changed since the draft was started. */
  latest: string
  project: string
  focusOnOpen: boolean
  onChange: (text: string) => void
  onSave: (close: boolean) => void
  onDiscard: () => void
  onOverwrite: () => void
  onOpenImpact?: (symbol: string) => void
}

function DraftEditor({ draft, latest, project, focusOnOpen, onChange, onSave, onDiscard, onOverwrite, onOpenImpact }: DraftEditorProps) {
  const saving = draft.status === 'saving'
  const conflict = !saving && isDirty(draft) && latest !== draft.base

  const handleKeys = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onDiscard()
    } else if ((event.metaKey || event.ctrlKey) && (event.key === 'Enter' || event.key.toLowerCase() === 's')) {
      event.preventDefault()
      onSave(true)
    }
  }

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget
    if (event.currentTarget.contains(next) || isMentionPopover(next)) return
    // A failed save or a conflict needs a decision from the user.
    if (draft.status === 'failed' || conflict) return
    // When only the window lost focus, the field is still the active element: save, and keep editing.
    onSave(document.activeElement !== event.target)
  }

  return (
    <div onBlur={handleBlur}>
      {draft.status === 'failed' && !conflict && (
        <Notice message={`Could not save: ${draft.error}. Your text is kept here.`}>
          <Button variant="secondary" size="xs" onMouseDown={keepFocus} onClick={() => onSave(true)}>Try again</Button>
        </Notice>
      )}
      {conflict && (
        <Notice message="This description was changed somewhere else while you were editing. Nothing has been overwritten.">
          <Button variant="secondary" size="xs" onMouseDown={keepFocus} onClick={onOverwrite}>Replace it with mine</Button>
          <Button variant="ghost" size="xs" onMouseDown={keepFocus} onClick={onDiscard}>Discard mine</Button>
          <details className="w-full">
            <summary className="cursor-pointer text-xs">Show the other version</summary>
            <div className="mt-2 rounded border border-(--color-border) p-3">
              {latest ? <MarkdownView source={latest} project={project} /> : 'The other version is empty.'}
            </div>
          </details>
        </Notice>
      )}
      <MarkdownField
        label="Description, markdown source"
        value={draft.text}
        onChange={onChange}
        project={project}
        placeholder="Describe the issue in markdown"
        focusOnOpen={focusOnOpen}
        onKeyDown={handleKeys}
        onOpenImpact={onOpenImpact}
      >
        <Button variant="ghost" size="xs" onMouseDown={keepFocus} onClick={onDiscard} disabled={saving}>Cancel</Button>
        <Button variant="primary" size="xs" onMouseDown={keepFocus} onClick={() => onSave(true)} disabled={conflict} loading={saving}>Save</Button>
      </MarkdownField>

      <p className="mt-1.5 text-xs text-(--color-fg-muted)">Markdown. {formatCombo('mod+enter', isMac())} saves, Esc cancels.</p>
    </div>
  )
}

function Notice({ message, children }: { message: string; children: React.ReactNode }) {
  return (
    <div role="alert" className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-(--color-danger) px-3 py-2 text-sm text-(--color-fg)">
      <Icon name="TriangleAlert" size="sm" className="text-(--color-danger)" />
      <span className="flex-1">{message}</span>
      {children}
    </div>
  )
}

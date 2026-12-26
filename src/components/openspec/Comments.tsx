import { useEffect, useRef, useState } from 'react'
import type { ReviewComment } from '../../bindings'
import { cn } from '../../lib/cn'
import { formatRelative } from '../../lib/format/date'
import { draftId, useSpecDrafts, type DraftTarget } from '../../stores/specDrafts'
import { Button } from '../ui/Button'
import { useToast } from '../../stores/toasts'
import type { ReviewActions } from '../../hooks/useSpecReview'
import { Key, Notice } from './parts'

interface TextFormProps {
  id: string
  label: string
  placeholder?: string
  saveLabel: string
  /** Resolves to false when saving failed. The text then stays. */
  onSave: (text: string) => Promise<boolean>
  className?: string
  rows?: number
  /** Text that saving would not change. */
  original?: string
  problem?: string | null
}

/** A text field whose text survives scrolling and leaving the page. */
export function DraftForm({ id, label, placeholder, saveLabel, onSave, className, rows = 3, original = '', problem = null }: TextFormProps) {
  const text = useSpecDrafts(state => state.drafts[id]?.text ?? '')
  const setDraft = useSpecDrafts(state => state.setDraft)
  const removeDraft = useSpecDrafts(state => state.removeDraft)
  const [saving, setSaving] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { field.current?.focus({ preventScroll: true }) }, [])

  const canSave = text.trim() !== '' && text !== original && !problem && !saving
  const save = async () => {
    if (!canSave) return
    setSaving(true)
    const saved = await onSave(text)
    setSaving(false)
    if (saved) removeDraft(id)
  }

  return (
    <div className="@container space-y-2">
      <textarea
        ref={field}
        aria-label={label}
        aria-invalid={!!problem}
        placeholder={placeholder}
        rows={rows}
        value={text}
        onChange={event => setDraft(id, { ...useSpecDrafts.getState().drafts[id], text: event.target.value })}
        onKeyDown={event => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            void save()
          } else if (event.key === 'Escape') {
            event.stopPropagation()
            // Escape never throws text away. Cancel does.
            if (text.trim() === original.trim()) removeDraft(id)
            else field.current?.blur()
          }
        }}
        className={cn(
          'block w-full resize-y rounded-md border border-(--color-border-control) bg-(--color-bg) px-3 py-2 text-sm text-(--color-fg) placeholder:text-(--color-fg-subtle)',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--color-accent)',
          className,
        )}
      />
      {problem && <Notice tone="warning" role="status">{problem}</Notice>}
      <div className="flex items-center gap-2">
        <Button variant="primary" size="xs" loading={saving} disabled={!canSave} onClick={() => void save()}>{saveLabel}</Button>
        <Button variant="ghost" size="xs" disabled={saving} onClick={() => removeDraft(id)}>Cancel</Button>
        <span className="ml-auto hidden items-center gap-1 text-xs text-(--color-fg-subtle) @sm:flex"><Key>Ctrl</Key><Key>Enter</Key> saves</span>
      </div>
    </div>
  )
}

interface CommentsProps {
  project: string
  change: string
  requirement: string
  /** Shows comments on this example, or on the whole requirement when null. */
  scenario: string | null
  comments: ReviewComment[]
  actions: ReviewActions
}

export function Comments({ project, change, requirement, scenario, comments, actions }: CommentsProps) {
  const [showResolved, setShowResolved] = useState(false)
  const newId = draftId(project, change, requirement, { kind: 'comment', scenario })
  const isWriting = useSpecDrafts(state => newId in state.drafts)
  const resolved = comments.filter(comment => comment.resolved)
  const shown = showResolved ? comments : comments.filter(comment => !comment.resolved)
  if (comments.length === 0 && !isWriting) return null

  return (
    <div className="mt-2 space-y-2">
      {shown.map(comment => (
        <Comment key={comment.id} comment={comment} actions={actions} namesExample={scenario === null} idFor={target => draftId(project, change, requirement, target)} />
      ))}
      {resolved.length > 0 && (
        <Button variant="link" size="xs" className="px-0 h-5 text-(--color-fg-muted)" onClick={() => setShowResolved(!showResolved)}>
          {showResolved ? 'Hide resolved' : `Show ${resolved.length} resolved`}
        </Button>
      )}
      {isWriting && (
        <DraftForm
          id={newId}
          label={scenario ? `Comment on example ${scenario}` : 'Comment on this requirement'}
          placeholder={scenario ? 'What should change in this example?' : 'What should change?'}
          saveLabel="Add comment"
          onSave={body => actions.update({ action: 'add_comment', requirement, scenario, body: body.trim() })}
        />
      )}
    </div>
  )
}

export function Comment({ comment, actions, idFor, namesExample = false }: {
  comment: ReviewComment; actions: ReviewActions; idFor?: (target: DraftTarget) => string; namesExample?: boolean
}) {
  const { toast } = useToast()
  const id = idFor?.({ kind: 'existing', id: comment.id })
  const isEditing = useSpecDrafts(state => !!id && id in state.drafts)
  const setDraft = useSpecDrafts(state => state.setDraft)
  const { requirement, scenario, body } = comment

  const remove = async () => {
    if (await actions.update({ action: 'delete_comment', id: comment.id })) {
      toast('Comment deleted', { undoFn: () => void actions.update({ action: 'add_comment', requirement, scenario, body }) })
    }
  }

  return (
    <article aria-label="Comment" className="rounded-md border border-(--color-border) bg-(--color-surface-hi)/50 px-3 py-2">
      {isEditing && id ? (
        <DraftForm
          id={id} label="Edit comment" saveLabel="Save" original={body}
          onSave={text => actions.update({ action: 'edit_comment', id: comment.id, body: text.trim() })}
        />
      ) : (
        <>
          {namesExample && scenario && <p className="mb-0.5 text-xs text-(--color-fg-subtle)">On example “{scenario}”</p>}
          <p className={cn('whitespace-pre-wrap break-words text-sm leading-5 text-(--color-fg)', comment.resolved && 'text-(--color-fg-subtle)')}>{body}</p>
          <div className="mt-1 flex items-center gap-1 text-xs text-(--color-fg-subtle)">
            <span className="mr-auto">{comment.resolved ? 'Resolved, ' : ''}{formatRelative(comment.created_at * 1000)}</span>
            <Button variant="ghost" size="xs" className="h-6 px-1.5" onClick={() => void actions.update({ action: 'resolve_comment', id: comment.id, resolved: !comment.resolved })}>
              {comment.resolved ? 'Reopen' : 'Resolve'}
            </Button>
            {id && !comment.resolved && <Button variant="ghost" size="xs" className="h-6 px-1.5" onClick={() => setDraft(id, { text: body })}>Edit</Button>}
            <Button variant="ghost" size="xs" className="h-6 px-1.5" onClick={() => void remove()}>Delete</Button>
          </div>
        </>
      )}
    </article>
  )
}

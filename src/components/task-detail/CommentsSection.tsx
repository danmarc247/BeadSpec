import { useId, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { commands, unwrap } from '../../ipc'
import type { HistoryEntry } from '../../bindings'
import { errorMessage } from '../../lib/errorMessage'
import { useWebEditor } from '../../hooks/useWebEditor'
import { useIsViewOnly } from '../../hooks/useProjectPermission'
import { viewOnlyExplanation } from '../../lib/projectGovernance'
import { formatAbsolute } from '../../lib/format/date'
import { formatCombo, isMac } from '../../lib/shortcuts'
import { useTextDraft } from '../../stores/textDrafts'
import { useToast } from '../../stores/toasts'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

function EmptyStateInline({ iconName, title, description }: { iconName: string; title: string; description?: string }) {
  return (
    <div className="flex items-center gap-3 py-3 text-(--color-fg-subtle)">
      <Icon name={iconName as Parameters<typeof Icon>[0]['name']} size="sm" className="w-4 h-4 flex-shrink-0 opacity-50" />
      <div>
        <span className="text-sm text-(--color-fg-muted)">{title}</span>
        {description && <p className="text-xs text-(--color-fg-subtle) mt-0.5">{description}</p>}
      </div>
    </div>
  )
}

interface Props { taskId: string; project: string }

export function CommentsSection({ taskId, project }: Props) {
  const noteId = useId()
  const [submitting, setSubmitting] = useState(false)
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const editor = useWebEditor(project)
  const isViewOnly = useIsViewOnly(project) && !editor

  const [draft, setDraft] = useTextDraft(`comment\n${project}\n${taskId}`)

  const { data: history = [], error, refetch } = useQuery<HistoryEntry[]>({
    queryKey: ['task-history', project, taskId],
    queryFn: () => unwrap(commands.getTaskHistory(project, taskId)),
    enabled: !!project && !!taskId,
    staleTime: 30_000,
  })

  const comments = history.filter(e => e.entry_type === 'comment')

  const submit = async () => {
    if (isViewOnly || submitting || !draft.trim()) return
    setSubmitting(true)
    try {
      await unwrap(commands.addComment(project, taskId, draft))
      setDraft('')
      queryClient.invalidateQueries({ queryKey: ['task-history', project, taskId] })
    } catch (e) {
      toast(`Failed to add comment: ${e}`)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mt-4 pt-4 border-t border-(--color-border)">
      <div className="text-xs text-(--color-fg-subtle) uppercase tracking-wider mb-3">Comments</div>

      {error && (
        <div role="alert" className="mb-3 flex flex-wrap items-center gap-2 text-xs text-(--color-danger-fg)">
          Comments could not be loaded: {errorMessage(error)}
          <Button size="xs" onClick={() => void refetch()}>Try again</Button>
        </div>
      )}

      {!error && comments.length === 0 && (
        <EmptyStateInline iconName="MessageSquare" title="No comments yet" description="Add context for collaborators or future you." />
      )}

      {comments.map(c => (
        <div key={c.id} className="flex gap-3 mb-3">
          <div className="w-6 h-6 rounded-full bg-(--color-surface-hi) flex-shrink-0 flex items-center justify-center text-xs text-(--color-fg-muted) font-medium">
            {c.actor?.[0]?.toUpperCase() ?? '?'}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-baseline gap-2 mb-1">
              <span className="text-xs font-medium text-(--color-fg-muted)">{c.actor}</span>
              <span className="text-xs text-(--color-fg-subtle)">
                {formatAbsolute(c.timestamp)}
              </span>
            </div>
            <div className="text-sm text-(--color-fg-muted) whitespace-pre-wrap leading-relaxed bg-(--color-surface-hi)/50 rounded-lg px-3 py-2">
              {c.body}
            </div>
          </div>
        </div>
      ))}

      {/* Composer */}
      <p id={noteId} className="text-xs text-(--color-fg-subtle)">
        {isViewOnly ? viewOnlyExplanation() : 'A comment cannot be changed or deleted after sending.'}
      </p>
      <div className="flex gap-2 mt-2">
        <textarea
          aria-label="Add a comment"
          aria-describedby={noteId}
          rows={2}
          value={draft}
          disabled={isViewOnly}
          readOnly={submitting}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) void submit() }}
          placeholder={isViewOnly ? 'Comments are disabled in View only mode.' : `Add a comment… (${formatCombo('mod+enter', isMac())} to send)`}
          className="min-h-12 max-h-32 flex-1 resize-y rounded-lg border border-(--color-border-control) bg-(--color-surface-hi) px-3 py-2 text-sm text-(--color-fg) placeholder:text-(--color-fg-subtle) disabled:opacity-60"
        />
        <Button
          variant="primary"
          onClick={submit}
          disabled={isViewOnly || submitting || !draft.trim()}
          title={isViewOnly ? viewOnlyExplanation() : undefined}
          className="self-end"
        >
          {submitting ? '…' : 'Send'}
        </Button>
      </div>
    </div>
  )
}

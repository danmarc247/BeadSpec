import { useMemo, useState } from 'react'
import type { ReviewUpdate, SpecReview } from '../../bindings'
import {
  AUTO_REVIEW_CONFIG_SNIPPET,
  checkAnchorHealth,
  computeArtifactChanges,
  primaryReviewAction,
} from '../../lib/openspec/reviewLoop'
import { useCopyFeedback } from '../../lib/usability/useCopyFeedback'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

interface ReviewLoopPanelProps {
  change: string
  review: SpecReview
  documents: ReadonlyArray<{ path: string; text: string }>
  canWrite: boolean
  onUpdate: (update: ReviewUpdate) => Promise<unknown>
}

/**
 * Turn-based human↔agent OpenSpec review loop (inspired by SpecTater):
 * - Selection-anchored inline comments with stale/re-anchor & orphaned detection
 * - "What changed" diff against the last submitted review batch snapshot
 * - Adaptive single primary action button (Send & End / Approve / Resume review)
 * - Copyable `openspec/config.yaml` auto-review snippet
 */
export function ReviewLoopPanel({
  change,
  review,
  documents,
  canWrite,
  onUpdate,
}: ReviewLoopPanelProps) {
  const [selectedDocPath, setSelectedDocPath] = useState(documents[0]?.path ?? '')
  const activeDocPath = documents.some(d => d.path === selectedDocPath)
    ? selectedDocPath
    : (documents[0]?.path ?? '')
  const [quote, setQuote] = useState('')
  const [lineStart, setLineStart] = useState(1)
  const [commentBody, setCommentBody] = useState('')
  const [summary, setSummary] = useState('')
  const [busy, setBusy] = useState(false)
  const [showDiff, setShowDiff] = useState(false)
  const [showAutoSnippet, setShowAutoSnippet] = useState(false)
  const { copiedKey, copy } = useCopyFeedback()

  const docMap = useMemo(() => {
    const m = new Map<string, string>()
    for (const d of documents) m.set(d.path, d.text)
    return m
  }, [documents])

  const pendingComments = useMemo(
    () => review.comments.filter(c => c.batch_id == null && !c.resolved),
    [review.comments],
  )
  const anchoredComments = useMemo(
    () => review.comments.filter(c => c.anchor != null),
    [review.comments],
  )
  const artifactDiffs = useMemo(
    () => computeArtifactChanges(review.artifact_snapshots ?? {}, documents),
    [review.artifact_snapshots, documents],
  )

  const primary = primaryReviewAction(
    review.review_state ?? 'open',
    pendingComments.length,
    summary.trim().length > 0,
  )

  const snapshotsPayload = useMemo(() => {
    const out: Record<string, string> = {}
    for (const doc of documents) out[doc.path] = doc.text
    return out
  }, [documents])

  const handleAddInlineComment = async (submitImmediately = false) => {
    const cleanQuote = quote.trim()
    const cleanBody = commentBody.trim()
    if (!cleanQuote || !cleanBody || !canWrite || !activeDocPath) return
    setBusy(true)
    try {
      await onUpdate({
        action: 'add_selection_comment',
        requirement: activeDocPath,
        anchor: {
          path: activeDocPath,
          quote: cleanQuote,
          prefix: '',
          suffix: '',
          line_start: Math.max(1, lineStart),
          line_end: Math.max(1, lineStart + cleanQuote.split('\n').length - 1),
        },
        body: cleanBody,
      })
      setQuote('')
      setCommentBody('')
      if (submitImmediately) {
        await onUpdate({
          action: 'submit_review_batch',
          summary: summary.trim() || null,
          end_after: false,
          snapshots: snapshotsPayload,
        })
        setSummary('')
      }
    } finally {
      setBusy(false)
    }
  }

  const handlePrimaryAction = async () => {
    if (!canWrite) return
    setBusy(true)
    try {
      if (primary === 'resume') {
        await onUpdate({ action: 'set_review_state', state: 'open' })
      } else if (primary === 'approve') {
        await onUpdate({ action: 'set_review_state', state: 'approved' })
      } else {
        await onUpdate({
          action: 'submit_review_batch',
          summary: summary.trim() || null,
          end_after: true,
          snapshots: snapshotsPayload,
        })
        setSummary('')
      }
    } finally {
      setBusy(false)
    }
  }

  const handleSubmitBatchOnly = async () => {
    if (!canWrite || (pendingComments.length === 0 && !summary.trim())) return
    setBusy(true)
    try {
      await onUpdate({
        action: 'submit_review_batch',
        summary: summary.trim() || null,
        end_after: false,
        snapshots: snapshotsPayload,
      })
      setSummary('')
    } finally {
      setBusy(false)
    }
  }

  const stateBadge =
    review.review_state === 'approved'
      ? { label: 'Approved', variant: 'success' as const }
      : review.review_state === 'ended'
        ? { label: 'Ended', variant: 'muted' as const }
        : { label: 'Open review', variant: 'info' as const }

  const primaryLabel =
    primary === 'resume'
      ? 'Resume review'
      : primary === 'approve'
        ? 'Approve'
        : 'Send & End'

  return (
    <section
      data-testid="review-loop-panel"
      className="flex flex-col gap-3 rounded-lg border border-(--color-border) bg-(--color-surface) p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Icon name="MessageSquare" size="sm" className="text-(--color-accent-text)" />
          <h3 className="text-sm font-semibold text-(--color-fg)">Agent Review Loop</h3>
          <Badge variant={stateBadge.variant}>{stateBadge.label}</Badge>
          {pendingComments.length > 0 && (
            <Badge variant="warning">{pendingComments.length} pending</Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {artifactDiffs.length > 0 && (
            <Button size="xs" variant="secondary" onClick={() => setShowDiff(v => !v)}>
              <Icon name="GitBranch" size="sm" />
              What changed ({artifactDiffs.length})
            </Button>
          )}
          <Button size="xs" variant="ghost" onClick={() => setShowAutoSnippet(v => !v)}>
            Auto-review config
          </Button>
          {canWrite && review.review_state === 'open' && (pendingComments.length > 0 || summary.trim().length > 0) && (
            <Button size="xs" variant="secondary" disabled={busy} onClick={() => void handleSubmitBatchOnly()}>
              Send batch
            </Button>
          )}
          {canWrite && review.review_state === 'open' && (
            <Button
              size="xs"
              variant="ghost"
              disabled={busy}
              onClick={() => void onUpdate({ action: 'set_review_state', state: 'ended' })}
            >
              End without approving
            </Button>
          )}
          {canWrite && (
            <Button size="xs" variant="primary" disabled={busy} onClick={() => void handlePrimaryAction()}>
              {primaryLabel}
            </Button>
          )}
        </div>
      </div>

      {showAutoSnippet && (
        <div className="rounded-md border border-(--color-border) bg-(--color-bg) p-3 text-xs">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-medium text-(--color-fg)">
              Add to <code className="font-mono">openspec/config.yaml</code> for automatic post-plan review:
            </span>
            <Button size="xs" variant="secondary" onClick={() => void copy('auto-review', AUTO_REVIEW_CONFIG_SNIPPET)}>
              {copiedKey === 'auto-review' ? 'Copied' : 'Copy snippet'}
            </Button>
          </div>
          <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-2xs text-(--color-fg-muted)">
            {AUTO_REVIEW_CONFIG_SNIPPET}
          </pre>
        </div>
      )}

      {showDiff && artifactDiffs.length > 0 && (
        <div className="flex flex-col gap-2 rounded-md border border-(--color-border) bg-(--color-bg) p-3 text-xs">
          <div className="font-medium text-(--color-fg)">Changes since last submitted batch</div>
          {artifactDiffs.map(file => (
            <div key={file.path} className="rounded border border-(--color-border) p-2">
              <div className="mb-1 flex items-center justify-between font-mono text-2xs">
                <span className="text-(--color-fg)">{file.path}</span>
                <span className="text-(--color-fg-subtle)">
                  +{file.added} / -{file.removed}
                </span>
              </div>
              <pre className="max-h-40 overflow-auto font-mono text-2xs leading-relaxed">
                {file.lines.slice(0, 40).map((l, idx) => (
                  <div
                    key={idx}
                    className={
                      l.kind === 'add'
                        ? 'text-(--color-success)'
                        : l.kind === 'remove'
                          ? 'text-(--color-danger)'
                          : 'text-(--color-fg-muted)'
                    }
                  >
                    {l.kind === 'add' ? '+ ' : l.kind === 'remove' ? '- ' : '  '}
                    {l.text}
                  </div>
                ))}
              </pre>
            </div>
          ))}
        </div>
      )}

      {canWrite && review.review_state === 'open' && (
        <div className="grid gap-2 rounded-md border border-(--color-border) bg-(--color-bg) p-3 text-xs">
          {documents.length > 0 && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Artifact file"
                  value={activeDocPath}
                  onChange={e => setSelectedDocPath(e.target.value)}
                  className="h-(--control-h-sm) rounded-sm border border-(--color-border-control) bg-(--color-surface) px-2 text-xs text-(--color-fg)"
                >
                  {documents.map(doc => (
                    <option key={doc.path} value={doc.path}>
                      {doc.path}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  aria-label="Line number"
                  value={lineStart}
                  onChange={e => setLineStart(Math.max(1, Number(e.target.value) || 1))}
                  className="h-(--control-h-sm) w-20 rounded-sm border border-(--color-border-control) bg-(--color-surface) px-2 text-xs text-(--color-fg)"
                />
                <input
                  type="text"
                  aria-label="Selected text quote"
                  placeholder="Paste or type selected line / quote from artifact…"
                  value={quote}
                  onChange={e => setQuote(e.target.value)}
                  className="h-(--control-h-sm) min-w-[12rem] flex-1 rounded-sm border border-(--color-border-control) bg-(--color-surface) px-2 text-xs text-(--color-fg)"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  aria-label="Inline comment"
                  placeholder="Add inline comment (Enter saves, Ctrl/Cmd+Enter saves & sends batch)…"
                  value={commentBody}
                  onChange={e => setCommentBody(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void handleAddInlineComment(e.metaKey || e.ctrlKey)
                    }
                  }}
                  className="h-(--control-h-sm) min-w-[14rem] flex-1 rounded-sm border border-(--color-border-control) bg-(--color-surface) px-2 text-xs text-(--color-fg)"
                />
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={busy || !quote.trim() || !commentBody.trim()}
                  onClick={() => void handleAddInlineComment(false)}
                >
                  Add comment
                </Button>
              </div>
            </>
          )}
          <input
            type="text"
            aria-label="General message to agent"
            placeholder="Optional general message for the agent (Ctrl/Cmd+Enter sends batch)…"
            value={summary}
            onChange={e => setSummary(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                void handleSubmitBatchOnly()
              }
            }}
            className="h-(--control-h-sm) w-full rounded-sm border border-(--color-border-control) bg-(--color-surface) px-2 text-xs text-(--color-fg)"
          />
        </div>
      )}

      {anchoredComments.length > 0 && (
        <div className="flex flex-col gap-2">
          {anchoredComments.map(c => {
            const anchor = c.anchor!
            const currentText = docMap.get(anchor.path) ?? ''
            const health = checkAnchorHealth(anchor, currentText)
            return (
              <div
                key={c.id}
                className="flex flex-col gap-1 rounded-md border border-(--color-border) bg-(--color-bg) p-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-mono text-2xs text-(--color-fg-subtle)">
                    <span>
                      {anchor.path}:{anchor.line_start}
                    </span>
                    {c.batch_id != null && <Badge variant="muted">Batch #{c.batch_id}</Badge>}
                    {health.status === 'stale' && <Badge variant="warning">Stale</Badge>}
                    {health.status === 'orphaned' && <Badge variant="danger">Orphaned</Badge>}
                  </div>
                  {canWrite && health.status === 'stale' && health.suggestedLineStart && (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() =>
                        void onUpdate({
                          action: 'reanchor_comment',
                          id: c.id,
                          anchor: {
                            ...anchor,
                            quote: health.suggestedQuote ?? anchor.quote,
                            line_start: health.suggestedLineStart!,
                            line_end: health.suggestedLineEnd ?? health.suggestedLineStart!,
                          },
                        })
                      }
                    >
                      Re-anchor to L{health.suggestedLineStart}
                    </Button>
                  )}
                </div>
                <blockquote className="border-l-2 border-(--color-accent-text) pl-2 font-mono text-2xs text-(--color-fg-subtle)">
                  {anchor.quote}
                </blockquote>
                <p className="text-(--color-fg)">{c.body}</p>
              </div>
            )
          })}
        </div>
      )}

      {review.batches && review.batches.length > 0 && (
        <div className="flex flex-col gap-1.5 border-t border-(--color-border) pt-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium text-(--color-fg-muted)">
              Submitted batches ({review.batches.length})
            </span>
            <Button
              size="xs"
              variant="ghost"
              onClick={() =>
                void copy(
                  'batch-json',
                  JSON.stringify(
                    {
                      change,
                      status: review.review_state === 'approved' ? 'approved' : 'batch',
                      batches: review.batches,
                    },
                    null,
                    2,
                  ),
                )
              }
            >
              {copiedKey === 'batch-json' ? 'Copied JSON' : 'Copy JSON for agent'}
            </Button>
          </div>
          {review.batches.map(batch => (
            <div key={batch.id} className="flex flex-col gap-1 rounded border border-(--color-border) p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-2xs text-(--color-fg)">
                  Batch #{batch.id} · {batch.comment_ids.length} comment(s)
                </span>
                <Badge
                  variant={
                    batch.agent_status === 'replied'
                      ? 'success'
                      : batch.agent_status === 'working'
                        ? 'info'
                        : 'warning'
                  }
                >
                  {batch.agent_status}
                </Badge>
              </div>
              {batch.summary && <p className="text-(--color-fg-muted)">{batch.summary}</p>}
              {batch.agent_reply && (
                <div className="rounded bg-(--color-surface-hi) p-2 text-(--color-fg)">
                  <span className="font-medium">Agent reply: </span>
                  {batch.agent_reply}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

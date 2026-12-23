import { useState } from 'react'
import type { ReviewEntry } from '../../bindings'
import { formatAbsolute } from '../../lib/format/date'
import { useGitViews } from '../../stores/moduleSettings'
import { Button } from '../ui/Button'
import { ReviewMarkdownViewer } from './ReviewMarkdownViewer'

function timestamp(epoch?: number | null) {
  if (!epoch) return ''
  return formatAbsolute(epoch * 1000, { includeTime: true })
}

export function ReviewRow({ review }: { review: ReviewEntry }) {
  const [open, setOpen] = useState(false)
  const gitViews = useGitViews()
  return (
    <div className="rounded border border-(--color-border) bg-(--color-bg)/40">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setOpen(v => !v)}
        className="flex h-auto w-full items-center justify-between gap-3 rounded-none px-3 py-2 text-left font-normal"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm text-(--color-fg-muted)">{review.title}</span>
          <span className="block truncate text-2xs text-(--color-fg-subtle)">
            {[gitViews && review.branch, gitViews && review.pr && `PR ${review.pr}`, timestamp(review.ts_epoch)]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
        <span className="shrink-0 rounded-sm bg-(--color-surface-hi) px-1.5 py-0.5 text-2xs text-(--color-fg-muted)">
          {review.kind_raw}
        </span>
      </Button>
      {open && <ReviewMarkdownViewer body={review.body} />}
    </div>
  )
}

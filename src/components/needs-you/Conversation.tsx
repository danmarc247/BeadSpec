import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { formatAbsolute, formatRelative } from '../../lib/format/date'
import { MarkdownView } from '../markdown/MarkdownView'
import { Button } from '../ui/Button'

const SHOWN = 4

/** The comments of an issue, the newest last. Says nothing when there are none. */
export function Conversation({ project, id }: { project: string; id: string }) {
  const [all, setAll] = useState(false)
  const { data, error, refetch } = useQuery({
    queryKey: ['task-history', project, id],
    queryFn: () => unwrap(commands.getTaskHistory(project, id)),
    staleTime: 30_000,
    retry: false,
  })
  if (error) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-(--color-danger-fg)">
        Comments could not be loaded: {errorMessage(error)}
        <Button size="xs" onClick={() => void refetch()}>Try again</Button>
      </div>
    )
  }
  const comments = data?.filter(entry => entry.entry_type === 'comment') ?? []
  if (comments.length === 0) return null
  const shown = all ? comments : comments.slice(-SHOWN)

  return (
    <section aria-label="Comments" className="space-y-3">
      <h3 className="text-xs font-medium text-(--color-fg-muted)">Comments</h3>
      {shown.length < comments.length && (
        <Button size="xs" variant="ghost" onClick={() => setAll(true)}>Show {comments.length - shown.length} earlier</Button>
      )}
      <ul className="space-y-3">
        {shown.map(comment => (
          <li key={comment.id} className="border-l border-(--color-border-strong) pl-3">
            <p className="text-xs text-(--color-fg-muted)">
              <span className="font-medium text-(--color-fg)">{comment.actor}</span>{' '}
              <time dateTime={comment.timestamp} title={formatAbsolute(comment.timestamp, { includeTime: true })}>{formatRelative(comment.timestamp)}</time>
            </p>
            <MarkdownView source={comment.body ?? ''} project={project} />
          </li>
        ))}
      </ul>
    </section>
  )
}

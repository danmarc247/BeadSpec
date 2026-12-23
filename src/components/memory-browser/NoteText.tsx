import { useQuery } from '@tanstack/react-query'
import type { NotesPlace } from '../../bindings'
import { useActiveProject } from '../../hooks/useProject'
import { rufloMemoryText } from '../../ipc'
import { Button } from '../ui/Button'

/** The text of a note, which Ruflo only gives note by note. */
export function NoteText({ note, place = 'project', className }: {
  note: { key: string; namespace: string }
  place?: NotesPlace
  className?: string
}) {
  const project = useActiveProject()
  const query = useQuery({
    queryKey: ['ruflo-memory', 'text', project, place, note.namespace, note.key],
    queryFn: () => rufloMemoryText(project!, place, note),
    enabled: !!project,
    retry: false,
  })
  if (query.error) return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-(--color-danger-fg)">
      <span>Could not load the text. {String(query.error)}</span>
      <Button size="xs" onClick={() => query.refetch()}>Try again</Button>
    </div>
  )
  if (query.data === undefined) return <div role="status" className="text-xs text-(--color-fg-subtle)">Loading…</div>
  return <pre className={className ?? 'whitespace-pre-wrap break-words font-sans text-xs text-(--color-fg-muted) select-text'}>{query.data}</pre>
}

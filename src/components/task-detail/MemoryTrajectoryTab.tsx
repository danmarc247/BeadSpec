import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { rufloMemoryList } from '../../ipc'
import { useActiveProject } from '../../hooks/useProject'
import { formatRelative } from '../../lib/format/date'
import { OUTCOME_PALETTE } from '../../lib/palettes'
import { NoteText } from '../memory-browser/NoteText'
import { parseMemoryKey } from '../memory-browser/parseMemoryKey'
import { Button } from '../ui/Button'

export function outcomeChipClass(outcome?: string) {
  const palette = OUTCOME_PALETTE[outcome ?? 'unknown'] ?? OUTCOME_PALETTE.unknown
  return `${palette.bg} ${palette.text} ${palette.border}`
}

/** What agents noted about their work on one issue. */
export function MemoryTrajectoryTab({ taskId }: { taskId: string }) {
  const project = useActiveProject()
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const query = useQuery({
    queryKey: ['ruflo-memory', 'trajectories', project],
    queryFn: () => rufloMemoryList(project!, 'project', 5000),
    enabled: !!project,
    retry: false,
  })
  const entries = useMemo(() => (query.data ?? [])
    .map(note => ({ note, facets: parseMemoryKey(note.key) }))
    .filter(({ facets }) => facets.type === 'trajectory' && facets.issue === taskId)
    .sort((a, b) => (b.note.updated_at ?? 0) - (a.note.updated_at ?? 0)), [query.data, taskId])

  if (query.error) return <div role="alert" className="px-4 py-3 text-xs text-(--color-danger-fg)">Could not load memories. {String(query.error)}</div>
  if (query.isLoading) return <div className="px-4 py-3 text-xs text-(--color-fg-subtle)">Loading…</div>
  if (entries.length === 0) return <div className="px-4 py-3 text-xs text-(--color-fg-subtle)">No trajectory memories yet — they appear as you work through openspec-beads-work.</div>

  return (
    <div className="divide-y divide-(--color-border)">
      {entries.map(({ note, facets }) => {
        const open = expanded.has(note.key)
        return (
          <div key={note.key}>
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={open}
              onClick={() => setExpanded(prev => {
                const next = new Set(prev)
                if (!next.delete(note.key)) next.add(note.key)
                return next
              })}
              className="h-auto w-full justify-start rounded-none border-0 px-4 py-3 text-left font-normal hover:bg-(--color-surface-hi)/20"
            >
              <span title={note.updated_at ? new Date(note.updated_at).toISOString() : undefined} className="text-xs text-(--color-fg-subtle)">{note.updated_at ? formatRelative(note.updated_at) : 'unknown'}</span>
              <span className={`rounded border px-1.5 py-0.5 text-2xs ${outcomeChipClass(facets.outcome)}`}>{facets.outcome ?? 'unknown'}</span>
            </Button>
            {open && <div className="px-4 pb-3"><NoteText note={note} /></div>}
          </div>
        )
      })}
    </div>
  )
}

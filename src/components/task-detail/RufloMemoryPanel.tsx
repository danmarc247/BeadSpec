import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { commands, unwrap } from '../../ipc'
import { useAppState } from '../../contexts/HashStateContext'
import { useActiveProject } from '../../hooks/useProject'
import { NoteText } from '../memory-browser/NoteText'
import { keyWithoutGit } from '../memory-browser/parseMemoryKey'
import { MemoryTrajectoryTab } from './MemoryTrajectoryTab'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

interface Props {
  taskId: string
  title: string
  labels: string[]
}

const SYSTEM_PREFIXES = ['branch:', 'worktree:', 'repo:', 'openspec:']

function buildSearchQuery(title: string, labels: string[]): string {
  const userLabels = labels.filter(l => !SYSTEM_PREFIXES.some(p => l.startsWith(p)))
  return [title, ...userLabels].filter(Boolean).join(' ')
}

export function RufloMemoryPanel({ taskId, title, labels }: Props) {
  const project = useActiveProject()
  const [open, setOpen] = useState(false)
  const [subTab, setSubTab] = useState<'search' | 'trajectory'>('search')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const { setState } = useAppState()
  const query = buildSearchQuery(title, labels)
  const search = useQuery({
    queryKey: ['ruflo-memory', 'search', project, query],
    queryFn: () => unwrap(commands.rufloMemorySearch(project!, query)),
    // Agents keep their own session records in "session".
    select: hits => hits.filter(hit => hit.namespace !== 'session'),
    enabled: open && subTab === 'search' && !!project && !!query,
    staleTime: 60_000,
    retry: false,
  })
  const memories = search.data ?? []

  return (
    <div className="overflow-hidden">
      {/* Section header */}
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="h-auto w-full justify-between rounded-none border-0 px-4 py-3 text-left font-normal hover:bg-(--color-surface-hi)/30"
      >
        <span className="text-xs font-medium text-(--color-fg-muted)">Related memories</span>
        <Icon
          name="ChevronDown"
          size="sm"
          className={`w-3.5 h-3.5 text-(--color-fg-subtle) transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          strokeWidth={2}
        />
      </Button>

      {open && (
        <div className="border-t border-(--color-border)/60">
          <div className="flex items-center justify-between border-b border-(--color-border)/40 px-4 py-2">
            <div className="flex rounded border border-(--color-border) p-0.5">
              {(['search', 'trajectory'] as const).map(tab => (
                <Button
                  key={tab}
                  variant="ghost"
                  size="xs"
                  onClick={() => setSubTab(tab)}
                  className={`h-auto rounded-sm border-0 px-2 py-0.5 text-2xs capitalize ${subTab === tab ? 'bg-(--color-surface-hi) text-(--color-fg)' : 'text-(--color-fg-subtle)'}`}
                >
                  {tab}
                </Button>
              ))}
            </div>
            <Button
              variant="link"
              size="xs"
              onClick={() => setState({ view: 'memory', memoryNamespace: `issue:${taskId}` })}
              className="h-auto px-0 py-0 text-2xs text-(--color-accent-text)"
            >
              Open in Memory browser
            </Button>
          </div>

          {subTab === 'trajectory' ? (
            <MemoryTrajectoryTab taskId={taskId} />
          ) : (
            <>
              {search.isLoading && (
                <div className="px-4 py-3 text-xs text-(--color-fg-subtle)">Loading…</div>
              )}
              {search.error && (
                <div role="alert" className="px-4 py-3 text-xs text-(--color-danger-fg)">Could not load memories. {String(search.error)}</div>
              )}
              {!search.isLoading && !search.error && memories.length === 0 && (
                <div className="px-4 py-2 text-xs text-(--color-fg-subtle)">No related memories found — they appear as Ruflo learns from this work.</div>
              )}
              <div className="divide-y divide-(--color-border)">
                {memories.map(hit => {
                  const id = `${hit.namespace} ${hit.key}`
                  const isExpanded = expanded.has(id)
                  return (
                    <div key={id}>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-expanded={isExpanded}
                        onClick={() => setExpanded(prev => {
                          const next = new Set(prev)
                          if (!next.delete(id)) next.add(id)
                          return next
                        })}
                        className="h-auto w-full flex-col items-start gap-1 rounded-none border-0 px-4 py-3 text-left font-normal hover:bg-(--color-surface-hi)/20"
                      >
                        <span className="flex max-w-full items-center gap-2">
                          <span className="truncate text-xs font-medium text-(--color-fg-muted)">{keyWithoutGit(hit.key)}</span>
                          {hit.namespace !== 'default' && <span className="shrink-0 text-2xs text-(--color-fg-subtle)">{hit.namespace}</span>}
                        </span>
                        {!isExpanded && <span className="whitespace-pre-wrap break-words text-xs text-(--color-fg-subtle)">{hit.preview}</span>}
                      </Button>
                      {isExpanded && <div className="px-4 pb-3"><NoteText note={hit} /></div>}
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

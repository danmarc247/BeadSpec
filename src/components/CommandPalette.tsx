import { useState, useEffect, useRef, useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { commands, unwrap } from '../ipc'
import { openAgentEnvironments } from './agent-environments/openGuide'
import { openSettingsPage } from './settings/SettingsDialog'
import { openHelp, topicPage, type HelpPage } from '../stores/help'
import { useViewTopic } from './help/useHelp'
import { useShortcut } from './shortcuts/useShortcut'
import { useAppState } from '../contexts/HashStateContext'
import { useActiveProject, useHasBeads } from '../hooks/useProject'
import { useOpenTask } from '../hooks/useOpenTask'
import { useViews } from './layout/useViews'
import { viewSelectionState } from './layout/viewSelection'
import { Dialog } from './ui/Dialog'
import { Button } from './ui/Button'
import { Icon } from './ui/Icon'

interface Result {
  type: 'task' | 'action' | 'view'
  id: string
  label: string
  sub?: string
  action: () => void
}

// Simple fuzzy match — true if all chars of query appear in order in str
function fuzzyMatch(str: string, query: string): boolean {
  if (!query) return true
  const s = str.toLowerCase()
  const q = query.toLowerCase()
  let qi = 0
  for (let i = 0; i < s.length && qi < q.length; i++) {
    if (s[i] === q[qi]) qi++
  }
  return qi === q.length
}

export function CommandPalette() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const { setState } = useAppState()
  const { openTask } = useOpenTask()
  const project = useActiveProject()
  const hasBeads = useHasBeads()
  const queryClient = useQueryClient()

  useShortcut('palette', () => { setOpen(true); setQuery(''); setDebouncedQuery(''); setSelected(0) })

  useEffect(() => {
    if (!query.trim()) {
      setDebouncedQuery('')
      return
    }
    const timer = setTimeout(() => setDebouncedQuery(query), 150)
    return () => clearTimeout(timer)
  }, [query])

  const { data: taskResults = [] } = useQuery({
    queryKey: ['search', project, debouncedQuery],
    queryFn: () => unwrap(commands.searchTasks(project!, debouncedQuery)),
    enabled: !!project && hasBeads && debouncedQuery.length > 0,
    staleTime: 5_000,
  })

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 10)
  }, [open])

  const close = useCallback(() => setOpen(false), [])

  const { views: visibleViews } = useViews()
  const viewTopic = useViewTopic()

  // The help takes the focus, so it has to wait until the palette has let go of it.
  const helpAfterClose = useRef<HelpPage | null>(null)
  const closeToHelp = (page: HelpPage) => { helpAfterClose.current = page; close() }
  const onCloseAutoFocus = (event: Event) => {
    const page = helpAfterClose.current
    if (!page) return
    helpAfterClose.current = null
    event.preventDefault()
    openHelp(page)
  }

  const viewLabels: Record<string, string> = {
    all: hasBeads ? 'All tasks' : 'Documents — open plan documents',
    focus: 'Focus view — my urgent tasks',
    ready: 'Ready to Start view',
    progress: 'Progress — plans, completion, and active work',
    health: 'Health — checks, formulas, sessions, and reviews',
    activity: 'Activity — workflow feed',
    processes: 'Code flows — GitNexus execution flows',
    memory: 'Memory — Ruflo memory browser',
    changes: 'OpenSpec — specs and changes browser',
    gascity: 'Gas City — agent teams and rigs',
  }

  const actions: Result[] = [
    {
      type: 'action', id: 'refresh', label: 'Refresh',
      action: () => { close(); queryClient.invalidateQueries() }
    },
    ...(hasBeads ? [{
      type: 'action' as const, id: 'new-task', label: 'Create new task',
      action: () => { close(); /* TODO: open new task form */ }
    }] : []),
    {
      type: 'action', id: 'coding-agents', label: 'Set up coding agents',
      action: () => { close(); openSettingsPage('agents') },
    },
    {
      type: 'action', id: 'agent-environments', label: 'Agent environments: T3 Code, Paseo, Herdr, Rex, Paradev, OpenChamber',
      action: () => { close(); openAgentEnvironments() },
    },
    {
      type: 'action', id: 'help', label: 'Help',
      action: () => closeToHelp(topicPage(viewTopic)),
    },
    {
      type: 'action', id: 'shortcuts', label: 'Keyboard shortcuts',
      action: () => closeToHelp({ kind: 'shortcuts' }),
    },
    ...visibleViews.map(v => ({
      type: 'view' as const,
      id: `view-${v.id}`,
      label: viewLabels[v.id] ?? v.label,
      action: () => { close(); setState(viewSelectionState(v.id)) },
    })),
  ]

  const filtered = actions.filter(r => fuzzyMatch(r.label, query))

  const taskActions: Result[] = taskResults.map(t => ({
    type: 'task' as const,
    id: t.id,
    label: t.title,
    sub: t.id,
    action: () => {
      close()
      openTask(t.id)
    },
  }))

  const allResults = [...filtered, ...taskActions]

  useEffect(() => { setSelected(0) }, [query])

  const runSelected = () => {
    allResults[selected]?.action()
  }

  const groupLabel = (type: Result['type']) =>
    type === 'task' ? 'Tasks' : type === 'action' ? 'Actions' : 'Views'

  const groups = ['action', 'view', 'task'] as const

  return (
    <Dialog.Root open={open} onOpenChange={(nextOpen) => { if (!nextOpen) close() }}>
      <Dialog.Content
        aria-label="Command palette"
        onCloseAutoFocus={onCloseAutoFocus}
        className="top-24 w-[560px] max-w-[calc(100vw-2rem)] -translate-y-0 p-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 duration-150 motion-reduce:animate-none motion-reduce:transition-none"
        onKeyDown={e => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSelected(s => Math.min(s + 1, allResults.length - 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setSelected(s => Math.max(s - 1, 0)) }
          if (e.key === 'Enter') { e.preventDefault(); runSelected() }
        }}
      >
        <div className="flex items-center px-4 border-b border-(--color-border)">
          <Icon name="Search" size="md" className="text-(--color-fg-subtle) mr-3" />
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search tasks, actions, views…"
            className="flex-1 bg-transparent py-3.5 text-sm text-(--color-fg) placeholder-neutral-500 outline-none"
          />
        </div>

        <div className="max-h-80 overflow-y-auto py-2">
          {allResults.length === 0 && (
            <div className="px-4 py-6 text-center text-sm text-(--color-fg-subtle)">No results for "{query}"</div>
          )}
          {groups.map(type => {
            const group = allResults.filter(r => r.type === type)
            if (!group.length) return null
            return (
              <div key={type}>
                <div className="px-4 py-1.5 text-xs text-(--color-fg-subtle) uppercase tracking-wider">
                  {groupLabel(type)}
                </div>
                {group.map(r => {
                  const i = allResults.indexOf(r)
                  return (
                    <Button
                      variant="ghost"
                      size="sm"
                      key={r.id}
                      onClick={r.action}
                      className={[
                        'h-auto w-full justify-start text-left px-4 py-2.5 gap-3 rounded-none border-0',
                        i === selected ? 'bg-blue-600/20 text-blue-300' : 'text-(--color-fg) hover:bg-(--color-surface-hi)',
                      ].join(' ')}
                      onMouseEnter={() => setSelected(i)}
                    >
                      <span className="flex-1">{r.label}</span>
                      {r.sub && <span className="text-xs text-(--color-fg-subtle)">{r.sub}</span>}
                    </Button>
                  )
                })}
              </div>
            )
          })}
        </div>

        <div className="px-4 py-2 border-t border-(--color-border) flex items-center gap-4 text-xs text-(--color-fg-subtle)">
          <span>Up/Down navigate</span><span>Enter select</span><span>Esc close</span>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  )
}

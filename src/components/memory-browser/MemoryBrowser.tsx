import { useCallback, useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useActiveProject } from '../../hooks/useProject'
import { useAppState } from '../../contexts/HashStateContext'
import { useOpenTask } from '../../hooks/useOpenTask'
import { rufloMemoryDelete, rufloMemoryList, rufloMemoryStore } from '../../ipc'
import type { MemoryEntry, NotesPlace } from '../../bindings'
import { formatAbsolute } from '../../lib/format/date'
import { isSshProject } from '../../lib/projectPath'
import { buildNamespaceTree, notesIn } from './namespaceTree'
import { NoteText } from './NoteText'
import { useGitViews } from '../../stores/moduleSettings'
import { KEY_SEPARATOR, keyWithoutGit, parseMemoryKey } from './parseMemoryKey'
import { PanelHeader } from '../shared/PanelHeader'
import { Dialog } from '../ui/Dialog'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { TaskRowSkeleton } from '../ui/Skeleton'
import { useToast } from '../ui/useToast'

const iconButtonClass = 'inline-flex h-7 w-7 items-center justify-center rounded-md border border-(--color-border) bg-(--color-surface-hi) text-(--color-fg-muted) hover:bg-(--color-surface-hi) hover:text-(--color-fg)'

const DESCRIPTION = 'Notes that agents saved with Ruflo, grouped by the parts of their keys'

const listKey = (project: string, place: NotesPlace) => ['ruflo-memory', 'list', project, place]

function messageFromError(error: unknown, fallback: string) {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  return fallback
}

/** The newest notes to load. Building the tree of far more would be slow. */
const NOTES_LIMIT = 1000

export function MemoryBrowser() {
  const project = useActiveProject()
  if (!project) return (
    <div className="h-full flex flex-col overflow-hidden">
      <PanelHeader title="Memory" description={DESCRIPTION} help="beadspec.memory" />
      <EmptyState
        icon={<Icon name="FolderOpen" size="lg" />}
        title="No project connected"
        description="Connect a project to browse memory."
      />
    </div>
  )
  return <Notes key={project} project={project} />
}

function Notes({ project }: { project: string }) {
  const { state, setState } = useAppState()
  const [place, setPlace] = useState<NotesPlace>('project')
  const [namespace, setNamespace] = useState(state.memoryNamespace ?? '')
  const [selected, setSelected] = useState<MemoryEntry | null>(null)
  const [storeOpen, setStoreOpen] = useState(false)
  useEffect(() => {
    setNamespace(state.memoryNamespace ?? '')
  }, [state.memoryNamespace])
  const gitViews = useGitViews()
  const unsupported = place === 'project' && isSshProject(project)
  const query = useQuery({
    queryKey: listKey(project, place),
    queryFn: () => rufloMemoryList(project, place, NOTES_LIMIT),
    enabled: !unsupported,
    retry: false,
  })
  const entries = useMemo(() => query.data ?? [], [query.data])
  // Hidden Git details leave the keys and the tree, not only the rows.
  const shownKey = useCallback((entry: MemoryEntry) => gitViews ? entry.key : keyWithoutGit(entry.key), [gitViews])
  const visible = useMemo(() => namespace
    ? notesIn(entries, namespace, shownKey).sort((a, b) => (b.updated_at ?? 0) - (a.updated_at ?? 0))
    : [], [entries, namespace, shownKey])

  const selectNamespace = (ns: string) => {
    setNamespace(ns)
    setState({ memoryNamespace: ns || undefined })
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PanelHeader
        title="Memory"
        description={DESCRIPTION} help="beadspec.memory"
        actions={(
          <>
            <IconButton label="Refresh memory" onClick={() => query.refetch()} disabled={unsupported} className={iconButtonClass}>
              <Icon name="RefreshCw" size="sm" />
            </IconButton>
            {place === 'project' && (
              <IconButton label="Store memory entry" onClick={() => setStoreOpen(true)} disabled={unsupported} className={iconButtonClass}>
                <Icon name="Plus" size="sm" />
              </IconButton>
            )}
          </>
        )}
      />
      <div className="min-h-0 flex-1 grid grid-cols-[300px_1fr] overflow-hidden">
        <aside className="flex min-h-0 flex-col border-r border-(--color-border) bg-(--color-bg) p-3">
          <PlaceChoice place={place} onChange={next => { setPlace(next); selectNamespace('') }} />
          <div className="mb-3 text-sm font-medium text-(--color-fg)">Namespaces</div>
          <NamespaceTree keys={entries.map(shownKey)} selected={namespace} onSelect={selectNamespace} />
          {entries.length === NOTES_LIMIT && (
            <p className="mt-2 text-xs text-(--color-fg-subtle)">Shows the newest {NOTES_LIMIT} notes.</p>
          )}
        </aside>
        <main className="min-w-0 overflow-hidden flex flex-col">
          <div className="flex items-center justify-between border-b border-(--color-border) px-4 py-3">
            <span className="text-sm text-(--color-fg-muted)">{namespace || 'All memory'}</span>
          </div>
          <div className="flex-1 overflow-auto">
            {unsupported ? (
              <EmptyState
                icon={<Icon name="Database" size="lg" />}
                title="Not available for SSH projects"
                description="Ruflo keeps notes in the project folder, and BeadSpec cannot run Ruflo on another computer."
              />
            ) : query.error ? (
              <ErrorState
                title="Could not load memory"
                description={messageFromError(query.error, 'Memory entries could not be loaded.')}
                retry={() => query.refetch()}
              />
            ) : query.isLoading ? (
              <div className="divide-y divide-(--color-border)">
                <TaskRowSkeleton />
                <TaskRowSkeleton />
                <TaskRowSkeleton />
              </div>
            ) : entries.length === 0 ? (
              <EmptyState
                icon={<Icon name="Inbox" size="lg" />}
                title={place === 'project' ? 'No notes in this project' : 'No notes in your home folder'}
                description={place === 'project'
                  ? 'Notes appear here when an agent saves them with Ruflo, or when you store one.'
                  : 'BeadSpec 0.3 and older kept notes there.'}
              />
            ) : !namespace ? (
              <EmptyState
                icon={<Icon name="Database" size="lg" />}
                title="Select a namespace"
                description="Choose a namespace from the sidebar to browse entries."
              />
            ) : visible.length === 0 ? (
              <EmptyState
                icon={<Icon name="Inbox" size="lg" />}
                title="No entries"
                description="This namespace has no memory entries yet."
              />
            ) : visible.map(entry => (
              <Button key={`${entry.namespace} ${entry.key}`} variant="ghost" size="sm" onClick={() => setSelected(entry)} className="grid h-auto w-full grid-cols-[1fr_auto] gap-3 rounded-none border-0 border-b border-(--color-border) px-4 py-2 text-left hover:bg-(--color-surface)/50">
                <span title={shownKey(entry)} className="truncate font-mono text-xs text-(--color-fg-muted)">{shownKey(entry)}</span>
                <span className="text-xs text-(--color-fg-subtle)">{entry.updated_at ? formatAbsolute(entry.updated_at, { includeTime: true }) : ''}</span>
              </Button>
            ))}
          </div>
        </main>
      </div>
      {selected && <MemoryDrawer project={project} place={place} entry={selected} shownKey={shownKey(selected)} onClose={() => setSelected(null)} />}
      {storeOpen && <StoreDialog project={project} namespace={namespace} onClose={() => setStoreOpen(false)} />}
    </div>
  )
}

/** Older versions of BeadSpec kept every note in the home folder. */
function PlaceChoice({ place, onChange }: { place: NotesPlace; onChange: (place: NotesPlace) => void }) {
  return (
    <div role="group" aria-label="Notes from" className="mb-3 flex gap-1.5">
      {([['project', 'This project'], ['home', 'Home folder']] as const).map(([value, label]) => (
        <Button
          key={value}
          size="xs"
          aria-pressed={place === value}
          title={value === 'home' ? 'Notes that BeadSpec 0.3 and older kept' : undefined}
          onClick={() => { if (place !== value) onChange(value) }}
          className={place === value ? 'border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-accent-text) hover:bg-(--color-accent-subtle)' : undefined}
        >
          {label}
        </Button>
      ))}
    </div>
  )
}

function NamespaceTree({ keys, selected, onSelect }: { keys: string[]; selected: string; onSelect: (ns: string) => void }) {
  const tree = buildNamespaceTree(keys)
  return (
    <div className="min-h-0 space-y-1 overflow-auto">
      <Button variant="ghost" size="xs" onClick={() => onSelect('')} className={`h-auto w-full justify-start px-2 py-1 text-left ${selected === '' ? 'bg-(--color-surface-hi) text-(--color-fg)' : 'text-(--color-fg-subtle) hover:bg-(--color-surface)'}`}>All ({keys.length})</Button>
      {tree.map(({ path, name, depth, count }) => (
        <Button key={path} variant="ghost" size="xs" title={path} onClick={() => onSelect(path)} style={{ paddingLeft: `${0.5 + depth * 0.75}rem` }} className={`h-auto w-full justify-start pr-2 py-1 text-left font-mono text-2xs ${selected === path ? 'bg-(--color-accent-subtle) font-medium text-(--color-fg)' : 'text-(--color-fg-subtle) hover:bg-(--color-surface)'}`}>
          <span className="truncate">{name}</span> <span className="shrink-0 text-(--color-fg-subtle)">({count})</span>
        </Button>
      ))}
    </div>
  )
}

function MemoryDrawer({ project, place, entry, shownKey, onClose }: { project: string; place: NotesPlace; entry: MemoryEntry; shownKey: string; onClose: () => void }) {
  const { openTask } = useOpenTask()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const facets = parseMemoryKey(shownKey)
  const list = listKey(project, place)
  const remove = useMutation({
    mutationFn: () => rufloMemoryDelete(project, place, entry),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: list })
      const previous = queryClient.getQueryData<MemoryEntry[]>(list)
      queryClient.setQueryData<MemoryEntry[]>(list, old =>
        old?.filter(item => item.key !== entry.key || item.namespace !== entry.namespace))
      onClose()
      return { previous }
    },
    onSuccess: () => {
      toast('Entry deleted')
    },
    onError: (error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(list, context.previous)
      toast(`Delete failed: ${messageFromError(error, 'Could not delete memory entry.')}`)
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['ruflo-memory'] })
    },
  })
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose() }}>
      <Dialog.Content className="left-auto right-0 top-0 h-full max-h-none w-96 max-w-full translate-x-0 translate-y-0 overflow-auto rounded-none border-y-0 border-r-0 bg-(--color-bg) p-4">
        <Dialog.Header className="sr-only">Memory entry details</Dialog.Header>
        <Button variant="ghost" size="xs" onClick={onClose} className="-ml-2 mb-4 h-auto self-start border-0 text-(--color-fg-subtle) hover:text-(--color-fg-muted)">Close</Button>
        <div className="break-all font-mono text-xs text-(--color-fg-muted)">{shownKey}</div>
        <div className="mt-3 flex flex-wrap gap-1">
          {Object.entries(facets).filter(([k]) => !['raw', 'rest'].includes(k)).map(([k, v]) => v != null && (
            <span key={k} className="rounded bg-(--color-surface-hi) px-1.5 py-0.5 text-2xs text-(--color-fg-muted)">{k}: {String(v)}</span>
          ))}
          {entry.namespace !== 'default' && (
            <span className="rounded bg-(--color-surface-hi) px-1.5 py-0.5 text-2xs text-(--color-fg-muted)">namespace: {entry.namespace}</span>
          )}
        </div>
        <div className="mt-4">
          <NoteText note={entry} place={place} className="whitespace-pre-wrap break-words font-sans text-sm text-(--color-fg-muted) select-text" />
        </div>
        <div className="mt-4 flex gap-2">
          {facets.issue && <Button variant="primary" size="xs" onClick={() => openTask(facets.issue!)}>Open issue</Button>}
          <IconButton
            label="Delete entry"
            onClick={() => remove.mutate()}
            disabled={remove.isPending}
            className="text-(--color-danger-fg) hover:bg-(--color-danger-subtle) hover:text-(--color-danger-fg)"
          >
            <Icon name="Trash2" size="sm" />
          </IconButton>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  )
}

function StoreDialog({ project, namespace, onClose }: { project: string; namespace: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [key, setKey] = useState(namespace ? namespace + KEY_SEPARATOR : '')
  const [value, setValue] = useState('')
  const store = useMutation({
    mutationFn: () => rufloMemoryStore(project, key, value),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ruflo-memory'] })
      toast('Entry stored')
      onClose()
    },
  })
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose() }}>
      <Dialog.Content className="w-[520px] rounded-lg bg-(--color-bg) p-4">
        <Dialog.Header className="border-0 px-0 py-0 mb-3 text-sm">Store memory</Dialog.Header>
        <label className="sr-only" htmlFor="memory-key">Key</label>
        <input id="memory-key" value={key} onChange={e => setKey(e.target.value)} className="mb-1 w-full rounded-md border border-(--color-border-control) bg-(--color-surface) px-3 py-2 font-mono text-xs" placeholder="type:decision,issue:harbor-1" aria-describedby="memory-key-hint" />
        <p id="memory-key-hint" className="mb-2 text-xs text-(--color-fg-subtle)">Separate the parts of the key with commas.</p>
        <label className="sr-only" htmlFor="memory-value">Value</label>
        <textarea id="memory-value" value={value} onChange={e => setValue(e.target.value)} className="h-40 w-full rounded-md border border-(--color-border-control) bg-(--color-surface) px-3 py-2 text-sm" placeholder="Text of the note" />
        {store.error && <p role="alert" className="mt-2 text-xs text-(--color-danger-fg)">Not stored. {messageFromError(store.error, '')}</p>}
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="sm" onClick={() => store.mutate()} disabled={!key || !value || store.isPending}>Store</Button>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  )
}

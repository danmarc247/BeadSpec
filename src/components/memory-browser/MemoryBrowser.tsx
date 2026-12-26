import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useActiveProject } from '../../hooks/useProject'
import { useAppState } from '../../contexts/HashStateContext'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useTasks } from '../../hooks/useTasks'
import { useViewFilters } from '../../hooks/useViewFilters'
import { rufloMemoryDelete, rufloMemoryFirstLines, rufloMemoryList, rufloMemoryStore } from '../../ipc'
import type { MemoryEntry, NotesPlace } from '../../bindings'
import { formatAbsolute, formatDayOrTime } from '../../lib/format/date'
import { errorMessage, failureText } from '../../lib/errorMessage'
import { isSshProject } from '../../lib/projectPath'
import { cn } from '../../lib/cn'
import { outcomeChipClass } from '../../lib/palettes'
import { NoMatches } from '../filters/NoMatches'
import { ViewFilterBar } from '../filters/ViewFilterBar'
import { RawOutput } from '../health/RawOutput'
import { VirtualList } from '../openspec/VirtualList'
import { RufloSetup } from '../setup/RufloSetup'
import { useRufloAvailable } from './useRufloAvailable'
import { noteFilters, noteFiltersWithGit } from './noteFilters'
import { groupNotes, noteId, notesIn, readNote, type NoteRow } from './notes'
import { NoteText } from './NoteText'
import { useGitViews } from '../../stores/moduleSettings'
import { KEY_SEPARATOR, keyParts, parseMemoryKey } from './parseMemoryKey'
import { PanelHeader } from '../shared/PanelHeader'
import { Dialog } from '../ui/Dialog'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { TextInput } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { TaskRowSkeleton } from '../ui/Skeleton'
import { useTextDraft } from '../../stores/textDrafts'
import { useToast } from '../../stores/toasts'

const iconButtonClass = 'inline-flex h-7 w-7 items-center justify-center rounded-md border border-(--color-border) bg-(--color-surface-hi) text-(--color-fg-muted) hover:bg-(--color-surface-hi) hover:text-(--color-fg)'

const DESCRIPTION = 'What agents noted down with Ruflo, by issue and plan'

const listKey = (project: string, place: NotesPlace) => ['ruflo-memory', 'list', project, place]

/** The newest notes to load. */
const NOTES_LIMIT = 1000

export function MemoryBrowser() {
  const project = useActiveProject()
  const ruflo = useRufloAvailable()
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
  if (ruflo.loading) return <div role="status" aria-label="Looking for Ruflo"><TaskRowSkeleton /><TaskRowSkeleton /><TaskRowSkeleton /></div>
  if (!ruflo.available) return <RufloSetup project={project} tab="view.memory" />
  return <Notes key={project} project={project} />
}

function Notes({ project }: { project: string }) {
  const { state, setState } = useAppState()
  const namespace = state.memoryNamespace ?? ''
  const [place, setPlace] = useState<NotesPlace>('project')
  const [selected, setSelected] = useState<NoteRow | null>(null)
  const [storeOpen, setStoreOpen] = useState(false)
  const gitViews = useGitViews()
  const { allTasks } = useTasks()
  const unsupported = place === 'project' && isSshProject(project)
  const query = useQuery({
    queryKey: listKey(project, place),
    queryFn: () => rufloMemoryList(project, place, NOTES_LIMIT),
    enabled: !unsupported,
    retry: false,
  })
  // The list comes first. Reading all texts takes longer, and the list works without them.
  const lines = useQuery({
    queryKey: ['ruflo-memory', 'first-lines', project, place],
    queryFn: () => rufloMemoryFirstLines(project, place),
    enabled: !!query.data?.length,
    retry: false,
  })
  const lineOf = useMemo(() => new Map(lines.data?.map(item => [noteId(item), item.line])), [lines.data])
  const issueTitles = useMemo(() => new Map(allTasks.map(task => [task.id, task.title])), [allTasks])
  const all = useMemo(() => (query.data ?? []).map(entry => readNote(entry, issueTitles, gitViews, lineOf.get(noteId(entry)))), [query.data, issueTitles, gitViews, lineOf])
  // A link from an issue or a session shows only its notes.
  const linked = useMemo(() => namespace ? notesIn(all, namespace, row => row.key) : all, [all, namespace])
  const view = useViewFilters('memory', gitViews ? noteFiltersWithGit : noteFilters, linked)
  const showAll = () => setState({ memoryNamespace: undefined })

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PanelHeader
        title="Memory"
        description={DESCRIPTION} help="beadspec.memory"
        filters={<PlaceChoice place={place} onChange={next => { setPlace(next); showAll() }} />}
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
      {namespace && (
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-(--color-border) px-5 py-2 text-sm">
          <p className="min-w-0 truncate text-(--color-fg-muted)">Only notes about <span className="text-(--color-fg)">{linkText(namespace, issueTitles)}</span></p>
          <Button variant="link" size="xs" onClick={showAll}>Show all notes</Button>
        </div>
      )}
      {!unsupported && !query.error && <ViewFilterBar view={view} />}
      <div className="min-h-0 flex-1">
        {unsupported ? (
          <EmptyState
            icon={<Icon name="Database" size="lg" />}
            title="Not available for SSH projects"
            description="Ruflo keeps notes in the project folder, and BeadSpec+ cannot run Ruflo on another computer."
          />
        ) : query.error ? (
          <ErrorState
            title="Could not load memory"
            description={errorMessage(query.error, 'Memory entries could not be loaded.')}
            retry={() => query.refetch()}
          />
        ) : query.isLoading ? (
          <div className="divide-y divide-(--color-border)">
            <TaskRowSkeleton />
            <TaskRowSkeleton />
            <TaskRowSkeleton />
          </div>
        ) : all.length === 0 ? (
          <EmptyState
            icon={<Icon name="Inbox" size="lg" />}
            title={place === 'project' ? 'No notes in this project' : 'No notes in your home folder'}
            description={place === 'project'
              ? 'Notes appear here when an agent saves them with Ruflo, or when you store one.'
              : 'BeadSpec+ 0.3 and older kept notes there.'}
          />
        ) : linked.length === 0 ? (
          <EmptyState
            icon={<Icon name="Inbox" size="lg" />}
            title="Nothing noted about this yet"
            description="The project has other notes."
            action={<Button variant="secondary" size="sm" onClick={showAll}>Show all notes</Button>}
          />
        ) : view.rows.length === 0 ? <NoMatches view={view} /> : <NoteList rows={view.rows} onSelect={setSelected} />}
      </div>
      {all.length === NOTES_LIMIT && (
        <p className="shrink-0 border-t border-(--color-border) px-5 py-2 text-xs text-(--color-fg-subtle)">Shows the newest {NOTES_LIMIT} notes.</p>
      )}
      {selected && <MemoryDrawer project={project} place={place} note={selected} onClose={() => setSelected(null)} />}
      {storeOpen && <StoreDialog project={project} namespace={namespace} onClose={() => setStoreOpen(false)} />}
    </div>
  )
}

function linkText(namespace: string, issueTitles: ReadonlyMap<string, string>): string {
  if (keyParts(namespace).length > 1) return namespace
  const { issue, openspec, rest } = parseMemoryKey(namespace)
  if (issue) return issueTitles.get(issue) ?? issue
  return openspec ?? (rest.session ? `the session ${rest.session}` : namespace)
}

/** Older versions of BeadSpec+ kept every note in the home folder. */
function PlaceChoice({ place, onChange }: { place: NotesPlace; onChange: (place: NotesPlace) => void }) {
  return (
    <div role="group" aria-label="Notes from" className="flex gap-1.5">
      {([['project', 'This project'], ['home', 'Home folder']] as const).map(([value, label]) => (
        <Button
          key={value}
          size="xs"
          aria-pressed={place === value}
          title={value === 'home' ? 'Notes that BeadSpec+ 0.3 and older kept' : undefined}
          onClick={() => { if (place !== value) onChange(value) }}
          className={place === value ? 'border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-accent-text) hover:bg-(--color-accent-subtle)' : undefined}
        >
          {label}
        </Button>
      ))}
    </div>
  )
}

function NoteList({ rows, onSelect }: { rows: NoteRow[]; onSelect: (note: NoteRow) => void }) {
  const items = useMemo(() => groupNotes(rows).flatMap(({ notes }): Array<{ heading: NoteRow } | { note: NoteRow; isFirst: boolean; isLast: boolean }> => [
    { heading: notes[0] },
    ...notes.map((note, index) => ({ note, isFirst: index === 0, isLast: index === notes.length - 1 })),
  ]), [rows])
  return (
    <VirtualList
      count={items.length}
      label="Notes"
      className="h-full"
      itemClassName="px-5"
      estimate={index => 'heading' in items[index] ? 48 : 44}
      itemKey={index => {
        const item = items[index]
        return 'heading' in item ? `about ${item.heading.about}` : noteId(item.note.entry)
      }}
      render={index => {
        const item = items[index]
        return 'heading' in item
          ? <GroupHeading note={item.heading} />
          : <NoteButton note={item.note} isFirst={item.isFirst} isLast={item.isLast} onSelect={onSelect} />
      }}
    />
  )
}

function GroupHeading({ note }: { note: NoteRow }) {
  return (
    <div className="mx-auto flex max-w-3xl items-baseline gap-2.5 px-1 pt-5 pb-2">
      <h3 className="min-w-0 truncate text-sm font-semibold text-(--color-fg)">{note.subject ?? 'Other notes'}</h3>
      {note.issue && note.issue !== note.subject && <span className="shrink-0 font-mono text-xs text-(--color-fg-subtle)">{note.issue}</span>}
      {!note.issue && note.plan && <span className="shrink-0 rounded-sm bg-(--color-surface-hi) px-1.5 py-0.5 text-2xs text-(--color-fg-subtle)">Plan</span>}
    </div>
  )
}

function NoteButton({ note, isFirst, isLast, onSelect }: { note: NoteRow; isFirst: boolean; isLast: boolean; onSelect: (note: NoteRow) => void }) {
  const where = [note.project, note.branch].filter(Boolean).join(' / ')
  return (
    <div
      className={cn(
        'mx-auto max-w-3xl border-x border-(--color-border) bg-(--color-surface)',
        isFirst && 'rounded-t-lg border-t',
        isLast ? 'rounded-b-lg border-b shadow-(--shadow-panel)' : 'border-b border-b-(--color-border)',
      )}
    >
      <Button
        variant="ghost"
        onClick={() => onSelect(note)}
        className={cn(
          'group h-auto min-h-11 w-full justify-start gap-3 border-0 px-3.5 py-2 text-left font-normal hover:bg-(--color-surface-hi)/60',
          isFirst && 'rounded-t-lg',
          isLast && 'rounded-b-lg',
          !isFirst && !isLast && 'rounded-none',
        )}
      >
        {note.line === undefined
          ? <span className="min-w-0 truncate text-sm text-(--color-fg)">{note.title}</span>
          : (
            <>
              <span className="max-w-40 shrink-0 truncate rounded-sm bg-(--color-surface-hi) px-1.5 py-0.5 text-2xs font-medium text-(--color-fg-muted)">{note.title}</span>
              <span className="min-w-0 truncate text-sm text-(--color-fg)">{note.line}</span>
            </>
          )}
        {note.outcome && <span className={cn('shrink-0 rounded border px-1.5 py-0.5 text-2xs', outcomeChipClass(note.outcome))}>{note.outcome}</span>}
        <span className="ml-auto flex min-w-0 shrink-0 items-center gap-3 text-xs text-(--color-fg-subtle)">
          {where && <span className="max-w-48 truncate">{where}</span>}
          <span className="tabular-nums">{note.at === null ? 'No date' : formatDayOrTime(note.at)}</span>
          <Icon name="ChevronRight" size="sm" className="text-(--color-fg-faint) transition-colors group-hover:text-(--color-fg-muted)" />
        </span>
      </Button>
    </div>
  )
}

function MemoryDrawer({ project, place, note, onClose }: { project: string; place: NotesPlace; note: NoteRow; onClose: () => void }) {
  const { entry } = note
  const { openTask } = useOpenTask()
  const queryClient = useQueryClient()
  const { toast } = useToast()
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
      toast(failureText('Not deleted.', errorMessage(error, 'Ruflo gave no reason.')))
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['ruflo-memory'] })
    },
  })
  const facts: Array<[string, string | undefined]> = [
    ['Issue', note.issue],
    ['Plan', note.plan],
    ['Project', note.project],
    ['Branch', note.branch],
    ['Outcome', note.outcome],
    ['Saved', note.at === null ? 'No date' : formatAbsolute(note.at, { includeTime: true })],
  ]
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose() }}>
      <Dialog.Content
        aria-describedby={undefined}
        onOpenAutoFocus={event => { event.preventDefault(); (event.currentTarget as HTMLElement).focus() }}
        className="left-auto right-0 top-0 h-full max-h-none w-[28rem] max-w-full translate-x-0 translate-y-0 overflow-auto rounded-none border-y-0 border-r-0 bg-(--color-bg) p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <Dialog.Header className="min-w-0 border-0 p-0"><h2 className="[overflow-wrap:anywhere]">{note.title}</h2></Dialog.Header>
          <IconButton label="Close" onClick={onClose}><Icon name="X" size="sm" /></IconButton>
        </div>
        {note.subject && <p className="mt-1 text-sm text-(--color-fg-muted) [overflow-wrap:anywhere]">{note.subject}</p>}
        <NoteText note={entry} place={place} className="mt-4 whitespace-pre-wrap font-sans text-sm leading-6 text-(--color-fg) select-text [overflow-wrap:anywhere]" />
        <dl className="mt-5 divide-y divide-(--color-border) rounded-lg bg-(--color-surface) px-4 text-sm">
          {facts.map(([name, value]) => value && (
            <div key={name} className="flex justify-between gap-6 py-2.5">
              <dt className="shrink-0 text-(--color-fg-muted)">{name}</dt>
              <dd className="min-w-0 text-right text-(--color-fg) [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 flex items-center justify-between gap-2">
          {note.issue ? <Button variant="primary" onClick={() => openTask(note.issue!)}>Open issue</Button> : <span />}
          <IconButton
            label="Delete entry"
            onClick={() => remove.mutate()}
            disabled={remove.isPending}
            className="text-(--color-danger-fg) hover:bg-(--color-danger-subtle) hover:text-(--color-danger-fg)"
          >
            <Icon name="Trash2" size="sm" />
          </IconButton>
        </div>
        <RawOutput>{`Key: ${note.key}\nNamespace: ${entry.namespace}`}</RawOutput>
      </Dialog.Content>
    </Dialog.Root>
  )
}

function StoreDialog({ project, namespace, onClose }: { project: string; namespace: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [key, setKey] = useState(namespace ? namespace + KEY_SEPARATOR : '')
  const [value, setValue] = useTextDraft(`note\n${project}`)
  const store = useMutation({
    mutationFn: () => rufloMemoryStore(project, key, value),
    onSuccess: () => {
      setValue('')
      toast('Entry stored')
      onClose()
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['ruflo-memory'] })
    },
  })
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose() }}>
      <Dialog.Content className="w-[520px] rounded-lg bg-(--color-bg) p-5">
        <Dialog.Header className="mb-3 border-0 px-0 py-0 text-sm">Store memory</Dialog.Header>
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-(--color-fg)" htmlFor="memory-key">Key</label>
            <TextInput
              id="memory-key"
              value={key}
              onChange={e => setKey(e.target.value)}
              className="w-full font-mono text-xs"
              placeholder="type:decision,issue:harbor-1"
              aria-describedby="memory-key-hint"
            />
            <p id="memory-key-hint" className="mt-1 text-xs text-(--color-fg-subtle)">Separate the parts of the key with commas.</p>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-(--color-fg)" htmlFor="memory-value">Value</label>
            <textarea
              id="memory-value"
              value={value}
              onChange={e => setValue(e.target.value)}
              className="h-40 w-full rounded-md border border-(--color-border-control) bg-(--color-surface) px-3 py-2 text-sm text-(--color-fg) placeholder:text-(--color-fg-subtle) focus:border-(--color-accent) focus:outline-none focus:ring-2 focus:ring-(--color-accent)/20"
              placeholder="Text of the note"
            />
          </div>
        </div>
        {store.error && <p role="alert" className="mt-2 text-xs text-(--color-danger-fg)">{failureText('Not stored.', errorMessage(store.error, ''))}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="sm" onClick={() => store.mutate()} disabled={!key || !value || store.isPending}>Store</Button>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  )
}

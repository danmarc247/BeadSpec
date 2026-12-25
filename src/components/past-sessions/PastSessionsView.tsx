import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { LinkedCommit, SessionHit } from '../../bindings'
import { useAppState } from '../../contexts/HashStateContext'
import { useActiveProject } from '../../hooks/useProject'
import { useCassStatus, useSessionHits } from '../../hooks/useSessionSearch'
import { cn } from '../../lib/cn'
import type { SessionSearchState } from '../../lib/hashState'
import { agentName } from '../../lib/sessions/cass'
import { visibleText } from '../../lib/visibleText'
import { DiffPage } from '../code-changes/DiffPage'
import { FilterMenu, OptionList, type MenuOption } from '../filters/FilterMenu'
import { PanelHeader } from '../shared/PanelHeader'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { TextInput } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { TaskRowSkeleton } from '../ui/Skeleton'
import { CassProblem, GuideButton, HitText, IndexNote } from './parts'
import { SessionDetails } from './SessionDetails'

const NO_SEARCH: SessionSearchState = {}
const ANY = 'any'
const TIMES: readonly MenuOption[] = [
  { value: ANY, label: 'Any time' }, { value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' }, { value: '365', label: 'Last 12 months' },
]
const PLACES: readonly MenuOption[] = [{ value: 'project', label: 'This project' }, { value: 'all', label: 'All projects' }]

/** Searches what coding agents and people said in earlier sessions. It exists only while the search is on. */
export function PastSessionsView() {
  const project = useActiveProject()
  const status = useCassStatus(project)
  const [commit, setCommit] = useState<{ commit: LinkedCommit; path?: string } | null>(null)
  if (!project) return null

  if (commit) {
    return (
      <div data-tour="sessions-commit" className="@container h-full">
        <DiffPage
          project={project} diff={{ target: { kind: 'commit', commit: commit.commit }, path: commit.path }}
          onSelect={path => setCommit({ ...commit, path })} onBack={() => setCommit(null)} backLabel="Past sessions"
        />
      </div>
    )
  }
  return (
    <div className="flex h-full flex-col overflow-hidden" data-tour="sessions-main">
      <PanelHeader
        title="Past sessions"
        description="Search what was said and tried in earlier sessions of coding agents."
        help="beadspec.past-sessions"
        actions={<GuideButton variant="ghost">Guide</GuideButton>}
      />
      {status.error ? <CassProblem error={status.error} project={project} retry={() => void status.refetch()} />
        : !status.data ? <Loading label="Looking for CASS" />
        : status.data.index === 'missing' ? <CassProblem error={{ kind: 'no_index', message: '', hint: null }} project={project} />
        : (
          <>
            <IndexNote project={project} status={status.data} />
            <Search project={project} agents={status.data.agents} onOpenCommit={commit => setCommit({ commit })} />
          </>
        )}
    </div>
  )
}

const Loading = ({ label }: { label: string }) => <div role="status" aria-label={label}><TaskRowSkeleton /><TaskRowSkeleton /><TaskRowSkeleton /></div>

function Search({ project, agents, onOpenCommit }: { project: string; agents: string[]; onOpenCommit: (commit: LinkedCommit) => void }) {
  const { state, setState } = useAppState()
  const search = state.sessions ?? NO_SEARCH
  const { text = '', agent, days, everywhere } = search
  const found = useSessionHits(project, search)
  const hits = useMemo(() => found.data?.pages.flatMap(page => page.hits) ?? [], [found.data])
  const last = found.data?.pages[found.data.pages.length - 1]
  const selected = search.hit === undefined ? null : hits[search.hit] ?? null

  // Another search has other results, so none of them is open.
  const change = (next: Partial<SessionSearchState>) => setState({ sessions: { ...search, hit: undefined, ...next } })
  const known = [...new Set([...agents, ...hits.flatMap(hit => hit.agent ?? []), ...(agent ? [agent] : [])])]
  const agentOptions = [{ value: ANY, label: 'All agents' }, ...known.map(value => ({ value, label: visibleText(agentName(value)) })).sort((a, b) => a.label.localeCompare(b.label))]
  const time = TIMES.find(option => option.value === String(days ?? ANY)) ?? { value: String(days), label: `Last ${days} days` }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-(--color-border) px-5 py-2.5">
        <SearchField key={text} text={text} onSearch={next => { if (next === text) void found.refetch(); else change({ text: next || undefined }) }} />
        <FilterMenu label={everywhere ? 'All projects' : 'This project'} icon="Folder">
          {close => <OptionList label="Projects" options={PLACES} selected={[everywhere ? 'all' : 'project']} onSelect={value => { change({ everywhere: value === 'all' ? true : undefined }); close() }} />}
        </FilterMenu>
        <FilterMenu label={agent ? visibleText(agentName(agent)) : 'All agents'} icon="Bot">
          {close => <OptionList label="Agents" options={agentOptions} selected={[agent ?? ANY]} onSelect={value => { change({ agent: value === ANY ? undefined : value }); close() }} />}
        </FilterMenu>
        <FilterMenu label={time.label} icon="Clock">
          {close => <OptionList label="Time" options={TIMES} selected={[time.value]} onSelect={value => { change({ days: value === ANY ? undefined : Number(value) }); close() }} />}
        </FilterMenu>
      </div>
      {!text ? (
        <EmptyState
          icon={<Icon name="TextSearch" size="lg" />} title="Search for words from a session"
          description="For example the ID of an issue, an error message, or the name of a file. Words in “quotes” have to be next to each other."
        />
      ) : found.isPending ? <Loading label="Searching" />
        : found.error && hits.length === 0 ? <CassProblem error={found.error} project={project} retry={() => void found.refetch()} />
        : hits.length === 0 ? (
          last?.timed_out
            ? <EmptyState icon={<Icon name="Clock" size="lg" />} title="The search was not finished" description="CASS stopped before it had searched everything, so there may be results that it did not reach." action={<Button onClick={() => void found.refetch()}>Search again</Button>} />
            : <NoHits isNarrow={!everywhere || agent !== undefined || days !== undefined} onWiden={() => change({ everywhere: true, agent: undefined, days: undefined })} />
        ) : (
          <div className="@container min-h-0 flex-1">
            <div className="grid h-full grid-rows-[minmax(0,1fr)_minmax(0,1fr)] @regular:grid-cols-[minmax(0,1fr)_minmax(18rem,1fr)] @regular:grid-rows-1">
              <div className="flex min-h-0 min-w-0 flex-col overflow-y-auto">
                <p role="status" className="px-5 py-2 text-xs text-(--color-fg-muted)">
                  {last && <Count total={last.total} isMinimum={last.total_is_minimum} shown={hits.length} />}
                  {last?.is_loose && ' The whole words were not found. These results contain parts of them.'}
                  {last?.timed_out && ' CASS stopped early, so some results may be missing.'}
                </p>
                <Hits hits={hits} selected={search.hit ?? null} showProject={everywhere === true} onSelect={hit => setState({ sessions: { ...search, hit } })} />
                {found.error && <p role="alert" className="px-5 py-2 text-sm text-(--color-danger-fg)">More results could not be read.</p>}
                {found.hasNextPage && (
                  <div className="px-5 py-3"><Button size="sm" loading={found.isFetchingNextPage} onClick={() => void found.fetchNextPage()}>Show more</Button></div>
                )}
              </div>
              <SessionDetails key={selected ? `${selected.source_path} ${selected.message_index}` : ''} project={project} hit={selected} onOpenCommit={onOpenCommit} />
            </div>
          </div>
        )}
    </>
  )
}

function SearchField({ text, onSearch }: { text: string; onSearch: (text: string) => void }) {
  const [draft, setDraft] = useState(text)
  return (
    <form role="search" className="flex min-w-64 flex-1 items-center gap-2" onSubmit={event => { event.preventDefault(); onSearch(draft.trim()) }}>
      <TextInput type="search" aria-label="Search past sessions" placeholder="Words from a session" maxLength={500} value={draft} onChange={event => setDraft(event.target.value)} />
      <Button type="submit" variant="primary">Search</Button>
    </form>
  )
}

function Count({ total, isMinimum, shown }: { total: number | null; isMinimum: boolean; shown: number }) {
  const count = Math.max(total ?? 0, shown)
  return <>{isMinimum || total === null ? 'At least ' : ''}{count.toLocaleString()} {count === 1 ? 'result' : 'results'}.</>
}

function NoHits({ isNarrow, onWiden }: { isNarrow: boolean; onWiden: () => void }) {
  return (
    <EmptyState
      icon={<Icon name="SearchX" size="lg" />} title="No session contains these words"
      description={isNarrow ? 'The search was limited by the filters. Sessions in another folder, such as a second copy of the project, count as another project.' : 'Try fewer words, or other ones.'}
      action={isNarrow && <Button onClick={onWiden}>Search in all projects and agents</Button>}
    />
  )
}

function Hits({ hits, selected, showProject, onSelect }: { hits: SessionHit[]; selected: number | null; showProject: boolean; onSelect: (index: number) => void }) {
  const list = useRef<HTMLUListElement>(null)

  // Coming back from an issue, the open result can be far down.
  const first = useRef(selected)
  useEffect(() => {
    if (first.current !== null) list.current?.querySelector(`[data-row="${first.current}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [])

  function onKeyDown(event: KeyboardEvent) {
    const last = hits.length - 1
    const at = Number((event.target as HTMLElement).closest<HTMLElement>('[data-row]')?.dataset.row ?? -1)
    const next = { ArrowDown: Math.min(at + 1, last), ArrowUp: Math.max(at - 1, 0), Home: 0, End: last }[event.key]
    if (next === undefined) return
    event.preventDefault()
    onSelect(next)
    list.current?.querySelector<HTMLElement>(`[data-row="${next}"]`)?.focus()
  }

  return (
    // The arrow keys work on the row that has the focus.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <ul ref={list} aria-label="Results" onKeyDown={onKeyDown} className="border-t border-(--color-border)">
      {hits.map((hit, index) => (
        <li key={index}>
          <Button
            variant="ghost" data-row={index} data-tour="sessions-hit" aria-current={index === selected || undefined}
            tabIndex={index === (selected ?? 0) ? 0 : -1}
            onClick={() => onSelect(index)}
            className={cn(
              'h-auto w-full flex-col items-start gap-1 rounded-none border-0 border-b border-(--color-border) px-5 py-2.5 text-left font-normal whitespace-normal focus-visible:outline-offset-[-2px]',
              index === selected && 'bg-(--color-accent-subtle) hover:bg-(--color-accent-subtle)',
            )}
          >
            <HitText hit={hit} showProject={showProject} />
          </Button>
        </li>
      ))}
    </ul>
  )
}

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useActiveProject } from '../../hooks/useProject'
import { useAppState, useSetAppState } from '../../contexts/HashStateContext'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useViewFilters } from '../../hooks/useViewFilters'
import { findIssuesTouchingProcess, getGitnexusProcess, listGitnexusProcesses } from '../../ipc'
import type { GitnexusStatus, IssueMatch, ProcessDetail, ProcessStep, ProcessSummary } from '../../bindings'
import { NoMatches } from '../filters/NoMatches'
import { ViewFilterBar } from '../filters/ViewFilterBar'
import { HelpLink } from '../help/HelpLink'
import { GitnexusAbout } from '../gitnexus/about/GitnexusAbout'
import { GitnexusGate, GitnexusProblem, StaleIndexBanner } from '../gitnexus/GitnexusSetup'
import { PathActions, sourceLocation } from '../gitnexus/PathActions'
import { asGitnexusError } from '../gitnexus/errors'
import { LearnButton } from '../learn/LearnButton'
import { PanelHeader } from '../shared/PanelHeader'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { Panel } from '../ui/Panel'
import { Popover } from '../ui/Popover'
import { Section } from '../ui/Section'
import { TaskRowSkeleton } from '../ui/Skeleton'
import { Stack } from '../ui/Stack'
import { flowFilters, NO_CLUSTER } from './flowFilters'
import { SymbolPage } from './SymbolPage'

const ROW_HEIGHT = 52
const NO_FLOWS: ProcessSummary[] = []

/** The "Code flows" view. GitNexus calls a flow a process. */
export function ProcessBrowser() {
  const project = useActiveProject()
  const { state } = useAppState()
  // The explanation gives way as soon as something else is chosen, here or in another view.
  const place = `${state.processId}\n${state.symbolId}`
  const [aboutAt, setAboutAt] = useState<string | null>(null)
  const about = aboutAt === place
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <PanelHeader
        title="Code flows"
        description="How your code runs, step by step, from the GitNexus index"
        help="gitnexus.flows"
        actions={<>
          <LearnButton id="gitnexus" />
          <Button size="sm" aria-pressed={about} onClick={() => setAboutAt(about ? null : place)}>What is GitNexus?</Button>
        </>}
      />
      {about ? <div className="min-h-0 flex-1 overflow-y-auto"><GitnexusAbout /></div> : project ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <GitnexusGate project={project}>
            {(status, justIndexed) => <FlowBrowser key={project} project={project} status={status} justIndexed={justIndexed} />}
          </GitnexusGate>
        </div>
      ) : (
        <EmptyState
          icon={<Icon name="FolderOpen" size="lg" />}
          title="No project connected"
          description="Connect a project to see its code flows."
        />
      )}
    </div>
  )
}

function FlowBrowser({ project, status, justIndexed }: { project: string; status: GitnexusStatus; justIndexed: boolean }) {
  const { state, setState } = useAppState()
  const flows = useQuery({
    queryKey: ['gitnexus-processes', project, status.indexed_at],
    queryFn: () => listGitnexusProcesses(project),
    retry: false,
  })
  if (flows.error) {
    return <GitnexusProblem project={project} error={flows.error} retry={() => void flows.refetch()} />
  }
  return (
    <>
      <StaleIndexBanner project={project} status={status} />
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(13rem,21rem)_minmax(0,1fr)]">
        <FlowList
          flows={flows.data ?? NO_FLOWS}
          selected={state.processId ?? null}
          onSelect={id => setState({ processId: id, symbolId: undefined })}
          loading={flows.isPending}
        />
        {state.symbolId
          ? <SymbolPage project={project} status={status} symbolId={state.symbolId} />
          : state.processId
            ? <FlowDetail project={project} status={status} id={state.processId} />
            : <FirstSteps status={status} first={flows.data?.[0]} justIndexed={justIndexed} />}
      </div>
    </>
  )
}

function FlowList({ flows, selected, onSelect, loading }: {
  flows: ProcessSummary[]
  selected: string | null
  onSelect: (id: string) => void
  loading: boolean
}) {
  const view = useViewFilters('code-flows', flowFilters, flows)
  const { rows } = view
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  })

  return (
    <aside aria-label="Flows" className="flex min-h-0 flex-col border-r border-(--color-border)">
      <ViewFilterBar view={view} className="px-3 py-2" />
      <div ref={setScroller} className="flex-1 overflow-auto">
        {loading ? (
          <div role="status" aria-label="Loading flows">
            <TaskRowSkeleton />
            <TaskRowSkeleton />
            <TaskRowSkeleton />
          </div>
        ) : flows.length === 0 ? (
          <EmptyState
            icon={<Icon name="GitBranch" size="lg" />}
            title="No flows found"
            description="GitNexus found no call chains in this project. Very small projects can have none."
          />
        ) : rows.length === 0 ? (
          <NoMatches view={view} />
        ) : (
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map(item => {
              const flow = rows[item.index]
              const current = selected === flow.id
              return (
                <Button
                  key={flow.id}
                  data-tour="gitnexus-flow"
                  data-tour-item={flow.name}
                  variant="ghost"
                  size="md"
                  aria-current={current || undefined}
                  onClick={() => onSelect(flow.id)}
                  className={`absolute left-0 right-0 justify-between rounded-none border-0 border-b border-(--color-border) px-3 text-left font-normal ${current ? 'bg-(--color-accent)/15 text-(--color-fg)' : 'text-(--color-fg-muted)'}`}
                  style={{ height: ROW_HEIGHT, transform: `translateY(${item.start}px)` }}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm">{flow.name}</span>
                    <span className="block truncate text-xs text-(--color-fg-subtle)">
                      {flow.cluster ?? NO_CLUSTER} · {flow.entry_file}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-(--color-fg-subtle)">{flow.step_count} steps</span>
                </Button>
              )
            })}
          </div>
        )}
      </div>
    </aside>
  )
}

/** Shown until a flow is chosen: what the map holds, and good things to try. */
function FirstSteps({ status, first, justIndexed }: { status: GitnexusStatus; first: ProcessSummary | undefined; justIndexed: boolean }) {
  const setState = useSetAppState()
  const count = (value: number | null) => value?.toLocaleString('en') ?? 'some'
  return (
    <section data-tour="gitnexus-first-steps" className="@container overflow-y-auto px-(--space-page-x) py-(--space-page-y)">
      <Stack gap="section" className="max-w-(--width-text) text-sm">
        <Stack gap="tight">
          <h3 className="text-base font-semibold text-(--color-fg)">{justIndexed ? 'Your map is ready' : 'Select a flow'}</h3>
          <p className="text-(--color-fg-muted)">
            {justIndexed && `It holds ${count(status.symbols)} functions, files and other parts, and ${count(status.flows)} flows. `}
            A flow is one path through your code, from the first function called to the last.
          </p>
        </Stack>
        {(status.symbols !== null || status.flows !== null) && (
          <Panel title="Code index">
            <dl className="grid grid-cols-2 gap-(--space-panel)">
              {status.flows !== null && (
                <div>
                  <dt className="text-xs text-(--color-fg-muted)">Flows</dt>
                  <dd className="text-xl font-semibold text-(--color-fg) tabular-nums">{status.flows.toLocaleString('en')}</dd>
                </div>
              )}
              {status.symbols !== null && (
                <div>
                  <dt className="text-xs text-(--color-fg-muted)">Symbols</dt>
                  <dd className="text-xl font-semibold text-(--color-fg) tabular-nums">{status.symbols.toLocaleString('en')}</dd>
                </div>
              )}
            </dl>
          </Panel>
        )}
        {first && (
          <div>
            <Button variant="primary" leadingIcon={<Icon name="Route" size="sm" />} onClick={() => setState({ processId: first.id, symbolId: undefined })}>
              <span className="truncate">Open {first.name}</span>
            </Button>
          </div>
        )}
        <Section title="Then try this">
          <ul className="divide-y divide-(--color-border) text-(--color-fg-muted)">
            <li className="py-2">Choose a step of a flow to see what calls it and what it calls.</li>
            <li className="py-2">
              Before you change a function, look up what depends on it, in the Impact tab of an issue.{' '}
              <HelpLink topic="gitnexus.check-impact" text="Show me how" />
            </li>
            <li className="py-2">
              Update the index after new commits. The GitNexus button at the top says when.{' '}
              <HelpLink topic="gitnexus.index" text="More about the index" />
            </li>
          </ul>
        </Section>
      </Stack>
    </section>
  )
}

function FlowDetail({ project, status, id }: { project: string; status: GitnexusStatus; id: string }) {
  const detail = useQuery({
    queryKey: ['gitnexus-process', project, status.indexed_at, id],
    queryFn: () => getGitnexusProcess(project, id),
    retry: false,
  })
  if (detail.isPending) return (
    <div role="status" aria-label="Loading flow"><TaskRowSkeleton /><TaskRowSkeleton /><TaskRowSkeleton /></div>
  )
  if (!detail.data) return (
    <GitnexusProblem project={project} error={detail.error} retry={() => void detail.refetch()} />
  )
  return <FlowSteps project={project} root={status.repo_root} detail={detail.data} />
}

function FlowSteps({ project, root, detail }: { project: string; root: string | null; detail: ProcessDetail }) {
  return (
    <main className="flex min-h-0 flex-col">
      <div className="flex items-start justify-between gap-4 border-b border-(--color-border) px-(--space-page-x) py-(--space-page-y)">
        <div className="min-w-0">
          <h3 className="break-words text-base font-semibold text-(--color-fg)">{detail.name}</h3>
          <p className="mt-1 text-xs text-(--color-fg-muted)">
            {detail.steps.length} steps · {detail.cluster ?? NO_CLUSTER}
            {detail.crosses_clusters && ' · passes through other clusters'}
          </p>
        </div>
        <IssueMatchesPopover project={project} processId={detail.id} />
      </div>
      <ol data-tour="gitnexus-flow-steps" className="flex-1 overflow-auto py-2">
        {detail.steps.map(step => <FlowStep key={`${step.step}-${step.symbol_id}`} root={root} step={step} />)}
      </ol>
    </main>
  )
}

function FlowStep({ root, step }: { root: string | null; step: ProcessStep }) {
  const setState = useSetAppState()
  return (
    <li className="flex items-center gap-3 px-(--space-page-x) py-1">
      <span className="w-6 shrink-0 text-right text-xs tabular-nums text-(--color-fg-subtle)">{step.step}</span>
      <Button
        variant="ghost"
        size="md"
        onClick={() => setState({ symbolId: step.symbol_id })}
        className="h-auto min-w-0 flex-1 flex-col items-start gap-0 px-3 py-2 text-left font-normal"
      >
        <span className="max-w-full truncate text-sm text-(--color-fg)">{step.symbol}</span>
        <span className="max-w-full truncate font-mono text-xs text-(--color-fg-subtle)">
          {sourceLocation(step.file, step.start_line)}
        </span>
      </Button>
      {root && step.file && <PathActions root={root} file={step.file} line={step.start_line} />}
    </li>
  )
}

function IssueMatchesPopover({ project, processId }: { project: string; processId: string }) {
  const [open, setOpen] = useState(false)
  const { openTask } = useOpenTask()
  const query = useQuery<IssueMatch[]>({
    queryKey: ['gitnexus-process-issues', project, processId],
    queryFn: () => findIssuesTouchingProcess(project, processId),
    enabled: open,
    retry: false,
  })
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button variant="secondary" size="xs" leadingIcon={<Icon name="Search" size="sm" />}>Find issues</Button>
      </Popover.Trigger>
      <Popover.Content align="end" className="w-80 bg-(--color-bg) p-2">
        {query.isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Icon name="Loader2" size="md" className="animate-spin text-(--color-fg-subtle)" />
          </div>
        ) : query.error ? (
          <ErrorState
            title="Could not look for issues"
            description={asGitnexusError(query.error).message}
            retry={() => void query.refetch()}
          />
        ) : (query.data?.length ?? 0) === 0 ? (
          <EmptyState
            icon={<Icon name="Search" size="lg" />}
            title="No matching issues"
            description="No commit that names an issue changed the files of this flow."
          />
        ) : query.data!.map(match => (
          <Button
            key={match.id}
            variant="ghost"
            size="xs"
            onClick={() => { openTask(match.id); setOpen(false) }}
            className="h-auto w-full justify-between gap-2 rounded-sm px-2 py-2 text-left hover:bg-(--color-surface)"
          >
            <span className="truncate text-(--color-fg-muted)">{match.title}</span>
            <span className="rounded-sm bg-(--color-surface-hi) px-2 text-(--color-fg-muted)">{match.overlap_count}</span>
          </Button>
        ))}
      </Popover.Content>
    </Popover.Root>
  )
}

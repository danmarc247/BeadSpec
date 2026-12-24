import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { listSessionSnapshots } from '../../ipc'
import type { SessionSnapshot } from '../../bindings'
import { formatAbsolute } from '../../lib/format/date'
import { errorMessage } from '../../lib/errorMessage'
import { isSshProject } from '../../lib/projectPath'
import { sessionFacts } from '../../lib/health/session'
import { useSetAppState } from '../../contexts/HashStateContext'
import { useViewFilters } from '../../hooks/useViewFilters'
import { NoMatches } from '../filters/NoMatches'
import { ViewFilterBar } from '../filters/ViewFilterBar'
import { PanelHeader } from '../shared/PanelHeader'
import { Dialog } from '../ui/Dialog'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { RufloSetup } from '../setup/RufloSetup'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { TaskRowSkeleton } from '../ui/Skeleton'
import { useToast } from '../ui/useToast'
import { sessionFilters } from './healthFilters'
import { RawOutput } from './RawOutput'

const iconButtonClass = 'inline-flex h-7 w-7 items-center justify-center rounded-md border border-(--color-border) bg-(--color-surface-hi) text-(--color-fg-muted) hover:bg-(--color-surface-hi) hover:text-(--color-fg) disabled:opacity-50'

const NO_SESSIONS: SessionSnapshot[] = []

export function SessionsTab({ project }: { project: string }) {
  const [selected, setSelected] = useState<SessionSnapshot | null>(null)
  const setState = useSetAppState()
  const { toast } = useToast()

  const remote = isSshProject(project)
  const { data: snapshots, error, isFetching, refetch } = useQuery({
    queryKey: ['ruflo-sessions', project],
    // Without Ruflo the answer is null, so that the setup page stays while it looks again.
    queryFn: () => listSessionSnapshots(project).catch((reason: unknown) => {
      if (errorMessage(reason).includes('ruflo CLI not found')) return null
      throw reason
    }),
    enabled: !remote,
    staleTime: 0,
    retry: false,
  })
  const load = () => void refetch()
  const view = useViewFilters('sessions', sessionFilters, snapshots ?? NO_SESSIONS)

  function formattedSnapshotDate(value: string) {
    return formatAbsolute(value, { includeTime: true }) || value
  }

  function copySessionId(id: string) {
    navigator.clipboard.writeText(id)
      .then(() => toast('Copied!'))
      .catch(error => toast(`Copy failed: ${error instanceof Error ? error.message : 'Clipboard write failed.'}`))
  }

  if (remote || (snapshots === null && !error)) return <RufloSetup project={project} tab="health.sessions" />

  return (
    <div className="h-full overflow-hidden flex flex-col">
      <PanelHeader
        title="Sessions"
        description="What Ruflo saved about recent runs of coding agents"
        actions={(
          <IconButton label="Refresh sessions" onClick={load} disabled={isFetching} className={iconButtonClass}>
            <Icon name="RefreshCw" size="sm" />
          </IconButton>
        )}
      />
      {!error && <ViewFilterBar view={view} />}
      <div className="flex-1 overflow-auto p-5">
      {error ? (
        <ErrorState title="Could not load the sessions" details={errorMessage(error)} retry={load} />
      ) : !snapshots ? (
        <div className="overflow-hidden rounded border border-(--color-border)/60">
          <TaskRowSkeleton />
          <TaskRowSkeleton />
          <TaskRowSkeleton />
        </div>
      ) : snapshots.length === 0 ? (
        <EmptyState
          icon={<Icon name="Clock" size="lg" />}
          title="No sessions yet"
          description="Sessions appear after your first agent run."
        />
      ) : view.rows.length === 0 ? (
        <NoMatches view={view} />
      ) : (
        <ul className="mx-auto max-w-3xl divide-y divide-(--color-border) overflow-hidden rounded-lg border border-transparent bg-(--color-surface) shadow-(--shadow-panel)">
          {view.rows.map(snapshot => (
            <li key={snapshot.id} data-session={snapshot.id}>
              <Button variant="ghost" onClick={() => setSelected(snapshot)} className="h-auto w-full justify-between gap-4 rounded-none border-0 px-4 py-3 text-left font-normal">
                <span className="min-w-0 truncate text-sm text-(--color-fg)">{snapshot.name}</span>
                <span className="shrink-0 text-xs text-(--color-fg-muted)">{snapshot.is_auto ? 'Saved automatically' : 'Saved by hand'}{snapshot.created_at && `, ${formattedSnapshotDate(snapshot.created_at)}`}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
      </div>
      {selected && (
        <Dialog.Root open onOpenChange={(open) => { if (!open) setSelected(null) }}>
          <Dialog.Content
            aria-describedby={undefined}
            onOpenAutoFocus={event => { event.preventDefault(); (event.currentTarget as HTMLElement).focus() }}
            className="left-auto right-0 top-0 h-full max-h-none w-96 max-w-full translate-x-0 translate-y-0 overflow-auto rounded-none border-y-0 border-r-0 bg-(--color-bg) p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <Dialog.Header className="min-w-0 border-0 p-0"><h2 className="[overflow-wrap:anywhere]">{selected.name}</h2></Dialog.Header>
              <IconButton label="Close" onClick={() => setSelected(null)}><Icon name="X" size="sm" /></IconButton>
            </div>
            <dl className="mt-4 divide-y divide-(--color-border) rounded-lg bg-(--color-surface) px-4 text-sm">
              {([
                ['Saved', formattedSnapshotDate(selected.created_at) || 'Unknown'],
                ['How', selected.is_auto ? 'Automatically' : 'By hand'],
                ...sessionFacts(selected.metadata),
              ] as const).map(([name, value]) => (
                <div key={name} className="flex justify-between gap-6 py-2.5">
                  <dt className="shrink-0 text-(--color-fg-muted)">{name}</dt>
                  <dd className="min-w-0 text-right text-(--color-fg) [overflow-wrap:anywhere]">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-4 flex flex-col gap-2">
              <Button variant="primary" onClick={() => setState({ view: 'memory', memoryNamespace: `session:${selected.id}` })}>Show what it noted down</Button>
              <Button variant="secondary" leadingIcon={<Icon name="Copy" size="sm" />} onClick={() => copySessionId(selected.id)}>Copy session ID</Button>
            </div>
            <div className="mt-2"><RawOutput>{`Session ID: ${selected.id}\n${prettyJson(selected.metadata)}`}</RawOutput></div>
          </Dialog.Content>
        </Dialog.Root>
      )}
    </div>
  )
}

function prettyJson(text: string | null): string {
  try {
    return JSON.stringify(JSON.parse(text ?? '{}'), null, 2)
  } catch {
    return text ?? ''
  }
}

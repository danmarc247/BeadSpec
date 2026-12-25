import { useMemo, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { GitnexusStatus, SymbolRef } from '../../bindings'
import { useSetAppState } from '../../contexts/HashStateContext'
import { useViewFilters } from '../../hooks/useViewFilters'
import { getGitnexusSymbol } from '../../ipc'
import type { ViewFilters } from '../../lib/view-filters'
import { NoMatches } from '../filters/NoMatches'
import { ViewFilterBar } from '../filters/ViewFilterBar'
import { GitnexusProblem } from '../gitnexus/GitnexusSetup'
import { PathActions, sourceLocation } from '../gitnexus/PathActions'
import { SymbolRow } from '../gitnexus/SymbolRow'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { TaskRowSkeleton } from '../ui/Skeleton'

const INCOMPLETE = 'GitNexus lists at most 30 references here, so some may be missing.'

interface SymbolRefEntry {
  direction: 'caller' | 'callee'
  symbol: SymbolRef
}

const symbolRefFilters: ViewFilters<SymbolRefEntry> = {
  noun: ['reference', 'references'],
  text: ({ symbol }) => [symbol.name, symbol.file, symbol.kind],
  filters: [
    {
      id: 'direction',
      label: 'Direction',
      kind: 'choice',
      value: entry => entry.direction,
      optionLabel: value => (value === 'caller' ? 'Callers' : 'Calls'),
    },
    {
      id: 'kind',
      label: 'Kind',
      kind: 'choice',
      value: ({ symbol }) => symbol.kind,
    },
  ],
}

/** One symbol with its callers, callees and the flows it is part of. */
export function SymbolPage({ project, status, symbolId }: {
  project: string
  status: GitnexusStatus
  symbolId: string
}) {
  const setState = useSetAppState()
  const query = useQuery({
    queryKey: ['gitnexus-symbol', project, status.indexed_at, symbolId],
    queryFn: () => getGitnexusSymbol(project, symbolId),
    retry: false,
  })
  const open = (symbol: SymbolRef) => setState({ symbolId: symbol.id })
  const allRefs = useMemo<SymbolRefEntry[]>(() => {
    if (!query.data) return []
    return [
      ...query.data.callers.map(symbol => ({ direction: 'caller' as const, symbol })),
      ...query.data.callees.map(symbol => ({ direction: 'callee' as const, symbol })),
    ]
  }, [query.data])
  const view = useViewFilters('gitnexus-symbol-refs', symbolRefFilters, allRefs)
  const visibleCallers = view.rows.filter(entry => entry.direction === 'caller').map(entry => entry.symbol)
  const visibleCallees = view.rows.filter(entry => entry.direction === 'callee').map(entry => entry.symbol)

  return (
    <main className="flex min-h-0 flex-col">
      <div className="border-b border-(--color-border) px-3 py-2">
        <Button
          variant="ghost"
          size="xs"
          onClick={() => setState({ symbolId: undefined })}
          leadingIcon={<Icon name="ArrowLeft" size="sm" />}
        >
          Back to flows
        </Button>
      </div>
      {query.isPending ? (
        <div role="status" aria-label="Loading symbol"><TaskRowSkeleton /><TaskRowSkeleton /></div>
      ) : !query.data ? (
        <GitnexusProblem project={project} error={query.error} retry={() => void query.refetch()} />
      ) : (
        <div data-tour="gitnexus-symbol" data-tour-item={query.data.symbol.name} className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4">
          <header className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h3 className="break-words text-base font-semibold text-(--color-fg)">{query.data.symbol.name}</h3>
              <p className="mt-1 break-all font-mono text-xs text-(--color-fg-muted)">
                {query.data.symbol.kind.toLowerCase()} in {sourceLocation(query.data.symbol.file, query.data.start_line)}
              </p>
            </div>
            {status.repo_root && (
              <PathActions root={status.repo_root} file={query.data.symbol.file} line={query.data.start_line} />
            )}
          </header>

          {allRefs.length > 0 && (
            <ViewFilterBar view={view} className="rounded-md border border-(--color-border) bg-(--color-surface) px-3 py-2" />
          )}

          {view.isFiltered && view.rows.length === 0 ? (
            <NoMatches view={view} />
          ) : (
            <>
              <Section title="Callers" count={visibleCallers.length} incomplete={query.data.callers_incomplete}
                empty={view.isFiltered ? 'No callers match these filters.' : 'No callers found in the index. The symbol may still be used: dynamic calls and calls from other languages can be missing.'}>
                {visibleCallers.map(symbol => <SymbolRow key={symbol.id} symbol={symbol} onSelect={open} />)}
              </Section>
              <Section title="Calls" count={visibleCallees.length} incomplete={query.data.callees_incomplete}
                empty={view.isFiltered ? 'No calls match these filters.' : 'No calls to other indexed code found.'}>
                {visibleCallees.map(symbol => <SymbolRow key={symbol.id} symbol={symbol} onSelect={open} />)}
              </Section>
            </>
          )}
          <Section title="Flows" count={query.data.flows.length} empty="Not part of an indexed flow.">
            {query.data.flows.map(flow => (
              <Button
                key={flow.id}
                variant="ghost"
                size="xs"
                onClick={() => setState({ processId: flow.id, symbolId: undefined })}
                className="h-auto w-full justify-between gap-3 rounded px-2 py-1 text-left font-normal"
              >
                <span className="min-w-0 truncate text-(--color-fg)">{flow.name}</span>
                <span className="shrink-0 text-(--color-fg-muted)">step {flow.step} of {flow.step_count}</span>
              </Button>
            ))}
          </Section>
        </div>
      )}
    </main>
  )
}

function Section({ title, count, incomplete = false, empty, children }: {
  title: string
  count: number
  incomplete?: boolean
  empty: string
  children: ReactNode
}) {
  return (
    <section>
      <h4 className="mb-1 text-xs font-medium text-(--color-fg-muted)">{title} ({count}{incomplete && '+'})</h4>
      {count === 0 && !incomplete && <p className="text-xs text-(--color-fg-muted)">{empty}</p>}
      {children}
      {incomplete && <p className="mt-1 text-xs text-(--color-fg-muted)">{INCOMPLETE}</p>}
    </section>
  )
}

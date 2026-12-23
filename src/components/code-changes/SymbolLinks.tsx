import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ChangedFile, FilePatch, SymbolRef, TraceSubject } from '../../bindings'
import { useSetAppState } from '../../contexts/HashStateContext'
import { useOpenTask } from '../../hooks/useOpenTask'
import { commands, unwrap } from '../../ipc'
import { hasReadableIndex, useGitnexusStatus } from '../gitnexus/useGitnexus'
import { extractDiffSymbols } from '../task-detail/extractDiffSymbols'
import { Button } from '../ui/Button'
import type { DiffTarget } from './openDiffs'

/** Names declared on changed lines, and the functions git names above each change. */
function changedNames(patch: FilePatch): string[] {
  return extractDiffSymbols(patch.hunks.flatMap(hunk => [
    `+${hunk.heading}`,
    ...hunk.lines.filter(line => line.kind !== 'context').map(line => `+${line.text}`),
  ]).join('\n'))
}

/** The issue whose Impact tab shows a symbol of this diff. */
function impactIssue(subject: TraceSubject, target: DiffTarget): string | null {
  if (subject.kind === 'issue') return subject.id
  const { reasons } = target.kind === 'commit' ? target.commit : target.pull
  return reasons.find(reason => reason.kind === 'issue_id')?.id ?? null
}

/** Ways into the GitNexus views for the changed symbols. Shows nothing without an index. */
export function SymbolLinks({ project, subject, target, file, patch }: {
  project: string
  subject: TraceSubject
  target: DiffTarget
  file: ChangedFile
  patch: FilePatch
}) {
  const setState = useSetAppState()
  const { openTask } = useOpenTask()
  const status = useGitnexusStatus(project).data
  const names = useMemo(() => changedNames(patch), [patch])
  const { data: symbols = [] } = useQuery({
    queryKey: ['gitnexus-changed-symbols', project, status?.indexed_at, file.path, names],
    queryFn: async () => {
      const hits = await unwrap(commands.lookupSymbols(project, names))
      // A name can also exist elsewhere. Only the one in this file was changed here.
      return hits.flatMap(hit => hit && hit.symbol.file === file.path ? [hit.symbol] : [])
    },
    enabled: hasReadableIndex(status) && names.length > 0,
    staleTime: 5 * 60_000,
    retry: false,
  })
  if (symbols.length === 0) return null

  const issue = impactIssue(subject, target)
  const openImpact = (symbol: SymbolRef) => {
    // An issue switches to its Impact tab when it gets a symbol.
    if (subject.kind === 'change') openTask(issue!)
    setState({ impactSymbol: symbol.name })
  }

  return (
    <ul aria-label="Changed symbols" className="flex flex-wrap gap-x-5 px-(--gutter) pt-1">
      {symbols.map(symbol => (
        <li key={symbol.id} className="flex flex-wrap items-center gap-x-2.5 text-xs">
          <code className="font-mono text-(--color-fg) [overflow-wrap:anywhere]">{symbol.name}</code>
          {issue && <Button variant="link" className="h-6 text-xs" aria-label={`Impact of ${symbol.name}`} onClick={() => openImpact(symbol)}>Impact</Button>}
          <Button
            variant="link" className="h-6 text-xs" aria-label={`Code flows of ${symbol.name}`}
            onClick={() => setState({ view: 'processes', symbolId: symbol.id })}
          >
            Code flows
          </Button>
        </li>
      ))}
    </ul>
  )
}

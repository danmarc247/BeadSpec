import { useActiveProject } from '../../hooks/useProject'
import type { GitnexusStatus } from '../../bindings'
import { formatRelative } from '../../lib/format/date'
import { cn } from '../../lib/cn'
import { Button } from '../ui/Button'
import { Popover } from '../ui/Popover'
import { AnalyzeButton, AnalyzeFailure, describeStaleness } from './AnalyzeButton'
import { useGitnexusStatus, useGitnexusSync } from './useGitnexus'

interface Summary {
  short: string
  long: string
  dot: string
  action: string
}

function summarize(status: GitnexusStatus): Summary | null {
  switch (status.state) {
    case 'fresh':
      return {
        short: 'up to date',
        long: 'The code index matches the current commit.',
        dot: 'bg-(--color-success)',
        action: 'Update index',
      }
    case 'stale':
      return {
        short: status.commits_behind ? `${status.commits_behind} behind` : 'out of date',
        long: describeStaleness(status),
        dot: 'bg-(--color-warning)',
        action: 'Update index',
      }
    case 'unreadable':
      return {
        short: 'needs rebuild',
        long: 'The code index cannot be read.',
        dot: 'bg-(--color-danger)',
        action: 'Rebuild index',
      }
    case 'not_indexed':
      return {
        short: 'not indexed',
        long: status.worktree
          ? 'This git worktree has no code index of its own.'
          : 'This project has no code index.',
        dot: 'bg-(--color-fg-subtle)',
        action: 'Index this project',
      }
    default:
      // Not installed or not usable here: nothing to act on in the top bar.
      return null
  }
}

export function GitnexusBadge() {
  const project = useActiveProject()
  const status = useGitnexusStatus(project).data
  useGitnexusSync(project)

  const summary = status && summarize(status)
  if (!project || !status || !summary) return null
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button variant="secondary" size="xs" data-tour="gitnexus-status">
          <span
            aria-hidden
            className={cn('h-2 w-2 rounded-full', summary.dot, status.analyzing && 'animate-pulse motion-reduce:animate-none')}
          />
          GitNexus {status.analyzing ? 'indexing…' : summary.short}
        </Button>
      </Popover.Trigger>
      <Popover.Content align="end" data-tour="gitnexus-status-details" className="w-72 space-y-3 p-4">
        <div className="space-y-1">
          <p className="text-sm">{summary.long}</p>
          {status.indexed_at && (
            <p className="text-xs text-(--color-fg-muted)">
              Indexed {formatRelative(status.indexed_at)}
              {status.symbols != null && status.flows != null &&
                ` · ${status.symbols.toLocaleString()} symbols, ${status.flows.toLocaleString()} flows`}
            </p>
          )}
          {status.indexed_at && (
            <p className="text-xs text-(--color-fg-subtle)">Uncommitted edits are not counted.</p>
          )}
        </div>
        <AnalyzeButton
          project={project}
          label={summary.action}
          analyzing={status.analyzing}
          rebuild={status.state === 'unreadable'}
        />
        <AnalyzeFailure error={status.analyze_error} />
      </Popover.Content>
    </Popover.Root>
  )
}

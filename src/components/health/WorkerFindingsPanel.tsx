import { useMemo, type ReactNode } from 'react'
import type { WorkerFinding } from '../../bindings'
import { useActiveProject } from '../../hooks/useProject'
import { useViewFilters } from '../../hooks/useViewFilters'
import { useWorkerFindings } from '../../hooks/useWorkerFindings'
import { errorMessage } from '../../lib/errorMessage'
import { formatAbsolute } from '../../lib/format/date'
import { findPriority } from '../../lib/priority'
import { formatSeverityBreakdown } from '../../lib/worker-findings'
import { useOpenTask } from '../../hooks/useOpenTask'
import { NoMatches } from '../filters/NoMatches'
import { ViewFilterBar } from '../filters/ViewFilterBar'
import { groupFindings } from './groupFindings'
import { workerFindingFilters } from './healthFilters'
import { formatLabel, labelChipClass } from '../task-list/TaskListItem'
import { PanelHeader } from '../shared/PanelHeader'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { Tooltip } from '../ui/Tooltip'

function priorityClass(priority: number) {
  const textClass = findPriority(priority)?.textClass ?? 'text-(--color-fg-subtle)'
  return `${textClass} ${priority <= 1 ? 'font-semibold' : ''}`
}

function WorkerFindingsFrame({ bar, children }: { bar?: ReactNode; children: ReactNode }) {
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PanelHeader title="Worker Findings" />
      {bar}
      <div className="flex-1 overflow-auto px-5 py-4">
        {children}
      </div>
    </div>
  )
}

const NO_FINDINGS: WorkerFinding[] = []

export function WorkerFindingsPanel() {
  const project = useActiveProject()
  const { openTask } = useOpenTask()
  const { data: findings = NO_FINDINGS, isLoading, error } = useWorkerFindings(project)
  const view = useViewFilters('worker-findings', workerFindingFilters, findings)
  const groups = useMemo(() => groupFindings(view.rows), [view.rows])

  if (isLoading) {
    return (
      <WorkerFindingsFrame>
        <div className="flex items-center justify-center py-16">
          <Icon name="Loader2" size="lg" className="animate-spin text-(--color-fg-subtle)" />
        </div>
      </WorkerFindingsFrame>
    )
  }

  if (error) {
    return (
      <WorkerFindingsFrame>
        <ErrorState title="Could not load worker findings" description={errorMessage(error, 'Failed to load worker findings.')} />
      </WorkerFindingsFrame>
    )
  }

  if (findings.length === 0) {
    return (
      <WorkerFindingsFrame>
        <EmptyState
          icon={<Icon name="CheckCircle" size="lg" />}
          title="No findings"
          description="Run /audit, /ruflo-loop testgaps, or /ruflo-cost to generate findings."
        />
      </WorkerFindingsFrame>
    )
  }

  return (
    <WorkerFindingsFrame bar={<ViewFilterBar view={view} />}>
    <div className="space-y-4">
      {groups.length === 0 && <NoMatches view={view} />}

      {groups.map(group => {
        const severityBreakdown = formatSeverityBreakdown(group.findings.map(finding => finding.priority))

        return (
          <section key={group.worker} className="space-y-2">
            <div className="flex items-center gap-2">
              <Tooltip label={`worker:${group.worker}`}>
                <span
                  className={`text-2xs px-1.5 py-0 rounded font-mono leading-4 max-w-48 truncate ${labelChipClass(`worker:${group.worker}`)}`}
                >
                  {formatLabel(`worker:${group.worker}`)}
                </span>
              </Tooltip>
              <span className="text-2xs text-(--color-fg-subtle) tabular-nums">
                {group.findings.length} total
              </span>
              {severityBreakdown && (
                <span className="text-2xs text-(--color-fg-subtle)">
                  ({severityBreakdown})
                </span>
              )}
            </div>

            <div className="border border-(--color-border) rounded-lg overflow-hidden">
              {group.findings.map(finding => (
                <Button
                  variant="ghost"
                  size="sm"
                  key={finding.issue_id}
                  onClick={() => openTask(finding.issue_id, { pin: true })}
                  className="h-auto w-full justify-start gap-2 rounded-none border-0 border-b border-(--color-border)/70 bg-(--color-bg) px-3 py-2 text-left hover:bg-(--color-surface) last:border-b-0"
                >
                  <span className="w-24 text-2xs font-mono text-(--color-fg-subtle) truncate">
                    {finding.issue_id}
                  </span>
                  <span className={`w-7 text-2xs tabular-nums ${priorityClass(finding.priority)}`}>
                    P{finding.priority}
                  </span>
                  <span className="flex-1 min-w-0 text-xs text-(--color-fg-muted) truncate">
                    {finding.title}
                  </span>
                  <span className="text-2xs text-(--color-fg-subtle) tabular-nums flex-shrink-0">
                    {formatAbsolute(finding.created_at, { includeTime: true })}
                  </span>
                </Button>
              ))}
            </div>
          </section>
        )
      })}
    </div>
    </WorkerFindingsFrame>
  )
}

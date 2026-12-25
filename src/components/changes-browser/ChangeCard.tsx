import { useState } from 'react'
import { useSetAppState } from '../../contexts/HashStateContext'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useActiveProject, useHasBeads } from '../../hooks/useProject'
import { formatRelative } from '../../lib/format/date'
import { STATUS_PALETTE } from '../../lib/palettes'
import { Tooltip } from '../ui/Tooltip'
import { planNewsParts, planNewsSentence, type PlanNews } from '../../lib/unseen'
import { NewsMark } from '../unseen/News'
import { ImportDialog } from '../openspec/ImportDialog'
import { TaskMappingPanel } from './TaskMappingPanel'
import type { ChangeDepLink, ChangeInfo, ChangeSummary } from '../../bindings'
import { Button } from '../ui/Button'
import { formatWorkCostBadge, formatWorkCostDetail, type WorkCost } from '../../lib/workCosts'

export type ChangeStatus = 'draft' | 'not_started' | 'in_progress' | 'complete' | 'archived'

export function deriveChangeStatus(summary: ChangeSummary): ChangeStatus {
  if (summary.info.is_archived) return 'archived'
  if (summary.tasks.state !== 'counted' || summary.tasks.total === 0) return 'draft'
  if (summary.tasks.done === summary.tasks.total) return 'complete'
  if (summary.tasks.done > 0) return 'in_progress'
  return 'not_started'
}

const CHANGE_STATUS_LABELS: Record<ChangeStatus, string> = {
  draft: 'Draft',
  not_started: 'Not started',
  in_progress: 'In progress',
  complete: 'Complete',
  archived: 'Archived',
}

const CHANGE_STATUS_PALETTE_KEY: Record<ChangeStatus, string> = {
  draft: 'open',
  not_started: 'open',
  in_progress: 'in_progress',
  complete: 'closed',
  archived: 'open',
}

interface ChangeCardProps {
  summary: ChangeSummary
  isReadOnly?: boolean
  changesBySlug: Map<string, ChangeInfo>
  /** Recorded cost and token usage for this change, when available. */
  cost?: WorkCost
  /** What changed since the user last looked at it. */
  news?: PlanNews
}

function changeStatusClass(status: ChangeStatus) {
  const palette = STATUS_PALETTE[CHANGE_STATUS_PALETTE_KEY[status]] ?? STATUS_PALETTE.open
  return `${palette.bg} ${palette.text} ${palette.border}`
}

function relativeTime(lastModified: string | null): string {
  if (!lastModified) return 'unknown'
  const secs = parseInt(lastModified, 10)
  if (isNaN(secs)) return 'unknown'
  return formatRelative(secs * 1000) || 'unknown'
}

function ProgressBar({ done, total, color = 'blue', label }: { done: number; total: number; color?: 'blue' | 'green'; label?: string }) {
  const barColor = color === 'green' ? 'bg-(--color-success)' : 'bg-(--color-accent)'
  if (total === 0) {
    return <span className="text-xs text-(--color-fg-subtle)">No tasks yet</span>
  }
  const pct = Math.round((done / total) * 100)
  return (
    <div className="flex items-center gap-2">
      {label && (
        <span className="text-2xs text-(--color-fg-subtle) font-medium w-8 flex-shrink-0">{label}</span>
      )}
      <div className="flex-1 h-1.5 bg-(--color-surface-hi) rounded-full overflow-hidden">
        <div
          className={`h-full ${barColor} rounded-full transition-all duration-300 motion-reduce:transition-none`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-2xs text-(--color-fg-subtle) font-mono flex-shrink-0">
        {done}/{total}
      </span>
    </div>
  )
}

interface ArtifactLinkProps {
  label: string
  present: boolean
  change: string
  artifact: string
}

function ArtifactLink({ label, present, change, artifact }: ArtifactLinkProps) {
  const { openDoc } = useOpenTask()
  function handleClick(e: React.MouseEvent) {
    e.stopPropagation()
    if (!present) return
    openDoc(change, artifact)
  }
  return (
    <Tooltip label={present ? `Open ${label}` : `${label} not present`}>
      <Button
        variant="ghost"
        size="xs"
        onClick={handleClick}
        disabled={!present}
        className={[
          'text-2xs font-mono',
          present
            ? 'border-(--color-border-strong) text-(--color-fg-muted) hover:text-(--color-fg) hover:border-(--color-fg-subtle) cursor-pointer'
            : 'border-(--color-border) text-(--color-fg-faint) cursor-not-allowed',
        ].join(' ')}
      >
        {label}
      </Button>
    </Tooltip>
  )
}

export function ChangeCard({ summary, isReadOnly = false, changesBySlug, cost, news }: ChangeCardProps) {
  const setState = useSetAppState()
  const { openTask, openEpic, openDoc } = useOpenTask()
  const project = useActiveProject()
  const hasBeads = useHasBeads()
  const [isImporting, setImporting] = useState(false)
  const [tasksOpen, setTasksOpen] = useState(false)

  const { info: change, tasks: taskState, beads } = summary
  const changeStatus = deriveChangeStatus(summary)

  const importedEpicId = beads.state === 'imported' ? beads.epic_id : null
  const beadsDone = beads.state === 'imported' ? beads.done : 0
  const beadsTotal = beads.state === 'imported' ? beads.total : 0
  const upstream = beads.state === 'imported' ? beads.upstream : []
  const downstream = beads.state === 'imported' ? beads.downstream : []

  const openDashboard = () => {
    if (importedEpicId) openEpic(change.name, importedEpicId)
  }

  return (
    <>
    <div
      data-testid="change-card"
      data-tour="openspec-change"
      data-tour-item={change.name}
      className={[
        // The name of an imported change opens its dashboard and reaches over the whole card. The other buttons lie above it.
        'relative flex flex-col gap-(--space-stack) rounded-lg border p-(--space-panel) transition-colors [&_button:not([data-card])]:relative',
        change.is_archived
          ? 'border-(--color-border) bg-(--color-surface)/40 opacity-75'
          : 'border-(--color-border) bg-(--color-surface)/70 hover:border-(--color-border-strong)',
      ].join(' ')}
    >
      {/* Header row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {importedEpicId ? (
            <Button
              variant="ghost"
              data-card
              aria-label={`Open ${change.name} dashboard`}
              onClick={openDashboard}
              className="block h-6 min-w-0 shrink truncate border-0 p-0 font-mono text-(--color-fg) after:absolute after:inset-0 after:rounded-lg hover:bg-transparent active:bg-transparent focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-(--color-accent-text)"
            >
              {change.name}
            </Button>
          ) : (
            <span className="text-sm font-medium text-(--color-fg) truncate font-mono">
              {change.name}
            </span>
          )}
          <span className={`flex-shrink-0 rounded-sm border px-2 py-0.5 text-2xs ${changeStatusClass(changeStatus)}`}>
            {CHANGE_STATUS_LABELS[changeStatus]}
          </span>
          {beads.state === 'imported' && importedEpicId ? (
            <Button
              variant="ghost"
              size="xs"
              onClick={(e) => { e.stopPropagation(); openTask(importedEpicId) }}
              className="flex-shrink-0 border-(--color-accent-border) bg-(--color-accent-subtle) px-2 text-2xs text-(--color-accent-text) hover:bg-(--color-accent-subtle)/80"
            >
              imported → {importedEpicId}
            </Button>
          ) : beads.state === 'imported' ? (
            <span className="flex-shrink-0 rounded-sm border border-(--color-accent-border) bg-(--color-accent-subtle) px-2 py-0.5 text-2xs text-(--color-accent-text)">
              imported ({beadsTotal})
            </span>
          ) : beads.state === 'unknown' ? (
            <Tooltip label={beads.error}>
              <span className="flex-shrink-0 rounded-sm border border-(--color-warning)/40 bg-(--color-warning-subtle) px-2 py-0.5 text-2xs text-(--color-warning-fg)">
                beads unknown
              </span>
            </Tooltip>
          ) : hasBeads && (
            <span className="flex-shrink-0 rounded-sm bg-(--color-surface-hi)/60 px-2 py-0.5 text-2xs text-(--color-fg-subtle)">
              not imported
            </span>
          )}
          {cost && (
            <span
              title={formatWorkCostDetail(cost)}
              className="flex-shrink-0 rounded-sm border border-(--color-border) bg-(--color-surface-hi) px-2 py-0.5 font-mono text-2xs text-(--color-fg-muted) tabular-nums"
            >
              {formatWorkCostBadge(cost)}
            </span>
          )}
        </div>
        <span className="flex flex-shrink-0 items-center gap-3 text-2xs text-(--color-fg-subtle)">
          {news && <NewsMark parts={planNewsParts(news)} sentence={planNewsSentence(news)} />}
          {relativeTime(change.last_modified)}
        </span>
      </div>

      {/* Progress bars */}
      <div className="flex flex-col gap-(--space-stack-tight)">
        {taskState.state === 'counted' ? (
          <ProgressBar done={taskState.done} total={taskState.total} label={beadsTotal > 0 ? 'spec' : undefined} />
        ) : taskState.state === 'unreadable' ? (
          <span className="text-xs text-(--color-warning-fg)" title={taskState.error}>
            Could not read the tasks
          </span>
        ) : (
          <span className="text-xs text-(--color-fg-subtle)">No tasks</span>
        )}
        {beadsTotal > 0 && (
          <ProgressBar done={beadsDone} total={beadsTotal} color="green" label="beads" />
        )}
        {importedEpicId && (
          <div>
            <Button
              variant="ghost"
              size="xs"
              aria-expanded={tasksOpen}
              onClick={e => {
                e.stopPropagation()
                setTasksOpen(open => !open)
              }}
              className="h-auto px-0 py-0 text-2xs text-(--color-fg-subtle) hover:bg-transparent hover:text-(--color-fg)"
            >
              {tasksOpen ? '▾ Hide tasks' : '▸ View tasks'}
            </Button>
          </div>
        )}
      </div>

      {tasksOpen && importedEpicId && (
        <TaskMappingPanel
          changeSlug={change.slug}
          epicId={importedEpicId}
          isReadOnly={isReadOnly}
        />
      )}

      {/* Artifact links + action row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-(--space-inline)">
          <ArtifactLink
            label="proposal"
            present={change.has_proposal}
            change={change.name}
            artifact="proposal.md"
          />
          <ArtifactLink
            label="design"
            present={change.has_design}
            change={change.name}
            artifact="design.md"
          />
          {(change.task_files.length > 0 ? change.task_files : ['tasks.md']).map(file => (
            <ArtifactLink key={file} label={file.replace(/\.md$/, '')} present={change.has_tasks} change={change.name} artifact={file} />
          ))}
          {change.specs?.map((specId) => (
            <Button
              key={specId}
              variant="ghost"
              size="xs"
              onClick={(e) => { e.stopPropagation(); openDoc(change.name, `specs/${specId}/spec.md`) }}
              className="bg-(--color-surface-hi) text-(--color-fg-muted) hover:bg-(--color-surface-active)"
            >
              spec: {specId}
            </Button>
          ))}
        </div>

        <div className="flex items-center gap-(--space-inline)">
          {hasBeads && !isReadOnly && changeStatus !== 'complete' && beads.state !== 'unknown' && (
            <Button
              variant="ghost"
              size="xs"
              onClick={(e) => { e.stopPropagation(); setImporting(true) }}
              className="whitespace-nowrap"
            >
              {importedEpicId ? 'Import again' : 'Import to Beads'}
            </Button>
          )}
          <Button
            variant="secondary"
            size="xs"
            aria-label={`Review ${change.name}`}
            onClick={(e) => { e.stopPropagation(); setState({ openspec: { change: change.name } }) }}
          >
            Review
          </Button>
        </div>
      </div>

      {(upstream.length > 0 || downstream.length > 0) && (
        <div className="flex flex-col gap-1 pt-1 border-t border-(--color-border)/60">
          {upstream.length > 0 && (
            <DependencyChipRow
              label="Blocked by"
              links={upstream}
              direction="upstream"
              changesBySlug={changesBySlug}
              onOpenEpic={(epicId) => openTask(epicId)}
            />
          )}
          {downstream.length > 0 && (
            <DependencyChipRow
              label="Blocking"
              links={downstream}
              direction="downstream"
              changesBySlug={changesBySlug}
              onOpenEpic={(epicId) => openTask(epicId)}
            />
          )}
        </div>
      )}
    </div>

    {isImporting && project && <ImportDialog project={project} change={change.name} onClose={() => setImporting(false)} />}
    </>
  )
}

interface DependencyChipRowProps {
  label: string
  links: ChangeDepLink[]
  direction: 'upstream' | 'downstream'
  changesBySlug: Map<string, ChangeInfo>
  onOpenEpic: (epicId: string) => void
}

function DependencyChipRow({ label, links, direction, changesBySlug, onOpenEpic }: DependencyChipRowProps) {
  const chipPalette =
    direction === 'upstream'
      ? 'bg-(--color-danger-subtle) text-(--color-danger-fg) border border-(--color-danger)/40 hover:bg-(--color-danger-subtle)/80'
      : 'bg-(--color-success-subtle) text-(--color-success-fg) border border-(--color-success)/40 hover:bg-(--color-success-subtle)/80'
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-2xs text-(--color-fg-subtle) font-medium w-16 flex-shrink-0">{label}</span>
      <div className="flex items-center gap-1 flex-wrap">
        {links.map(link => {
          const target = changesBySlug.get(link.slug)
          const archived = target?.is_archived ?? false
          return (
            <Button
              key={link.epic_id}
              variant="ghost"
              size="xs"
              onClick={(e) => { e.stopPropagation(); onOpenEpic(link.epic_id) }}
              aria-label={`${label} ${link.slug}, open epic ${link.epic_id}`}
              className={[
                'px-2 text-2xs font-mono',
                chipPalette,
                archived ? 'opacity-60' : '',
              ].join(' ')}
            >
              {link.slug}
            </Button>
          )
        })}
      </div>
    </div>
  )
}

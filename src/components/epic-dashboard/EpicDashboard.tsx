import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useActiveProject } from '../../hooks/useProject'
import { useTasksValue } from '../../hooks/useTasks'
import { useWorkCosts } from '../../hooks/useWorkCosts'
import { formatWorkCostBadge, formatWorkCostDetail } from '../../lib/workCosts'
import { invalidateProjectData } from '../../hooks/projectInvalidation'
import { useWorkspaceStore } from '../../stores/workspace'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useTaskFiles } from '../../hooks/useSpecReview'
import { commands, unwrap } from '../../ipc'
import { claimTask, getEpicReadySnapshot, runOpenspecValidate } from '../../ipc'
import type { Task } from '../../bindings'
import { errorMessage } from '../../lib/errorMessage'
import { STATUS_PALETTE } from '../../lib/palettes'
import { isGitContextLabel, useGitViews } from '../../stores/moduleSettings'
import { labelChipClass, formatLabel } from '../task-list/TaskListItem'
import { PanelHeader } from '../shared/PanelHeader'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { Tooltip } from '../ui/Tooltip'
import { useToast } from '../../stores/toasts'

function paletteClass(status: string) {
  const palette = STATUS_PALETTE[status] ?? STATUS_PALETTE.open
  return `${palette.bg} ${palette.text} ${palette.border}`
}

export function EpicDashboard({ change, epicId }: { change: string; epicId: string }) {
  const project = useActiveProject()
  const queryClient = useQueryClient()
  const openDocTab = useWorkspaceStore(s => s.openDocTab)
  const { openTask } = useOpenTask()
  const snapshot = useQuery({
    queryKey: ['epicSnapshot', project, epicId],
    queryFn: () => getEpicReadySnapshot(project!, epicId),
    enabled: !!project,
  })
  const childQuery = useQuery({
    queryKey: ['epicChildren', project, change],
    queryFn: async () => {
      const response = await unwrap(commands.listTasks(project!, null, null, [`openspec:${change}`], null, null))
      return response.tasks
    },
    enabled: !!project,
  })
  const taskFiles = useTaskFiles(project, change)
  const children = useMemo(() => (childQuery.data ?? []).filter(t => t.id !== epicId), [childQuery.data, epicId])
  const workCosts = useWorkCosts(project, useTasksValue(tasks => tasks))
  const epicCost = workCosts.byChange.get(change) ?? workCosts.byIssue.get(epicId)
  const grouped = groupChildren(children, snapshot.data?.ready ?? [])

  if (!project) return (
    <div className="h-full flex flex-col overflow-hidden">
      <PanelHeader title="Epic Progress" />
      <EmptyState
        icon={<Icon name="FolderOpen" size="lg" />}
        title="No project connected"
        description="Connect a project to track epic progress."
      />
    </div>
  )

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PanelHeader title="Epic Progress" />
      <div data-scroller tabIndex={-1} className="flex-1 overflow-auto p-5 space-y-4 outline-none">
      <header className="rounded-lg border border-(--color-border)/60 bg-(--color-surface)/30 p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-(--color-fg)">Epic: {epicId}</div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-(--color-fg-subtle)">
              <span>{(snapshot.data?.ready.length ?? 0)} ready · {snapshot.data?.total_in_progress ?? 0} in progress · via {snapshot.data?.source ?? 'loading'}</span>
              {epicCost && (
                <span
                  title={formatWorkCostDetail(epicCost)}
                  className="inline-flex items-center gap-1 rounded-sm border border-(--color-border) bg-(--color-surface-hi) px-2 py-0.5 font-mono text-2xs text-(--color-fg-muted) tabular-nums"
                >
                  <Icon name="Gauge" size="sm" />
                  <span>{formatWorkCostBadge(epicCost)}</span>
                </span>
              )}
            </div>
          </div>
          <Button variant="secondary" size="xs" onClick={() => snapshot.refetch()}>Refresh</Button>
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <EpicValidationPill project={project} change={change} />
          <div className="flex flex-wrap justify-end gap-1.5">
            {['proposal.md', 'design.md', ...(taskFiles?.length ? taskFiles : ['tasks.md'])].map(artifact => (
              <Button key={artifact} variant="secondary" size="xs" onClick={() => openDocTab(change, artifact)}>
                {artifact}
              </Button>
            ))}
          </div>
        </div>
      </header>

      {snapshot.data?.blocked.length ? (
        <div className="rounded-md bg-(--color-surface-hi) p-3 text-sm text-(--color-fg-muted)">
          Waits for {snapshot.data.blocked.map(b => `${b.blocker_id} — ${b.blocker_title}`).join(' → ')}
          <Button
            variant="link"
            size="xs"
            onClick={() => openTask(epicId)}
            className="ml-3 h-auto"
          >
            View full graph
          </Button>
        </div>
      ) : null}

      {snapshot.error ? (
        <ErrorState
          title="Could not load epic progress"
          description={errorMessage(snapshot.error, 'The epic snapshot could not be loaded.')}
          retry={() => snapshot.refetch()}
        />
      ) : childQuery.error ? (
        <ErrorState
          title="Could not load epic tasks"
          description={errorMessage(childQuery.error, 'The epic task list could not be loaded.')}
          retry={() => childQuery.refetch()}
        />
      ) : children.length === 0 ? (
        <EmptyState
          icon={<Icon name="Inbox" size="lg" />}
          title="No tasks imported"
          description="Run openspec-beads-import to populate this epic dashboard."
        />
      ) : (
        Object.entries(grouped).map(([name, tasks]) => tasks.length > 0 && (
          <section key={name} className="rounded-lg border border-(--color-border)/60 bg-(--color-surface)/30">
            <div className="border-b border-(--color-border) px-4 py-2 text-xs font-medium text-(--color-fg-muted)">{name} ({tasks.length})</div>
            <div className="divide-y divide-(--color-border)">
              {tasks.map(task => <EpicTaskRow key={task.id} task={task} paused={snapshot.data?.paused_task_ids.includes(task.id) ?? false} project={project} onClaimed={() => { void invalidateProjectData(queryClient, project) }} />)}
            </div>
          </section>
        ))
      )}
      </div>
    </div>
  )
}

function groupChildren(tasks: Task[], readyIds: string[]) {
  const ready = new Set(readyIds)
  return {
    Ready: tasks.filter(t => ready.has(t.id)),
    'In progress': tasks.filter(t => t.status === 'in_progress'),
    Blocked: tasks.filter(t => t.status === 'blocked'),
    'Open (not ready)': tasks.filter(t => t.status === 'open' && !ready.has(t.id)),
    Closed: tasks.filter(t => t.status === 'closed'),
  }
}

function EpicTaskRow({ task, paused, project, onClaimed }: { task: Task; paused: boolean; project: string; onClaimed: () => void }) {
  const { openTask } = useOpenTask()
  const gitViews = useGitViews()
  const labels = gitViews ? task.labels : task.labels.filter(label => !isGitContextLabel(label))
  const { toast } = useToast()
  const claim = useMutation({
    mutationFn: () => claimTask(project, task.id),
    onSuccess: () => {
      toast('Task claimed')
      onClaimed()
    },
    onError: (error) => toast(`Claim failed: ${errorMessage(error, 'Could not claim task.')}`),
  })
  return (
    <div className="flex items-center gap-3 px-4 py-2">
      <Button
        variant="ghost"
        size="md"
        onClick={() => openTask(task.id)}
        className="h-auto min-w-0 flex-1 justify-start border-0 bg-transparent p-0 text-left font-normal hover:bg-transparent"
      >
        <div className="flex items-center gap-2">
          <span className={`rounded border px-1.5 py-0.5 text-2xs ${paletteClass(task.status)}`}>{task.status.replace('_', ' ')}</span>
          {paused && <span className="rounded bg-(--color-surface-hi) px-1.5 py-0.5 text-2xs text-(--color-fg-muted)">Paused</span>}
          <span className="truncate text-sm text-(--color-fg)">{task.title}</span>
        </div>
        <div className="mt-1 flex gap-1">
          {labels.slice(0, 3).map(label => <span key={label} className={`rounded px-1.5 py-0.5 text-2xs ${labelChipClass(label)}`}>{formatLabel(label)}</span>)}
        </div>
      </Button>
      {task.status === 'open' && !task.assignee && (
        <Button
          variant="primary"
          size="xs"
          onClick={() => claim.mutate()}
          disabled={claim.isPending}
        >
          Claim
        </Button>
      )}
    </div>
  )
}

function EpicValidationPill({ project, change }: { project: string; change: string }) {
  const validate = useMutation({ mutationFn: () => runOpenspecValidate(project, change) })
  const result = validate.data
  return (
    <Tooltip label="Validation state" description="Runs OpenSpec validation and shows whether the current change artifacts pass.">
      <Button
        variant="secondary"
        size="xs"
        onClick={() => validate.mutate()}
        className={!result ? 'border-(--color-border-strong) text-(--color-fg-muted)' : result.valid ? 'border-(--color-success)/40 bg-(--color-success-subtle) text-(--color-success-fg)' : 'border-(--color-danger)/40 bg-(--color-danger-subtle) text-(--color-danger-fg)'}
      >
        {validate.isPending ? 'validating…' : !result ? 'Validate' : result.valid ? 'Validation: pass' : `Validation: fail (${result.errors.length})`}
      </Button>
    </Tooltip>
  )
}

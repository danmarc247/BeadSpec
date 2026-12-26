import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQueries, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import type {
  AgentRunAnswer,
  AgentRunEnvelope,
  AgentRunLog,
  AgentRunMode,
  AgentRunSummary,
  ChangeWorktree,
  PermissionMode,
  RunLimits,
} from '../../../bindings'
import { useIsViewOnly } from '../../../hooks/useProjectPermission'
import { commands, unwrap } from '../../../ipc'
import { onAppEvent } from '../../../lib/appEvents'
import { cn } from '../../../lib/cn'
import { isSshProject } from '../../../lib/projectPath'
import { updateSessionMemory, useSessionMemory } from '../../../stores/agentSession'
import { openChangePrompt } from '../../../stores/changePrompt'
import { openCityDispatch } from '../../../stores/cityDispatch'
import { useModuleSettingsStore } from '../../../stores/moduleSettings'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { useToast } from '../../../stores/toasts'
import { worktreesKey } from '../WorktreePanel'
import { Chip, Notice } from '../parts'
import { BuildPane } from './BuildPane'
import { DraftPane } from './DraftPane'
import { ExplorePane } from './ExplorePane'
import { defaultLimitsForMode, draftPrompt, planningContext, projectRunEvents } from './agentSessionUtils'

export interface AgentSessionViewProps {
  project: string
  change: string
  slug: string
  canWrite: boolean
}

const MODES: { id: AgentRunMode; label: string; icon: 'MessageSquare' | 'FileText' | 'Hammer' }[] = [
  { id: 'explore', label: 'Explore', icon: 'MessageSquare' },
  { id: 'draft', label: 'Draft / Outline', icon: 'FileText' },
  { id: 'build', label: 'Build', icon: 'Hammer' },
]

const NO_EVENTS: readonly AgentRunEnvelope[] = []
const loadedLogs = (results: UseQueryResult<AgentRunLog>[]) => results.flatMap(({ data }) => (data ? [data] : []))

function inOrder(saved: readonly AgentRunEnvelope[], live: readonly AgentRunEnvelope[]): AgentRunEnvelope[] {
  return [...new Map([...saved, ...live].map(envelope => [envelope.seq, envelope])).values()].sort((a, b) => a.seq - b.seq)
}

export default function AgentSessionView({
  project,
  change,
  slug,
  canWrite,
}: AgentSessionViewProps) {
  const client = useQueryClient()
  const { toast } = useToast()
  const remote = isSshProject(project)
  const isViewOnly = useIsViewOnly(project)

  const [mode, setMode] = useState<AgentRunMode>('explore')
  const [permissionMode, setPermissionMode] = useState<PermissionMode>('ask_before_write')
  const [limits, setLimits] = useState<RunLimits>(() => defaultLimitsForMode('build'))
  const [liveEventsByRun, setLiveEventsByRun] = useState<Record<string, AgentRunEnvelope[]>>({})
  const [runError, setRunError] = useState<string | null>(null)
  const memory = useSessionMemory(project, change)
  const hasGasCity = useModuleSettingsStore(state => state.enableGasCity)

  const runsKey = useMemo(() => ['openspec-agent-runs', project, change] as const, [project, change])

  const runsQuery = useQuery({
    queryKey: runsKey,
    queryFn: () => unwrap(commands.listAgentRuns(project, change)),
    enabled: !remote,
  })

  const worktreesQuery = useQuery({
    queryKey: worktreesKey(project, change),
    queryFn: () => unwrap(commands.listChangeWorktrees(project, change)),
    enabled: !remote,
  })

  const activeWorktree: ChangeWorktree | null = worktreesQuery.data?.[0] ?? null
  const runs = useMemo(() => runsQuery.data ?? [], [runsQuery.data])
  // Every mode shows its own latest run, so that a draft or a build does not hide what was explored.
  const activeRunId = runs.find(run => run.mode === mode)?.run_id ?? null

  const logs = useQueries({
    queries: runs.filter(run => run.mode !== 'build' || run.run_id === activeRunId).map(({ run_id }) => ({
      queryKey: ['openspec-agent-run-log', run_id],
      queryFn: () => unwrap(commands.getAgentRunLog(run_id)),
      enabled: !remote,
    })),
    combine: loadedLogs,
  })

  // Listen to normalized agent-run-event updates from Rust or Demo backend.
  useEffect(() => {
    if (remote) return
    let active = true
    const stopListening = onAppEvent<AgentRunEnvelope>('agent-run-event', payload => {
      if (!active) return
      setLiveEventsByRun(prev => {
        const list = prev[payload.run_id] ?? []
        if (list.some(item => item.seq === payload.seq)) return prev
        return { ...prev, [payload.run_id]: [...list, payload] }
      })
      if (
        payload.event.kind === 'completed'
        || payload.event.kind === 'stopped'
        || payload.event.kind === 'failed'
        || payload.event.kind === 'question'
        || payload.event.kind === 'tool_request'
      ) {
        void client.invalidateQueries({ queryKey: runsKey })
        void client.invalidateQueries({ queryKey: ['openspec-agent-run-log', payload.run_id] })
      }
    })
    return () => {
      active = false
      stopListening()
    }
  }, [client, remote, runsKey])

  /** Oldest run first. */
  const projections = useMemo(() => runs.map(run => {
    const log = logs.find(entry => entry.run.run_id === run.run_id)
    const events = inOrder(log?.events ?? NO_EVENTS, liveEventsByRun[run.run_id] ?? NO_EVENTS)
    return { run: log?.run ?? run, events, projection: projectRunEvents(events) }
  }).reverse(), [liveEventsByRun, logs, runs])

  const active = projections.find(entry => entry.run.run_id === activeRunId)
  const activeRun: AgentRunSummary | null = active?.run ?? null
  const projection = useMemo(() => active?.projection ?? projectRunEvents(NO_EVENTS), [active])

  const context = useMemo(() => planningContext(
    projections.filter(({ run }) => run.mode !== 'build').map(({ run, projection: found }) => ({
      runId: run.run_id, projection: found, isCurrent: run.run_id === runs.find(({ mode: of }) => of === 'explore')?.run_id,
    })),
    memory.notes, new Set(memory.confirmed),
  ), [memory.confirmed, memory.notes, projections, runs])

  const drafted = [...projections].reverse().find(entry => entry.projection.draft)

  const startMutation = useMutation({
    mutationFn: (params: {
      runMode: AgentRunMode
      prompt: string
      runPermission: PermissionMode
      runLimits: RunLimits
    }) =>
      unwrap(commands.startAgentRun({
        project_path: project,
        change_name: change,
        worktree_path: params.runMode === 'build' ? (activeWorktree?.path ?? null) : null,
        mode: params.runMode,
        driver: 'fake',
        permission_mode: params.runPermission,
        limits: params.runLimits,
        prompt: params.prompt,
        external_confirmed: false,
        scenario: params.runMode,
        custom_command: null,
      })),
    onSuccess: started => {
      setRunError(null)
      client.setQueryData<AgentRunSummary[]>(runsKey, old => [started, ...(old ?? []).filter(run => run.run_id !== started.run_id)])
      void client.invalidateQueries({ queryKey: runsKey })
      void client.invalidateQueries({ queryKey: ['openspec-agent-run-log', started.run_id] })
    },
    onError: error => setRunError(String(error)),
  })

  const answerMutation = useMutation({
    mutationFn: ({ runId, answer }: { runId: string; answer: AgentRunAnswer }) =>
      unwrap(commands.answerAgentRun(runId, answer)),
    onSuccess: updated => {
      setRunError(null)
      void client.invalidateQueries({ queryKey: runsKey })
      void client.invalidateQueries({ queryKey: ['openspec-agent-run-log', updated.run_id] })
    },
    onError: error => setRunError(String(error)),
  })

  const stopMutation = useMutation({
    mutationFn: (runId: string) => unwrap(commands.stopAgentRun(runId)),
    onSuccess: stopped => {
      setRunError(null)
      void client.invalidateQueries({ queryKey: runsKey })
      void client.invalidateQueries({ queryKey: ['openspec-agent-run-log', stopped.run_id] })
      toast('Agent run stopped')
    },
    onError: error => setRunError(String(error)),
  })

  const isRunActive = activeRun?.status === 'running' || activeRun?.status === 'waiting_for_input'

  if (remote) {
    return (
      <div data-tour="openspec-agent-session" className="p-5">
        <Notice tone="info">
          Local agent runs are not available for remote projects yet. Use Copy prompt to work with an agent on that host.
        </Notice>
      </div>
    )
  }

  return (
    <div data-tour="openspec-agent-session" className="@container flex h-full min-h-0 flex-col">
      {/* Mode bar & active run controls */}
      <div className="flex flex-shrink-0 flex-wrap items-center justify-between gap-2 border-b border-(--color-border) bg-(--color-surface) px-4 py-2">
        <div role="tablist" aria-label="Agent workflow mode" className="flex flex-wrap items-center gap-1">
          {MODES.map(item => {
            const active = mode === item.id
            return (
              <Button
                key={item.id}
                size="xs"
                variant="ghost"
                role="tab"
                aria-selected={active}
                leadingIcon={<Icon name={item.icon} size="sm" />}
                onClick={() => setMode(item.id)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-xs',
                  active && 'border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-fg)',
                )}
              >
                {item.label}
              </Button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeRun && (
            <Chip
              tone={
                activeRun.status === 'running'
                  ? 'info'
                  : activeRun.status === 'waiting_for_input'
                    ? 'warning'
                    : activeRun.status === 'completed'
                      ? 'success'
                      : activeRun.status === 'failed'
                        ? 'danger'
                        : 'neutral'
              }
            >
              {activeRun.status.replace(/_/g, ' ')}
            </Chip>
          )}
          {isRunActive && activeRun && (
            <Button
              size="xs"
              variant="danger"
              loading={stopMutation.isPending}
              leadingIcon={<Icon name="CircleStop" size="sm" />}
              onClick={() => stopMutation.mutate(activeRun.run_id)}
            >
              Stop
            </Button>
          )}
          <Button
            size="xs"
            variant="ghost"
            leadingIcon={<Icon name="ClipboardCopy" size="sm" />}
            onClick={() => openChangePrompt(project, change, { kind: mode === 'draft' ? 'draft' : mode })}
          >
            Copy prompt
          </Button>
        </div>
      </div>

      <Notice
        tone="info" className="mx-4 mt-3 shrink-0"
        action={hasGasCity && (
          <Button size="xs" onClick={() => openCityDispatch({ project, change: slug, issues: [], title: slug })}>Send to Gas City…</Button>
        )}
      >
        <p className="font-medium">Local test driver</p>
        <p className="mt-0.5 text-xs text-(--color-fg-muted)">
          Real coding agents are not connected yet. Runs here answer with fixed sample text and cost nothing. To work with an agent, use Copy prompt{hasGasCity && ' or Send to Gas City'}.
        </p>
      </Notice>

      {runError && (
        <Notice tone="danger" role="alert" className="mx-4 mt-3 shrink-0">
          {runError}
        </Notice>
      )}

      {mode === 'explore' && (
        <ExplorePane
          isViewOnly={isViewOnly}
          change={change}
          activeRun={activeRun}
          messages={projection.messages}
          notes={context.notes}
          questions={context.questions}
          decisions={context.decisions}
          warnings={projection.warnings}
          isBusy={startMutation.isPending || answerMutation.isPending}
          onStartExplore={prompt =>
            startMutation.mutate({
              runMode: 'explore',
              prompt,
              runPermission: 'plan_only',
              runLimits: defaultLimitsForMode('explore'),
            })}
          onSendMessage={text => {
            if (!activeRun) return
            answerMutation.mutate({ runId: activeRun.run_id, answer: { kind: 'user_message', text } })
          }}
          onAnswerQuestion={(requestId, answer) => {
            if (!activeRun) return
            answerMutation.mutate({
              runId: activeRun.run_id,
              answer: { kind: 'question_answer', request_id: requestId, answer },
            })
          }}
          onAddUserNote={(title, body) => {
            const note = { id: crypto.randomUUID(), title, body: body || null }
            updateSessionMemory(project, change, ({ notes }) => ({ notes: [...notes, note] }))
          }}
          onConfirmDecision={id => {
            updateSessionMemory(project, change, ({ confirmed }) => ({ confirmed: [...confirmed, id] }))
          }}
          onOpenDraft={() => setMode('draft')}
        />
      )}

      {mode === 'draft' && (
        <DraftPane
          isViewOnly={isViewOnly}
          project={project}
          change={change}
          canWrite={canWrite}
          draft={drafted?.projection.draft ?? null}
          runId={drafted?.run.run_id ?? null}
          warnings={projection.warnings}
          isBusy={startMutation.isPending || isRunActive}
          onGenerateDraft={() =>
            startMutation.mutate({
              runMode: 'draft',
              prompt: draftPrompt(change, context),
              runPermission: 'plan_only',
              runLimits: defaultLimitsForMode('draft'),
            })}
          onOpenBuild={() => setMode('build')}
        />
      )}

      {mode === 'build' && (
        <BuildPane
          isViewOnly={isViewOnly}
          project={project}
          change={change}
          slug={slug}
          canWrite={canWrite}
          activeWorktree={activeWorktree}
          onWorktreeChange={wt => client.setQueryData(worktreesKey(project, change), wt ? [wt] : [])}
          activeRun={activeRun}
          permissionMode={permissionMode}
          onPermissionModeChange={setPermissionMode}
          limits={limits}
          onLimitsChange={setLimits}
          messages={projection.messages}
          toolRequests={projection.toolRequests}
          questions={projection.questions}
          warnings={projection.warnings}
          usage={projection.usage}
          envelopes={active?.events ?? NO_EVENTS}
          isBusy={startMutation.isPending || answerMutation.isPending || stopMutation.isPending}
          onStartBuild={() =>
            startMutation.mutate({
              runMode: 'build',
              prompt: `Build open tasks for ${change} in the change worktree.`,
              runPermission: permissionMode,
              runLimits: limits,
            })}
          onStopRun={() => {
            if (activeRun) stopMutation.mutate(activeRun.run_id)
          }}
          onApproveTool={(requestId, allow, allowInRun) => {
            if (!activeRun) return
            answerMutation.mutate({
              runId: activeRun.run_id,
              answer: { kind: 'tool_approval', request_id: requestId, allow, allow_in_run: allowInRun },
            })
          }}
          onAnswerQuestion={(requestId, answer) => {
            if (!activeRun) return
            answerMutation.mutate({
              runId: activeRun.run_id,
              answer: { kind: 'question_answer', request_id: requestId, answer },
            })
          }}
        />
      )}
    </div>
  )
}

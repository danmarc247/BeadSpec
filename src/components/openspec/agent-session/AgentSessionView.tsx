import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { listen } from '@tauri-apps/api/event'
import type {
  AgentDriverKind,
  AgentRunAnswer,
  AgentRunEnvelope,
  AgentRunMode,
  AgentRunSummary,
  ChangeSource,
  ChangeWorktree,
  PermissionMode,
  RunLimits,
} from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { cn } from '../../../lib/cn'
import { isSshProject } from '../../../lib/projectPath'
import { openChangePrompt } from '../../../stores/changePrompt'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { useToast } from '../../ui/useToast'
import { worktreesKey } from '../WorktreePanel'
import { Chip, Notice } from '../parts'
import { BuildPane } from './BuildPane'
import { DraftPane } from './DraftPane'
import { ExplorePane } from './ExplorePane'
import {
  defaultLimitsForMode,
  projectRunEvents,
  type SessionNote,
} from './agentSessionUtils'

export interface AgentSessionViewProps {
  project: string
  change: string
  slug: string
  source: ChangeSource | undefined
  canWrite: boolean
}

const MODES: { id: AgentRunMode; label: string; icon: 'MessageSquare' | 'FileText' | 'Hammer' }[] = [
  { id: 'explore', label: 'Explore', icon: 'MessageSquare' },
  { id: 'draft', label: 'Draft / Outline', icon: 'FileText' },
  { id: 'build', label: 'Build', icon: 'Hammer' },
]

export default function AgentSessionView({
  project,
  change,
  slug,
  source,
  canWrite,
}: AgentSessionViewProps) {
  const client = useQueryClient()
  const { toast } = useToast()
  const remote = isSshProject(project)

  const [mode, setMode] = useState<AgentRunMode>('explore')
  const [driver, setDriver] = useState<AgentDriverKind>('fake')
  const [permissionMode, setPermissionMode] = useState<PermissionMode>('ask_before_write')
  const [limits, setLimits] = useState<RunLimits>(() => defaultLimitsForMode('build'))
  const [externalConfirmed, setExternalConfirmed] = useState(false)
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const [liveEventsByRun, setLiveEventsByRun] = useState<Record<string, AgentRunEnvelope[]>>({})
  const [userNotes, setUserNotes] = useState<SessionNote[]>([])
  const [confirmedDecisions, setConfirmedDecisions] = useState<Set<string>>(() => new Set())
  const [runError, setRunError] = useState<string | null>(null)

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
  const currentRunId = selectedRunId ?? runs[0]?.run_id ?? null

  const logQuery = useQuery({
    queryKey: ['openspec-agent-run-log', currentRunId],
    queryFn: () => unwrap(commands.getAgentRunLog(currentRunId!)),
    enabled: !remote && currentRunId !== null,
  })

  // Listen to normalized agent-run-event updates from Rust or Demo backend.
  useEffect(() => {
    if (remote) return
    let active = true
    const unlisten = listen<AgentRunEnvelope>('agent-run-event', ({ payload }) => {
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
      void unlisten.then(stop => stop()).catch(() => {})
    }
  }, [client, remote, runsKey])

  const activeRun: AgentRunSummary | null = useMemo(() => {
    if (!currentRunId) return null
    return logQuery.data?.run ?? runs.find(r => r.run_id === currentRunId) ?? null
  }, [currentRunId, logQuery.data?.run, runs])

  const mergedEnvelopes = useMemo(() => {
    if (!currentRunId) return []
    const persisted = logQuery.data?.events ?? []
    const live = liveEventsByRun[currentRunId] ?? []
    const bySeq = new Map<number, AgentRunEnvelope>()
    for (const env of persisted) bySeq.set(env.seq, env)
    for (const env of live) bySeq.set(env.seq, env)
    return [...bySeq.values()].sort((a, b) => a.seq - b.seq)
  }, [currentRunId, liveEventsByRun, logQuery.data?.events])

  const projection = useMemo(
    () => projectRunEvents(mergedEnvelopes, userNotes, confirmedDecisions),
    [confirmedDecisions, mergedEnvelopes, userNotes],
  )

  const startMutation = useMutation({
    mutationFn: (params: {
      runMode: AgentRunMode
      prompt: string
      runPermission: PermissionMode
      runLimits: RunLimits
      scenario?: string
    }) =>
      unwrap(commands.startAgentRun({
        project_path: project,
        change_name: change,
        worktree_path: params.runMode === 'build' ? (activeWorktree?.path ?? null) : null,
        mode: params.runMode,
        driver,
        permission_mode: params.runPermission,
        limits: params.runLimits,
        prompt: params.prompt,
        external_confirmed: driver === 'fake' ? false : externalConfirmed,
        scenario: driver === 'fake' ? (params.scenario ?? params.runMode) : null,
        custom_command: null,
      })),
    onSuccess: started => {
      setRunError(null)
      setSelectedRunId(started.run_id)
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

  const handleDriverChange = (next: AgentDriverKind) => {
    setDriver(next)
    setExternalConfirmed(false)
  }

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

      {runError && (
        <Notice tone="danger" role="alert" className="mx-4 mt-3 shrink-0">
          {runError}
        </Notice>
      )}

      {mode === 'explore' && (
        <ExplorePane
          change={change}
          activeRun={activeRun}
          driver={driver}
          onDriverChange={handleDriverChange}
          externalConfirmed={externalConfirmed}
          onExternalConfirmedChange={setExternalConfirmed}
          messages={projection.messages}
          notes={projection.notes}
          questions={projection.questions}
          decisions={projection.decisions}
          warnings={projection.warnings}
          isBusy={startMutation.isPending || answerMutation.isPending}
          onStartExplore={prompt =>
            startMutation.mutate({
              runMode: 'explore',
              prompt,
              runPermission: 'plan_only',
              runLimits: defaultLimitsForMode('explore'),
              scenario: 'explore',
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
            setUserNotes(prev => [
              ...prev,
              { id: `user-note-${Date.now()}`, title, body: body || null, status: 'open', source: 'user' },
            ])
          }}
          onConfirmDecision={id => {
            setConfirmedDecisions(prev => new Set(prev).add(id))
          }}
          onOpenDraft={() => setMode('draft')}
        />
      )}

      {mode === 'draft' && (
        <DraftPane
          project={project}
          change={change}
          source={source}
          canWrite={canWrite}
          driver={driver}
          externalConfirmed={externalConfirmed}
          agentDraft={projection.draft}
          notes={projection.notes}
          decisions={projection.decisions}
          questions={projection.questions}
          isBusy={startMutation.isPending}
          onGenerateDraft={() =>
            startMutation.mutate({
              runMode: 'draft',
              prompt: `Draft proposal, specs, design, and tasks for ${change} from current notes and decisions.`,
              runPermission: 'plan_only',
              runLimits: defaultLimitsForMode('draft'),
              scenario: 'draft',
            })}
          onOpenBuild={() => setMode('build')}
        />
      )}

      {mode === 'build' && (
        <BuildPane
          project={project}
          change={change}
          slug={slug}
          canWrite={canWrite}
          activeWorktree={activeWorktree}
          onWorktreeChange={wt => client.setQueryData(worktreesKey(project, change), wt ? [wt] : [])}
          activeRun={activeRun}
          driver={driver}
          onDriverChange={handleDriverChange}
          permissionMode={permissionMode}
          onPermissionModeChange={setPermissionMode}
          limits={limits}
          onLimitsChange={setLimits}
          externalConfirmed={externalConfirmed}
          onExternalConfirmedChange={setExternalConfirmed}
          messages={projection.messages}
          toolRequests={projection.toolRequests}
          questions={projection.questions}
          warnings={projection.warnings}
          usage={projection.usage}
          envelopes={mergedEnvelopes}
          isBusy={startMutation.isPending || answerMutation.isPending || stopMutation.isPending}
          onStartBuild={() =>
            startMutation.mutate({
              runMode: 'build',
              prompt: `Build open tasks for ${change} in the change worktree.`,
              runPermission: permissionMode,
              runLimits: limits,
              scenario: 'build',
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

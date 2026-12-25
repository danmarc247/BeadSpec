import { useState } from 'react'
import type {
  AgentDriverKind,
  AgentRunEnvelope,
  AgentRunSummary,
  ChangeWorktree,
  PermissionMode,
  RunLimits,
} from '../../../bindings'
import { cn } from '../../../lib/cn'
import { openChangePrompt } from '../../../stores/changePrompt'
import { openCityDispatch } from '../../../stores/cityDispatch'
import { useModuleSettingsStore } from '../../../stores/moduleSettings'
import { Button } from '../../ui/Button'
import { Choice } from '../../ui/Choice'
import { Icon } from '../../ui/Icon'
import { WorktreePanel } from '../WorktreePanel'
import { Chip, Notice, Section } from '../parts'
import {
  DRIVER_LABELS,
  PERMISSION_LABELS,
  describeToolAction,
  type SessionMessage,
  type SessionQuestion,
  type SessionToolRequest,
  type SessionUsage,
} from './agentSessionUtils'

interface BuildPaneProps {
  project: string
  change: string
  slug: string
  canWrite: boolean
  activeWorktree: ChangeWorktree | null
  onWorktreeChange: (worktree: ChangeWorktree | null) => void
  activeRun: AgentRunSummary | null
  driver: AgentDriverKind
  onDriverChange: (driver: AgentDriverKind) => void
  permissionMode: PermissionMode
  onPermissionModeChange: (mode: PermissionMode) => void
  limits: RunLimits
  onLimitsChange: (limits: RunLimits) => void
  externalConfirmed: boolean
  onExternalConfirmedChange: (confirmed: boolean) => void
  messages: readonly SessionMessage[]
  toolRequests: readonly SessionToolRequest[]
  questions: readonly SessionQuestion[]
  warnings: readonly string[]
  usage: SessionUsage
  envelopes: readonly AgentRunEnvelope[]
  isBusy: boolean
  onStartBuild: () => void
  onStopRun: () => void
  onApproveTool: (requestId: string, allow: boolean, allowInRun: boolean) => void
  onAnswerQuestion: (requestId: string, answer: string) => void
}

const NUMBER_INPUT =
  'mt-1 block h-8 w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-2.5 text-sm text-(--color-fg) tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--color-accent)'

export function BuildPane({
  project,
  change,
  slug,
  canWrite,
  activeWorktree,
  onWorktreeChange,
  activeRun,
  driver,
  onDriverChange,
  permissionMode,
  onPermissionModeChange,
  limits,
  onLimitsChange,
  externalConfirmed,
  onExternalConfirmedChange,
  messages,
  toolRequests,
  questions,
  warnings,
  usage,
  envelopes,
  isBusy,
  onStartBuild,
  onStopRun,
  onApproveTool,
  onAnswerQuestion,
}: BuildPaneProps) {
  const [workerKind, setWorkerKind] = useState<'local' | 'gascity'>('local')
  const [showLog, setShowLog] = useState(false)
  const [questionChoices, setQuestionChoices] = useState<Record<string, string>>({})
  const hasGasCity = useModuleSettingsStore(state => state.enableGasCity)

  const isRunning = activeRun?.status === 'running' || activeRun?.status === 'waiting_for_input'
  const isExternal = DRIVER_LABELS[driver].external
  const canStart = canWrite && !isBusy && !isRunning && (!isExternal || externalConfirmed)
  const pendingTools = toolRequests.filter(req => req.resolved === null)
  const resolvedTools = toolRequests.filter(req => req.resolved !== null)
  const openQuestions = questions.filter(q => q.answered === null)

  return (
    <div data-tour="openspec-agent-build" className="@container flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl space-y-5 p-4 @sm:p-5">
        {/* Worker selection: Local agent vs Gas City handoff */}
        <Section title="Who does the work?">
          <div role="radiogroup" aria-label="Build worker" className="grid gap-3 @xl:grid-cols-2">
            <Choice
              name="build-worker"
              value="local"
              checked={workerKind === 'local'}
              onChoose={() => setWorkerKind('local')}
            >
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-(--color-fg)">Local agent in worktree</span>
                <span className="block text-xs text-(--color-fg-muted)">
                  Runs with Rust permission checks, duration and budget limits, and a Stop control.
                </span>
              </span>
            </Choice>
            <Choice
              name="build-worker"
              value="gascity"
              checked={workerKind === 'gascity'}
              onChoose={() => setWorkerKind('gascity')}
            >
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-(--color-fg)">Gas City handoff</span>
                <span className="block text-xs text-(--color-fg-muted)">
                  Dispatches linked issues to a Gas City pool without starting a local agent here.
                </span>
              </span>
            </Choice>
          </div>
        </Section>

        {workerKind === 'gascity' ? (
          <div data-tour="openspec-gascity-handoff" className="space-y-4 rounded-lg border border-(--color-border) bg-(--color-surface) p-4 text-sm">
            <div className="space-y-1">
              <h3 className="font-semibold text-(--color-fg)">Hand off {change} to Gas City</h3>
              <p className="text-(--color-fg-muted)">
                Gas City assigns agents, folders, and permissions on its own schedule and keeps running if BeadSpec+ closes. No local coding agent is started by BeadSpec+.
              </p>
            </div>
            {hasGasCity ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  leadingIcon={<Icon name="Send" size="sm" />}
                  onClick={() => openCityDispatch({ project, change: slug, issues: [], title: slug })}
                >
                  Send to Gas City…
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  leadingIcon={<Icon name="ClipboardCopy" size="sm" />}
                  onClick={() => openChangePrompt(project, change, { kind: 'build' })}
                >
                  Copy prompt instead
                </Button>
              </div>
            ) : (
              <Notice tone="info">
                Gas City is switched off in Settings. Enable Gas City there, or use Copy prompt with zero local execution.
              </Notice>
            )}
          </div>
        ) : (
          <div className="grid gap-5 @3xl:grid-cols-[minmax(0,1fr)_20rem]">
            {/* Main Build configuration + live feed */}
            <div className="min-w-0 space-y-5">
              {/* Configuration card */}
              <div className="space-y-4 rounded-lg border border-(--color-border) bg-(--color-surface) p-4">
                <div className="grid gap-3 @lg:grid-cols-2">
                  <label className="block text-xs font-medium text-(--color-fg)">
                    Agent driver
                    <select
                      aria-label="Build agent driver"
                      value={driver}
                      disabled={isRunning}
                      onChange={event => onDriverChange(event.target.value as AgentDriverKind)}
                      className="mt-1 block h-8 w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-2.5 text-sm text-(--color-fg) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--color-accent)"
                    >
                      {(Object.keys(DRIVER_LABELS) as AgentDriverKind[]).map(key => (
                        <option key={key} value={key}>{DRIVER_LABELS[key].label}</option>
                      ))}
                    </select>
                  </label>

                  <label className="block text-xs font-medium text-(--color-fg)">
                    Permission mode
                    <select
                      aria-label="Build permission mode"
                      value={permissionMode}
                      disabled={isRunning}
                      onChange={event => onPermissionModeChange(event.target.value as PermissionMode)}
                      className="mt-1 block h-8 w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-2.5 text-sm text-(--color-fg) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--color-accent)"
                    >
                      {(Object.keys(PERMISSION_LABELS) as PermissionMode[]).map(mode => (
                        <option key={mode} value={mode}>{PERMISSION_LABELS[mode].label}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <p className="text-xs text-(--color-fg-muted)">
                  {PERMISSION_LABELS[permissionMode].description}
                </p>

                {/* Explicit Limits */}
                <div className="grid gap-3 @sm:grid-cols-3">
                  <label className="block text-xs font-medium text-(--color-fg)">
                    Time limit (minutes)
                    <input
                      type="number"
                      min={1}
                      max={120}
                      disabled={isRunning}
                      value={Math.max(1, Math.round(limits.max_duration_secs / 60))}
                      onChange={event => {
                        const mins = Math.max(1, Math.min(120, Number(event.target.value) || 1))
                        onLimitsChange({ ...limits, max_duration_secs: mins * 60 })
                      }}
                      className={NUMBER_INPUT}
                    />
                  </label>
                  <label className="block text-xs font-medium text-(--color-fg)">
                    Budget limit (USD)
                    <input
                      type="number"
                      min={0.5}
                      max={100}
                      step={0.5}
                      disabled={isRunning}
                      value={limits.max_cost_usd_estimate ?? 0}
                      onChange={event => {
                        const cost = Math.max(0.5, Math.min(100, Number(event.target.value) || 0.5))
                        onLimitsChange({ ...limits, max_cost_usd_estimate: cost })
                      }}
                      className={NUMBER_INPUT}
                    />
                  </label>
                  <label className="block text-xs font-medium text-(--color-fg)">
                    Turn limit
                    <input
                      type="number"
                      min={1}
                      max={100}
                      disabled={isRunning}
                      value={limits.max_turns}
                      onChange={event => {
                        const turns = Math.max(1, Math.min(100, Number(event.target.value) || 1))
                        onLimitsChange({ ...limits, max_turns: turns })
                      }}
                      className={NUMBER_INPUT}
                    />
                  </label>
                </div>

                {isExternal && !isRunning && (
                  <Notice tone="warning">
                    <p className="font-medium text-(--color-fg)">Opt-in external agent confirmation</p>
                    <p className="mt-0.5 text-xs text-(--color-fg-muted)">{DRIVER_LABELS[driver].note}</p>
                    <label className="mt-2 flex items-center gap-2 text-xs text-(--color-fg)">
                      <input
                        type="checkbox"
                        checked={externalConfirmed}
                        onChange={event => onExternalConfirmedChange(event.target.checked)}
                        className="accent-(--color-accent)"
                      />
                      <span>
                        I confirm starting this external agent with {PERMISSION_LABELS[permissionMode].label}, ${limits.max_cost_usd_estimate} budget limit, and {Math.round(limits.max_duration_secs / 60)} min time limit.
                      </span>
                    </label>
                  </Notice>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-(--color-border) pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {isRunning ? (
                      <Button
                        size="sm"
                        variant="danger"
                        leadingIcon={<Icon name="CircleStop" size="sm" />}
                        onClick={onStopRun}
                      >
                        Stop run
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={!canStart}
                        loading={isBusy}
                        leadingIcon={<Icon name="Play" size="sm" />}
                        onClick={onStartBuild}
                      >
                        Start build run
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      leadingIcon={<Icon name="ClipboardCopy" size="sm" />}
                      onClick={() => openChangePrompt(project, change, { kind: 'build' })}
                    >
                      Copy prompt
                    </Button>
                  </div>
                  <p className="text-xs text-(--color-fg-subtle) tabular-nums">
                    Stops at ${(limits.max_cost_usd_estimate ?? 0).toFixed(2)}, {Math.round(limits.max_duration_secs / 60)} min, or {limits.max_turns} turns.
                  </p>
                </div>
              </div>

              {/* Pending approvals */}
              {pendingTools.length > 0 && (
                <div className="space-y-2.5" data-tour="openspec-agent-approvals">
                  {pendingTools.map(req => (
                    <div
                      key={req.request_id}
                      role="region"
                      aria-label={`Approval request ${req.tool_name}`}
                      className="space-y-2.5 rounded-lg border border-(--color-warning)/60 bg-(--color-surface) p-4 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 font-semibold text-(--color-fg)">
                          <Icon name="Terminal" size="sm" className="text-(--color-warning)" />
                          Approval needed: {req.tool_name}
                        </span>
                        <Chip tone="warning">Waiting</Chip>
                      </div>
                      <pre className="overflow-x-auto rounded-md border border-(--color-border) bg-(--color-bg) px-3 py-2 font-mono text-xs text-(--color-fg)">
                        {describeToolAction(req.action)}
                      </pre>
                      <p className="text-xs text-(--color-fg-muted)">{req.reason}</p>
                      <div className="flex flex-wrap gap-2">
                        <Button size="xs" variant="secondary" onClick={() => onApproveTool(req.request_id, true, false)}>
                          Allow once
                        </Button>
                        <Button size="xs" variant="secondary" onClick={() => onApproveTool(req.request_id, true, true)}>
                          Allow in this run
                        </Button>
                        <Button size="xs" variant="danger" onClick={() => onApproveTool(req.request_id, false, false)}>
                          Deny
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Pending build questions */}
              {openQuestions.length > 0 && (
                <div className="space-y-2.5">
                  {openQuestions.map(q => {
                    const selected = questionChoices[q.request_id] ?? ''
                    return (
                      <div
                        key={q.request_id}
                        className="space-y-2.5 rounded-lg border border-(--color-warning)/60 bg-(--color-surface) p-4 text-sm"
                      >
                        <p className="font-semibold text-(--color-fg)">{q.prompt}</p>
                        {q.why && <p className="text-xs text-(--color-fg-muted)">{q.why}</p>}
                        <div className="space-y-1.5" role="radiogroup" aria-label={q.prompt}>
                          {q.options.map(option => (
                            <label
                              key={option.id}
                              className={cn(
                                'flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-xs',
                                selected === option.label
                                  ? 'border-(--color-accent-border) bg-(--color-accent-subtle)'
                                  : 'border-(--color-border) bg-(--color-bg)',
                              )}
                            >
                              <input
                                type="radio"
                                name={`build-q-${q.request_id}`}
                                checked={selected === option.label}
                                onChange={() => setQuestionChoices(prev => ({ ...prev, [q.request_id]: option.label }))}
                                className="accent-(--color-accent)"
                              />
                              <span className="font-medium text-(--color-fg)">{option.label}</span>
                            </label>
                          ))}
                        </div>
                        <Button
                          size="xs"
                          variant="primary"
                          disabled={!selected}
                          onClick={() => onAnswerQuestion(q.request_id, selected)}
                        >
                          Answer
                        </Button>
                      </div>
                    )
                  })}
                </div>
              )}

              {/* Warnings */}
              {warnings.map((warning, idx) => (
                <Notice key={`${warning}-${idx}`} tone="warning" role="status">
                  {warning}
                </Notice>
              ))}

              {/* Live output */}
              <Section
                title="Live output"
                aside={
                  <Button size="xs" variant="ghost" onClick={() => setShowLog(open => !open)}>
                    {showLog ? 'Hide raw log' : `Show raw log (${envelopes.length})`}
                  </Button>
                }
              >
                {messages.length === 0 && resolvedTools.length === 0 ? (
                  <p className="rounded-lg border border-(--color-border) bg-(--color-surface) p-4 text-sm text-(--color-fg-muted)">
                    No build output yet. Configure permissions and limits above, then click Start build run.
                  </p>
                ) : (
                  <div className="space-y-2 rounded-lg border border-(--color-border) bg-(--color-surface) p-3.5 text-sm">
                    {messages.map(msg => (
                      <p key={msg.id} className="whitespace-pre-wrap break-words text-(--color-fg)">
                        {msg.text}
                      </p>
                    ))}
                    {resolvedTools.length > 0 && (
                      <ul className="space-y-1 border-t border-(--color-border) pt-2 text-xs">
                        {resolvedTools.map(tool => (
                          <li key={tool.request_id} className="flex flex-wrap items-center gap-2 text-(--color-fg-muted)">
                            <Chip tone={tool.resolved ? 'success' : 'danger'}>
                              {tool.resolved ? 'Allowed' : 'Denied'}
                            </Chip>
                            <span className="font-mono text-(--color-fg)">{describeToolAction(tool.action)}</span>
                            <span>{tool.reason}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {showLog && (
                  <pre
                    data-testid="agent-raw-log"
                    className="mt-2 max-h-64 overflow-auto rounded-lg border border-(--color-border) bg-(--color-bg) p-3 font-mono text-2xs text-(--color-fg-muted)"
                  >
                    {envelopes.map(env => JSON.stringify(env)).join('\n') || 'No logged events.'}
                  </pre>
                )}
              </Section>
            </div>

            {/* Right sidebar: Worktree & Run telemetry */}
            <aside className="space-y-5">
              <Section title="Worktree">
                <WorktreePanel
                  project={project}
                  change={change}
                  canWrite={canWrite}
                  compact
                  onWorktreeChange={onWorktreeChange}
                />
                {!activeWorktree && (
                  <p className="mt-2 text-xs text-(--color-fg-muted)">
                    Creating a worktree isolates build changes from the main checkout.
                  </p>
                )}
              </Section>

              <Section title="Run limits & usage">
                <dl className="space-y-2 rounded-lg border border-(--color-border) bg-(--color-surface) p-3.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-(--color-fg-muted)">Status</dt>
                    <dd className="font-medium capitalize text-(--color-fg)">
                      {activeRun ? activeRun.status.replace(/_/g, ' ') : 'Idle'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-(--color-fg-muted)">Turns</dt>
                    <dd className="tabular-nums text-(--color-fg)">{usage.turns} / {limits.max_turns}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-(--color-fg-muted)">Estimated cost</dt>
                    <dd className="tabular-nums text-(--color-fg)">
                      ${usage.cost_usd_estimate.toFixed(2)} / ${(limits.max_cost_usd_estimate ?? 0).toFixed(2)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-(--color-fg-muted)">Tokens</dt>
                    <dd className="tabular-nums text-(--color-fg)">
                      {(usage.input_tokens + usage.output_tokens).toLocaleString()}
                    </dd>
                  </div>
                  {activeRun?.stop_reason && (
                    <div className="border-t border-(--color-border) pt-2 text-(--color-fg-muted)">
                      {activeRun.stop_reason}
                    </div>
                  )}
                </dl>
              </Section>
            </aside>
          </div>
        )}
      </div>
    </div>
  )
}

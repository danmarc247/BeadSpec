import { useState } from 'react'
import type {
  EnvironmentKind,
  InstallMethod,
  ToolActionKind,
  ToolActionOutcome,
  ToolActionPlan,
  ToolActionResult,
  ToolStatus,
  ToolStatusKind,
  ToolsEnvironmentReport,
} from '../../bindings'
import { useActiveProject } from '../../hooks/useProject'
import { useRunToolAction, useToolsReport } from '../../hooks/useTools'
import { Badge, type BadgeVariant } from '../ui/Badge'
import { Button } from '../ui/Button'
import { ErrorState } from '../ui/ErrorState'
import { Icon, type IconName } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'

interface PendingAction {
  toolId: string
  action: ToolActionKind
}

const STATUS_BADGE: Record<ToolStatusKind, { variant: BadgeVariant; label: string }> = {
  installed: { variant: 'default', label: 'Installed' },
  up_to_date: { variant: 'success', label: 'Up to date' },
  update_available: { variant: 'warning', label: 'Update available' },
  missing: { variant: 'muted', label: 'Not installed' },
  outdated_unsupported: { variant: 'danger', label: 'Unsupported version' },
}

const OUTCOME_BADGE: Record<ToolActionOutcome, { variant: BadgeVariant; label: string }> = {
  succeeded: { variant: 'success', label: 'Done' },
  failed: { variant: 'danger', label: 'Failed' },
  cancelled: { variant: 'warning', label: 'Stopped' },
}

const METHOD_LABELS: Record<InstallMethod, string> = {
  homebrew: 'Homebrew',
  npm: 'npm',
  winget: 'winget',
  scoop: 'Scoop',
  go: 'Go',
  binary: 'Binary',
  unknown: 'Unknown',
}

const ACTION_LABELS: Record<ToolActionKind, string> = {
  install: 'Install',
  update: 'Update',
  uninstall: 'Uninstall',
}

function environmentIcon(kind: EnvironmentKind): IconName {
  switch (kind) {
    case 'ssh':
      return 'Server'
    case 'wsl':
      return 'Terminal'
    case 'demo':
      return 'Eye'
    case 'local':
      return 'Laptop'
  }
}

function planForAction(tool: ToolStatus, action: ToolActionKind): ToolActionPlan {
  switch (action) {
    case 'install':
      return tool.plans.install
    case 'update':
      return tool.plans.update
    case 'uninstall':
      return tool.plans.uninstall
  }
}

function summarizeReport(report: ToolsEnvironmentReport): string {
  const total = report.tools.length
  const installed = report.tools.filter((t) => t.installed).length
  const updates = report.tools.filter((t) => t.status === 'update_available').length
  const unsupported = report.tools.filter((t) => t.status === 'outdated_unsupported').length

  const parts = [`${installed} of ${total} installed`]
  if (unsupported > 0) {
    parts.push(`${unsupported} unsupported`)
  }
  if (updates > 0) {
    parts.push(`${updates} ${updates === 1 ? 'update' : 'updates'} available`)
  } else if (installed === total && unsupported === 0 && report.latest_checked) {
    parts.push('All up to date')
  }
  return parts.join(' · ')
}

export function ToolManager({ targetPath: explicitTarget }: { targetPath?: string | null }) {
  const activeProject = useActiveProject()
  const targetPath = explicitTarget !== undefined ? explicitTarget : activeProject

  const { data: report, isLoading, isFetching, error, checkForUpdates } = useToolsReport(targetPath)
  const mutation = useRunToolAction(targetPath)

  const [checking, setChecking] = useState(false)
  const [pending, setPending] = useState<PendingAction | null>(null)
  const [resultsByTool, setResultsByTool] = useState<Record<string, ToolActionResult>>({})
  const [errorByTool, setErrorByTool] = useState<Record<string, string>>({})

  const handleCheckUpdates = async () => {
    setChecking(true)
    try {
      await checkForUpdates()
    } finally {
      setChecking(false)
    }
  }

  const handleConfirmRun = async (tool: ToolStatus, action: ToolActionKind) => {
    if (!report || report.read_only) return
    setErrorByTool((prev) => {
      const next = { ...prev }
      delete next[tool.id]
      return next
    })
    try {
      const res = await mutation.mutateAsync({
        toolId: tool.id,
        action,
        command: planForAction(tool, action).command_preview,
      })
      setResultsByTool((prev) => ({ ...prev, [tool.id]: res }))
      setPending(null)
    } catch (err) {
      setErrorByTool((prev) => ({ ...prev, [tool.id]: String(err) }))
    }
  }

  if (isLoading) {
    return (
      <div className="flex flex-col gap-3 px-6 py-4" aria-busy="true">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-5 w-44" />
          <Skeleton className="h-6 w-32" />
        </div>
        <div className="flex flex-col gap-2">
          {[0, 1, 2, 3].map((idx) => (
            <Skeleton key={idx} className="h-16 w-full rounded-md" />
          ))}
        </div>
      </div>
    )
  }

  if (error || !report) {
    return (
      <div className="px-6 py-4">
        <ErrorState
          title="Could not inspect CLI tools"
          description="BeadSpec could not probe companion tools for the active environment."
          details={error ? String(error) : undefined}
          retry={() => {
            void handleCheckUpdates()
          }}
        />
      </div>
    )
  }

  const envBadgeVariant: BadgeVariant = report.read_only ? 'info' : 'default'

  return (
    <div className="@container flex flex-col gap-3 px-6 py-4">
      <div className="flex flex-col gap-2 @md:flex-row @md:items-center @md:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={envBadgeVariant} className="gap-1.5" data-testid="tools-env-badge">
            <Icon name={environmentIcon(report.environment_kind)} size="sm" className="h-3.5 w-3.5" />
            <span>{report.environment_label}</span>
          </Badge>
          <span className="text-xs text-(--color-fg-muted)" data-testid="tools-summary">
            {summarizeReport(report)}
          </span>
        </div>

        <Button
          variant="secondary"
          size="sm"
          loading={checking || isFetching}
          leadingIcon={<Icon name="RefreshCw" size="sm" />}
          onClick={() => {
            void handleCheckUpdates()
          }}
        >
          Check for updates
        </Button>
      </div>

      <div className="divide-y divide-(--color-border) overflow-hidden rounded-lg border border-(--color-border) bg-(--color-surface)">
        {report.tools.map((tool) => {
          const badge = STATUS_BADGE[tool.status]
          const isConfirming = pending?.toolId === tool.id
          const activePlan = isConfirming && pending ? planForAction(tool, pending.action) : null
          const lastResult = resultsByTool[tool.id]
          const toolError = errorByTool[tool.id]
          const isRunningThis =
            mutation.isPending && mutation.variables?.toolId === tool.id

          return (
            <div
              key={tool.id}
              data-testid={`tool-row-${tool.id}`}
              className="flex flex-col gap-2.5 px-4 py-3"
            >
              <div className="flex flex-col gap-2 @md:flex-row @md:items-start @md:justify-between">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-(--color-fg)">{tool.name}</span>
                    <code className="rounded-sm border border-(--color-border) bg-(--color-bg) px-1.5 py-0.5 font-mono text-2xs text-(--color-fg-muted)">
                      {tool.binary}
                    </code>
                    <Badge variant={badge.variant}>{badge.label}</Badge>
                  </div>

                  <p className="text-xs text-(--color-fg-muted)">{tool.description}</p>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-(--color-fg-subtle)">
                    <VersionMeta tool={tool} />
                    {tool.installed && tool.install_method !== 'unknown' && (
                      <span>via {METHOD_LABELS[tool.install_method]}</span>
                    )}
                    {tool.resolved_path && (
                      <span
                        className="max-w-full truncate font-mono text-(--color-fg-subtle)"
                        title={tool.resolved_path}
                      >
                        {tool.resolved_path}
                      </span>
                    )}
                  </div>

                  {tool.latest_check_error && (
                    <p className="text-2xs text-(--color-fg-subtle)">
                      Latest release check: {tool.latest_check_error}
                    </p>
                  )}

                  {tool.notes.map((note, idx) => (
                    <p key={idx} className="text-2xs text-(--color-warning-fg)">
                      {note}
                    </p>
                  ))}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {!tool.installed && (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={mutation.isPending}
                      aria-label={`Install ${tool.name}`}
                      onClick={() => setPending({ toolId: tool.id, action: 'install' })}
                    >
                      Install
                    </Button>
                  )}
                  {tool.installed &&
                    (tool.status === 'update_available' ||
                      tool.status === 'outdated_unsupported') && (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={mutation.isPending}
                        aria-label={`Update ${tool.name}`}
                        onClick={() => setPending({ toolId: tool.id, action: 'update' })}
                      >
                        Update
                      </Button>
                    )}
                  {tool.installed && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={mutation.isPending}
                      aria-label={`Uninstall ${tool.name}`}
                      onClick={() => setPending({ toolId: tool.id, action: 'uninstall' })}
                    >
                      Uninstall
                    </Button>
                  )}
                </div>
              </div>

              {isConfirming && pending && activePlan && (
                <div
                  data-testid={`tool-confirm-${tool.id}`}
                  className="flex flex-col gap-2.5 rounded-md border border-(--color-border-strong) bg-(--color-bg) p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-(--color-fg)">
                      <Icon name="Terminal" size="sm" className="text-(--color-fg-muted)" />
                      <span>
                        Confirm {ACTION_LABELS[pending.action]} · {tool.name}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-2xs text-(--color-fg-subtle)">
                      <span>Target: {report.environment_label}</span>
                      <span>·</span>
                      <span>Method: {activePlan.method_label}</span>
                    </div>
                  </div>

                  {activePlan.command_preview ? (
                    <pre
                      data-testid={`tool-command-preview-${tool.id}`}
                      className="overflow-x-auto rounded-sm border border-(--color-border) bg-(--color-surface) px-2.5 py-2 font-mono text-xs text-(--color-fg)"
                    >
                      {activePlan.command_preview}
                    </pre>
                  ) : (
                    <p className="text-xs text-(--color-fg-muted)">
                      No automatic command is available for this environment.
                    </p>
                  )}

                  {activePlan.notes.length > 0 && (
                    <ul className="flex flex-col gap-1 text-2xs text-(--color-warning-fg)">
                      {activePlan.notes.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  )}

                  {report.read_only && (
                    <div
                      data-testid="tools-demo-readonly-notice"
                      className="flex items-center gap-1.5 rounded-sm border border-(--color-border) bg-(--color-info-subtle) px-2.5 py-1.5 text-xs text-(--color-info-fg)"
                    >
                      <Icon name="Info" size="sm" className="shrink-0" />
                      <span>
                        Demo mode is read-only — preview only; this command will not be executed.
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isRunningThis}
                      onClick={() => setPending(null)}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant={pending.action === 'uninstall' ? 'danger' : 'primary'}
                      size="sm"
                      loading={isRunningThis}
                      disabled={report.read_only || !activePlan.supported || mutation.isPending}
                      onClick={() => {
                        void handleConfirmRun(tool, pending.action)
                      }}
                    >
                      Confirm & Run
                    </Button>
                  </div>
                </div>
              )}

              {toolError && (
                <div
                  role="alert"
                  className="flex items-start justify-between gap-2 rounded-md border border-(--color-border) bg-(--color-danger-subtle) px-3 py-2 text-xs text-(--color-danger-fg)"
                >
                  <span>{toolError}</span>
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label="Dismiss error"
                    onClick={() =>
                      setErrorByTool((prev) => {
                        const next = { ...prev }
                        delete next[tool.id]
                        return next
                      })
                    }
                  >
                    <Icon name="X" size="sm" />
                  </Button>
                </div>
              )}

              {lastResult && (
                <ActionOutputPanel
                  result={lastResult}
                  onDismiss={() =>
                    setResultsByTool((prev) => {
                      const next = { ...prev }
                      delete next[tool.id]
                      return next
                    })
                  }
                />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function VersionMeta({ tool }: { tool: ToolStatus }) {
  if (!tool.installed) {
    return (
      <span>
        {tool.latest_version ? `Latest v${tool.latest_version}` : 'Not installed'}
      </span>
    )
  }

  const showUpgradeArrow =
    tool.latest_version &&
    (tool.status === 'update_available' || tool.status === 'outdated_unsupported')

  if (showUpgradeArrow) {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-(--color-fg-muted)">
        <span>v{tool.installed_version ?? '?'}</span>
        <Icon name="ArrowRight" size="sm" className="h-3 w-3 text-(--color-warning)" />
        <span className="text-(--color-warning-fg)">v{tool.latest_version}</span>
      </span>
    )
  }

  return (
    <span className="font-mono text-(--color-fg-muted)">
      {tool.installed_version ? `v${tool.installed_version}` : 'Version unknown'}
    </span>
  )
}

function ActionOutputPanel({
  result,
  onDismiss,
}: {
  result: ToolActionResult
  onDismiss: () => void
}) {
  return (
    <div
      data-testid={`tool-result-${result.tool_id}`}
      className="flex flex-col gap-2 rounded-md border border-(--color-border) bg-(--color-bg) p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={OUTCOME_BADGE[result.outcome].variant}>
            {OUTCOME_BADGE[result.outcome].label}
          </Badge>
          <span className="text-xs text-(--color-fg)">{result.message}</span>
        </div>
        <Button variant="ghost" size="xs" aria-label="Dismiss output" onClick={onDismiss}>
          <Icon name="X" size="sm" />
        </Button>
      </div>

      {result.output && (
        <pre className="max-h-36 overflow-auto rounded-sm border border-(--color-border) bg-(--color-surface) p-2 font-mono text-2xs text-(--color-fg-muted)">
          {result.output}
        </pre>
      )}
      {result.truncated && (
        <span className="text-2xs text-(--color-fg-subtle)">Output was truncated.</span>
      )}
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import type { ToolActionKind, ToolActionPlan, ToolActionResult, ToolStatus, ToolsEnvironmentReport } from '../../bindings'
import { errorMessage } from '../../lib/errorMessage'
import { formatRelative } from '../../lib/format/date'
import { SETUP_TOOL_IDS, hasUpdate, showsInterruption } from '../../lib/toolUpdates'
import { useActiveProject } from '../../hooks/useProject'
import { useProjectToolPins, useRunToolAction, useToolsReport } from '../../hooks/useTools'
import { cancelToolAction } from '../../ipc'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'
import { GROUPS, environmentIcon } from './labels'
import { PinnedVersionsPanel } from './PinnedVersionsPanel'
import { SetupAll } from './SetupAll'
import { ToolRow } from './ToolRow'
import { UpdateAll } from './UpdateAll'

function summarizeReport({ tools, latest_checked_at }: ToolsEnvironmentReport): string {
  const installed = tools.filter(tool => tool.installed)
  const updates = installed.filter(hasUpdate).length
  const tooOld = installed.filter(tool => tool.status === 'outdated_unsupported').length
  return [
    `${installed.length} installed`,
    tooOld > 0 && `${tooOld} too old`,
    updates > 0
      ? `${updates} ${updates === 1 ? 'update' : 'updates'} available`
      : installed.length > 0 && installed.every(tool => tool.status === 'up_to_date') && 'All up to date',
    latest_checked_at !== null && `checked ${formatRelative(latest_checked_at)}`,
  ].filter(Boolean).join(' · ')
}

const without = <T,>(record: Record<string, T>, key: string) => {
  const { [key]: _removed, ...others } = record
  return others
}

interface Props {
  targetPath?: string | null
  /** Show just this tool, without the text and the buttons for the whole list. */
  only?: string
  /** With `only`: begin with the command for this, not yet run. */
  start?: ToolActionKind
}

export function ToolManager({ targetPath: explicitTarget, only, start }: Props) {
  const activeProject = useActiveProject()
  const targetPath = explicitTarget !== undefined ? explicitTarget : activeProject
  // A confirmation or result belongs to one computer, so another project starts afresh.
  return <ToolList key={targetPath ?? ''} targetPath={targetPath} only={only} start={start} />
}

function ToolList({ targetPath, only, start }: { targetPath: string | null } & Pick<Props, 'only' | 'start'>) {
  const { data: report, isLoading, isFetching, error, refetch, checkForUpdates } = useToolsReport(targetPath)
  const { data: projectPins } = useProjectToolPins(only ? null : targetPath)
  const mutation = useRunToolAction(targetPath)

  const [checking, setChecking] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [updatingAll, setUpdatingAll] = useState<'closed' | 'open' | 'running'>('closed')
  const [aligningPins, setAligningPins] = useState(false)
  const [settingUp, setSettingUp] = useState<{ state: 'open' | 'running'; toolIds: string[] } | null>(null)
  const running = useRef(false)
  useEffect(
    () => () => {
      if (running.current) void cancelToolAction()
    },
    [],
  )
  const [pending, setPending] = useState<{ toolId: string; action: ToolActionKind } | null>(only && start ? { toolId: only, action: start } : null)
  const [results, setResults] = useState<Record<string, ToolActionResult>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})

  const check = async () => {
    setChecking(true)
    try {
      await checkForUpdates()
    } catch {
      // The query keeps the error, and it is shown below.
    } finally {
      setChecking(false)
    }
  }

  const dismiss = (toolId: string) => {
    setResults(old => without(old, toolId))
    setErrors(old => without(old, toolId))
  }

  const run = async (tool: ToolStatus, { action, command_preview }: ToolActionPlan) => {
    if (!report || report.read_only) return
    dismiss(tool.id)
    running.current = true
    try {
      const result = await mutation.mutateAsync({
        tool_id: tool.id,
        action,
        command: command_preview,
        accepts_interruption: showsInterruption(tool),
      })
      setResults(old => ({ ...old, [tool.id]: result }))
      setPending(null)
    } catch (err) {
      setErrors(old => ({ ...old, [tool.id]: String(err) }))
    } finally {
      running.current = false
      setStopping(false)
    }
  }

  const stop = () => {
    setStopping(true)
    void cancelToolAction()
  }

  if (isLoading) {
    return (
      <div className={only ? 'flex flex-col gap-3' : 'flex flex-col gap-3 px-6 py-4'} aria-busy="true">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-5 w-44" />
          <Skeleton className="h-6 w-32" />
        </div>
        <div className="flex flex-col gap-2">
          {(only ? [0] : [0, 1, 2, 3]).map(index => <Skeleton key={index} className="h-16 w-full rounded-md" />)}
        </div>
      </div>
    )
  }

  if (!report) {
    return (
      <div className="px-6 py-4">
        <ErrorState
          title="Could not look for the tools"
          description="BeadSpec+ could not find out which tools are installed where this project lives."
          details={error ? String(error) : undefined}
          retry={() => void refetch()}
        />
      </div>
    )
  }

  // The list, the results and an open command stay: they are still true for the last look.
  const lookFailed = error !== null && (
    <div className="rounded-lg border border-(--color-border) bg-(--color-surface)">
      <ErrorState
        title="Could not look for the tools again"
        description="The list shows what was found before."
        details={errorMessage(error)}
        retry={() => void refetch()}
      />
    </div>
  )

  const rows = (tools: ToolStatus[]) => (
    <div className="divide-y divide-(--color-border) overflow-hidden rounded-lg border border-(--color-border) bg-(--color-surface)">
      {tools.map(tool => (
        <ToolRow
          key={tool.id}
          tool={tool}
          report={report}
          pending={pending?.toolId === tool.id ? pending.action : null}
          running={mutation.isPending && mutation.variables?.tool_id === tool.id}
          stopping={stopping}
          busy={mutation.isPending || updatingAll === 'running' || settingUp?.state === 'running' || aligningPins}
          result={results[tool.id]}
          error={errors[tool.id]}
          onOpen={action => setPending(action && { toolId: tool.id, action })}
          onSetup={only ? undefined : toolId => { setPending(null); setUpdatingAll('closed'); setSettingUp({ state: 'open', toolIds: [toolId] }) }}
          onRun={plan => void run(tool, plan)}
          onStop={stop}
          onDismiss={() => dismiss(tool.id)}
        />
      ))}
    </div>
  )

  if (only) return <div className="@container flex flex-col gap-3">{lookFailed}{rows(report.tools.filter(tool => tool.id === only))}</div>

  const updates = report.tools.filter(hasUpdate).length
  const missingSetup = report.tools.filter(tool => SETUP_TOOL_IDS.includes(tool.id) && (!tool.installed || tool.status === 'outdated_unsupported'))
  // An install that was opened or has just finished stays where the user sees it.
  const isShown = (tool: ToolStatus) => tool.group === 'core' || tool.installed
  const missing = report.tools.filter(tool => !isShown(tool))

  return (
    <div className="@container flex flex-col gap-4 px-6 py-4" data-tour="tools">
      <p className="text-xs text-(--color-fg-muted)">
        BeadSpec+ looks for these programs where the open project lives. Nothing is changed before you have seen the command
        and agreed to it. “Check for updates” asks npm, Homebrew and GitHub for the newest versions, depending on how each
        tool was installed.
      </p>
      <div className="flex flex-col gap-2 @md:flex-row @md:items-center @md:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={report.read_only ? 'info' : 'default'} className="gap-1.5" data-testid="tools-env-badge">
            <Icon name={environmentIcon(report.environment_kind)} size="sm" className="h-3.5 w-3.5" />
            <span>{report.environment_label}</span>
          </Badge>
          <span className="text-xs text-(--color-fg-muted)" data-testid="tools-summary">{summarizeReport(report)}</span>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {missingSetup.length > 0 && settingUp === null && (
            <Button
              size="sm"
              disabled={mutation.isPending || updatingAll === 'running'}
              onClick={() => { setPending(null); setUpdatingAll('closed'); setSettingUp({ state: 'open', toolIds: missingSetup.map(tool => tool.id) }) }}
            >
              Set up all…
            </Button>
          )}
          {updates > 1 && updatingAll === 'closed' && (
            <Button
              size="sm"
              disabled={mutation.isPending || settingUp?.state === 'running'}
              onClick={() => { setPending(null); setSettingUp(null); setUpdatingAll('open') }}
            >
              Update all…
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            loading={checking || isFetching}
            disabled={updatingAll === 'running' || settingUp?.state === 'running'}
            leadingIcon={<Icon name="RefreshCw" size="sm" />}
            onClick={() => void check()}
          >
            Check for updates
          </Button>
        </div>
      </div>

      {lookFailed}

      {settingUp !== null && (
        <SetupAll
          targetPath={targetPath}
          toolIds={settingUp.toolIds}
          onRunning={active => setSettingUp(current => current && { ...current, state: active ? 'running' : 'open' })}
          onClose={() => setSettingUp(null)}
        />
      )}

      {updatingAll !== 'closed' && (
        <UpdateAll
          report={report}
          targetPath={targetPath}
          onRunning={active => setUpdatingAll(active ? 'running' : 'open')}
          onClose={() => setUpdatingAll('closed')}
        />
      )}

      {projectPins && projectPins.pins.length > 0 && (
        <PinnedVersionsPanel
          pins={projectPins}
          report={report}
          targetPath={targetPath}
          busy={mutation.isPending || updatingAll === 'running' || settingUp?.state === 'running'}
          onRunning={setAligningPins}
        />
      )}

      {GROUPS.map(({ group, title }) => {
        const tools = report.tools.filter(tool => tool.group === group && isShown(tool))
        return tools.length > 0 && (
          <section key={group} aria-label={title} className="flex flex-col gap-2">
            <h4 className="text-sm font-medium text-(--color-fg)">{title}</h4>
            {rows(tools)}
          </section>
        )
      })}
      {missing.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm text-(--color-fg-muted)">Not installed: {missing.map(tool => tool.name).join(', ')}</summary>
          <div className="mt-2">{rows(missing)}</div>
        </details>
      )}
    </div>
  )
}

import { useId, useState } from 'react'
import type { ToolActionKind, ToolActionPlan, ToolActionResult, ToolStatus, ToolsEnvironmentReport } from '../../bindings'
import { hasUpdate, planFor } from '../../lib/toolUpdates'
import { ExternalLink } from '../agent-environments/SupportTable'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { ACTION_LABELS, METHOD_LABELS, STATUS_BADGE } from './labels'
import { ActionOutput, ByHand, CommandText, DemoNotice, VersionMeta, Warnings } from './parts'

interface Props {
  tool: ToolStatus
  report: ToolsEnvironmentReport
  /** The action whose command is shown. */
  pending: ToolActionKind | null
  running: boolean
  stopping: boolean
  /** Something else is being changed. */
  busy: boolean
  result?: ToolActionResult
  error?: string
  onOpen: (action: ToolActionKind | null) => void
  onSetup?: (toolId: string) => void
  onRun: (plan: ToolActionPlan) => void
  onStop: () => void
  onDismiss: () => void
}

export function ToolRow({ tool, report, pending, running, stopping, busy, result, error, onOpen, onSetup, onRun, onStop, onDismiss }: Props) {
  const badge = STATUS_BADGE[tool.status]
  const wantsUpdate = hasUpdate(tool) || tool.status === 'outdated_unsupported'
  const { install, update, uninstall, restore } = tool.plans

  return (
    <div data-testid={`tool-row-${tool.id}`} className="flex flex-col gap-2.5 px-4 py-3">
      <div className="flex flex-col gap-2 @md:flex-row @md:items-start @md:justify-between">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-(--color-fg)">{tool.name}</span>
            <code className="rounded-sm border border-(--color-border) bg-(--color-bg) px-1.5 py-0.5 font-mono text-2xs text-(--color-fg-muted)">{tool.binary}</code>
            <Badge variant={badge.variant}>{badge.label}</Badge>
            {tool.installed && tool.running && <Badge variant="default">Running</Badge>}
          </div>
          <p className="text-xs text-(--color-fg-muted)">{tool.description}</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-(--color-fg-subtle)">
            <VersionMeta tool={tool} />
            {tool.installed && <span>{METHOD_LABELS[tool.install_method]}</span>}
            {tool.resolved_path && <span className="max-w-full truncate font-mono" title={tool.resolved_path}>{tool.resolved_path}</span>}
            <span><ExternalLink label="Release notes" url={tool.release_notes} /></span>
          </div>
          {tool.installed && tool.self_update && (
            <p className="text-2xs text-(--color-fg-subtle)">{tool.self_update}{tool.update_source_unknown && <> <ExternalLink label="Instructions" url={tool.install_help} /></>}</p>
          )}
          {tool.latest_check_error && <p className="text-2xs text-(--color-fg-subtle)">{tool.latest_version ? 'This was the newest version at the last check.' : 'Newest version unknown:'} {tool.latest_check_error}</p>}
          {tool.notes.map(note => <p key={note} className="text-2xs text-(--color-warning-fg)">{note}</p>)}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {!tool.installed && install.supported && (
            <Button variant="primary" size="sm" disabled={busy} aria-label={`Install ${tool.name}`} onClick={() => onOpen('install')}>Install</Button>
          )}
          {!tool.installed && !install.supported && install.needs_first && onSetup && (
            <Button variant="secondary" size="sm" disabled={busy} aria-label={`Set up ${tool.name}`} onClick={() => onSetup(tool.id)}>Set up…</Button>
          )}
          {tool.installed && wantsUpdate && update.supported && (
            <Button variant="primary" size="sm" disabled={busy} aria-label={`Update ${tool.name}`} onClick={() => onOpen('update')}>Update</Button>
          )}
          {tool.installed && wantsUpdate && !update.supported && update.needs_first && onSetup && (
            <Button variant="secondary" size="sm" disabled={busy} aria-label={`Set up ${tool.name}`} onClick={() => onSetup(tool.id)}>Set up…</Button>
          )}
          {tool.installed && restore && (
            <Button variant="ghost" size="sm" disabled={busy} aria-label={`Go back to ${tool.name} ${tool.previous_version}`} onClick={() => onOpen('restore')}>
              Go back to {tool.previous_version}
            </Button>
          )}
          {tool.installed && (
            <Button variant="ghost" size="sm" disabled={busy} aria-label={uninstall.supported ? `Uninstall ${tool.name}` : `How to remove ${tool.name}`} onClick={() => onOpen('uninstall')}>
              {uninstall.supported ? 'Uninstall' : 'How to remove'}
            </Button>
          )}
        </div>
      </div>

      {!pending && !tool.installed && !install.supported && <ByHand tool={tool} plan={install} />}
      {!pending && tool.installed && wantsUpdate && !update.supported && <ByHand tool={tool} plan={update} />}

      {pending && (
        <Confirmation tool={tool} report={report} action={pending} running={running} stopping={stopping} busy={busy} onCancel={() => onOpen(null)} onRun={onRun} onStop={onStop} />
      )}

      {error && (
        <div role="alert" className="flex items-start justify-between gap-2 rounded-md border border-(--color-border) bg-(--color-danger-subtle) px-3 py-2 text-xs text-(--color-danger-fg)">
          <span>{error}</span>
          <Button variant="ghost" size="xs" aria-label="Dismiss error" onClick={onDismiss}><Icon name="X" size="sm" /></Button>
        </div>
      )}
      {result && <ActionOutput result={result} onDismiss={onDismiss} />}
    </div>
  )
}

interface ConfirmationProps extends Pick<Props, 'tool' | 'report' | 'running' | 'stopping' | 'busy' | 'onStop'> {
  action: ToolActionKind
  onCancel: () => void
  onRun: (plan: ToolActionPlan) => void
}

function Confirmation({ tool, report, action, running, stopping, busy, onCancel, onRun, onStop }: ConfirmationProps) {
  const ways = action === 'install' ? [tool.plans.install, ...tool.plans.other_installs] : [planFor(tool, action)]
  const [chosen, setChosen] = useState(ways[0].command_preview)
  const plan = ways.find(way => way.command_preview === chosen) ?? ways[0]
  const wayId = useId()
  const title = action === 'restore' ? `Go back to ${tool.name} ${tool.previous_version}?` : `${ACTION_LABELS[action]} ${tool.name}?`
  return (
    <div data-testid={`tool-confirm-${tool.id}`} className="flex flex-col gap-2.5 rounded-md border border-(--color-border-strong) bg-(--color-bg) p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-(--color-fg)">
          <Icon name="Terminal" size="sm" className="text-(--color-fg-muted)" />
          <span>{title}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-2xs text-(--color-fg-subtle)">
          <span>Runs on: {report.environment_label}</span>
          {plan.supported && <><span>·</span><span>With: {plan.method_label}</span></>}
        </div>
      </div>

      {ways.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-(--color-fg)">
          <label htmlFor={wayId}>Install with</label>
          <select id={wayId} className="h-(--control-h) max-w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-2 text-xs text-(--color-fg)" value={plan.command_preview} disabled={running} onChange={event => setChosen(event.target.value)}>
            {ways.map(way => <option key={way.command_preview} value={way.command_preview}>{way.method_label}</option>)}
          </select>
        </div>
      )}

      {plan.supported ? (
        <>
          <CommandText testId={`tool-command-preview-${tool.id}`} command={plan.command_preview} />
          {action !== 'install' && <Warnings tool={action === 'update' ? tool : { ...tool, update_warnings: tool.update_warnings.filter(({ kind }) => kind === 'running') }} />}
          {plan.notes.length > 0 && <ul className="flex flex-col gap-1 text-xs text-(--color-fg)">{plan.notes.map(note => <li key={note}>{note}</li>)}</ul>}
          {report.read_only && <DemoNotice text="This is the demo. The command is only shown and cannot be run." />}
        </>
      ) : <ByHand tool={tool} plan={plan} />}

      <div className="flex items-center justify-end gap-2">
        {running ? (
          <>
            <span role="status" className="mr-auto text-xs text-(--color-fg-muted)">
              {stopping ? 'Stopping…' : 'Running. This can take some minutes. Leaving this page stops the command.'}
            </span>
            <Button variant="secondary" size="sm" disabled={stopping} onClick={onStop}>Stop</Button>
          </>
        ) : (
          <Button variant="secondary" size="sm" onClick={onCancel}>{plan.supported ? 'Cancel' : 'Close'}</Button>
        )}
        {plan.supported && (
          <Button variant={action === 'uninstall' ? 'danger' : 'primary'} size="sm" loading={running} disabled={report.read_only || busy} onClick={() => onRun(plan)}>
            Run this command
          </Button>
        )}
      </div>
    </div>
  )
}

import type { ToolActionPlan, ToolActionResult, ToolStatus } from '../../bindings'
import { hasUpdate } from '../../lib/toolUpdates'
import { CopyCommand } from '../gas-city/shared/CopyCommand'
import { ExternalLink } from '../agent-environments/SupportTable'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { OUTCOME_BADGE } from './labels'

export function VersionMeta({ tool }: { tool: ToolStatus }) {
  if (!tool.installed) return <span>{tool.latest_version ? `Newest version: ${tool.latest_version}` : ''}</span>
  if (hasUpdate(tool)) {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-(--color-fg-muted)">
        <span>v{tool.installed_version ?? '?'}</span>
        <Icon name="ArrowRight" size="sm" aria-label="to" className="h-3 w-3 text-(--color-info)" />
        <span className="text-(--color-info-fg)">v{tool.latest_version}</span>
      </span>
    )
  }
  return <span className="font-mono text-(--color-fg-muted)">{tool.installed_version ? `v${tool.installed_version}` : 'Version unknown'}</span>
}

/** Why there is no button, and what to do instead. */
export function ByHand({ tool, plan }: { tool: ToolStatus; plan: ToolActionPlan }) {
  return (
    <div className="flex flex-col gap-2 text-xs text-(--color-fg-muted)" data-testid={`tool-by-hand-${tool.id}`}>
      {plan.notes.map(note => <p key={note}>{note}</p>)}
      {plan.manual_command && <CopyCommand command={plan.manual_command} label="Official command, to run in a terminal" />}
      <p><ExternalLink label="Instructions" url={tool.install_help} /></p>
    </div>
  )
}

export function CommandText({ testId, command }: { testId?: string; command: string }) {
  return (
    <pre
      data-testid={testId}
      className="whitespace-pre-wrap break-all rounded-sm border border-(--color-border) bg-(--color-surface) px-2.5 py-2 font-mono text-xs text-(--color-fg)"
    >
      {command}
    </pre>
  )
}

export function DemoNotice({ text }: { text: string }) {
  return (
    <div
      data-testid="tools-demo-readonly-notice"
      className="flex items-center gap-1.5 rounded-sm border border-(--color-border) bg-(--color-info-subtle) px-2.5 py-1.5 text-xs text-(--color-info-fg)"
    >
      <Icon name="Info" size="sm" className="shrink-0" />
      <span>{text}</span>
    </div>
  )
}

export function Warnings({ tool }: { tool: ToolStatus }) {
  return tool.update_warnings.map(({ kind, text }) => (
    <p key={kind} className="flex items-start gap-1.5 text-xs text-(--color-warning-fg)">
      <Icon name="TriangleAlert" size="sm" className="mt-px shrink-0" />
      <span>{text}</span>
    </p>
  ))
}

export function ActionOutput({ result, onDismiss }: { result: ToolActionResult; onDismiss?: () => void }) {
  return (
    <div
      role={result.outcome === 'succeeded' ? 'status' : 'alert'}
      data-testid={`tool-result-${result.tool_id}`}
      className="flex flex-col gap-2 rounded-md border border-(--color-border) bg-(--color-bg) p-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <Badge variant={OUTCOME_BADGE[result.outcome].variant}>{OUTCOME_BADGE[result.outcome].label}</Badge>
          <span className="text-xs text-(--color-fg)">{result.message}</span>
          {onDismiss && (
            <code className="w-full break-all font-mono text-2xs text-(--color-fg-muted)">
              {result.environment_label}: {result.command_preview}
            </code>
          )}
        </div>
        {onDismiss && (
          <Button variant="ghost" size="xs" aria-label="Dismiss output" onClick={onDismiss}>
            <Icon name="X" size="sm" />
          </Button>
        )}
      </div>
      {result.output && (
        <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-sm border border-(--color-border) bg-(--color-surface) p-2 font-mono text-2xs text-(--color-fg-muted)">
          {result.output}
        </pre>
      )}
      {result.truncated && <span className="text-2xs text-(--color-fg-subtle)">Only the end of the output is shown.</span>}
    </div>
  )
}

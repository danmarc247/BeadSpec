import type { AgentChange, AgentChangeLine, AgentLineKind, AgentPlan } from '../../bindings'
import { useAgentPlan, type AgentRequest } from '../../hooks/useCodingAgents'
import { cn } from '../../lib/cn'
import { errorMessage } from '../../lib/errorMessage'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'

const QUESTION = {
  install: (name: string) => `Set up ${name}?`,
  update: (name: string) => `Update ${name}?`,
  remove: (name: string) => `Remove BeadSpec+ from ${name}?`,
}
const CONFIRM = { install: 'Install', update: 'Update', remove: 'Remove' }

const LINE: Record<AgentLineKind, { sign: string; className: string; spoken: string }> = {
  same: { sign: ' ', className: 'text-(--color-fg-muted)', spoken: '' },
  added: { sign: '+', className: 'bg-(--color-success-subtle) text-(--color-success-fg)', spoken: 'Added: ' },
  removed: { sign: '−', className: 'bg-(--color-danger-subtle) text-(--color-danger-fg)', spoken: 'Removed: ' },
  hidden: { sign: '…', className: 'italic text-(--color-fg-muted)', spoken: 'Not shown: ' },
}

/** Longer changes start closed. */
const SHORT = 16

interface Props {
  name: string
  targetPath: string | null
  request: AgentRequest
  /** The demo shows a change but cannot make it. */
  demo: boolean
  busy: boolean
  onReplaceOwn: (replaceOwn: boolean) => void
  onConfirm: (plan: AgentPlan) => void
  onCancel: () => void
}

/** The exact change, before anything is written. */
export function AgentPlanPanel({ name, targetPath, request, demo, busy, onReplaceOwn, onConfirm, onCancel }: Props) {
  const { data: plan, error, isFetching } = useAgentPlan(targetPath, request)
  const { action, agentId } = request
  return (
    <section
      aria-label={QUESTION[action](name)}
      data-testid={`agent-plan-${agentId}`}
      data-tour="agent-plan"
      data-tour-item={agentId}
      className="flex flex-col gap-3 rounded-md border border-(--color-border-strong) bg-(--color-bg) p-3"
    >
      <p className="text-sm font-medium text-(--color-fg)">{QUESTION[action](name)}</p>

      {error ? (
        <p role="alert" className="text-xs text-(--color-danger-fg)">{errorMessage(error, 'Could not load plan.')}</p>
      ) : !plan ? (
        <div aria-busy="true"><Skeleton className="h-20 w-full rounded-md" /></div>
      ) : (
        <>
          {plan.changes.map(change => <Change key={change.part} change={change} />)}
          {(plan.has_own_version || request.replaceOwn) && (
            <label className="flex items-start gap-2 text-xs text-(--color-fg)">
              <input
                type="checkbox"
                className="mt-0.5 accent-(--color-accent)"
                checked={request.replaceOwn}
                disabled={busy}
                onChange={event => onReplaceOwn(event.target.checked)}
              />
              <span>
                {action === 'remove' ? 'Remove my own version too.' : 'Replace my own version with BeadSpec+’s.'}{' '}
                <span className="text-(--color-fg-muted)">A copy of it is kept.</span>
              </span>
            </label>
          )}
          {demo && (
            <p className="flex items-center gap-1.5 rounded-sm border border-(--color-border) bg-(--color-info-subtle) px-2.5 py-1.5 text-xs text-(--color-info-fg)">
              <Icon name="Info" size="sm" className="shrink-0" />
              This is the demo. The change is only shown and cannot be made.
            </p>
          )}
        </>
      )}

      <div className="flex items-center justify-end gap-2">
        <Button variant="secondary" size="sm" disabled={busy} onClick={onCancel}>
          {plan && !plan.does_something ? 'Close' : 'Cancel'}
        </Button>
        {!error && (!plan || plan.does_something) && (
          <Button
            variant={action === 'remove' ? 'danger' : 'primary'}
            size="sm"
            loading={busy}
            disabled={!plan || demo || busy || isFetching}
            onClick={() => plan && onConfirm(plan)}
          >
            {CONFIRM[action]}
          </Button>
        )}
      </div>
    </section>
  )
}

function Change({ change }: { change: AgentChange }) {
  const changed = change.lines.filter(line => line.kind !== 'same').length
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-testid={`agent-change-${change.part}`}>
      <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
        <span className="font-medium text-(--color-fg)">{change.title}</span>
        <code className="break-all font-mono text-2xs text-(--color-fg-muted)">{change.path}</code>
      </div>
      {change.commands.length > 0 && (
        <div className="flex flex-col gap-1 text-xs text-(--color-fg-muted)">
          <span>{change.commands.some(command => command.endsWith(' -')) ? 'BeadSpec+ runs this. “-” stands for the entry below.' : 'BeadSpec+ runs:'}</span>
          {change.commands.map(command => (
            <code key={command} className="break-all rounded-sm border border-(--color-border) bg-(--color-surface) px-2 py-1 font-mono text-(--color-fg)">{command}</code>
          ))}
        </div>
      )}
      {change.lines.length > 0 && (
        <details open={change.lines.length <= SHORT}>
          <summary className="cursor-pointer select-none text-xs text-(--color-fg-muted) hover:text-(--color-fg)">
            Show the change ({changed} {changed === 1 ? 'line' : 'lines'})
          </summary>
          <Lines lines={change.lines} />
        </details>
      )}
      {change.notes.map(note => <p key={note} className="text-xs text-(--color-fg-muted)">{note}</p>)}
    </div>
  )
}

function Lines({ lines }: { lines: AgentChangeLine[] }) {
  return (
    <div
      role="group"
      aria-label="Changed lines"
      // A scrolling area has to be reachable with the keyboard.
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      className="mt-1.5 max-h-72 overflow-auto rounded-sm border border-(--color-border) bg-(--color-surface) py-1 font-mono text-xs"
    >
      {lines.map((line, index) => {
        const { sign, className, spoken } = LINE[line.kind]
        return (
          <div key={index} className={cn('flex gap-2 px-2', className)}>
            <span aria-hidden className="w-2 shrink-0 select-none">{sign}</span>
            {spoken && <span className="sr-only">{spoken}</span>}
            <span className="min-w-0 whitespace-pre-wrap break-words">{line.text || ' '}</span>
          </div>
        )
      })}
    </div>
  )
}
